import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

const { publicKey: TEST_READ_PUB, privateKey: TEST_READ_PRIV } =
  crypto.generateKeyPairSync('ed25519');
const { privateKey: TEST_WRITE_PRIV } = crypto.generateKeyPairSync('ed25519');
const TEST_READ_KID = 'cadastros-test-read-key';
const TEST_WRITE_KID = 'notifica-ed25519-2026-write-01';
const EMPTY_BODY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function createMockServiceRoleJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
    'base64url'
  );
  const payload = Buffer.from(
    JSON.stringify({ role: 'service_role', iss: 'supabase' })
  ).toString('base64url');
  return `${header}.${payload}.test-signature`;
}

process.env.NODE_ENV = 'test';
process.env.NOTIFICA_SUPABASE_URL = 'https://notifica-test.supabase.co';
process.env.NOTIFICA_SUPABASE_ANON_KEY = 'test-anon-key-notifica-123456';
process.env.NOTIFICA_SUPABASE_SERVICE_ROLE_KEY = createMockServiceRoleJwt();
process.env.CLASSIFICA_SUPABASE_URL = 'https://classifica-test.supabase.co';
process.env.CLASSIFICA_SUPABASE_SERVICE_ROLE_KEY = createMockServiceRoleJwt();
process.env.FISCALIZA_SUPABASE_URL = 'https://fiscaliza-test.supabase.co';
process.env.FISCALIZA_SUPABASE_SERVICE_ROLE_KEY = createMockServiceRoleJwt();
process.env.ADMINISTRA_API_URL = 'https://administra-api.internal.test';
process.env.ADMINISTRA_S2S_KEY_ID = TEST_READ_KID;
process.env.ADMINISTRA_S2S_PRIVATE_KEY_PEM = TEST_READ_PRIV.export({
  type: 'pkcs8',
  format: 'pem',
}).toString();
process.env.NOTIFICA_S2S_KID = TEST_WRITE_KID;
process.env.NOTIFICA_S2S_PRIVATE_KEY = TEST_WRITE_PRIV.export({
  type: 'pkcs8',
  format: 'pem',
}).toString();

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const ANALYST_A_ID = '22222222-2222-4222-8222-222222222222';
const ANALYST_B_ID = '33333333-3333-4333-8333-333333333333';
const VIEWER_ID = '44444444-4444-4444-8444-444444444444';

const PERFIS = [
  {
    id: ADMIN_ID,
    email: 'admin@sema.mt.gov.br',
    nome: 'Admin Principal',
    perfil: 'Administrador',
    status: 'ativo',
  },
  {
    id: ANALYST_A_ID,
    email: 'analista.a@sema.mt.gov.br',
    nome: 'Analista A',
    perfil: 'Analista',
    status: 'ativo',
  },
  {
    id: ANALYST_B_ID,
    email: 'analista.b@sema.mt.gov.br',
    nome: 'Analista B',
    perfil: 'Analista',
    status: 'ativo',
  },
  {
    id: VIEWER_ID,
    email: 'visualizador@sema.mt.gov.br',
    nome: 'Visualizador Costa',
    perfil: 'Visualizador',
    status: 'ativo',
  },
];

const OUTBOX_ROWS = [
  {
    id: 'outbox-1',
    idempotency_key: 'notifica:cadastrar_empreendedor:hash-1',
    operacao: 'cadastrar_empreendedor',
    entidade_tipo: 'empreendedor',
    payload: {
      operacao: 'cadastrar_empreendedor',
      dados: { nome: 'Fazenda Alto Alegre Ltda', cpf_cnpj: '12345678000190' },
    },
    estado: 'concluida',
    tentativas: 1,
    proxima_tentativa_em: null,
    ultimo_erro: null,
    resposta_codigo: 'EMPREENDEDOR_CRIADO',
    entidade_id_retorno: 'emp-adm-10',
    solicitacao_id_retorno: null,
    solicitante_user_id: ANALYST_A_ID,
    solicitante_nome: 'Analista A',
    solicitante_role: 'Analista',
    solicitante_matricula: null,
    referencia_externa: 'ref-ext-1',
    created_at: '2026-07-01T12:00:00.000Z',
    updated_at: '2026-07-01T12:00:01.000Z',
    processado_em: '2026-07-01T12:00:01.000Z',
  },
  {
    id: 'outbox-2',
    idempotency_key: 'notifica:cadastrar_empreendedor:hash-2',
    operacao: 'cadastrar_empreendedor',
    entidade_tipo: 'empreendedor',
    payload: {
      operacao: 'cadastrar_empreendedor',
      dados: { nome: 'Outro Empreendedor S.A.', cpf_cnpj: '98765432000110' },
    },
    estado: 'aguardando_aprovacao',
    tentativas: 1,
    proxima_tentativa_em: null,
    ultimo_erro: null,
    resposta_codigo: 'SOLICITACAO_PENDENTE',
    entidade_id_retorno: null,
    solicitacao_id_retorno: 'sol-adm-99',
    solicitante_user_id: ANALYST_B_ID,
    solicitante_nome: 'Analista B',
    solicitante_role: 'Analista',
    solicitante_matricula: null,
    referencia_externa: 'ref-ext-2',
    created_at: '2026-07-02T12:00:00.000Z',
    updated_at: '2026-07-02T12:00:01.000Z',
    processado_em: '2026-07-02T12:00:01.000Z',
  },
];

let administraOperacoesCalls = 0;
let externalWriteOrDeleteCalls = 0;
const originalFetch = globalThis.fetch;

function installMockFetch(baseServerUrl: string) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (rawUrl.startsWith(baseServerUrl)) {
      return originalFetch(input, init);
    }

    const url = new URL(rawUrl);
    const method = String(init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);

    if (url.origin === 'https://notifica-test.supabase.co') {
      if (url.pathname === '/auth/v1/user') {
        const token = (headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        const tokenMap: Record<string, { id: string; email: string }> = {
          'token-admin': { id: ADMIN_ID, email: 'admin@sema.mt.gov.br' },
          'token-analyst-a': { id: ANALYST_A_ID, email: 'analista.a@sema.mt.gov.br' },
          'token-analyst-b': { id: ANALYST_B_ID, email: 'analista.b@sema.mt.gov.br' },
          'token-viewer': { id: VIEWER_ID, email: 'visualizador@sema.mt.gov.br' },
        };
        const user = tokenMap[token];
        if (!user) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
        }
        return new Response(
          JSON.stringify({ id: user.id, email: user.email, app_metadata: {}, user_metadata: {} }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.pathname === '/rest/v1/perfis_usuarios' && method === 'GET') {
        const idFilter = url.searchParams.get('id');
        if (idFilter?.startsWith('eq.')) {
          const targetId = idFilter.slice(3);
          return new Response(JSON.stringify(PERFIS.filter((p) => p.id === targetId)), {
            status: 200,
          });
        }
        return new Response(JSON.stringify(PERFIS), { status: 200 });
      }

      if (url.pathname === '/rest/v1/pareceres' && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'par-1',
              user_id: ANALYST_A_ID,
              analista: 'Analista A',
              processo: '1001/2026',
              barragemId: 'bar-adm-1',
              barragem: 'Barragem Rio Verde',
              empreendedorId: 'emp-linked-1',
              empreendedor: 'Agropecuária Rio Verde Ltda',
              cpfCnpj: '11.222.333/0001-81',
              empreendimento: 'Fazenda Rio Verde',
              car_mt: 'MT-5103403-1111',
              municipio: 'Lucas do Rio Verde',
              responsavel_tecnico_id: 'rt-linked-1',
              responsavel_tecnico_nome: 'Eng. Carlos Mendes',
            },
          ]),
          { status: 200 }
        );
      }

      if (
        (url.pathname === '/rest/v1/oficios' || url.pathname === '/rest/v1/notificacoes') &&
        method === 'GET'
      ) {
        return new Response(JSON.stringify([]), { status: 200 });
      }

      if (url.pathname === '/rest/v1/administra_operacoes_outbox' && method === 'GET') {
        const solFilter = url.searchParams.get('solicitante_user_id');
        const rows = solFilter?.startsWith('eq.')
          ? OUTBOX_ROWS.filter((r) => r.solicitante_user_id === solFilter.slice(3))
          : OUTBOX_ROWS;
        return new Response(JSON.stringify(rows), { status: 200 });
      }

      if (method !== 'GET') {
        externalWriteOrDeleteCalls += 1;
        return new Response(JSON.stringify({ error: 'Write unexpected' }), { status: 500 });
      }
    }

    if (url.origin === 'https://classifica-test.supabase.co') {
      if (method !== 'GET') {
        externalWriteOrDeleteCalls += 1;
        return new Response(JSON.stringify({ error: 'Write unexpected' }), { status: 500 });
      }
      if (url.pathname === '/rest/v1/empreendedores') {
        return new Response(
          JSON.stringify([
            {
              id: 'emp-linked-1',
              nome: 'Agropecuária Rio Verde Ltda',
              cpf_cnpj: '11222333000181',
              municipio: 'Lucas do Rio Verde',
              uf: 'MT',
              email: 'contato@rioverde.com.br',
            },
            {
              id: 'emp-unlinked-9',
              nome: 'Empreendedor Isolado Sem Vínculo',
              cpf_cnpj: '52998224725',
              municipio: 'Cuiabá',
              uf: 'MT',
            },
          ]),
          { status: 200 }
        );
      }
      if (url.pathname === '/rest/v1/rts') {
        return new Response(
          JSON.stringify([
            {
              id: 'rt-linked-1',
              nome: 'Eng. Carlos Mendes',
              registro_profissional: 'CREA-MT 12345',
              formacao_profissional: 'Engenheiro Civil',
              cpf: '123.456.789-01',
              art: 'ART-2026-001',
              barragem_id: 'bar-adm-1',
              barragem_nome: 'Barragem Rio Verde',
            },
            {
              id: 'rt-unlinked-2',
              nome: 'Eng. Sem Vínculo Ativo',
              registro_profissional: 'CREA-MT 99999',
              formacao_profissional: 'Engenheira Agrônoma',
              cpf: '999.888.777-66',
            },
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (url.origin === 'https://fiscaliza-test.supabase.co') {
      if (method !== 'GET') {
        externalWriteOrDeleteCalls += 1;
        return new Response(JSON.stringify({ error: 'Write unexpected' }), { status: 500 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (url.origin === 'https://administra-api.internal.test') {
      if (method === 'POST' && url.pathname === '/api/v2/operacoes') {
        administraOperacoesCalls += 1;
        return new Response(JSON.stringify({ ok: false, error: 'Should not be called' }), {
          status: 500,
        });
      }
      if (method !== 'GET') {
        externalWriteOrDeleteCalls += 1;
        return new Response(JSON.stringify({ error: 'Write unexpected' }), { status: 500 });
      }
      if (url.pathname === '/api/v2/barragens') {
        // Verify S2S read signature
        const contentTypeNormalized = (headers.get('content-type') || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const canonicalMsg =
          `S2S-V2\nGET\n/api/v2/barragens\nlimit=500\n${contentTypeNormalized}\n${EMPTY_BODY_SHA256}\n${TEST_READ_KID}\n` +
          `${headers.get('x-s2s-timestamp') || ''}\n${headers.get('x-s2s-jti') || ''}\n|`;
        const sig = headers.get('x-s2s-signature') || '';
        const ok =
          headers.get('x-s2s-key-id') === TEST_READ_KID &&
          crypto.verify(
            null,
            Buffer.from(canonicalMsg, 'utf8'),
            TEST_READ_PUB,
            Buffer.from(sig, 'base64url')
          );
        if (!ok) {
          return new Response(JSON.stringify({ ok: false }), { status: 401 });
        }
        return new Response(
          JSON.stringify({
            success: true,
            apiVersion: 'v2',
            items: [
              {
                id: 'bar-adm-1',
                nome: 'Barragem Rio Verde',
                car: 'MT-5103403-1111',
                uf: 'MT',
                municipio: 'Lucas do Rio Verde',
                empreendedorId: 'emp-linked-1',
                empreendimento: 'Fazenda Rio Verde',
                processo: '1001/2026',
                snisb: 'SNISB-MT-001',
                situacao: 'Ativa',
              },
              {
                id: 'bar-adm-unlinked',
                nome: 'Barragem Isolada Sem Vínculo',
                uf: 'MT',
                municipio: 'Sinop',
                situacao: 'Em análise',
              },
            ],
            pagination: { limit: 500, hasMore: false, nextCursor: null },
            maskingPolicy: 'none',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(JSON.stringify({ error: `Unmocked ${method} ${rawUrl}` }), {
      status: 500,
    });
  }) as typeof fetch;
}

const serverModulePromise = import('../server.ts');

async function startTestServer() {
  const { default: app } = await serverModulePromise;
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  installMockFetch(baseUrl);
  return { server, baseUrl };
}

test('GET /api/ecosystem/cadastros requires authentication (401)', async () => {
  administraOperacoesCalls = 0;
  externalWriteOrDeleteCalls = 0;
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await originalFetch(`${baseUrl}/api/ecosystem/cadastros`);
    assert.equal(res.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('GET /api/ecosystem/cadastros enforces masking for Visualizador, scope filtering, and server-side vinculos', async () => {
  administraOperacoesCalls = 0;
  externalWriteOrDeleteCalls = 0;
  const { server, baseUrl } = await startTestServer();
  try {
    // Visualizador -> CPF/CNPJ masked on server, cannot request changes
    const viewerRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros?escopo=todos`,
      { headers: { Authorization: 'Bearer token-viewer' } }
    );
    assert.equal(viewerRes.status, 200);
    const viewerJson = (await viewerRes.json()) as any;
    assert.equal(viewerJson.ok, true);
    assert.equal(viewerJson.usuario.documentoMascarado, true);
    assert.equal(viewerJson.usuario.podeSolicitarAlteracaoOuExclusao, false);

    const empViewer = viewerJson.empreendedores.find((e: any) => e.id === 'emp-linked-1');
    assert.ok(empViewer);
    assert.equal(empViewer.cpfCnpj, '**.***.***/****-81');
    assert.equal(empViewer.cpfCnpjNormalizado, '');

    const rtViewer = viewerJson.responsaveisTecnicos.find((r: any) => r.id === 'rt-linked-1');
    assert.ok(rtViewer);
    assert.equal(rtViewer.cpf, '***.***.***-01');

    // Analista A with escopo=meus -> only records tied to Analista A's documents
    const meusARes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros?escopo=meus`,
      { headers: { Authorization: 'Bearer token-analyst-a' } }
    );
    assert.equal(meusARes.status, 200);
    const meusAJson = (await meusARes.json()) as any;
    assert.equal(meusAJson.usuario.documentoMascarado, false);
    assert.equal(meusAJson.usuario.podeSolicitarAlteracaoOuExclusao, true);
    assert.equal(
      meusAJson.empreendedores.some((e: any) => e.id === 'emp-linked-1'),
      true
    );
    assert.equal(
      meusAJson.empreendedores.some((e: any) => e.id === 'emp-unlinked-9'),
      false
    );
    assert.equal(
      meusAJson.empreendimentos.some((d: any) => d.fonteOficial === 'DERIVADO_ADMINISTRA'),
      true
    );

    // Analista B with escopo=meus -> has no authored documents
    const meusBRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros?escopo=meus`,
      { headers: { Authorization: 'Bearer token-analyst-b' } }
    );
    const meusBJson = (await meusBRes.json()) as any;
    assert.equal(meusBJson.empreendedores.length, 0);
    assert.equal(meusBJson.barragens.length, 0);

    // Server-computed links on escopo=todos
    const todosRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros?escopo=todos`,
      { headers: { Authorization: 'Bearer token-analyst-a' } }
    );
    const todosJson = (await todosRes.json()) as any;
    const empLinked = todosJson.empreendedores.find((e: any) => e.id === 'emp-linked-1');
    const empUnlinked = todosJson.empreendedores.find((e: any) => e.id === 'emp-unlinked-9');
    assert.equal(empLinked.vinculos.vinculado, true);
    assert.equal(empLinked.exclusaoPermitidaPorVinculo, false);
    assert.equal(empUnlinked.vinculos.vinculado, false);
    assert.equal(empUnlinked.exclusaoPermitidaPorVinculo, true);
    assert.equal(empLinked.cpfCnpjNormalizado, '11222333000181');
    assert.equal(empLinked.cpfCnpj.replace(/\D/g, ''), '11222333000181');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /solicitacao-alteracao validates role, payload, diff, and returns honest 409 without calling Administra /operacoes', async () => {
  administraOperacoesCalls = 0;
  externalWriteOrDeleteCalls = 0;
  const { server, baseUrl } = await startTestServer();
  try {
    // Visualizador -> 403
    const viewerRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-alteracao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-viewer',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-linked-1',
          justificativa: 'Corrigir e-mail comercial',
          alteracoesPropostas: { email: 'novo@rioverde.com.br' },
        }),
      }
    );
    assert.equal(viewerRes.status, 403);

    // Disallowed field -> 400
    const badFieldRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-alteracao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-analyst-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-linked-1',
          justificativa: 'Corrigir registro',
          alteracoesPropostas: { id: 'forged-id' },
        }),
      }
    );
    assert.equal(badFieldRes.status, 400);
    assert.equal(((await badFieldRes.json()) as any).code, 'FORBIDDEN_OR_UNKNOWN_FIELDS');

    // No effective diff -> 400
    const noDiffRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-alteracao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-analyst-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-linked-1',
          justificativa: 'Sem mudança real',
          alteracoesPropostas: { email: 'contato@rioverde.com.br' },
        }),
      }
    );
    assert.equal(noDiffRes.status, 400);
    assert.equal(((await noDiffRes.json()) as any).code, 'NO_EFFECTIVE_DIFF');

    // Unknown record -> 404
    const notFoundRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-alteracao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-analyst-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-inexistente',
          justificativa: 'Atualização válida',
          alteracoesPropostas: { email: 'novo@rioverde.com.br' },
        }),
      }
    );
    assert.equal(notFoundRes.status, 404);

    // Valid diff + justification + forged client author -> 409 honest contract blocker, server identity enforced
    const validRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-alteracao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-analyst-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-linked-1',
          justificativa: 'Atualização conforme contrato social anexo',
          alteracoesPropostas: { email: 'atualizado@rioverde.com.br' },
          solicitante: 'Administrador Falsificado',
          status: 'aprovada',
        }),
      }
    );
    assert.equal(validRes.status, 409);
    const validJson = (await validRes.json()) as any;
    assert.equal(validJson.ok, false);
    assert.equal(validJson.blocked, true);
    assert.equal(validJson.simulated, false);
    assert.equal(validJson.code, 'ADMINISTRA_ALTERACAO_UNAVAILABLE');
    assert.equal(validJson.solicitanteVerificado.userId, ANALYST_A_ID);
    assert.equal(validJson.solicitanteVerificado.nome, 'Analista A');
    assert.equal(
      validJson.alteracoesPropostas.email.anterior,
      'contato@rioverde.com.br'
    );
    assert.equal(
      validJson.alteracoesPropostas.email.proposto,
      'atualizado@rioverde.com.br'
    );
    assert.equal(administraOperacoesCalls, 0);
    assert.equal(externalWriteOrDeleteCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /solicitacao-exclusao enforces server link check (409 REGISTRO_VINCULADO_EXCLUSAO_BLOQUEADA) and blocks unlinked contract', async () => {
  administraOperacoesCalls = 0;
  externalWriteOrDeleteCalls = 0;
  const { server, baseUrl } = await startTestServer();
  try {
    // Linked record blocked even if client sends vinculado: false
    const linkedRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-exclusao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-analyst-a',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-linked-1',
          justificativa: 'Tentativa de exclusão de registro vinculado',
          vinculado: false,
        }),
      }
    );
    assert.equal(linkedRes.status, 409);
    const linkedJson = (await linkedRes.json()) as any;
    assert.equal(linkedJson.vinculado, true);
    assert.equal(linkedJson.code, 'REGISTRO_VINCULADO_EXCLUSAO_BLOQUEADA');
    assert.ok(Array.isArray(linkedJson.vinculos) && linkedJson.vinculos.length > 0);

    // Unlinked record returns honest ADMINISTRA_EXCLUSAO_UNAVAILABLE without calling /operacoes
    const unlinkedRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacao-exclusao`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-admin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipoCadastro: 'empreendedor',
          registroId: 'emp-unlinked-9',
          justificativa: 'Cadastro duplicado sem vínculos ativos',
        }),
      }
    );
    assert.equal(unlinkedRes.status, 409);
    const unlinkedJson = (await unlinkedRes.json()) as any;
    assert.equal(unlinkedJson.vinculado, false);
    assert.equal(unlinkedJson.simulated, false);
    assert.equal(unlinkedJson.code, 'ADMINISTRA_EXCLUSAO_UNAVAILABLE');
    assert.equal(unlinkedJson.solicitanteVerificado.userId, ADMIN_ID);
    assert.equal(administraOperacoesCalls, 0);
    assert.equal(externalWriteOrDeleteCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('GET /api/ecosystem/cadastros/solicitacoes reports contract status and scopes outboxEmpreendedor by role', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Visualizador -> empty outbox, supported: false
    const viewerRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacoes`,
      { headers: { Authorization: 'Bearer token-viewer' } }
    );
    assert.equal(viewerRes.status, 200);
    const viewerJson = (await viewerRes.json()) as any;
    assert.equal(viewerJson.supported, false);
    assert.equal(viewerJson.code, 'ADMINISTRA_SOLICITACOES_CONTRACT_UNAVAILABLE');
    assert.deepEqual(viewerJson.statusesOficiais, [
      'enviada',
      'em_analise',
      'aprovada',
      'recusada',
    ]);
    assert.deepEqual(viewerJson.items, []);
    assert.equal(viewerJson.outboxEmpreendedorDisponivel, false);
    assert.deepEqual(viewerJson.outboxEmpreendedor, []);

    // Analista A -> sees only own outbox row (outbox-1)
    const analystRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacoes`,
      { headers: { Authorization: 'Bearer token-analyst-a' } }
    );
    const analystJson = (await analystRes.json()) as any;
    assert.equal(analystJson.outboxEmpreendedorDisponivel, true);
    assert.equal(analystJson.outboxEmpreendedor.length, 1);
    assert.equal(analystJson.outboxEmpreendedor[0].id, 'outbox-1');

    // Administrador -> sees all outbox rows
    const adminRes = await originalFetch(
      `${baseUrl}/api/ecosystem/cadastros/solicitacoes`,
      { headers: { Authorization: 'Bearer token-admin' } }
    );
    const adminJson = (await adminRes.json()) as any;
    assert.equal(adminJson.outboxEmpreendedorDisponivel, true);
    assert.equal(adminJson.outboxEmpreendedor.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
