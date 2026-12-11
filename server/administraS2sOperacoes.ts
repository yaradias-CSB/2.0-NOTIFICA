import crypto from 'node:crypto';

export const S2S_V2_VERSION = 'S2S-V2' as const;
export const ADMINISTRA_OPERACOES_V2_PATH = '/api/v2/operacoes';

export const ALLOWED_S2S_OPERACOES = ['cadastrar_empreendedor'] as const;

export const NOT_ENABLED_S2S_OPERACOES = [
  'cadastrar_barragem',
  'cadastrar_rt',
  'propor_alteracao_empreendedor',
  'propor_alteracao_barragem',
  'propor_alteracao_rt',
] as const;

export type AllowedS2sOperacao = (typeof ALLOWED_S2S_OPERACOES)[number];

export const BLOCKED_S2S_OPERACOES = [
  'registrar_documento',
  'transferencia_titularidade',
  'desativar',
  'reverter',
] as const;

export type BlockedS2sOperacao = (typeof BLOCKED_S2S_OPERACOES)[number];

export type AdministraEntidadeAlvo = 'empreendedor';

export type AdministraOperacaoOutcome =
  | 'concluida'
  | 'aguardando_aprovacao'
  | 'conflito'
  | 'erro_temporario'
  | 'rejeitada';

export const ADMINISTRA_OPERACAO_ALLOWED_TOP_KEYS = [
  'operacao',
  'idempotencyKey',
  'autorOrigem',
  'motivo',
  'referenciaExterna',
  'dados',
] as const;

export const S2S_V2_OPERACOES_CONTENT_TYPE = 'application/json' as const;

export interface AutorOrigemPayload {
  usuario: string;
}

export type S2sV2OperacoesHeaders = {
  'Content-Type': typeof S2S_V2_OPERACOES_CONTENT_TYPE;
  'x-s2s-key-id': string;
  'x-s2s-timestamp': string;
  'x-s2s-jti': string;
  'x-s2s-body-sha256': string;
  'x-s2s-signature': string;
  'x-consumer-user-id': string;
};

export interface OperacaoInput {
  operacao: string;
  entidadeTipo?: string | null;
  entidadeId?: string | null;
  registroId?: string | null;
  dados?: Record<string, unknown> | null;
  justificativa?: string | null;
  motivo?: string | null;
  referenciaExterna?: string | null;
  origemDocumentoTipo?: string | null;
  origemDocumentoId?: string | null;
  origemRegistroId?: string | null;
  tentativaSeq?: number | null;
  solicitanteUserId: string;
  solicitanteMatricula?: string | null;
}

export interface NormalizedAdministraOperacao {
  operacao: AllowedS2sOperacao;
  entidadeTipo: AdministraEntidadeAlvo;
  entidadeId: null;
  dados: Record<string, unknown>;
  justificativa: null;
  motivo: string | null;
  referenciaExterna: string;
  autorOrigem: AutorOrigemPayload;
  origemDocumentoTipo: string | null;
  origemDocumentoId: string | null;
  origemRegistroId: string;
  solicitanteMatricula: string | null;
  tentativaSeq: number;
  idempotencyKey: string;
  requestBody: Record<string, unknown>;
  requestBodyText: string;
}

export interface AdministraOperacaoDispatchResult {
  ok: boolean;
  outcome: AdministraOperacaoOutcome;
  httpStatus: number;
  retryable: boolean;
  configError?: boolean;
  code: string;
  message: string;
  idempotencyKey: string;
  entidadeIdRetorno: string | null;
  solicitacaoIdRetorno: string | null;
  responsePayload: Record<string, unknown> | null;
}

export interface NotificaAdministraS2sWriteEnv {
  baseUrl: string;
  keyId: string;
  privateKeyPem: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const S2S_KEY_ID_REGEX = /^[A-Za-z0-9._:-]{1,128}$/;

const BLOCKED_OP_SET = new Set<string>(BLOCKED_S2S_OPERACOES);
const NOT_ENABLED_OP_SET = new Set<string>(NOT_ENABLED_S2S_OPERACOES);
const ALLOWED_OP_SET = new Set<string>(ALLOWED_S2S_OPERACOES);

export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;

export const EMPREENDEDOR_ALLOWED_FIELDS = [
  'id',
  'tipo_pessoa',
  'nome',
  'cpf_cnpj',
  'nome_fantasia',
  'email',
  'telefone',
  'uf',
  'municipio',
  'municipio_ibge',
  'observacoes',
] as const;

export class OperacaoValidationError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = 'OperacaoValidationError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function assertSingleLine(value: string, fieldName: string): string {
  const clean = value.trim();
  if (!clean) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} obrigatório.`
    );
  }
  if (/[\r\n]/.test(clean)) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} contém quebra de linha inválida.`
    );
  }
  return clean;
}

function assertOptionalUuid(
  value: unknown,
  fieldName: string
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} deve ser uma string UUID válida.`
    );
  }
  const clean = value.trim();
  if (!clean) return null;
  if (!UUID_REGEX.test(clean)) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} deve ser um UUID válido.`
    );
  }
  return clean.toLowerCase();
}

function normalizeOptionalString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      'Valor textual inválido.'
    );
  }
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean || null;
}

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

function normalizeOptionalMatricula(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      'solicitanteMatricula deve ser uma string.'
    );
  }
  if (CONTROL_CHAR_REGEX.test(value)) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      'solicitanteMatricula contém caracteres de controle inválidos.'
    );
  }
  const clean = value.trim();
  return clean || null;
}

function validateOptionalReferenciaExterna(
  value: unknown,
  fieldName = 'referenciaExterna'
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} deve ser uma string válida.`
    );
  }
  if (CONTROL_CHAR_REGEX.test(value)) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} contém caracteres de controle inválidos.`
    );
  }
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length < 1 || clean.length > 160) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `${fieldName} deve ter entre 1 e 160 caracteres.`
    );
  }
  return UUID_REGEX.test(clean) ? clean.toLowerCase() : clean;
}

export function isValidCpfDigits(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;
  const nums = digits.split('').map(Number);
  let sum1 = 0;
  for (let i = 0; i < 9; i += 1) {
    sum1 += nums[i] * (10 - i);
  }
  const rem1 = (sum1 * 10) % 11;
  const d1 = rem1 === 10 ? 0 : rem1;
  if (d1 !== nums[9]) return false;

  let sum2 = 0;
  for (let i = 0; i < 10; i += 1) {
    sum2 += nums[i] * (11 - i);
  }
  const rem2 = (sum2 * 10) % 11;
  const d2 = rem2 === 10 ? 0 : rem2;
  return d2 === nums[10];
}

export function isValidCnpjDigits(digits: string): boolean {
  if (!/^\d{14}$/.test(digits)) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;
  const nums = digits.split('').map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum1 = 0;
  for (let i = 0; i < 12; i += 1) {
    sum1 += nums[i] * w1[i];
  }
  const rem1 = sum1 % 11;
  const d1 = rem1 < 2 ? 0 : 11 - rem1;
  if (d1 !== nums[12]) return false;

  let sum2 = 0;
  for (let i = 0; i < 13; i += 1) {
    sum2 += nums[i] * w2[i];
  }
  const rem2 = sum2 % 11;
  const d2 = rem2 < 2 ? 0 : 11 - rem2;
  return d2 === nums[13];
}

function sanitizeEmpreendedorFields(
  raw: Record<string, unknown>,
  allowlist: readonly string[],
  options?: { dropNulls?: boolean }
): Record<string, unknown> {
  const dropNulls = options?.dropNulls !== false;
  const allowSet = new Set<string>(allowlist);
  const unexpectedFields = Object.keys(raw)
    .filter((key) => !allowSet.has(key) && raw[key] !== undefined)
    .sort();
  if (unexpectedFields.length > 0) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      `Campos não permitidos fora da allowlist: ${unexpectedFields.join(', ')}.`,
      400
    );
  }

  if ('id' in raw && raw.id !== undefined) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      "Campo 'id' em dados não é permitido.",
      400
    );
  }

  const result: Record<string, unknown> = {};
  for (const field of allowlist) {
    if (field === 'id') continue;
    if (!(field in raw)) continue;
    const value = raw[field];
    if (value === undefined) continue;
    if (value === null) {
      if (!dropNulls) {
        result[field] = null;
      }
      continue;
    }
    if (typeof value !== 'string') {
      throw new OperacaoValidationError(
        'INVALID_FIELD',
        `Campo '${field}' possui tipo inesperado (esperado texto).`
      );
    }
    const clean = value.trim();
    if (clean === '') {
      if (!dropNulls) {
        result[field] = null;
      }
      continue;
    }
    if (field === 'email') {
      result[field] = clean.toLowerCase();
    } else if (field === 'cpf_cnpj') {
      if (/[^\d.\-/\s]/.test(clean)) {
        throw new OperacaoValidationError(
          'INVALID_FIELD',
          `Campo '${field}' contém caracteres inválidos.`
        );
      }
      const digits = clean.replace(/\D/g, '');
      if (!digits) {
        throw new OperacaoValidationError(
          'INVALID_FIELD',
          `Campo '${field}' inválido.`
        );
      }
      result[field] = digits;
    } else if (field === 'uf') {
      result[field] = clean.toUpperCase();
    } else {
      result[field] = clean;
    }
  }
  return result;
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = stableSortValue(v);
      }
    }
    return out;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(stableSortValue(value));
}

export function computeDeterministicIdempotencyKey(params: {
  operacao: AllowedS2sOperacao;
  entidadeTipo: AdministraEntidadeAlvo;
  entidadeId?: string | null;
  registroId?: string | null;
  dados: Record<string, unknown>;
  justificativa: string | null;
  motivo?: string | null;
  referenciaExterna?: string | null;
  origemDocumentoTipo: string | null;
  origemDocumentoId: string | null;
  origemRegistroId?: string | null;
  tentativaSeq?: number;
  solicitanteUserId: string;
}): string {
  const effectiveRegistroId = params.registroId ?? params.entidadeId ?? null;
  const effectiveRefExterna =
    params.referenciaExterna ?? params.origemRegistroId ?? null;
  const canonical = stableStringify({
    operacao: params.operacao,
    entidadeTipo: params.entidadeTipo,
    registroId: effectiveRegistroId,
    dados: params.dados,
    justificativa: params.justificativa ?? null,
    motivo: params.motivo ?? null,
    referenciaExterna: effectiveRefExterna,
    origemDocumentoTipo: params.origemDocumentoTipo ?? null,
    origemDocumentoId: params.origemDocumentoId ?? null,
    tentativaSeq: params.tentativaSeq ?? 0,
    solicitanteUserId: params.solicitanteUserId,
  });
  const digest = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
  return `s2s_op_${digest}`;
}

const ALLOWED_TOP_KEY_SET = new Set<string>(ADMINISTRA_OPERACAO_ALLOWED_TOP_KEYS);

export function buildOperacaoRequestBody(params: {
  operacao: AllowedS2sOperacao;
  idempotencyKey: string;
  autorOrigem: AutorOrigemPayload;
  motivo: string | null;
  referenciaExterna: string | null;
  dados: Record<string, unknown>;
}): Record<string, unknown> {
  if (!IDEMPOTENCY_KEY_REGEX.test(params.idempotencyKey)) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      'idempotencyKey fora do padrão exigido.'
    );
  }
  const sanitizedAutorOrigem: AutorOrigemPayload = {
    usuario: params.autorOrigem.usuario,
  };
  const body: Record<string, unknown> = {
    operacao: params.operacao,
    idempotencyKey: params.idempotencyKey,
    autorOrigem: sanitizedAutorOrigem,
    ...(params.motivo ? { motivo: params.motivo } : {}),
    ...(params.referenciaExterna ? { referenciaExterna: params.referenciaExterna } : {}),
    dados: params.dados,
  };

  for (const key of Object.keys(body)) {
    if (!ALLOWED_TOP_KEY_SET.has(key)) {
      throw new OperacaoValidationError(
        'INVALID_FIELD',
        `Chave de topo não permitida no contrato Administra: ${key}.`
      );
    }
  }
  return body;
}

export function normalizeEntidadeTipo(
  operacao: AllowedS2sOperacao,
  rawEntidadeTipo?: string | null
): AdministraEntidadeAlvo {
  const expected: AdministraEntidadeAlvo = 'empreendedor';
  const clean = String(rawEntidadeTipo ?? '').trim().toLowerCase();
  if (!clean) return expected;

  if (clean !== expected) {
    throw new OperacaoValidationError(
      'INVALID_ENTIDADE_TIPO',
      `entidadeTipo '${clean}' incompatível com a operação '${operacao}'.`
    );
  }
  return expected;
}

export function buildValidatedAdministraOperacao(
  input: OperacaoInput
): NormalizedAdministraOperacao {
  const operacaoRaw = String(input.operacao ?? '').trim().toLowerCase();
  if (!operacaoRaw) {
    throw new OperacaoValidationError('MISSING_OPERACAO', 'Informe a operação desejada.');
  }

  if (BLOCKED_OP_SET.has(operacaoRaw)) {
    throw new OperacaoValidationError(
      'ADMINISTRA_S2S_OPERATION_BLOCKED',
      `A operação '${operacaoRaw}' permanece bloqueada no Administra e não pode ser enviada pelo Notifica.`,
      403
    );
  }

  if (NOT_ENABLED_OP_SET.has(operacaoRaw)) {
    throw new OperacaoValidationError(
      'ADMINISTRA_S2S_OPERATION_BLOCKED',
      `A operação '${operacaoRaw}' ainda não está liberada no Notifica. Somente 'cadastrar_empreendedor' está habilitada.`,
      403
    );
  }

  if (
    operacaoRaw.startsWith('atualizar_') ||
    operacaoRaw.startsWith('editar_') ||
    operacaoRaw.startsWith('update_') ||
    operacaoRaw.startsWith('alterar_')
  ) {
    throw new OperacaoValidationError(
      'DIRECT_MUTATION_NOT_ALLOWED',
      'Edição direta de cadastros existentes no Administra não é permitida via Notifica.',
      400
    );
  }

  if (!ALLOWED_OP_SET.has(operacaoRaw)) {
    throw new OperacaoValidationError(
      'UNSUPPORTED_OPERACAO',
      `Operação '${operacaoRaw}' não permitida no contrato S2S /api/v2/operacoes do Notifica.`,
      400
    );
  }

  const operacao = operacaoRaw as AllowedS2sOperacao;
  const solicitanteUserId = assertSingleLine(
    input.solicitanteUserId,
    'solicitanteUserId'
  );
  if (solicitanteUserId.includes('|')) {
    throw new OperacaoValidationError(
      'INVALID_CONSUMER_USER_ID',
      'Identificador do usuário solicitante inválido.'
    );
  }

  const entidadeTipo = normalizeEntidadeTipo(operacao, input.entidadeTipo);
  const rawDados =
    input.dados && typeof input.dados === 'object' && !Array.isArray(input.dados)
      ? input.dados
      : null;

  if (!rawDados) {
    throw new OperacaoValidationError(
      'MISSING_DADOS',
      'Informe os dados da operação em formato de objeto JSON.'
    );
  }

  const rawRegistroIdParam =
    input.registroId !== undefined && input.registroId !== null
      ? input.registroId
      : input.entidadeId;
  if (
    rawRegistroIdParam !== undefined &&
    rawRegistroIdParam !== null &&
    String(rawRegistroIdParam).trim() !== ''
  ) {
    throw new OperacaoValidationError(
      'DIRECT_MUTATION_NOT_ALLOWED',
      'Cadastros existentes não podem ser editados diretamente via cadastrar_empreendedor.',
      400
    );
  }

  const origemDocumentoId = assertOptionalUuid(
    input.origemDocumentoId,
    'origemDocumentoId'
  );

  const normalizedRefParam = validateOptionalReferenciaExterna(
    input.referenciaExterna,
    'referenciaExterna'
  );
  const normalizedOrigRegParam = validateOptionalReferenciaExterna(
    input.origemRegistroId,
    'origemRegistroId'
  );
  if (
    normalizedRefParam &&
    normalizedOrigRegParam &&
    normalizedRefParam !== normalizedOrigRegParam
  ) {
    throw new OperacaoValidationError(
      'INVALID_FIELD',
      'referenciaExterna e origemRegistroId informados são divergentes.'
    );
  }
  const referenciaExterna = normalizedRefParam ?? normalizedOrigRegParam ?? null;
  if (!referenciaExterna) {
    throw new OperacaoValidationError(
      'MISSING_REFERENCIA_EXTERNA',
      `Informe referenciaExterna (ou origemRegistroId) válida para ${operacao}.`
    );
  }

  // O contrato S2S-V2 vigente do Administra (/api/v2/operacoes) aceita somente { usuario } em autorOrigem.
  // A matrícula verificada no servidor é preservada em solicitante_matricula na outbox local do Notifica.
  const solicitanteMatricula = normalizeOptionalMatricula(
    input.solicitanteMatricula
  );
  const autorOrigem: AutorOrigemPayload = {
    usuario: solicitanteUserId,
  };

  let tentativaSeq = 0;
  if (input.tentativaSeq !== undefined && input.tentativaSeq !== null) {
    if (
      typeof input.tentativaSeq !== 'number' ||
      !Number.isInteger(input.tentativaSeq) ||
      input.tentativaSeq < 0
    ) {
      throw new OperacaoValidationError(
        'INVALID_FIELD',
        'tentativaSeq deve ser um inteiro maior ou igual a zero.'
      );
    }
    tentativaSeq = input.tentativaSeq;
  }

  const sanitizedDados = sanitizeEmpreendedorFields(
    rawDados,
    EMPREENDEDOR_ALLOWED_FIELDS,
    { dropNulls: true }
  );
  const nomeEmp = normalizeOptionalString(sanitizedDados.nome);
  if (!nomeEmp || nomeEmp.length < 3 || nomeEmp.length > 200) {
    throw new OperacaoValidationError(
      'INVALID_EMPREENDEDOR',
      'Informe nome válido (3 a 200 caracteres) para cadastrar empreendedor.'
    );
  }

  const cpfCnpj =
    typeof sanitizedDados.cpf_cnpj === 'string' ? sanitizedDados.cpf_cnpj : '';
  if (!cpfCnpj) {
    throw new OperacaoValidationError(
      'INVALID_EMPREENDEDOR',
      'Informe cpf_cnpj válido (11 ou 14 dígitos) para cadastrar empreendedor.'
    );
  }
  if (cpfCnpj.length === 11) {
    if (!isValidCpfDigits(cpfCnpj)) {
      throw new OperacaoValidationError(
        'INVALID_CPF_CNPJ',
        'CPF informado em cpf_cnpj possui dígitos verificadores inválidos.'
      );
    }
  } else if (cpfCnpj.length === 14) {
    if (!isValidCnpjDigits(cpfCnpj)) {
      throw new OperacaoValidationError(
        'INVALID_CPF_CNPJ',
        'CNPJ informado em cpf_cnpj possui dígitos verificadores inválidos.'
      );
    }
  } else {
    throw new OperacaoValidationError(
      'INVALID_CPF_CNPJ',
      'cpf_cnpj deve conter 11 dígitos (CPF) ou 14 dígitos (CNPJ).'
    );
  }

  const motivo = normalizeOptionalString(input.motivo);
  const origemDocumentoTipo = normalizeOptionalString(input.origemDocumentoTipo);

  const idempotencyKey = computeDeterministicIdempotencyKey({
    operacao,
    entidadeTipo,
    registroId: null,
    dados: sanitizedDados,
    justificativa: null,
    motivo,
    referenciaExterna,
    origemDocumentoTipo,
    origemDocumentoId,
    tentativaSeq,
    solicitanteUserId,
  });

  const requestBody = buildOperacaoRequestBody({
    operacao,
    idempotencyKey,
    autorOrigem,
    motivo,
    referenciaExterna,
    dados: sanitizedDados,
  });
  const requestBodyText = JSON.stringify(requestBody);

  return {
    operacao,
    entidadeTipo,
    entidadeId: null,
    dados: sanitizedDados,
    justificativa: null,
    motivo,
    referenciaExterna,
    autorOrigem,
    origemDocumentoTipo,
    origemDocumentoId,
    origemRegistroId: referenciaExterna,
    solicitanteMatricula,
    tentativaSeq,
    idempotencyKey,
    requestBody,
    requestBodyText,
  };
}

export function normalizeEd25519PrivateKeyPem(rawPem: string | undefined): string {
  const normalized = String(rawPem || '')
    .trim()
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');

  if (!normalized || /placeholder/i.test(normalized)) {
    throw new Error('NOTIFICA_S2S_PRIVATE_KEY ausente ou inválida.');
  }
  return normalized;
}

export function parseEd25519PrivateKey(rawPem: string | undefined): crypto.KeyObject {
  const normalized = normalizeEd25519PrivateKeyPem(rawPem);
  let keyObject: crypto.KeyObject;
  try {
    keyObject = crypto.createPrivateKey({
      key: normalized,
      format: 'pem',
    });
  } catch {
    throw new Error('NOTIFICA_S2S_PRIVATE_KEY não é uma chave PEM válida.');
  }
  if (keyObject.asymmetricKeyType !== 'ed25519') {
    throw new Error('NOTIFICA_S2S_PRIVATE_KEY deve ser do tipo Ed25519.');
  }
  return keyObject;
}

export function readNotificaAdministraS2sWriteEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env
): NotificaAdministraS2sWriteEnv {
  const baseUrl = String(env.ADMINISTRA_API_URL || '').trim();
  if (!baseUrl || /placeholder/i.test(baseUrl) || /[\r\n]/.test(baseUrl)) {
    throw new Error('ADMINISTRA_API_URL ausente ou inválida no servidor.');
  }

  const keyId = String(env.NOTIFICA_S2S_KID || '').trim();
  if (
    !keyId ||
    /placeholder/i.test(keyId) ||
    /[\r\n]/.test(keyId) ||
    !S2S_KEY_ID_REGEX.test(keyId)
  ) {
    throw new Error('NOTIFICA_S2S_KID ausente ou inválido no servidor.');
  }

  const normalizedPem = normalizeEd25519PrivateKeyPem(env.NOTIFICA_S2S_PRIVATE_KEY);
  parseEd25519PrivateKey(normalizedPem);

  return {
    baseUrl,
    keyId,
    privateKeyPem: normalizedPem,
  };
}

export function signS2sV2Canonical(
  canonicalString: string,
  privateKeyPem: string
): string {
  const keyObject = parseEd25519PrivateKey(privateKeyPem);
  return crypto
    .sign(null, Buffer.from(canonicalString, 'utf8'), keyObject)
    .toString('base64url');
}

export function resolveAdministraOperacoesUrl(
  rawBaseUrl: string,
  opts?: { env?: NodeJS.ProcessEnv | Record<string, string | undefined> }
): string {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    throw new Error('ADMINISTRA_API_URL não configurada.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('ADMINISTRA_API_URL inválida.');
  }

  if (parsed.username || parsed.password || /^[^/]+:\/\/[^/]*@/.test(trimmed)) {
    throw new Error('ADMINISTRA_API_URL não deve conter credenciais.');
  }

  const runtimeEnv = opts?.env ?? process.env;
  const isProduction =
    runtimeEnv.NODE_ENV === 'production' ||
    runtimeEnv.VERCEL_ENV === 'production';
  const isLocalhost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

  if (isProduction) {
    if (parsed.protocol !== 'https:') {
      throw new Error('ADMINISTRA_API_URL deve utilizar protocolo HTTPS em produção.');
    }
  } else if (parsed.protocol !== 'https:' && !isLocalhost) {
    throw new Error('ADMINISTRA_API_URL deve utilizar protocolo HTTPS.');
  }

  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new Error('ADMINISTRA_API_URL deve conter apenas a URL-base, sem caminho.');
  }

  if (
    parsed.search ||
    parsed.hash ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    throw new Error('ADMINISTRA_API_URL não deve conter query string nem fragmento.');
  }

  return `${parsed.origin}${ADMINISTRA_OPERACOES_V2_PATH}`;
}

export function buildS2sV2OperacoesCanonicalString(input: {
  bodySha256: string;
  keyId: string;
  timestamp: string;
  jti: string;
  consumerUserId: string;
}): string {
  const bodySha256 = assertSingleLine(input.bodySha256, 'bodySha256');
  const keyId = assertSingleLine(input.keyId, 'NOTIFICA_S2S_KID');
  const timestamp = assertSingleLine(input.timestamp, 'timestamp');
  if (!/^\d+$/.test(timestamp)) {
    throw new Error('timestamp deve ser Unix em segundos.');
  }
  const jti = assertSingleLine(input.jti, 'jti');
  if (!UUID_V4_REGEX.test(jti)) {
    throw new Error('jti deve ser um UUID v4 válido.');
  }
  const consumerUserId = assertSingleLine(input.consumerUserId, 'x-consumer-user-id');
  if (consumerUserId.includes('|')) {
    throw new Error('x-consumer-user-id inválido.');
  }

  return [
    S2S_V2_VERSION,
    'POST',
    ADMINISTRA_OPERACOES_V2_PATH,
    '',
    S2S_V2_OPERACOES_CONTENT_TYPE,
    bodySha256,
    keyId,
    timestamp,
    jti,
    `${consumerUserId}|`,
  ].join('\n');
}

export function createAdministraS2sOperacoesHeaders(params: {
  bodyText: string;
  keyId: string;
  privateKeyPem: string;
  consumerUserId: string;
  timestamp?: string;
  jti?: string;
}): {
  headers: S2sV2OperacoesHeaders;
  canonicalString: string;
  bodySha256: string;
  timestamp: string;
  jti: string;
} {
  const timestamp = params.timestamp ?? String(Math.floor(Date.now() / 1000));
  const jti = params.jti ?? crypto.randomUUID();
  const bodySha256 = crypto
    .createHash('sha256')
    .update(params.bodyText, 'utf8')
    .digest('hex');

  const canonicalString = buildS2sV2OperacoesCanonicalString({
    bodySha256,
    keyId: params.keyId,
    timestamp,
    jti,
    consumerUserId: params.consumerUserId,
  });

  const signature = signS2sV2Canonical(canonicalString, params.privateKeyPem);

  const headers: S2sV2OperacoesHeaders = {
    'Content-Type': S2S_V2_OPERACOES_CONTENT_TYPE,
    'x-s2s-key-id': params.keyId.trim(),
    'x-s2s-timestamp': timestamp,
    'x-s2s-jti': jti,
    'x-s2s-body-sha256': bodySha256,
    'x-s2s-signature': signature,
    'x-consumer-user-id': params.consumerUserId.trim(),
  };

  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (
      lower === 'authorization' ||
      lower === 'x-consumer-role' ||
      lower === 'x-s2s-scope'
    ) {
      throw new Error(`Cabeçalho ${key} proibido em S2S-V2.`);
    }
  }

  return {
    headers,
    canonicalString,
    bodySha256,
    timestamp,
    jti,
  };
}

function sanitizeResponsePayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  const safeKeys = [
    'ok',
    'status',
    'estado',
    'code',
    'codigo',
    'message',
    'mensagem',
    'error',
    'idempotencyKey',
    'idempotency_key',
    'entidade_id',
    'entidadeId',
    'solicitacao_id',
    'solicitacaoId',
    'operacao',
    'entidade_tipo',
    'entidadeTipo',
    'duplicado',
    'requer_aprovacao',
  ];
  const out: Record<string, unknown> = {};
  for (const key of safeKeys) {
    if (key in src && src[key] !== undefined) {
      out[key] = src[key];
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function pickOptionalString(
  obj: Record<string, unknown> | null,
  keys: string[]
): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

export async function dispatchAdministraS2sOperacao(params: {
  operacao: NormalizedAdministraOperacao;
  consumerUserId: string;
  requestBodyText?: string;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  timestamp?: string;
}): Promise<AdministraOperacaoDispatchResult> {
  const isNodeRuntime =
    typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (typeof window !== 'undefined' && !isNodeRuntime) {
    throw new Error('Cliente S2S-V2 só pode ser executado no servidor.');
  }

  const runtimeEnv = params.env ?? process.env;

  let url: string;
  let headers: S2sV2OperacoesHeaders;
  const bodyText =
    typeof params.requestBodyText === 'string' && params.requestBodyText.length > 0
      ? params.requestBodyText
      : params.operacao.requestBodyText || JSON.stringify(params.operacao.requestBody);

  try {
    const config = readNotificaAdministraS2sWriteEnv(runtimeEnv);
    url = resolveAdministraOperacoesUrl(config.baseUrl, { env: runtimeEnv });
    ({ headers } = createAdministraS2sOperacoesHeaders({
      bodyText,
      keyId: config.keyId,
      privateKeyPem: config.privateKeyPem,
      consumerUserId: params.consumerUserId,
      timestamp: params.timestamp,
      jti: crypto.randomUUID(),
    }));
  } catch (err) {
    return {
      ok: false,
      outcome: 'erro_temporario',
      httpStatus: 503,
      retryable: true,
      configError: true,
      code: 'ADMINISTRA_S2S_CONFIG_INVALID',
      message:
        err instanceof Error
          ? err.message
          : 'Configuração S2S-V2 ausente ou inválida no servidor.',
      idempotencyKey: params.operacao.idempotencyKey,
      entidadeIdRetorno: null,
      solicitacaoIdRetorno: null,
      responsePayload: null,
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? 10_000;

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: bodyText,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rawText = await response.text();
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }

    const safePayload = sanitizeResponsePayload(parsed);
    const codeFromBody = pickOptionalString(safePayload, ['code', 'codigo']);
    const msgFromBody = pickOptionalString(safePayload, [
      'message',
      'mensagem',
      'error',
    ]);
    const entidadeIdRetorno = pickOptionalString(safePayload, [
      'entidade_id',
      'entidadeId',
    ]);
    const solicitacaoIdRetorno = pickOptionalString(safePayload, [
      'solicitacao_id',
      'solicitacaoId',
    ]);

    if (response.status === 202) {
      return {
        ok: true,
        outcome: 'aguardando_aprovacao',
        httpStatus: 202,
        retryable: false,
        code: codeFromBody || 'AGUARDANDO_APROVACAO',
        message:
          msgFromBody ||
          'Proposta enviada e aguardando aprovação de Administrador no Administra Barragens.',
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    if (response.status >= 200 && response.status < 300) {
      return {
        ok: true,
        outcome: 'concluida',
        httpStatus: response.status,
        retryable: false,
        code: codeFromBody || 'OPERACAO_CONCLUIDA',
        message: msgFromBody || 'Operação concluída no Administra Barragens.',
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    const normalizedCode = codeFromBody?.trim().toUpperCase();

    if (response.status === 409) {
      if (
        normalizedCode === 'IDEMPOTENCY_IN_PROGRESS' ||
        normalizedCode === 'JTI_REPLAY'
      ) {
        return {
          ok: false,
          outcome: 'erro_temporario',
          httpStatus: 409,
          retryable: true,
          code: normalizedCode,
          message:
            msgFromBody ||
            `Operação em andamento ou replay transitório detectado no Administra Barragens (HTTP 409 ${normalizedCode}). Operação preservada na fila para reprocessamento seguro.`,
          idempotencyKey: params.operacao.idempotencyKey,
          entidadeIdRetorno,
          solicitacaoIdRetorno,
          responsePayload: safePayload,
        };
      }
      return {
        ok: false,
        outcome: 'conflito',
        httpStatus: 409,
        retryable: false,
        code: codeFromBody || 'ADMINISTRA_CONFLITO',
        message:
          msgFromBody ||
          (normalizedCode === 'ORIGIN_REFERENCE_CONFLICT'
            ? 'Conflito de referência de origem no Administra Barragens (HTTP 409 ORIGIN_REFERENCE_CONFLICT).'
            : 'Conflito ou duplicidade detectada no Administra Barragens (HTTP 409).'),
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    if (
      response.status === 403 &&
      (normalizedCode === 'POLICY_INACTIVE' ||
        normalizedCode === 'POLICY_NOT_FOUND')
    ) {
      return {
        ok: false,
        outcome: 'erro_temporario',
        httpStatus: 403,
        retryable: true,
        code: normalizedCode,
        message:
          msgFromBody ||
          (normalizedCode === 'POLICY_NOT_FOUND'
            ? 'Política de escrita S2S não encontrada no Administra Barragens (HTTP 403 POLICY_NOT_FOUND). Operação preservada na fila para reprocessamento seguro.'
            : 'Política de escrita S2S ainda inativa no Administra Barragens (HTTP 403 POLICY_INACTIVE). Operação preservada na fila para reprocessamento seguro.'),
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    if (response.status === 401 && normalizedCode === 'TIMESTAMP_EXPIRED') {
      return {
        ok: false,
        outcome: 'erro_temporario',
        httpStatus: 401,
        retryable: true,
        code: 'TIMESTAMP_EXPIRED',
        message:
          msgFromBody ||
          'Timestamp S2S-V2 expirado no Administra Barragens (HTTP 401 TIMESTAMP_EXPIRED). Operação preservada na fila para reprocessamento seguro.',
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    if (
      response.status === 503 ||
      response.status === 502 ||
      response.status === 504 ||
      response.status === 429
    ) {
      return {
        ok: false,
        outcome: 'erro_temporario',
        httpStatus: response.status,
        retryable: true,
        code: codeFromBody || 'ADMINISTRA_INDISPONIVEL',
        message:
          msgFromBody ||
          `Administra Barragens indisponível ou política inativa (HTTP ${response.status}). Operação preservada na fila para reprocessamento seguro.`,
        idempotencyKey: params.operacao.idempotencyKey,
        entidadeIdRetorno,
        solicitacaoIdRetorno,
        responsePayload: safePayload,
      };
    }

    return {
      ok: false,
      outcome: 'rejeitada',
      httpStatus: response.status || 400,
      retryable: false,
      code: codeFromBody || 'ADMINISTRA_OPERACAO_REJEITADA',
      message:
        msgFromBody ||
        `Operação rejeitada pelo Administra Barragens (HTTP ${response.status}).`,
      idempotencyKey: params.operacao.idempotencyKey,
      entidadeIdRetorno,
      solicitacaoIdRetorno,
      responsePayload: safePayload,
    };
  } catch {
    return {
      ok: false,
      outcome: 'erro_temporario',
      httpStatus: 503,
      retryable: true,
      code: 'ADMINISTRA_NETWORK_ERROR',
      message:
        'Falha de rede ou timeout ao enviar operação ao Administra Barragens. Operação preservada na outbox para reprocessamento seguro.',
      idempotencyKey: params.operacao.idempotencyKey,
      entidadeIdRetorno: null,
      solicitacaoIdRetorno: null,
      responsePayload: null,
    };
  }
}
