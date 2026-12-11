import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {
  createAdministraEscritaRouter,
  createRegistryEmpreendedorHandler,
  type AdministraEscritaAuthUser,
} from '../server/administraEscritaRouter';
import {
  createInMemoryAdministraOutboxStore,
  createSupabaseAdministraOutboxStore,
  enqueueAndDispatchAdministraOperacao,
  isStaleProcessingRecord,
  OUTBOX_POLICY_CONFIG_RETRY_DELAY_MS,
  OUTBOX_PROCESSING_TIMEOUT_MS,
  OutboxStorageError,
  reprocessAdministraOutbox,
  type AdministraOutboxRecord,
} from '../server/administraOutbox';
import {
  ADMINISTRA_OPERACAO_ALLOWED_TOP_KEYS,
  ADMINISTRA_OPERACOES_V2_PATH,
  BLOCKED_S2S_OPERACOES,
  buildS2sV2OperacoesCanonicalString,
  buildValidatedAdministraOperacao,
  computeDeterministicIdempotencyKey,
  createAdministraS2sOperacoesHeaders,
  dispatchAdministraS2sOperacao,
  IDEMPOTENCY_KEY_REGEX,
  isValidCnpjDigits,
  isValidCpfDigits,
  NOT_ENABLED_S2S_OPERACOES,
  OperacaoValidationError,
  S2S_V2_OPERACOES_CONTENT_TYPE,
} from '../server/administraS2sOperacoes';

function generateEphemeralEd25519Pair(): {
  privateKeyPem: string;
  publicKey: crypto.KeyObject;
} {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;
  return { privateKeyPem, publicKey };
}

async function withNotificaEscritaApp(
  opts: {
    resolveAuth: (token: string | null) => AdministraEscritaAuthUser | null;
    getOutboxStore: () => ReturnType<typeof createInMemoryAdministraOutboxStore>;
    dispatchS2sOperacao?: typeof dispatchAdministraS2sOperacao;
    s2sEnv?: NodeJS.ProcessEnv;
    now?: () => Date;
  },
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const getSessionIdentity = (req: express.Request) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    return opts.resolveAuth(token);
  };
  const getAuthorDisplayName = (u: AdministraEscritaAuthUser) =>
    (u.nome || u.email || '').trim();

  const deps = {
    getSessionIdentity,
    getAuthorDisplayName,
    getOutboxStore: opts.getOutboxStore,
    dispatchS2sOperacao: opts.dispatchS2sOperacao,
    s2sEnv: opts.s2sEnv,
    now: opts.now,
  };

  app.post('/api/registry/empreendedores', createRegistryEmpreendedorHandler(deps));
  app.use('/api/administra-escrita', createAdministraEscritaRouter(deps));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('assinatura Ed25519 S2S-V2 POST /api/v2/operacoes valida string canônica de 10 linhas, ausência de headers proibidos e omissão de matrícula', async () => {
  const { privateKeyPem, publicKey } = generateEphemeralEd25519Pair();
  const keyId = 'notifica-ed25519-2026-write-01';
  const verifiedUserId = '11111111-1111-4111-8111-111111111111';

  let observedMethod = '';
  let observedPath = '';
  let hasScopeHeader = false;
  let observedConsumer = '';
  let observedConsumerRole: string | undefined;
  let observedContentType: string | undefined;
  let observedAuth: string | undefined;
  let signatureValid = false;
  let receivedBody: Record<string, any> = {};

  const mockAdministra = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => {
      const bodyText = Buffer.concat(chunks).toString('utf8');
      receivedBody = JSON.parse(bodyText);

      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      observedMethod = req.method || '';
      observedPath = parsedUrl.pathname;
      hasScopeHeader = 'x-s2s-scope' in req.headers;
      observedConsumer = String(req.headers['x-consumer-user-id'] || '');
      observedConsumerRole = req.headers['x-consumer-role'] as string | undefined;
      observedContentType = req.headers['content-type'] as string | undefined;
      observedAuth = req.headers.authorization;

      const bodySha = crypto.createHash('sha256').update(bodyText, 'utf8').digest('hex');
      const timestamp = String(req.headers['x-s2s-timestamp'] || '');
      const jti = String(req.headers['x-s2s-jti'] || '');
      const sig = String(req.headers['x-s2s-signature'] || '');

      const expectedCanonical =
        'S2S-V2\n' +
        'POST\n' +
        '/api/v2/operacoes\n' +
        '\n' +
        `${observedContentType}\n` +
        `${bodySha}\n` +
        `${keyId}\n` +
        `${timestamp}\n` +
        `${jti}\n` +
        `${verifiedUserId}|`;

      signatureValid =
        req.headers['x-s2s-body-sha256'] === bodySha &&
        !/[+/=]/.test(sig) &&
        crypto.verify(
          null,
          Buffer.from(expectedCanonical, 'utf8'),
          publicKey,
          Buffer.from(sig, 'base64url')
        );

      res.statusCode = 201;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          codigo: 'EMPREENDEDOR_CRIADO',
          entidade_id: '22222222-2222-4222-8222-222222222222',
        })
      );
    });
  });

  await new Promise<void>((resolve) => {
    mockAdministra.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const addr = mockAdministra.address();
    assert.ok(addr && typeof addr !== 'string');
    const mockBaseUrl = `http://127.0.0.1:${addr.port}`;
    const store = createInMemoryAdministraOutboxStore();

    await withNotificaEscritaApp(
      {
        resolveAuth: () => ({
          id: verifiedUserId,
          email: 'analista@sema.mt.gov.br',
          nome: 'Analista Sintético',
          perfil: 'Analista',
        }),
        getOutboxStore: () => store,
        s2sEnv: {
          ADMINISTRA_API_URL: mockBaseUrl,
          NOTIFICA_S2S_KID: keyId,
          NOTIFICA_S2S_PRIVATE_KEY: privateKeyPem,
        },
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/administra-escrita`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer valid-analista-token',
            'x-consumer-user-id': '99999999-9999-4999-8999-999999999999',
          },
          body: JSON.stringify({
            action: 'operacao_s2s',
            operacao: 'cadastrar_empreendedor',
            referenciaExterna: '88888888-8888-4888-8888-888888888881',
            solicitanteUserId: '99999999-9999-4999-8999-999999999999',
            solicitanteMatricula: 'MAT-FORJADA',
            autorOrigem: { usuario: 'forged', matricula: 'FORGED' },
            dados: {
              nome: 'Empresarial Teste Sintético Ltda',
              cpf_cnpj: '11.222.333/0001-81',
              uf: 'mt',
              municipio: 'Cuiabá',
              municipio_ibge: '5103403',
              observacoes: 'Cadastro inicial sintético.',
            },
          }),
        });

        assert.equal(res.status, 201);
        const json = (await res.json()) as Record<string, any>;
        assert.equal(json.ok, true);
        assert.equal(json.estado, 'concluida');
        assert.equal(json.entidadeIdRetorno, '22222222-2222-4222-8222-222222222222');
        assert.equal(json.outbox.referencia_externa, '88888888-8888-4888-8888-888888888881');
        assert.equal(json.outbox.solicitante_user_id, verifiedUserId);
        assert.equal(json.outbox.solicitante_matricula, null);
        assert.match(json.idempotencyKey, IDEMPOTENCY_KEY_REGEX);
      }
    );

    assert.equal(observedMethod, 'POST');
    assert.equal(observedPath, ADMINISTRA_OPERACOES_V2_PATH);
    assert.equal(hasScopeHeader, false);
    assert.equal(observedConsumer, verifiedUserId);
    assert.equal(observedConsumerRole, undefined);
    assert.equal(observedContentType, 'application/json');
    assert.equal(observedAuth, undefined);
    assert.equal(signatureValid, true);
    assert.deepEqual(Object.keys(receivedBody).sort(), [
      'autorOrigem',
      'dados',
      'idempotencyKey',
      'operacao',
      'referenciaExterna',
    ]);
    assert.deepEqual(receivedBody.autorOrigem, {
      usuario: verifiedUserId,
    });
    assert.equal('matricula' in receivedBody.autorOrigem, false);
    assert.equal(
      receivedBody.referenciaExterna,
      '88888888-8888-4888-8888-888888888881'
    );
    assert.equal(receivedBody.dados.nome, 'Empresarial Teste Sintético Ltda');
    assert.equal(receivedBody.dados.cpf_cnpj, '11222333000181');
    assert.equal('tipo_pessoa' in receivedBody.dados, false);
    assert.equal(receivedBody.dados.uf, 'MT');
    assert.equal('entidade_tipo' in receivedBody, false);
    assert.equal('entidade_id' in receivedBody, false);
    assert.equal('alteracoes' in receivedBody, false);
    assert.equal('origem' in receivedBody, false);
  } finally {
    mockAdministra.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      mockAdministra.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('idempotencyKey é determinística e bloqueia operações não liberadas (barragens, RTs, alterações, bloqueadas) e mutação direta', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  const opA = buildValidatedAdministraOperacao({
    operacao: 'cadastrar_empreendedor',
    referenciaExterna: 'emp-local-001',
    solicitanteUserId: userId,
    dados: {
      nome: 'Empresarial Sintética Norte Ltda',
      cpf_cnpj: '11.222.333/0001-81',
      municipio: 'Sinop',
      uf: 'mt',
    },
  });
  const opB = buildValidatedAdministraOperacao({
    operacao: 'cadastrar_empreendedor',
    origemRegistroId: 'emp-local-001',
    solicitanteUserId: userId,
    dados: {
      uf: 'MT',
      municipio: 'Sinop',
      cpf_cnpj: '11222333000181',
      nome: 'Empresarial Sintética Norte Ltda',
    },
  });

  assert.equal(opA.idempotencyKey, opB.idempotencyKey);

  const keyDirect = computeDeterministicIdempotencyKey({
    operacao: 'cadastrar_empreendedor',
    entidadeTipo: 'empreendedor',
    registroId: null,
    dados: opA.dados,
    justificativa: null,
    motivo: null,
    referenciaExterna: 'emp-local-001',
    origemDocumentoTipo: null,
    origemDocumentoId: null,
    solicitanteUserId: userId,
  });
  assert.equal(opA.idempotencyKey, keyDirect);

  for (const blockedOp of [...BLOCKED_S2S_OPERACOES, ...NOT_ENABLED_S2S_OPERACOES]) {
    assert.throws(
      () =>
        buildValidatedAdministraOperacao({
          operacao: blockedOp,
          referenciaExterna: 'ref-bloqueada-01',
          solicitanteUserId: userId,
          dados: { nome: 'Teste Bloqueado' },
        }),
      (err: unknown) =>
        err instanceof OperacaoValidationError &&
        err.code === 'ADMINISTRA_S2S_OPERATION_BLOCKED' &&
        err.httpStatus === 403
    );
  }

  for (const directMutation of ['atualizar_empreendedor', 'editar_empreendedor', 'update_empreendedor', 'alterar_empreendedor']) {
    assert.throws(
      () =>
        buildValidatedAdministraOperacao({
          operacao: directMutation,
          solicitanteUserId: userId,
          dados: { nome: 'Tentativa Direta' },
        }),
      (err: unknown) =>
        err instanceof OperacaoValidationError &&
        err.code === 'DIRECT_MUTATION_NOT_ALLOWED'
    );
  }

  assert.throws(
    () =>
      buildValidatedAdministraOperacao({
        operacao: 'cadastrar_empreendedor',
        entidadeId: '11111111-1111-4111-8111-111111111114',
        referenciaExterna: 'emp-existente-ref',
        solicitanteUserId: userId,
        dados: { nome: 'Empresa Existente Ltda', cpf_cnpj: '11222333000181' },
      }),
    (err: unknown) =>
      err instanceof OperacaoValidationError &&
      err.code === 'DIRECT_MUTATION_NOT_ALLOWED'
  );
});

test('sanitizeEmpreendedorFields impõe allowlist exata, rejeita campos legados e id, e valida CPF/CNPJ com dígitos verificadores', () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  assert.equal(isValidCpfDigits('12345678909'), true);
  assert.equal(isValidCpfDigits('12345678900'), false);
  assert.equal(isValidCpfDigits('11111111111'), false);

  assert.equal(isValidCnpjDigits('11222333000181'), true);
  assert.equal(isValidCnpjDigits('11222333000182'), false);
  assert.equal(isValidCnpjDigits('11111111000111'), false);

  for (const legacyField of ['razao_social', 'endereco', 'num_car']) {
    assert.throws(
      () =>
        buildValidatedAdministraOperacao({
          operacao: 'cadastrar_empreendedor',
          referenciaExterna: 'ref-legacy-01',
          solicitanteUserId: userId,
          dados: {
            nome: 'Empresa Sintética SA',
            cpf_cnpj: '11222333000181',
            [legacyField]: 'segredo-nao-vazar',
          },
        }),
      (err: unknown) =>
        err instanceof OperacaoValidationError &&
        err.code === 'INVALID_FIELD' &&
        err.message.includes(legacyField) &&
        !err.message.includes('segredo-nao-vazar')
    );
  }

  assert.throws(
    () =>
      buildValidatedAdministraOperacao({
        operacao: 'cadastrar_empreendedor',
        referenciaExterna: 'emp-id-proibido',
        solicitanteUserId: userId,
        dados: {
          id: '22222222-2222-4222-8222-222222222222',
          nome: 'Empresa Com ID',
          cpf_cnpj: '11222333000181',
        },
      }),
    (err: unknown) =>
      err instanceof OperacaoValidationError &&
      err.code === 'INVALID_FIELD' &&
      err.message.includes('id')
  );

  for (const badDoc of ['11.111.111/0001-11', '11.222.333/0001-82', '123456']) {
    assert.throws(
      () =>
        buildValidatedAdministraOperacao({
          operacao: 'cadastrar_empreendedor',
          referenciaExterna: 'emp-doc-invalido',
          solicitanteUserId: userId,
          dados: { nome: 'Empresa Doc Inválido Ltda', cpf_cnpj: badDoc },
        }),
      (err: unknown) =>
        err instanceof OperacaoValidationError && err.code === 'INVALID_CPF_CNPJ'
    );
  }

  const okEmp = buildValidatedAdministraOperacao({
    operacao: 'cadastrar_empreendedor',
    referenciaExterna: 'notifica/empreendedor/42',
    solicitanteUserId: userId,
    dados: {
      nome: 'Empresa Allowlist Ltda',
      cpf_cnpj: '11.222.333/0001-81',
      nome_fantasia: 'Allowlist',
      email: 'CONTATO@EXAMPLE.ORG',
      telefone: '65999990000',
      uf: 'mt',
      municipio: 'Cuiabá',
      municipio_ibge: '5103403',
      observacoes: 'Obs sintética',
      tipo_pessoa: null,
    },
  });

  assert.equal(okEmp.referenciaExterna, 'notifica/empreendedor/42');
  assert.equal(okEmp.dados.email, 'contato@example.org');
  assert.equal(okEmp.dados.uf, 'MT');
  assert.equal(okEmp.dados.cpf_cnpj, '11222333000181');
  assert.equal('tipo_pessoa' in okEmp.dados, false);
  assert.equal(okEmp.solicitanteMatricula, null);
  assert.deepEqual(okEmp.autorOrigem, { usuario: userId });

  const allowedTopSet = new Set<string>(ADMINISTRA_OPERACAO_ALLOWED_TOP_KEYS);
  for (const k of Object.keys(okEmp.requestBody)) {
    assert.equal(allowedTopSet.has(k), true);
  }
});

test('HTTP 201/202/409/403 POLICY_* e erro de config S2S-V2 são mapeados corretamente e 409 conflito nunca vira sucesso', async () => {
  const { privateKeyPem, publicKey } = generateEphemeralEd25519Pair();
  const userId = '11111111-1111-4111-8111-111111111111';
  const env: NodeJS.ProcessEnv = {
    ADMINISTRA_API_URL: 'https://administra.example.gov.br',
    NOTIFICA_S2S_KID: 'notifica-ed25519-2026-write-01',
    NOTIFICA_S2S_PRIVATE_KEY: privateKeyPem,
  };

  const sampleOp = buildValidatedAdministraOperacao({
    operacao: 'cadastrar_empreendedor',
    referenciaExterna: 'emp-ref-map-01',
    solicitanteUserId: userId,
    dados: {
      nome: 'Empreendedor Mapeamento Ltda',
      cpf_cnpj: '11.222.333/0001-81',
    },
  });

  // String canônica exata de 10 linhas
  const signed = createAdministraS2sOperacoesHeaders({
    bodyText: sampleOp.requestBodyText,
    keyId: 'notifica-ed25519-2026-write-01',
    privateKeyPem,
    consumerUserId: userId,
    timestamp: '1764244800',
    jti: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  });
  const lines = signed.canonicalString.split('\n');
  assert.equal(lines.length, 10);
  assert.equal(lines[0], 'S2S-V2');
  assert.equal(lines[1], 'POST');
  assert.equal(lines[2], '/api/v2/operacoes');
  assert.equal(lines[3], '');
  assert.equal(lines[4], S2S_V2_OPERACOES_CONTENT_TYPE);
  assert.equal(lines[5], signed.bodySha256);
  assert.equal(lines[6], 'notifica-ed25519-2026-write-01');
  assert.equal(lines[7], '1764244800');
  assert.equal(lines[8], 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  assert.equal(lines[9], `${userId}|`);
  assert.equal('x-consumer-role' in signed.headers, false);
  assert.equal('x-s2s-scope' in signed.headers, false);
  assert.equal(
    crypto.verify(
      null,
      Buffer.from(
        buildS2sV2OperacoesCanonicalString({
          bodySha256: signed.bodySha256,
          keyId: 'notifica-ed25519-2026-write-01',
          timestamp: '1764244800',
          jti: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          consumerUserId: userId,
        }),
        'utf8'
      ),
      publicKey,
      Buffer.from(signed.headers['x-s2s-signature'], 'base64url')
    ),
    true
  );

  // 201 concluida e 202 aguardando_aprovacao
  const res201 = await dispatchAdministraS2sOperacao({
    operacao: sampleOp,
    consumerUserId: userId,
    env,
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true, codigo: 'EMPREENDEDOR_CRIADO', entidade_id: 'emp_abc' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(res201.ok, true);
  assert.equal(res201.outcome, 'concluida');
  assert.equal(res201.entidadeIdRetorno, 'emp_abc');

  const res202 = await dispatchAdministraS2sOperacao({
    operacao: sampleOp,
    consumerUserId: userId,
    env,
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true, solicitacao_id: 'sol_123' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(res202.ok, true);
  assert.equal(res202.outcome, 'aguardando_aprovacao');
  assert.equal(res202.solicitacaoIdRetorno, 'sol_123');

  // Retryable cases
  for (const rc of [
    { status: 409, code: 'IDEMPOTENCY_IN_PROGRESS' },
    { status: 409, code: 'JTI_REPLAY' },
    { status: 403, code: 'POLICY_NOT_FOUND' },
    { status: 403, code: 'POLICY_INACTIVE' },
    { status: 401, code: 'TIMESTAMP_EXPIRED' },
  ]) {
    const out = await dispatchAdministraS2sOperacao({
      operacao: sampleOp,
      consumerUserId: userId,
      env,
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: false, code: rc.code }), {
          status: rc.status,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(out.ok, false);
    assert.equal(out.outcome, 'erro_temporario');
    assert.equal(out.retryable, true);
  }

  // Terminal cases (409 conflito nunca vira sucesso)
  for (const tc of [
    { status: 401, code: 'INVALID_SIGNATURE', outcome: 'rejeitada' as const },
    { status: 403, code: 'FORBIDDEN_SCOPE', outcome: 'rejeitada' as const },
    { status: 404, code: 'NOT_FOUND', outcome: 'rejeitada' as const },
    { status: 409, code: 'ORIGIN_REFERENCE_CONFLICT', outcome: 'conflito' as const },
    { status: 409, code: 'ALREADY_EXISTS', outcome: 'conflito' as const },
    { status: 422, code: 'VALIDATION_ERROR', outcome: 'rejeitada' as const },
  ]) {
    const out = await dispatchAdministraS2sOperacao({
      operacao: sampleOp,
      consumerUserId: userId,
      env,
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: false, code: tc.code }), {
          status: tc.status,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(out.ok, false);
    assert.equal(out.retryable, false);
    assert.equal(out.outcome, tc.outcome);
  }

  // Chave ausente -> configError=true, erro_temporario 503
  const missingKey = await dispatchAdministraS2sOperacao({
    operacao: sampleOp,
    consumerUserId: userId,
    env: {
      ADMINISTRA_API_URL: 'https://administra.example.gov.br',
      NOTIFICA_S2S_KID: 'notifica-ed25519-2026-write-01',
      NOTIFICA_S2S_PRIVATE_KEY: '',
    },
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.configError, true);
  assert.equal(missingKey.httpStatus, 503);
  assert.equal(missingKey.outcome, 'erro_temporario');
});

test('POLICY_INACTIVE, POLICY_NOT_FOUND e configError não incrementam tentativas e agendam 1h; reenvio preserva request_body_text exato', async () => {
  const { privateKeyPem, publicKey } = generateEphemeralEd25519Pair();
  const userId = '11111111-1111-4111-8111-111111111111';
  const env: NodeJS.ProcessEnv = {
    ADMINISTRA_API_URL: 'https://administra.example.gov.br',
    NOTIFICA_S2S_KID: 'notifica-ed25519-2026-write-01',
    NOTIFICA_S2S_PRIVATE_KEY: privateKeyPem,
  };

  const nowStart = new Date('2026-12-05T14:00:00.000Z');
  const expectedNextRetry = new Date(
    nowStart.getTime() + OUTBOX_POLICY_CONFIG_RETRY_DELAY_MS
  ).toISOString();

  for (const code of ['POLICY_NOT_FOUND', 'POLICY_INACTIVE'] as const) {
    const store = createInMemoryAdministraOutboxStore();
    const first = await enqueueAndDispatchAdministraOperacao(
      {
        input: {
          operacao: 'cadastrar_empreendedor',
          referenciaExterna: `emp-${code}`,
          solicitanteUserId: userId,
          dados: { nome: 'Empresa Defer Ltda', cpf_cnpj: '11.222.333/0001-81' },
        },
        solicitanteNome: 'Analista Notifica',
        solicitanteRole: 'Analista',
      },
      {
        store,
        env,
        now: () => nowStart,
        fetchImpl: async () =>
          new Response(JSON.stringify({ ok: false, code }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
      }
    );
    assert.equal(first.ok, false);
    assert.equal(first.httpStatus, 403);
    assert.equal(first.record.tentativas, 0);
    assert.equal(first.record.solicitante_matricula, null);
    assert.equal(first.record.proxima_tentativa_em, expectedNextRetry);

    const before1h = await reprocessAdministraOutbox(
      { limit: 10 },
      { store, env, now: () => new Date(nowStart.getTime() + 59 * 60 * 1000) }
    );
    assert.equal(before1h.processed, 0);

    const at1h = await reprocessAdministraOutbox(
      { limit: 10 },
      {
        store,
        env,
        now: () => new Date(nowStart.getTime() + OUTBOX_POLICY_CONFIG_RETRY_DELAY_MS),
        fetchImpl: async () =>
          new Response(JSON.stringify({ ok: true, entidade_id: 'emp_ok_1h' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
      }
    );
    assert.equal(at1h.processed, 1);
    assert.equal(at1h.succeeded, 1);
    assert.equal(at1h.items[0].tentativas, 1);
  }

  // Reenvio byte-a-byte após jsonb reordenado no Postgres simulado
  const simulatePostgresJsonbSort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(simulatePostgresJsonbSort);
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(obj).sort((a, b) => a.length - b.length || a.localeCompare(b))) {
        out[k] = simulatePostgresJsonbSort(obj[k]);
      }
      return out;
    }
    return value;
  };

  const baseStore = createInMemoryAdministraOutboxStore();
  const simulatedDbStore: typeof baseStore = {
    ...baseStore,
    insert: (record) =>
      baseStore.insert({
        ...record,
        payload: simulatePostgresJsonbSort(record.payload) as Record<string, unknown>,
      }),
  };

  const sentBodies: string[] = [];
  const sentShas: string[] = [];
  const verifiedSigs: boolean[] = [];

  const captureFetch =
    (status: number, bodyObj: Record<string, unknown>): typeof fetch =>
    async (_url, init) => {
      const rawBody = String(init?.body ?? '');
      const hdrs = new Headers(init?.headers);
      const sha = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
      assert.equal(hdrs.get('x-s2s-body-sha256'), sha);
      const canonical =
        'S2S-V2\nPOST\n/api/v2/operacoes\n\n' +
        `${hdrs.get('content-type')}\n${sha}\n${hdrs.get('x-s2s-key-id')}\n` +
        `${hdrs.get('x-s2s-timestamp')}\n${hdrs.get('x-s2s-jti')}\n${hdrs.get('x-consumer-user-id')}|`;
      verifiedSigs.push(
        crypto.verify(
          null,
          Buffer.from(canonical, 'utf8'),
          publicKey,
          Buffer.from(hdrs.get('x-s2s-signature') || '', 'base64url')
        )
      );
      sentBodies.push(rawBody);
      sentShas.push(sha);
      return new Response(JSON.stringify(bodyObj), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    };

  const firstByte = await enqueueAndDispatchAdministraOperacao(
    {
      input: {
        operacao: 'cadastrar_empreendedor',
        referenciaExterna: 'emp-bytes-exatos-01',
        solicitanteUserId: userId,
        motivo: 'CADASTRO_INICIAL',
        dados: {
          nome: 'Empresa Bytes Exatos Ltda',
          cpf_cnpj: '11.222.333/0001-81',
          uf: 'mt',
          municipio: 'Cuiabá',
        },
      },
      solicitanteNome: 'Analista Bytes',
      solicitanteRole: 'Analista',
    },
    {
      store: simulatedDbStore,
      env,
      now: () => nowStart,
      fetchImpl: captureFetch(409, { ok: false, code: 'IDEMPOTENCY_IN_PROGRESS' }),
    }
  );
  assert.notEqual(JSON.stringify(firstByte.record.payload), firstByte.record.request_body_text);

  const retryByte = await reprocessAdministraOutbox(
    { limit: 10 },
    {
      store: simulatedDbStore,
      env,
      now: () => new Date(nowStart.getTime() + 5 * 60 * 1000),
      fetchImpl: captureFetch(201, { ok: true, entidade_id: 'emp_bytes_01' }),
    }
  );
  assert.equal(retryByte.succeeded, 1);
  assert.equal(sentBodies[0], sentBodies[1]);
  assert.equal(sentShas[0], sentShas[1]);
  assert.deepEqual(verifiedSigs, [true, true]);
});

test('Store Supabase trata 23505, claimForProcessing condicional, timeout de processando (>10min) e rejeita chaves inválidas/CLASSIFICA_*', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const op = buildValidatedAdministraOperacao({
    operacao: 'cadastrar_empreendedor',
    referenciaExterna: 'emp-race-23505',
    solicitanteUserId: userId,
    dados: { nome: 'Empreendedor Race 23505 Ltda', cpf_cnpj: '11.222.333/0001-81' },
  });

  // Ignora CLASSIFICA_* e exige NOTIFICA_SUPABASE_*
  assert.throws(
    () =>
      createSupabaseAdministraOutboxStore({
        env: {
          CLASSIFICA_SUPABASE_URL: 'https://classifica.example.supabase.co',
          CLASSIFICA_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_server_only_test',
        },
      }),
    (err: unknown) => err instanceof OutboxStorageError && err.code === 'OUTBOX_STORAGE_UNAVAILABLE'
  );

  // Rejeita chave pública
  assert.throws(
    () =>
      createSupabaseAdministraOutboxStore({
        env: {
          NOTIFICA_SUPABASE_URL: 'https://notifica.example.supabase.co',
          NOTIFICA_SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_chave_publica_invalida',
        },
      }),
    (err: unknown) => err instanceof OutboxStorageError && err.code === 'OUTBOX_INVALID_SERVICE_KEY'
  );

  // PGRST205 -> OUTBOX_MIGRATION_PENDING citando Notifica
  const storeMissing = createSupabaseAdministraOutboxStore({
    env: {
      NOTIFICA_SUPABASE_URL: 'https://notifica.example.supabase.co',
      NOTIFICA_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_server_only_test',
    },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          code: 'PGRST205',
          message: "Could not find the table 'public.administra_operacoes_outbox' in the schema cache",
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  await assert.rejects(
    () => storeMissing.findByIdempotencyKey('s2s_op_123'),
    (err: unknown) =>
      err instanceof OutboxStorageError &&
      err.code === 'OUTBOX_MIGRATION_PENDING' &&
      err.message.includes('Notifica')
  );

  // 23505 no insert -> retorna registro existente sem disparar ao Administra
  const existingRecord: AdministraOutboxRecord = {
    id: '99999999-9999-4999-8999-999999999991',
    operacao: op.operacao,
    entidade_tipo: op.entidadeTipo,
    entidade_id: op.entidadeId,
    idempotency_key: op.idempotencyKey,
    payload: op.requestBody,
    request_body_text: op.requestBodyText,
    solicitante_user_id: userId,
    solicitante_nome: 'Worker Vencedor',
    solicitante_role: 'Analista',
    solicitante_matricula: null,
    referencia_externa: op.referenciaExterna,
    origem_documento_tipo: null,
    origem_documento_id: null,
    tentativa_seq: 0,
    estado: 'concluida',
    processando_desde: null,
    tentativas: 1,
    max_tentativas: 5,
    proxima_tentativa_em: null,
    resposta_http_status: 201,
    resposta_codigo: 'EMPREENDEDOR_CRIADO',
    resposta_payload: { ok: true, entidade_id: 'emp_race_01' },
    ultimo_erro: null,
    entidade_id_retorno: 'emp_race_01',
    solicitacao_id_retorno: null,
    created_at: '2026-12-04T10:00:00.000Z',
    updated_at: '2026-12-04T10:00:01.000Z',
    processado_em: '2026-12-04T10:00:01.000Z',
  };

  let getCount = 0;
  let dispatchCalls = 0;
  const raceStore = createSupabaseAdministraOutboxStore({
    env: {
      NOTIFICA_SUPABASE_URL: 'https://notifica.example.supabase.co',
      NOTIFICA_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_server_only_test',
    },
    fetchImpl: async (_input, init) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'GET') {
        getCount += 1;
        return new Response(JSON.stringify(getCount === 1 ? null : existingRecord), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ code: '23505', message: 'duplicate key value' }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const flowRes = await enqueueAndDispatchAdministraOperacao(
    {
      input: {
        operacao: 'cadastrar_empreendedor',
        referenciaExterna: 'emp-race-23505',
        solicitanteUserId: userId,
        dados: { nome: 'Empreendedor Race 23505 Ltda', cpf_cnpj: '11.222.333/0001-81' },
      },
      solicitanteNome: 'Worker Perdedor',
      solicitanteRole: 'Analista',
    },
    {
      store: raceStore,
      dispatchOperacao: async () => {
        dispatchCalls += 1;
        throw new Error('Não deve disparar após 23505');
      },
    }
  );
  assert.equal(dispatchCalls, 0);
  assert.equal(flowRes.ok, true);
  assert.equal(flowRes.deduplicated, true);
  assert.equal(flowRes.record.id, existingRecord.id);

  // Stale processing >10 min
  const now = new Date('2026-12-06T12:00:00.000Z');
  const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const elevenMinAgo = new Date(now.getTime() - OUTBOX_PROCESSING_TIMEOUT_MS - 60_000).toISOString();
  assert.equal(isStaleProcessingRecord({ estado: 'processando', processando_desde: fiveMinAgo }, now), false);
  assert.equal(isStaleProcessingRecord({ estado: 'processando', processando_desde: elevenMinAgo }, now), true);
});

test('RBAC em outbox_listar e outbox_reprocessar, e fronteira de segredos no frontend do Notifica', async () => {
  const adminId = 'aaaaaaaa-1111-4111-8111-111111111111';
  const analistaAId = 'bbbbbbbb-2222-4222-8222-222222222222';
  const analistaBId = 'cccccccc-3333-4333-8333-333333333333';
  const viewerId = 'dddddddd-4444-4444-8444-444444444444';

  const makeItem = (id: string, ownerId: string, ref: string, createdAt: string): AdministraOutboxRecord => {
    const op = buildValidatedAdministraOperacao({
      operacao: 'cadastrar_empreendedor',
      referenciaExterna: ref,
      solicitanteUserId: ownerId,
      dados: { nome: `Empresa ${ref}`, cpf_cnpj: '11.222.333/0001-81' },
    });
    return {
      id,
      operacao: op.operacao,
      entidade_tipo: op.entidadeTipo,
      entidade_id: op.entidadeId,
      idempotency_key: op.idempotencyKey,
      payload: op.requestBody,
      request_body_text: op.requestBodyText,
      solicitante_user_id: ownerId,
      solicitante_nome: 'Analista',
      solicitante_role: 'Analista',
      solicitante_matricula: null,
      referencia_externa: op.referenciaExterna,
      origem_documento_tipo: null,
      origem_documento_id: null,
      tentativa_seq: 0,
      estado: 'erro_temporario',
      processando_desde: null,
      tentativas: 1,
      max_tentativas: 5,
      proxima_tentativa_em: '2026-12-07T09:00:00.000Z',
      resposta_http_status: 503,
      resposta_codigo: 'ADMINISTRA_INDISPONIVEL',
      resposta_payload: null,
      ultimo_erro: '503',
      entidade_id_retorno: null,
      solicitacao_id_retorno: null,
      created_at: createdAt,
      updated_at: createdAt,
      processado_em: null,
    };
  };

  const itemA = makeItem('10000000-0000-4000-8000-000000000001', analistaAId, 'list-a1', '2026-12-07T10:01:00.000Z');
  const itemB = makeItem('10000000-0000-4000-8000-000000000002', analistaBId, 'list-b1', '2026-12-07T10:02:00.000Z');
  const baseStore = createInMemoryAdministraOutboxStore([itemA, itemB]);
  const observedListFilters: Array<string | undefined> = [];
  const spyStore = {
    ...baseStore,
    async listRecent(opts: Parameters<typeof baseStore.listRecent>[0]) {
      observedListFilters.push(opts.solicitanteUserId);
      return baseStore.listRecent(opts);
    },
  };

  await withNotificaEscritaApp(
    {
      resolveAuth: (token) => {
        if (token === 'viewer-token') {
          return { id: viewerId, email: 'v@sema.mt.gov.br', nome: 'Viewer', perfil: 'Visualizador' };
        }
        if (token === 'analista-a-token') {
          return { id: analistaAId, email: 'a@sema.mt.gov.br', nome: 'Analista A', perfil: 'Analista' };
        }
        if (token === 'analista-b-token') {
          return { id: analistaBId, email: 'b@sema.mt.gov.br', nome: 'Analista B', perfil: 'Analista' };
        }
        if (token === 'admin-token') {
          return { id: adminId, email: 'adm@sema.mt.gov.br', nome: 'Admin', perfil: 'Administrador' };
        }
        return null;
      },
      getOutboxStore: () => spyStore,
      now: () => new Date('2026-12-07T10:05:00.000Z'),
      dispatchS2sOperacao: async ({ operacao }) => ({
        ok: true,
        outcome: 'concluida',
        httpStatus: 201,
        retryable: false,
        code: 'EMPREENDEDOR_CRIADO',
        message: 'Concluída',
        idempotencyKey: operacao.idempotencyKey,
        entidadeIdRetorno: 'emp_reproc_01',
        solicitacaoIdRetorno: null,
        responsePayload: { ok: true },
      }),
    },
    async (baseUrl) => {
      // Unauth -> 401
      const unauth = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'outbox_listar' }),
      });
      assert.equal(unauth.status, 401);

      // Viewer -> 403 FORBIDDEN_ROLE
      const viewerList = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer viewer-token' },
        body: JSON.stringify({ action: 'outbox_listar' }),
      });
      assert.equal(viewerList.status, 403);
      assert.equal(((await viewerList.json()) as any).code, 'FORBIDDEN_ROLE');

      // Analista A só enxerga o seu item
      const analistaList = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer analista-a-token' },
        body: JSON.stringify({ action: 'outbox_listar', limit: 1 }),
      });
      assert.equal(analistaList.status, 200);
      const analistaListJson = (await analistaList.json()) as any;
      assert.equal(analistaListJson.items.length, 1);
      assert.equal(analistaListJson.items[0].id, itemA.id);

      // Analista B não pode reprocessar item de A nem rodar lote
      const nonOwner = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer analista-b-token' },
        body: JSON.stringify({ action: 'outbox_reprocessar', id: itemA.id }),
      });
      assert.equal(nonOwner.status, 403);

      const batchNonAdmin = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer analista-a-token' },
        body: JSON.stringify({ action: 'outbox_reprocessar', limit: 10 }),
      });
      assert.equal(batchNonAdmin.status, 403);

      // Analista A reprocessa próprio item -> 200
      const ownerReproc = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer analista-a-token' },
        body: JSON.stringify({ action: 'outbox_reprocessar', outboxId: itemA.id }),
      });
      assert.equal(ownerReproc.status, 200);
      assert.equal(((await ownerReproc.json()) as any).succeeded, 1);

      // Admin lista todos e reprocessa lote restante
      const adminList = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
        body: JSON.stringify({ action: 'outbox_listar', limit: 10 }),
      });
      assert.equal(adminList.status, 200);
      assert.equal(((await adminList.json()) as any).items.length, 2);

      const adminBatch = await fetch(`${baseUrl}/api/administra-escrita`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
        body: JSON.stringify({ action: 'outbox_reprocessar', limit: 10 }),
      });
      assert.equal(adminBatch.status, 200);
      const adminBatchJson = (await adminBatch.json()) as any;
      assert.equal(adminBatchJson.processed, 1);
      assert.equal(adminBatchJson.items[0].id, itemB.id);
    }
  );

  assert.deepEqual(observedListFilters, [analistaAId, undefined]);

  // Isolamento de segredos e módulos server-side
  const rootDir = process.cwd();
  const walkTs = (dir: string): string[] => {
    const full = path.resolve(rootDir, dir);
    if (!fs.existsSync(full)) return [];
    const st = fs.statSync(full);
    if (st.isFile()) return [full];
    return fs
      .readdirSync(full)
      .flatMap((entry) => walkTs(path.join(dir, entry)));
  };

  const forbiddenFrontendPatterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'NOTIFICA_S2S_PRIVATE_KEY', regex: /\bNOTIFICA_S2S_PRIVATE_KEY\b/ },
    { label: 'NOTIFICA_S2S_KID', regex: /\bNOTIFICA_S2S_KID\b/ },
    { label: 'VITE_NOTIFICA_S2S_', regex: /\bVITE_NOTIFICA_S2S_/ },
    { label: 'NOTIFICA_SUPABASE_SERVICE_ROLE_KEY', regex: /\bNOTIFICA_SUPABASE_SERVICE_ROLE_KEY\b/ },
    { label: 'VITE_SUPABASE_SERVICE_ROLE_KEY', regex: /VITE_.*SERVICE_ROLE/ },
    { label: 'administraS2sOperacoes', regex: /administraS2sOperacoes/ },
    { label: 'administraOutbox', regex: /administraOutbox/ },
    { label: 'administraEscritaRouter', regex: /administraEscritaRouter/ },
    { label: 'createPrivateKey', regex: /\bcreatePrivateKey\b/ },
  ];

  for (const target of ['src', 'index.html']) {
    for (const file of walkTs(target)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const { label, regex } of forbiddenFrontendPatterns) {
        assert.equal(
          regex.test(content),
          false,
          `${file} não deve referenciar ${label}`
        );
      }
    }
  }

  for (const serverFile of ['server/administraS2sOperacoes.ts', 'server/administraOutbox.ts']) {
    const src = fs.readFileSync(path.resolve(rootDir, serverFile), 'utf8');
    assert.equal(/console\.(log|info|warn|error|debug)/.test(src), false);
    assert.equal(/\bCLASSIFICA_/.test(src), false);
  }

  const envExample = fs.readFileSync(path.resolve(rootDir, '.env.example'), 'utf8');
  assert.match(envExample, /^NOTIFICA_S2S_KID=$/m);
  assert.match(envExample, /^NOTIFICA_S2S_PRIVATE_KEY=$/m);
  assert.match(envExample, /^NOTIFICA_SUPABASE_URL=$/m);
  assert.match(envExample, /^NOTIFICA_SUPABASE_SERVICE_ROLE_KEY=$/m);

  const apiFiles = fs.readdirSync(path.resolve(rootDir, 'api')).filter((f) => f.endsWith('.ts'));
  assert.deepEqual(apiFiles, ['index.ts']);
});
