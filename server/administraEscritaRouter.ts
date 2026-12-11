import express from 'express';
import {
  createSupabaseAdministraOutboxStore,
  enqueueAndDispatchAdministraOperacao,
  OutboxStorageError,
  reprocessAdministraOutbox,
  type AdministraOutboxEstado,
  type AdministraOutboxStore,
} from './administraOutbox.js';
import {
  dispatchAdministraS2sOperacao,
  OperacaoValidationError,
} from './administraS2sOperacoes.js';

export type AdministraEscritaUserRole = 'Administrador' | 'Analista' | 'Visualizador';

export interface AdministraEscritaAuthUser {
  id: string;
  perfilId?: string;
  email: string;
  nome: string;
  perfil: AdministraEscritaUserRole;
  matricula?: string | null;
}

export interface AdministraEscritaDeps {
  getSessionIdentity: (req: express.Request) => AdministraEscritaAuthUser | null;
  getAuthorDisplayName: (authUser: AdministraEscritaAuthUser) => string;
  getOutboxStore?: () => AdministraOutboxStore;
  dispatchS2sOperacao?: typeof dispatchAdministraS2sOperacao;
  s2sEnv?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const VALID_OUTBOX_ESTADOS = new Set<AdministraOutboxEstado>([
  'pendente',
  'processando',
  'concluida',
  'aguardando_aprovacao',
  'conflito',
  'erro_temporario',
  'rejeitada',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEGACY_REMOVED_EMPREENDEDOR_FIELDS = [
  'razao_social',
  'endereco',
  'num_car',
] as const;

function normalizeDigits(val: unknown): string {
  return String(val || '').replace(/\D/g, '');
}

function formatCpfCnpj(digits: string): string {
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (digits.length === 14) {
    return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return digits;
}

function optionalString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed || undefined;
}

function extractCanonicalEmpreendedorInput(body: Record<string, unknown>): {
  operacao: string;
  entidadeTipo?: string | null;
  entidadeId?: string | null;
  registroId?: string | null;
  referenciaExterna?: string | null;
  origemRegistroId?: string | null;
  origemDocumentoTipo?: string | null;
  origemDocumentoId?: string | null;
  motivo?: string | null;
  tentativaSeq?: number | null;
  dados: Record<string, unknown> | null;
} {
  if (
    body.dados &&
    typeof body.dados === 'object' &&
    !Array.isArray(body.dados)
  ) {
    return {
      operacao:
        body.operacao !== undefined
          ? String(body.operacao)
          : 'cadastrar_empreendedor',
      entidadeTipo: body.entidadeTipo as string | null | undefined,
      entidadeId: body.entidadeId as string | null | undefined,
      registroId: body.registroId as string | null | undefined,
      referenciaExterna: body.referenciaExterna as string | null | undefined,
      origemRegistroId: body.origemRegistroId as string | null | undefined,
      origemDocumentoTipo: body.origemDocumentoTipo as string | null | undefined,
      origemDocumentoId: body.origemDocumentoId as string | null | undefined,
      motivo: body.motivo as string | null | undefined,
      tentativaSeq: body.tentativaSeq as number | null | undefined,
      dados: body.dados as Record<string, unknown>,
    };
  }

  for (const forbiddenLegacy of LEGACY_REMOVED_EMPREENDEDOR_FIELDS) {
    if (forbiddenLegacy in body && body[forbiddenLegacy] !== undefined) {
      throw new OperacaoValidationError(
        'INVALID_FIELD',
        `Campo legado não permitido no contrato Administra: ${forbiddenLegacy}.`,
        400
      );
    }
  }

  const dados: Record<string, unknown> = {};
  if (body.nome !== undefined) dados.nome = body.nome;
  const rawCpfCnpj =
    body.cpf_cnpj !== undefined
      ? body.cpf_cnpj
      : body.cpfCnpj !== undefined && String(body.cpfCnpj).trim() !== ''
        ? body.cpfCnpj
        : body.cpfCnpjNormalizado;
  if (rawCpfCnpj !== undefined) dados.cpf_cnpj = rawCpfCnpj;
  if (body.tipo_pessoa !== undefined) dados.tipo_pessoa = body.tipo_pessoa;
  if (body.nome_fantasia !== undefined || body.nomeFantasia !== undefined) {
    dados.nome_fantasia = body.nome_fantasia ?? body.nomeFantasia;
  }
  if (body.email !== undefined) dados.email = body.email;
  if (body.telefone !== undefined) dados.telefone = body.telefone;
  if (body.uf !== undefined) dados.uf = body.uf;
  if (body.municipio !== undefined) dados.municipio = body.municipio;
  if (body.municipio_ibge !== undefined || body.municipioIbge !== undefined) {
    dados.municipio_ibge = body.municipio_ibge ?? body.municipioIbge;
  }
  if (body.observacoes !== undefined) dados.observacoes = body.observacoes;

  const fallbackRef =
    typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined;

  return {
    operacao:
      body.operacao !== undefined
        ? String(body.operacao)
        : 'cadastrar_empreendedor',
    entidadeTipo: body.entidadeTipo as string | null | undefined,
    entidadeId: body.entidadeId as string | null | undefined,
    registroId: body.registroId as string | null | undefined,
    referenciaExterna:
      (body.referenciaExterna as string | null | undefined) ??
      (body.origemRegistroId !== undefined ? undefined : fallbackRef),
    origemRegistroId: body.origemRegistroId as string | null | undefined,
    origemDocumentoTipo: body.origemDocumentoTipo as string | null | undefined,
    origemDocumentoId: body.origemDocumentoId as string | null | undefined,
    motivo: body.motivo as string | null | undefined,
    tentativaSeq: body.tentativaSeq as number | null | undefined,
    dados,
  };
}

export function createRegistryEmpreendedorHandler(deps: AdministraEscritaDeps) {
  return async (req: express.Request, res: express.Response) => {
    const authUser = deps.getSessionIdentity(req);
    if (!authUser) {
      return res.status(401).json({
        ok: false,
        remoteEnabled: false,
        synced: false,
        error: 'Usuário não autenticado.',
      });
    }

    if (authUser.perfil !== 'Administrador' && authUser.perfil !== 'Analista') {
      return res.status(403).json({
        ok: false,
        remoteEnabled: false,
        synced: false,
        code: 'FORBIDDEN_ROLE',
        error: 'Permissão insuficiente para executar esta ação.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    if (!body) {
      return res.status(400).json({
        ok: false,
        remoteEnabled: false,
        synced: false,
        code: 'INVALID_BODY',
        error: 'Corpo da requisição deve ser um objeto JSON.',
      });
    }

    let store: AdministraOutboxStore;
    try {
      store = deps.getOutboxStore
        ? deps.getOutboxStore()
        : createSupabaseAdministraOutboxStore({ fetchImpl: deps.fetchImpl });
    } catch (err) {
      if (err instanceof OutboxStorageError) {
        return res.status(err.httpStatus).json({
          ok: false,
          remoteEnabled: false,
          synced: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(503).json({
        ok: false,
        remoteEnabled: false,
        synced: false,
        code: 'OUTBOX_STORAGE_UNAVAILABLE',
        error: 'Serviço de fila outbox indisponível no servidor.',
      });
    }

    try {
      const extracted = extractCanonicalEmpreendedorInput(body);
      const authorDisplayName = deps.getAuthorDisplayName(authUser);

      const result = await enqueueAndDispatchAdministraOperacao(
        {
          input: {
            ...extracted,
            solicitanteUserId: authUser.id,
            solicitanteMatricula: authUser.matricula ?? null,
          },
          solicitanteNome: authorDisplayName,
          solicitanteRole: authUser.perfil,
          solicitanteMatricula: authUser.matricula ?? null,
        },
        {
          store,
          dispatchOperacao: deps.dispatchS2sOperacao,
          env: deps.s2sEnv,
          fetchImpl: deps.fetchImpl,
          now: deps.now,
        }
      );

      if (result.ok && result.record.estado === 'concluida') {
        const payloadDados =
          result.record.payload &&
          typeof result.record.payload.dados === 'object' &&
          !Array.isArray(result.record.payload.dados)
            ? (result.record.payload.dados as Record<string, unknown>)
            : {};
        const cpfCnpjDigits = normalizeDigits(payloadDados.cpf_cnpj);
        const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
        const item = {
          id:
            result.record.entidade_id_retorno ||
            result.record.referencia_externa ||
            result.record.id,
          nome: String(payloadDados.nome || optionalString(body.nome) || ''),
          tipoPessoa: (cpfCnpjDigits.length === 14 ? 'CNPJ' : 'CPF') as 'CPF' | 'CNPJ',
          cpfCnpj: cpfCnpjDigits ? formatCpfCnpj(cpfCnpjDigits) : '',
          cpfCnpjNormalizado: cpfCnpjDigits,
          ...(optionalString(payloadDados.telefone)
            ? { telefone: optionalString(payloadDados.telefone) }
            : {}),
          ...(optionalString(payloadDados.email)
            ? { email: optionalString(payloadDados.email) }
            : {}),
          ...(optionalString(body.logradouro)
            ? { logradouro: optionalString(body.logradouro) }
            : {}),
          ...(optionalString(body.numero)
            ? { numero: optionalString(body.numero) }
            : {}),
          ...(optionalString(body.complemento)
            ? { complemento: optionalString(body.complemento) }
            : {}),
          ...(optionalString(body.bairro)
            ? { bairro: optionalString(body.bairro) }
            : {}),
          ...(optionalString(payloadDados.municipio)
            ? { municipio: optionalString(payloadDados.municipio) }
            : {}),
          ...(optionalString(payloadDados.uf)
            ? { uf: optionalString(payloadDados.uf) }
            : {}),
          ...(optionalString(body.cep) ? { cep: optionalString(body.cep) } : {}),
          ...(optionalString(body.carMt) ? { carMt: optionalString(body.carMt) } : {}),
          sourceSystem: 'NOTIFICA' as const,
          registryOwnerSystem: 'ADMINISTRA' as const,
          createdByAnalyst: authorDisplayName,
          createdAt: optionalString(body.createdAt) || nowIso,
          updatedAt: nowIso,
        };

        return res.status(result.httpStatus).json({
          ok: true,
          remoteEnabled: true,
          synced: true,
          estado: result.record.estado,
          code: result.code,
          message: result.message,
          deduplicated: result.deduplicated,
          idempotencyKey: result.record.idempotency_key,
          entidadeIdRetorno: result.record.entidade_id_retorno,
          solicitacaoIdRetorno: result.record.solicitacao_id_retorno,
          outbox: result.record,
          item,
        });
      }

      if (result.record.estado === 'aguardando_aprovacao') {
        return res.status(202).json({
          ok: true,
          remoteEnabled: true,
          synced: false,
          awaitingApproval: true,
          estado: result.record.estado,
          code: result.code,
          message: result.message,
          error: result.message,
          deduplicated: result.deduplicated,
          idempotencyKey: result.record.idempotency_key,
          entidadeIdRetorno: result.record.entidade_id_retorno,
          solicitacaoIdRetorno: result.record.solicitacao_id_retorno,
          outbox: result.record,
        });
      }

      return res.status(result.httpStatus).json({
        ok: false,
        remoteEnabled: result.code !== 'ADMINISTRA_S2S_CONFIG_INVALID',
        synced: false,
        queuedInOutbox: result.record.estado === 'erro_temporario',
        estado: result.record.estado,
        code: result.code,
        message: result.message,
        error: result.message,
        deduplicated: result.deduplicated,
        idempotencyKey: result.record.idempotency_key,
        entidadeIdRetorno: result.record.entidade_id_retorno,
        solicitacaoIdRetorno: result.record.solicitacao_id_retorno,
        outbox: result.record,
      });
    } catch (err) {
      if (
        err instanceof OperacaoValidationError ||
        err instanceof OutboxStorageError
      ) {
        return res.status(err.httpStatus).json({
          ok: false,
          remoteEnabled: !(err instanceof OutboxStorageError),
          synced: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(500).json({
        ok: false,
        remoteEnabled: false,
        synced: false,
        code: 'INTERNAL_ERROR',
        error: 'Erro interno ao processar cadastro de empreendedor no Administra.',
      });
    }
  };
}

export function createAdministraEscritaRouter(deps: AdministraEscritaDeps) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    const authUser = deps.getSessionIdentity(req);
    if (!authUser) {
      return res.status(401).json({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Usuário não autenticado.',
      });
    }

    if (authUser.perfil !== 'Administrador' && authUser.perfil !== 'Analista') {
      return res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_ROLE',
        error: 'Permissão insuficiente para executar operações de escrita no Administra.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    if (!body) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_BODY',
        error: 'Corpo da requisição deve ser um objeto JSON.',
      });
    }

    let store: AdministraOutboxStore;
    try {
      store = deps.getOutboxStore
        ? deps.getOutboxStore()
        : createSupabaseAdministraOutboxStore({ fetchImpl: deps.fetchImpl });
    } catch (err) {
      if (err instanceof OutboxStorageError) {
        return res.status(err.httpStatus).json({
          ok: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(503).json({
        ok: false,
        code: 'OUTBOX_STORAGE_UNAVAILABLE',
        error: 'Serviço de fila outbox indisponível no servidor.',
      });
    }

    const action = String(body.action || 'operacao_s2s').trim().toLowerCase();

    try {
      if (action === 'outbox_listar') {
        const rawLimit = Number(body.limit ?? 20);
        const limit = Number.isFinite(rawLimit)
          ? Math.max(1, Math.min(100, Math.trunc(rawLimit)))
          : 20;
        let estadoFilter: AdministraOutboxEstado | undefined;
        if (body.estado !== undefined && body.estado !== null && String(body.estado).trim() !== '') {
          const candidate = String(body.estado).trim() as AdministraOutboxEstado;
          if (!VALID_OUTBOX_ESTADOS.has(candidate)) {
            return res.status(400).json({
              ok: false,
              code: 'INVALID_FIELD',
              error: 'Estado de outbox inválido.',
            });
          }
          estadoFilter = candidate;
        }

        const solicitanteFilter =
          authUser.perfil === 'Administrador' ? undefined : authUser.id;
        const items = await store.listRecent({
          limit,
          estado: estadoFilter,
          solicitanteUserId: solicitanteFilter,
        });
        return res.json({
          ok: true,
          items,
        });
      }

      if (action === 'outbox_reprocessar') {
        const rawId =
          body.id !== undefined && body.id !== null
            ? body.id
            : body.outboxId;
        const targetId =
          typeof rawId === 'string' && rawId.trim() ? rawId.trim() : undefined;

        if (targetId) {
          if (!UUID_REGEX.test(targetId)) {
            return res.status(400).json({
              ok: false,
              code: 'INVALID_FIELD',
              error: 'Identificador da outbox deve ser um UUID válido.',
            });
          }
          const existingItem = await store.findById(targetId);
          if (!existingItem) {
            return res.status(404).json({
              ok: false,
              code: 'OUTBOX_NOT_FOUND',
              error: 'Registro da outbox não encontrado.',
            });
          }
          if (
            authUser.perfil !== 'Administrador' &&
            existingItem.solicitante_user_id !== authUser.id
          ) {
            return res.status(403).json({
              ok: false,
              code: 'FORBIDDEN_ROLE',
              error: 'Apenas o solicitante ou Administrador pode reprocessar este item da outbox.',
            });
          }
        } else if (authUser.perfil !== 'Administrador') {
          return res.status(403).json({
            ok: false,
            code: 'FORBIDDEN_ROLE',
            error: 'Apenas Administrador pode executar reprocessamento em lote da outbox.',
          });
        }

        const force =
          authUser.perfil === 'Administrador' && body.force === true;
        const rawLimit = Number(body.limit ?? 20);
        const limit = Number.isFinite(rawLimit)
          ? Math.max(1, Math.min(50, Math.trunc(rawLimit)))
          : 20;

        const reprocessResult = await reprocessAdministraOutbox(
          { id: targetId, limit, force },
          {
            store,
            dispatchOperacao: deps.dispatchS2sOperacao,
            env: deps.s2sEnv,
            fetchImpl: deps.fetchImpl,
            now: deps.now,
          }
        );

        return res.json(reprocessResult);
      }

      if (action !== 'operacao_s2s') {
        return res.status(400).json({
          ok: false,
          code: 'UNSUPPORTED_ACTION',
          error: `Ação '${action}' não suportada em /api/administra-escrita.`,
        });
      }

      const authorDisplayName = deps.getAuthorDisplayName(authUser);
      const result = await enqueueAndDispatchAdministraOperacao(
        {
          input: {
            operacao: String(body.operacao ?? ''),
            entidadeTipo: body.entidadeTipo as string | null | undefined,
            entidadeId: body.entidadeId as string | null | undefined,
            registroId: body.registroId as string | null | undefined,
            dados:
              body.dados && typeof body.dados === 'object' && !Array.isArray(body.dados)
                ? (body.dados as Record<string, unknown>)
                : null,
            justificativa: body.justificativa as string | null | undefined,
            motivo: body.motivo as string | null | undefined,
            referenciaExterna: body.referenciaExterna as string | null | undefined,
            origemDocumentoTipo: body.origemDocumentoTipo as string | null | undefined,
            origemDocumentoId: body.origemDocumentoId as string | null | undefined,
            origemRegistroId: body.origemRegistroId as string | null | undefined,
            tentativaSeq: body.tentativaSeq as number | null | undefined,
            solicitanteUserId: authUser.id,
            solicitanteMatricula: authUser.matricula ?? null,
          },
          solicitanteNome: authorDisplayName,
          solicitanteRole: authUser.perfil,
          solicitanteMatricula: authUser.matricula ?? null,
        },
        {
          store,
          dispatchOperacao: deps.dispatchS2sOperacao,
          env: deps.s2sEnv,
          fetchImpl: deps.fetchImpl,
          now: deps.now,
        }
      );

      return res.status(result.httpStatus).json({
        ok: result.ok,
        estado: result.record.estado,
        deduplicated: result.deduplicated,
        code: result.code,
        message: result.message,
        idempotencyKey: result.record.idempotency_key,
        entidadeIdRetorno: result.record.entidade_id_retorno,
        solicitacaoIdRetorno: result.record.solicitacao_id_retorno,
        outbox: result.record,
      });
    } catch (err) {
      if (
        err instanceof OperacaoValidationError ||
        err instanceof OutboxStorageError
      ) {
        return res.status(err.httpStatus).json({
          ok: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(500).json({
        ok: false,
        code: 'INTERNAL_ERROR',
        error: 'Erro interno ao executar operação S2S no Notifica.',
      });
    }
  });

  return router;
}
