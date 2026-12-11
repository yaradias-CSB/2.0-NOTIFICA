import express from 'express';
import {
  createSupabaseAdministraOutboxStore,
  type AdministraOutboxRecord,
  type AdministraOutboxStore,
} from './administraOutbox.js';

export type EcosystemCadastrosUserRole =
  | 'Administrador'
  | 'Analista'
  | 'Visualizador';

export interface EcosystemCadastrosAuthUser {
  id: string;
  perfilId?: string;
  email: string;
  nome: string;
  perfil: EcosystemCadastrosUserRole;
  matricula?: string | null;
}

export type CadastroEntityKind =
  | 'empreendedor'
  | 'empreendimento'
  | 'responsavel_tecnico'
  | 'barragem';

export type CadastroEscopo = 'meus' | 'processos' | 'todos';

export interface CadastroVinculoItem {
  tipo:
    | 'barragem'
    | 'empreendedor'
    | 'empreendimento'
    | 'rt_art'
    | 'documento_notifica'
    | 'documento_classifica'
    | 'documento_fiscaliza'
    | 'processo';
  label: string;
  quantidade: number;
  detalhe: string;
}

export interface CadastroVinculoSummary {
  vinculado: boolean;
  motivos: CadastroVinculoItem[];
  verificacaoCompletaNoAdministra: boolean;
  observacaoVerificacao: string;
}

export interface CadastroBaseItem {
  id: string;
  tipoCadastro: CadastroEntityKind;
  titulo: string;
  subtitulo: string;
  fonteOficial:
    | 'ADMINISTRA'
    | 'DERIVADO_ADMINISTRA'
    | 'DERIVADO_NOTIFICA'
    | 'CLASSIFICA'
    | 'FISCALIZA';
  sourceSystem: 'ADMINISTRA' | 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA';
  vinculoComUsuario: boolean;
  processosRelacionados: string[];
  documentosRelacionadosCount: number;
  vinculos: CadastroVinculoSummary;
  exclusaoPermitidaPorVinculo: boolean;
  exclusaoMotivoBloqueio: string;
  camposEditable: Record<string, string>;
}

export interface EmpreendedorCadastroView extends CadastroBaseItem {
  tipoCadastro: 'empreendedor';
  nome: string;
  tipoPessoa: 'CPF' | 'CNPJ';
  cpfCnpj: string;
  cpfCnpjNormalizado: string;
  telefone?: string;
  email?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  municipio?: string;
  uf?: string;
  cep?: string;
  carMt?: string;
}

export interface EmpreendimentoCadastroView extends CadastroBaseItem {
  tipoCadastro: 'empreendimento';
  nomeEmpreendimento: string;
  car?: string;
  municipio?: string;
  uf?: string;
  empreendedorId?: string;
  empreendedorNome?: string;
  barragensVinculadasNomes: string[];
  situacao?: string;
}

export interface ResponsavelTecnicoCadastroView extends CadastroBaseItem {
  tipoCadastro: 'responsavel_tecnico';
  nome: string;
  registroProfissional?: string;
  formacaoProfissional?: string;
  cpf?: string;
  telefone?: string;
  email?: string;
  art?: string;
  artsCount: number;
}

export interface BarragemCadastroView extends CadastroBaseItem {
  tipoCadastro: 'barragem';
  nomeBarragem: string;
  empreendimento?: string;
  empreendedorId?: string;
  empreendedorNome?: string;
  empreendedorCpfCnpj?: string;
  car?: string;
  codigoSnisb?: string;
  processoReferencia?: string;
  municipio?: string;
  uf?: string;
  cursoAguaBarrado?: string;
  usoPreponderante?: string;
  situacaoEmpreendimento?: string;
  tipoBarragem?: string;
  altura?: string;
  volume?: string;
  classificacaoDPA?: string;
  classificacaoCRI?: string;
}

export type AnyCadastroView =
  | EmpreendedorCadastroView
  | EmpreendimentoCadastroView
  | ResponsavelTecnicoCadastroView
  | BarragemCadastroView;

export interface RemoteServiceConfigLike {
  endpoint: string;
  token: string;
}

export interface EcosystemCadastrosDeps {
  getSessionIdentity: (
    req: express.Request
  ) => EcosystemCadastrosAuthUser | null;
  getAuthorDisplayName: (authUser: EcosystemCadastrosAuthUser) => string;
  canViewFullDocument: (req: express.Request) => boolean;
  getServiceConfig: (
    system: 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA'
  ) => RemoteServiceConfigLike | null;
  remoteRestRequest: <T = unknown>(
    config: RemoteServiceConfigLike,
    tableOrPath: string,
    options?: {
      method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      query?: string;
      body?: unknown;
      prefer?: string;
    }
  ) => Promise<{ ok: boolean; status: number; data: T | null }>;
  isAdministraConfigured: () => boolean;
  fetchAdministraBarragens: () => Promise<{
    configured: boolean;
    ok: boolean;
    status: number;
    timedOut: boolean;
    authDenied: boolean;
    errorCode?: string;
    barragensRows: any[];
  }>;
  mapAdministraBarragemV2: (dto: any) => Record<string, any>;
  mapRemoteEmpreendedor: (
    row: Record<string, any>,
    fallbackSystem?: 'ADMINISTRA' | 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA'
  ) => Record<string, any>;
  mapRemoteBarragem: (
    row: Record<string, any>,
    fallbackSystem?: 'ADMINISTRA' | 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA'
  ) => Record<string, any>;
  mapRemoteRT: (
    row: Record<string, any>,
    fallbackSystem?: 'ADMINISTRA' | 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA'
  ) => Record<string, any>;
  extractDerivedEntitiesFromProductRow: (
    row: Record<string, any>,
    systemId: 'ADMINISTRA' | 'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA',
    defaultDocType: string
  ) => {
    empreendedor: Record<string, any> | null;
    barragem: Record<string, any> | null;
    rts: Record<string, any>[];
    product: Record<string, any>;
  };
  maskCpfCnpjValue: (rawValue?: string, digitsHint?: string) => string | undefined;
  systemTableCandidates: Record<
    'CLASSIFICA' | 'NOTIFICA' | 'FISCALIZA',
    {
      empreendedores: string[];
      barragens: string[];
      rts: string[];
      products: Array<{ table: string; defaultDocType: string }>;
    }
  >;
  getOutboxStore?: () => AdministraOutboxStore;
  outboxFetchImpl?: typeof fetch;
}

const VALID_ENTITY_KINDS = new Set<CadastroEntityKind>([
  'empreendedor',
  'empreendimento',
  'responsavel_tecnico',
  'barragem',
]);

const VALID_ESCOPOS = new Set<CadastroEscopo>(['meus', 'processos', 'todos']);

const EDITABLE_FIELDS_BY_KIND: Record<CadastroEntityKind, ReadonlySet<string>> = {
  empreendedor: new Set([
    'nome',
    'cpfCnpj',
    'telefone',
    'email',
    'logradouro',
    'numero',
    'complemento',
    'bairro',
    'municipio',
    'uf',
    'cep',
    'carMt',
  ]),
  empreendimento: new Set([
    'nomeEmpreendimento',
    'car',
    'municipio',
    'uf',
    'situacao',
  ]),
  responsavel_tecnico: new Set([
    'nome',
    'registroProfissional',
    'formacaoProfissional',
    'cpf',
    'telefone',
    'email',
  ]),
  barragem: new Set([
    'nomeBarragem',
    'empreendimento',
    'car',
    'codigoSnisb',
    'processoReferencia',
    'municipio',
    'uf',
    'cursoAguaBarrado',
    'usoPreponderante',
    'situacaoEmpreendimento',
    'tipoBarragem',
    'altura',
    'volume',
    'classificacaoDPA',
    'classificacaoCRI',
  ]),
};

export const ECOSYSTEM_CADASTROS_BLOCKERS = [
  {
    codigo: 'ADMINISTRA_ALTERACAO_S2S_NAO_HABILITADA',
    titulo: 'Solicitação de alteração no Administra não habilitada',
    detalhe:
      'O contrato S2S-V2 do Notifica libera somente cadastrar_empreendedor. As operações propor_alteracao_empreendedor, propor_alteracao_barragem e propor_alteracao_rt estão desabilitadas e não existe operação confirmada para alteração de empreendimento.',
    acaoNecessaria:
      'Habilitar as operações de proposta de alteração no Administra S2S-V2 (com política e allowlist confirmadas) e criar tabela persistida de solicitações e histórico no Supabase do Notifica.',
  },
  {
    codigo: 'ADMINISTRA_EXCLUSAO_S2S_BLOQUEADA',
    titulo: 'Solicitação de exclusão / desativação no Administra bloqueada',
    detalhe:
      'A operação desativar está bloqueada no contrato S2S-V2 e o Administra ainda não disponibiliza endpoint oficial para solicitar exclusão controlada nem verificação completa de vínculos para empreendedores, empreendimentos e RTs.',
    acaoNecessaria:
      'Definir e habilitar operação S2S oficial de solicitação de exclusão/inativação no Administra com verificação autoritativa de vínculos e fluxo de aprovação administrativa.',
  },
  {
    codigo: 'ADMINISTRA_CONSULTA_ENTIDADES_E_SOLICITACOES_PENDENTE',
    titulo: 'Consulta direta de empreendedores, empreendimentos, RTs e status de solicitações indisponível',
    detalhe:
      'O Administra API v2 expõe apenas GET /api/v2/health e GET /api/v2/barragens. Não há endpoints confirmados no Administra para listar empreendedores, empreendimentos e RTs oficiais nem para acompanhar solicitações (enviada, em análise, aprovada, recusada) e justificativa da decisão.',
    acaoNecessaria:
      'Expor endpoints S2S-V2 de leitura no Administra para entidades e acompanhamento de solicitações/revisões, além de persistência dedicada no backend do Notifica.',
  },
] as const;

export const SOLICITACAO_LIFECYCLE_STAGES = [
  'enviada',
  'em_analise',
  'aprovada',
  'recusada',
] as const;

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDigits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

function normalizeCar(value: unknown): string {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

function optionalString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const t = value.trim();
    return t || undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeProcessToken(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRowAuthoredByUser(
  row: Record<string, any>,
  authUser: EcosystemCadastrosAuthUser
): boolean {
  const actorIds = new Set(
    [authUser.id, authUser.perfilId]
      .map((v) => String(v || '').trim())
      .filter(Boolean)
  );
  const rowUserId = String(row.user_id ?? row.userId ?? '').trim();
  if (rowUserId && actorIds.has(rowUserId)) return true;

  const actorNames = new Set(
    [authUser.nome, authUser.email]
      .map((v) => normalizeText(v))
      .filter(Boolean)
  );
  if (actorNames.size === 0) return false;

  const candidates = [
    row.analista,
    row.created_by_analyst,
    row.createdByAnalyst,
    ...(Array.isArray(row.analistas) ? row.analistas : []),
  ];
  for (const c of candidates) {
    const norm = normalizeText(c);
    if (norm && actorNames.has(norm)) return true;
  }
  const analistasNomes = String(row.analistas_nomes ?? '').trim();
  if (analistasNomes) {
    for (const part of analistasNomes.split(/[|;,]/)) {
      if (actorNames.has(normalizeText(part))) return true;
    }
  }
  return false;
}

function buildVinculoSummary(
  motivos: CadastroVinculoItem[]
): CadastroVinculoSummary {
  const nonEmpty = motivos.filter((m) => m.quantidade > 0);
  return {
    vinculado: nonEmpty.length > 0,
    motivos: nonEmpty,
    verificacaoCompletaNoAdministra: false,
    observacaoVerificacao:
      'Vínculos verificados no servidor a partir das barragens do Administra (GET /api/v2/barragens) e dos registros/documentos do Notifica, Classifica e Fiscaliza. A verificação integral no Administra depende de endpoint dedicado para empreendedores, empreendimentos e RTs.',
  };
}

function formatBlockedDeletionReason(
  vinculos: CadastroVinculoSummary
): string {
  if (vinculos.vinculado) {
    const resumo = vinculos.motivos
      .map((m) => `${m.label} (${m.quantidade})`)
      .join(', ');
    return `Não é possível solicitar exclusão porque este registro possui vínculo(s) ativo(s): ${resumo}.`;
  }
  return 'Nenhum vínculo detectado nos dados consultados pelo Notifica, porém a solicitação oficial de exclusão permanece bloqueada até a habilitação do contrato S2S e verificação completa no Administra.';
}

async function buildCadastrosDataset(
  req: express.Request,
  authUser: EcosystemCadastrosAuthUser,
  deps: EcosystemCadastrosDeps
) {
  const includeFullDoc = deps.canViewFullDocument(req);

  const notificaCfg = deps.getServiceConfig('NOTIFICA');
  const classificaCfg = deps.getServiceConfig('CLASSIFICA');
  const fiscalizaCfg = deps.getServiceConfig('FISCALIZA');

  const rawNotificaDocs: Array<{
    docKind: 'parecer' | 'oficio' | 'notificacao';
    row: Record<string, any>;
    product: Record<string, any>;
    authoredByMe: boolean;
  }> = [];

  const externalEmps: Record<string, any>[] = [];
  const externalBars: Record<string, any>[] = [];
  const externalRts: Record<string, any>[] = [];
  const externalProducts: Array<{
    systemId: 'CLASSIFICA' | 'FISCALIZA';
    product: Record<string, any>;
  }> = [];

  let administraBars: Record<string, any>[] = [];
  let administraReachable = false;
  let administraErrorCode: string | undefined;

  await Promise.all([
    (async () => {
      if (!deps.isAdministraConfigured()) return;
      const bundle = await deps.fetchAdministraBarragens();
      if (bundle.ok) {
        administraReachable = true;
        administraBars = bundle.barragensRows.map((row) =>
          deps.mapAdministraBarragemV2(row)
        );
      } else {
        administraErrorCode = bundle.errorCode || 'ADMINISTRA_HTTP_ERROR';
      }
    })(),
    (async () => {
      if (!notificaCfg) return;
      const kinds: Array<{
        table: 'pareceres' | 'oficios' | 'notificacoes';
        docKind: 'parecer' | 'oficio' | 'notificacao';
        defaultDocType: string;
      }> = [
        { table: 'pareceres', docKind: 'parecer', defaultDocType: 'Parecer Técnico' },
        { table: 'oficios', docKind: 'oficio', defaultDocType: 'Ofício de Pendências' },
        { table: 'notificacoes', docKind: 'notificacao', defaultDocType: 'Notificação' },
      ];
      await Promise.all(
        kinds.map(async ({ table, docKind, defaultDocType }) => {
          const r = await deps.remoteRestRequest<Record<string, any>[]>(
            notificaCfg,
            table,
            { query: 'select=*&limit=2000' }
          );
          if (!r.ok || !Array.isArray(r.data)) return;
          for (const row of r.data) {
            const derived = deps.extractDerivedEntitiesFromProductRow(
              row,
              'NOTIFICA',
              defaultDocType
            );
            const authoredByMe = isRowAuthoredByUser(row, authUser);
            rawNotificaDocs.push({
              docKind,
              row,
              product: derived.product,
              authoredByMe,
            });
            if (derived.empreendedor) externalEmps.push(derived.empreendedor);
            if (derived.barragem) externalBars.push(derived.barragem);
            if (derived.rts.length > 0) externalRts.push(...derived.rts);
          }
        })
      );
    })(),
    ...(
      [
        ['CLASSIFICA', classificaCfg],
        ['FISCALIZA', fiscalizaCfg],
      ] as const
    ).map(async ([sysId, cfg]) => {
      if (!cfg) return;
      const tables = deps.systemTableCandidates[sysId];
      await Promise.all([
        ...tables.empreendedores.map(async (table) => {
          const r = await deps.remoteRestRequest<Record<string, any>[]>(cfg, table, {
            query: 'select=*&limit=2000',
          });
          if (r.ok && Array.isArray(r.data)) {
            for (const row of r.data) {
              externalEmps.push(deps.mapRemoteEmpreendedor(row, sysId));
            }
          }
        }),
        ...tables.barragens.map(async (table) => {
          const r = await deps.remoteRestRequest<Record<string, any>[]>(cfg, table, {
            query: 'select=*&limit=2000',
          });
          if (r.ok && Array.isArray(r.data)) {
            for (const row of r.data) {
              externalBars.push(deps.mapRemoteBarragem(row, sysId));
            }
          }
        }),
        ...tables.rts.map(async (table) => {
          const r = await deps.remoteRestRequest<Record<string, any>[]>(cfg, table, {
            query: 'select=*&limit=1000',
          });
          if (r.ok && Array.isArray(r.data)) {
            for (const row of r.data) {
              externalRts.push(deps.mapRemoteRT(row, sysId));
            }
          }
        }),
        ...tables.products.map(async ({ table, defaultDocType }) => {
          const r = await deps.remoteRestRequest<Record<string, any>[]>(cfg, table, {
            query: 'select=*&limit=1000',
          });
          if (r.ok && Array.isArray(r.data)) {
            for (const row of r.data) {
              const derived = deps.extractDerivedEntitiesFromProductRow(
                row,
                sysId,
                defaultDocType
              );
              externalProducts.push({ systemId: sysId, product: derived.product });
              if (derived.empreendedor) externalEmps.push(derived.empreendedor);
              if (derived.barragem) externalBars.push(derived.barragem);
              if (derived.rts.length > 0) externalRts.push(...derived.rts);
            }
          }
        }),
      ]);
    }),
  ]);

  // Deduplicate Barragens prioritizing official Administra rows
  const barById = new Map<string, Record<string, any>>();
  const barBySnisb = new Map<string, string>();
  const barByName = new Map<string, string>();

  const registerBarragem = (bar: Record<string, any>, isOfficialAdministra: boolean) => {
    const id = String(bar.id || '').trim();
    if (!id) return;
    const snisb = normalizeText(bar.codigoSnisb);
    const name = normalizeText(bar.nomeBarragem);
    const existingId =
      (barById.has(id) ? id : undefined) ||
      (snisb ? barBySnisb.get(snisb) : undefined) ||
      (name ? barByName.get(name) : undefined);

    if (existingId && barById.has(existingId)) {
      const existing = barById.get(existingId)!;
      if (isOfficialAdministra && existing.sourceSystem !== 'ADMINISTRA') {
        barById.set(existingId, {
          ...existing,
          ...bar,
          id: existing.id,
          sourceSystem: 'ADMINISTRA',
        });
      }
      return;
    }

    barById.set(id, {
      ...bar,
      sourceSystem: isOfficialAdministra
        ? 'ADMINISTRA'
        : bar.sourceSystem || 'NOTIFICA',
    });
    if (snisb) barBySnisb.set(snisb, id);
    if (name) barByName.set(name, id);
  };

  for (const bar of administraBars) registerBarragem(bar, true);
  for (const bar of externalBars) registerBarragem(bar, false);

  const consolidatedBars = Array.from(barById.values());

  // Deduplicate Empreendedores
  const empByKey = new Map<string, Record<string, any>>();
  const empIdAlias = new Map<string, string>();
  for (const emp of externalEmps) {
    const nome = optionalString(emp.nome);
    const docNorm = normalizeDigits(emp.cpfCnpjNormalizado || emp.cpfCnpj);
    if (!nome && !docNorm) continue;
    const rawId = optionalString(emp.id) || '';
    const isSynth = /^(administra|classifica|fiscaliza|notifica)_emp_/i.test(rawId);
    const key =
      rawId && !isSynth
        ? `id:${rawId}`
        : docNorm
          ? `doc:${docNorm}`
          : `name:${normalizeText(nome)}`;

    const existing = empByKey.get(key);
    if (!existing) {
      const canonicalId = rawId || `emp_${docNorm || normalizeText(nome).replace(/\s+/g, '_')}`;
      empByKey.set(key, { ...emp, id: canonicalId });
      if (rawId) empIdAlias.set(rawId, canonicalId);
    } else {
      empByKey.set(key, {
        ...existing,
        ...Object.fromEntries(
          Object.entries(emp).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
        ),
        id: existing.id,
      });
      if (rawId) empIdAlias.set(rawId, existing.id);
    }
  }

  // Ensure empreendedorId present on Administra barragens also creates a reference if missing
  for (const bar of consolidatedBars) {
    const empId = optionalString(bar.empreendedorId);
    const empName = optionalString(bar.empreendedorNome);
    const empDoc = normalizeDigits(bar.empreendedorCpfCnpj);
    if (!empId && !empName && !empDoc) continue;
    const matched = Array.from(empByKey.values()).find(
      (e) =>
        (empId && (e.id === empId || empIdAlias.get(empId) === e.id)) ||
        (empDoc && normalizeDigits(e.cpfCnpjNormalizado || e.cpfCnpj) === empDoc) ||
        (empName && normalizeText(e.nome) === normalizeText(empName))
    );
    if (!matched && empId) {
      empByKey.set(`id:${empId}`, {
        id: empId,
        nome: empName || `Empreendedor ${empId}`,
        tipoPessoa: empDoc.length === 14 ? 'CNPJ' : 'CPF',
        cpfCnpj: empDoc || '',
        cpfCnpjNormalizado: empDoc,
        municipio: bar.municipio,
        uf: bar.uf || 'MT',
        sourceSystem: bar.sourceSystem === 'ADMINISTRA' ? 'ADMINISTRA' : 'NOTIFICA',
        registryOwnerSystem: 'ADMINISTRA',
      });
    }
  }

  const consolidatedEmps = Array.from(empByKey.values());

  // Deduplicate RTs
  const rtByKey = new Map<string, Record<string, any>>();
  for (const rt of externalRts) {
    const nome = optionalString(rt.nome);
    if (!nome) continue;
    const rawId = optionalString(rt.id) || '';
    const isSynth = /^(administra|classifica|fiscaliza|notifica)_rt_/i.test(rawId);
    const cpfNorm = normalizeDigits(rt.cpf);
    const regNorm = normalizeText(rt.registroProfissional);
    const key =
      rawId && !isSynth
        ? `id:${rawId}`
        : cpfNorm
          ? `cpf:${cpfNorm}`
          : regNorm
            ? `reg:${regNorm}:${normalizeText(nome)}`
            : `name:${normalizeText(nome)}`;

    const existing = rtByKey.get(key);
    if (!existing) {
      const canonicalId = rawId || `rt_${normalizeText(nome).replace(/\s+/g, '_')}`;
      rtByKey.set(key, {
        ...rt,
        id: canonicalId,
        artsVinculadas: Array.isArray(rt.artsVinculadas) ? [...rt.artsVinculadas] : [],
      });
    } else {
      const mergedArts = [
        ...(Array.isArray(existing.artsVinculadas) ? existing.artsVinculadas : []),
        ...(Array.isArray(rt.artsVinculadas) ? rt.artsVinculadas : []),
      ];
      rtByKey.set(key, {
        ...existing,
        ...Object.fromEntries(
          Object.entries(rt).filter(
            ([k, v]) =>
              k !== 'artsVinculadas' &&
              v !== undefined &&
              v !== null &&
              String(v).trim() !== ''
          )
        ),
        id: existing.id,
        artsVinculadas: mergedArts,
      });
    }
  }
  const consolidatedRts = Array.from(rtByKey.values());

  // Helper to match Notifica / External documents against entities
  const allProducts = [
    ...rawNotificaDocs.map((d) => ({
      systemId: 'NOTIFICA' as const,
      product: d.product,
      row: d.row,
      authoredByMe: d.authoredByMe,
    })),
    ...externalProducts.map((d) => ({
      systemId: d.systemId,
      product: d.product,
      row: {} as Record<string, any>,
      authoredByMe: false,
    })),
  ];

  // Build Barragens view items
  const barragensView: BarragemCadastroView[] = consolidatedBars.map((bar) => {
    const barId = String(bar.id);
    const barNameNorm = normalizeText(bar.nomeBarragem);
    const barSnisbNorm = normalizeText(bar.codigoSnisb);
    const barEmpId = optionalString(bar.empreendedorId);
    const barEmpDoc = normalizeDigits(bar.empreendedorCpfCnpj);
    const barEmpNameNorm = normalizeText(bar.empreendedorNome);

    const linkedEmp = consolidatedEmps.find(
      (e) =>
        (barEmpId && e.id === barEmpId) ||
        (barEmpDoc && normalizeDigits(e.cpfCnpjNormalizado || e.cpfCnpj) === barEmpDoc) ||
        (barEmpNameNorm && normalizeText(e.nome) === barEmpNameNorm)
    );

    const matchingProducts = allProducts.filter(({ product }) => {
      const pBarId = optionalString(product.barragemId);
      const pSnisb = normalizeText(product.codigoSnisb);
      const pBarName = normalizeText(product.barragemNome);
      return (
        (pBarId && pBarId === barId) ||
        (barSnisbNorm && pSnisb && pSnisb === barSnisbNorm) ||
        (barNameNorm && pBarName && pBarName === barNameNorm)
      );
    });

    const matchingRts = consolidatedRts.filter((rt) => {
      const arts = Array.isArray(rt.artsVinculadas) ? rt.artsVinculadas : [];
      return arts.some(
        (a: any) =>
          (a.barragemId && a.barragemId === barId) ||
          (barNameNorm && normalizeText(a.barragemNome) === barNameNorm)
      );
    });

    const processosSet = new Set<string>();
    const barProc = normalizeProcessToken(bar.processoReferencia);
    if (barProc) processosSet.add(barProc);
    let authoredByMe = false;
    let notificaCount = 0;
    let classificaCount = 0;
    let fiscalizaCount = 0;

    for (const item of matchingProducts) {
      const proc = normalizeProcessToken(item.product.processo);
      if (proc) processosSet.add(proc);
      if (item.authoredByMe) authoredByMe = true;
      if (item.systemId === 'NOTIFICA') notificaCount += 1;
      else if (item.systemId === 'CLASSIFICA') classificaCount += 1;
      else if (item.systemId === 'FISCALIZA') fiscalizaCount += 1;
    }

    const motivos: CadastroVinculoItem[] = [];
    if (linkedEmp || barEmpId || bar.empreendedorNome) {
      motivos.push({
        tipo: 'empreendedor',
        label: 'Empreendedor vinculado',
        quantidade: 1,
        detalhe: linkedEmp?.nome || bar.empreendedorNome || `ID ${barEmpId}`,
      });
    }
    if (matchingRts.length > 0) {
      motivos.push({
        tipo: 'rt_art',
        label: 'RT / ART vinculada',
        quantidade: matchingRts.length,
        detalhe: `${matchingRts.length} responsável(is) técnico(s)`,
      });
    }
    if (notificaCount > 0) {
      motivos.push({
        tipo: 'documento_notifica',
        label: 'Documentos no Notifica',
        quantidade: notificaCount,
        detalhe: `${notificaCount} parecer/ofício/notificação`,
      });
    }
    if (classificaCount > 0) {
      motivos.push({
        tipo: 'documento_classifica',
        label: 'Documentos no Classifica',
        quantidade: classificaCount,
        detalhe: `${classificaCount} classificação(ões)/portaria(s)`,
      });
    }
    if (fiscalizaCount > 0) {
      motivos.push({
        tipo: 'documento_fiscaliza',
        label: 'Documentos no Fiscaliza',
        quantidade: fiscalizaCount,
        detalhe: `${fiscalizaCount} fiscalização(ões)/vistoria(s)`,
      });
    }
    if (processosSet.size > 0) {
      motivos.push({
        tipo: 'processo',
        label: 'Processos administrativos',
        quantidade: processosSet.size,
        detalhe: Array.from(processosSet).slice(0, 3).join(', '),
      });
    }

    const vinculos = buildVinculoSummary(motivos);
    const maskedEmpDoc = bar.empreendedorCpfCnpj
      ? includeFullDoc
        ? String(bar.empreendedorCpfCnpj)
        : deps.maskCpfCnpjValue(String(bar.empreendedorCpfCnpj))
      : undefined;

    const camposEditable: Record<string, string> = {
      nomeBarragem: String(bar.nomeBarragem || ''),
      empreendimento: String(bar.empreendimento || ''),
      car: String(bar.car || ''),
      codigoSnisb: String(bar.codigoSnisb || ''),
      processoReferencia: String(bar.processoReferencia || ''),
      municipio: String(bar.municipio || ''),
      uf: String(bar.uf || ''),
      cursoAguaBarrado: String(bar.cursoAguaBarrado || ''),
      usoPreponderante: String(bar.usoPreponderante || ''),
      situacaoEmpreendimento: String(bar.situacaoEmpreendimento || ''),
      tipoBarragem: String(bar.tipoBarragem || ''),
      altura: String(bar.altura || ''),
      volume: String(bar.volume || ''),
      classificacaoDPA: String(bar.classificacaoDPA || ''),
      classificacaoCRI: String(bar.classificacaoCRI || ''),
    };

    return {
      id: barId,
      tipoCadastro: 'barragem',
      titulo: String(bar.nomeBarragem || bar.empreendimento || barId),
      subtitulo: [bar.municipio, bar.uf, bar.codigoSnisb ? `SNISB ${bar.codigoSnisb}` : '']
        .filter(Boolean)
        .join(' · '),
      fonteOficial: bar.sourceSystem === 'ADMINISTRA' ? 'ADMINISTRA' : 'DERIVADO_NOTIFICA',
      sourceSystem: bar.sourceSystem || 'NOTIFICA',
      vinculoComUsuario: authoredByMe,
      processosRelacionados: Array.from(processosSet),
      documentosRelacionadosCount: matchingProducts.length,
      vinculos,
      exclusaoPermitidaPorVinculo: !vinculos.vinculado,
      exclusaoMotivoBloqueio: formatBlockedDeletionReason(vinculos),
      camposEditable,
      nomeBarragem: String(bar.nomeBarragem || ''),
      empreendimento: optionalString(bar.empreendimento),
      empreendedorId: linkedEmp?.id || barEmpId,
      empreendedorNome: linkedEmp?.nome || optionalString(bar.empreendedorNome),
      empreendedorCpfCnpj: maskedEmpDoc,
      car: optionalString(bar.car),
      codigoSnisb: optionalString(bar.codigoSnisb),
      processoReferencia: optionalString(bar.processoReferencia),
      municipio: optionalString(bar.municipio),
      uf: optionalString(bar.uf),
      cursoAguaBarrado: optionalString(bar.cursoAguaBarrado),
      usoPreponderante: optionalString(bar.usoPreponderante),
      situacaoEmpreendimento: optionalString(bar.situacaoEmpreendimento),
      tipoBarragem: optionalString(bar.tipoBarragem),
      altura: optionalString(bar.altura),
      volume: optionalString(bar.volume),
      classificacaoDPA: optionalString(bar.classificacaoDPA),
      classificacaoCRI: optionalString(bar.classificacaoCRI),
    };
  });

  // Derive Empreendimentos from barragens and documents
  const empreendimentosMap = new Map<
    string,
    {
      id: string;
      nomeEmpreendimento: string;
      car?: string;
      municipio?: string;
      uf?: string;
      empreendedorId?: string;
      empreendedorNome?: string;
      situacao?: string;
      fromAdministra: boolean;
      barragensNomes: Set<string>;
      processos: Set<string>;
      notificaCount: number;
      classificaCount: number;
      fiscalizaCount: number;
      authoredByMe: boolean;
    }
  >();

  const registerEmpreendimento = (input: {
    nome?: string;
    car?: string;
    municipio?: string;
    uf?: string;
    empreendedorId?: string;
    empreendedorNome?: string;
    situacao?: string;
    fromAdministra: boolean;
    barragemNome?: string;
    processo?: string;
    systemId?: 'ADMINISTRA' | 'NOTIFICA' | 'CLASSIFICA' | 'FISCALIZA';
    authoredByMe?: boolean;
  }) => {
    const nome = optionalString(input.nome);
    const car = optionalString(input.car);
    if (!nome && !car) return;
    const carKey = normalizeCar(car);
    const nameKey = normalizeText(nome);
    const munKey = normalizeText(input.municipio);
    const key = carKey ? `car:${carKey}` : `nome:${nameKey}:${munKey}`;

    const existing = empreendimentosMap.get(key);
    if (!existing) {
      empreendimentosMap.set(key, {
        id: carKey ? `empd_car_${carKey}` : `empd_${nameKey.replace(/[^a-z0-9]+/g, '_')}`,
        nomeEmpreendimento: nome || `Imóvel Rural CAR ${car}`,
        car,
        municipio: optionalString(input.municipio),
        uf: optionalString(input.uf) || 'MT',
        empreendedorId: optionalString(input.empreendedorId),
        empreendedorNome: optionalString(input.empreendedorNome),
        situacao: optionalString(input.situacao),
        fromAdministra: input.fromAdministra,
        barragensNomes: new Set(input.barragemNome ? [input.barragemNome] : []),
        processos: new Set(input.processo ? [input.processo] : []),
        notificaCount: input.systemId === 'NOTIFICA' ? 1 : 0,
        classificaCount: input.systemId === 'CLASSIFICA' ? 1 : 0,
        fiscalizaCount: input.systemId === 'FISCALIZA' ? 1 : 0,
        authoredByMe: Boolean(input.authoredByMe),
      });
      return;
    }

    if (input.fromAdministra) existing.fromAdministra = true;
    if (!existing.car && car) existing.car = car;
    if (!existing.municipio && input.municipio) existing.municipio = input.municipio;
    if (!existing.empreendedorId && input.empreendedorId) {
      existing.empreendedorId = input.empreendedorId;
    }
    if (!existing.empreendedorNome && input.empreendedorNome) {
      existing.empreendedorNome = input.empreendedorNome;
    }
    if (!existing.situacao && input.situacao) existing.situacao = input.situacao;
    if (input.barragemNome) existing.barragensNomes.add(input.barragemNome);
    if (input.processo) existing.processos.add(input.processo);
    if (input.systemId === 'NOTIFICA') existing.notificaCount += 1;
    if (input.systemId === 'CLASSIFICA') existing.classificaCount += 1;
    if (input.systemId === 'FISCALIZA') existing.fiscalizaCount += 1;
    if (input.authoredByMe) existing.authoredByMe = true;
  };

  for (const bar of barragensView) {
    registerEmpreendimento({
      nome: bar.empreendimento || (bar.car ? bar.nomeBarragem : undefined),
      car: bar.car,
      municipio: bar.municipio,
      uf: bar.uf,
      empreendedorId: bar.empreendedorId,
      empreendedorNome: bar.empreendedorNome,
      situacao: bar.situacaoEmpreendimento,
      fromAdministra: bar.fonteOficial === 'ADMINISTRA',
      barragemNome: bar.nomeBarragem,
      processo: bar.processoReferencia,
    });
  }

  for (const item of allProducts) {
    const row = item.row || {};
    const product = item.product;
    registerEmpreendimento({
      nome:
        optionalString(row.empreendimento) ??
        optionalString(row.nome_fantasia) ??
        optionalString(row.nomeFantasia) ??
        optionalString(row.localizacao_empreendimento) ??
        optionalString(row.localizacaoEmpreendimento),
      car: optionalString(row.car_mt ?? row.carMt ?? row.num_car_mt ?? row.car),
      municipio: optionalString(product.municipio),
      uf: optionalString(row.uf ?? row.uf_correspondencia),
      empreendedorId: optionalString(product.empreendedorId),
      empreendedorNome: optionalString(product.empreendedorNome),
      situacao: optionalString(row.situacao_empreendimento ?? row.situacaoEmpreendimento),
      fromAdministra: false,
      barragemNome: optionalString(product.barragemNome),
      processo: optionalString(product.processo),
      systemId: item.systemId,
      authoredByMe: item.authoredByMe,
    });
  }

  const empreendimentosView: EmpreendimentoCadastroView[] = Array.from(
    empreendimentosMap.values()
  ).map((empd) => {
    const barragensArr = Array.from(empd.barragensNomes);
    // Also count matching products across barragens/CAR
    const procs = new Set(empd.processos);
    let notificaCount = empd.notificaCount;
    let classificaCount = empd.classificaCount;
    let fiscalizaCount = empd.fiscalizaCount;
    let authoredByMe = empd.authoredByMe;

    for (const bar of barragensView) {
      const sameCar = empd.car && bar.car && normalizeCar(empd.car) === normalizeCar(bar.car);
      const sameName =
        bar.empreendimento &&
        normalizeText(bar.empreendimento) === normalizeText(empd.nomeEmpreendimento);
      if (sameCar || sameName) {
        if (bar.nomeBarragem && !empd.barragensNomes.has(bar.nomeBarragem)) {
          barragensArr.push(bar.nomeBarragem);
        }
        bar.processosRelacionados.forEach((p) => procs.add(p));
        if (bar.vinculoComUsuario) authoredByMe = true;
        for (const m of bar.vinculos.motivos) {
          if (m.tipo === 'documento_notifica') notificaCount = Math.max(notificaCount, m.quantidade);
          if (m.tipo === 'documento_classifica') classificaCount = Math.max(classificaCount, m.quantidade);
          if (m.tipo === 'documento_fiscaliza') fiscalizaCount = Math.max(fiscalizaCount, m.quantidade);
        }
      }
    }

    const motivos: CadastroVinculoItem[] = [];
    if (barragensArr.length > 0) {
      motivos.push({
        tipo: 'barragem',
        label: 'Barragens vinculadas',
        quantidade: barragensArr.length,
        detalhe: barragensArr.slice(0, 3).join(', '),
      });
    }
    if (empd.empreendedorId || empd.empreendedorNome) {
      motivos.push({
        tipo: 'empreendedor',
        label: 'Empreendedor vinculado',
        quantidade: 1,
        detalhe: empd.empreendedorNome || `ID ${empd.empreendedorId}`,
      });
    }
    if (notificaCount > 0) {
      motivos.push({
        tipo: 'documento_notifica',
        label: 'Documentos no Notifica',
        quantidade: notificaCount,
        detalhe: `${notificaCount} documento(s)`,
      });
    }
    if (classificaCount > 0) {
      motivos.push({
        tipo: 'documento_classifica',
        label: 'Documentos no Classifica',
        quantidade: classificaCount,
        detalhe: `${classificaCount} documento(s)`,
      });
    }
    if (fiscalizaCount > 0) {
      motivos.push({
        tipo: 'documento_fiscaliza',
        label: 'Documentos no Fiscaliza',
        quantidade: fiscalizaCount,
        detalhe: `${fiscalizaCount} documento(s)`,
      });
    }
    if (procs.size > 0) {
      motivos.push({
        tipo: 'processo',
        label: 'Processos administrativos',
        quantidade: procs.size,
        detalhe: Array.from(procs).slice(0, 3).join(', '),
      });
    }

    const vinculos = buildVinculoSummary(motivos);
    return {
      id: empd.id,
      tipoCadastro: 'empreendimento',
      titulo: empd.nomeEmpreendimento,
      subtitulo: [empd.municipio, empd.uf, empd.car ? `CAR ${empd.car}` : '']
        .filter(Boolean)
        .join(' · '),
      fonteOficial: empd.fromAdministra ? 'DERIVADO_ADMINISTRA' : 'DERIVADO_NOTIFICA',
      sourceSystem: empd.fromAdministra ? 'ADMINISTRA' : 'NOTIFICA',
      vinculoComUsuario: authoredByMe,
      processosRelacionados: Array.from(procs),
      documentosRelacionadosCount: notificaCount + classificaCount + fiscalizaCount,
      vinculos,
      exclusaoPermitidaPorVinculo: !vinculos.vinculado,
      exclusaoMotivoBloqueio: formatBlockedDeletionReason(vinculos),
      camposEditable: {
        nomeEmpreendimento: empd.nomeEmpreendimento,
        car: empd.car || '',
        municipio: empd.municipio || '',
        uf: empd.uf || '',
        situacao: empd.situacao || '',
      },
      nomeEmpreendimento: empd.nomeEmpreendimento,
      car: empd.car,
      municipio: empd.municipio,
      uf: empd.uf,
      empreendedorId: empd.empreendedorId,
      empreendedorNome: empd.empreendedorNome,
      barragensVinculadasNomes: barragensArr,
      situacao: empd.situacao,
    };
  });

  // Build Empreendedores view items
  const empreendedoresView: EmpreendedorCadastroView[] = consolidatedEmps.map((emp) => {
    const empId = String(emp.id);
    const empDocNorm = normalizeDigits(emp.cpfCnpjNormalizado || emp.cpfCnpj);
    const empNameNorm = normalizeText(emp.nome);

    const linkedBars = barragensView.filter(
      (b) =>
        (b.empreendedorId && b.empreendedorId === empId) ||
        (empDocNorm && normalizeDigits(b.empreendedorCpfCnpj) === empDocNorm) ||
        (empNameNorm && normalizeText(b.empreendedorNome) === empNameNorm)
    );

    const matchingProducts = allProducts.filter(({ product }) => {
      const pEmpId = optionalString(product.empreendedorId);
      const pDoc = normalizeDigits(product.empreendedorCpfCnpj);
      const pName = normalizeText(product.empreendedorNome);
      return (
        (pEmpId && pEmpId === empId) ||
        (empDocNorm && pDoc === empDocNorm) ||
        (empNameNorm && pName === empNameNorm)
      );
    });

    const processosSet = new Set<string>();
    let authoredByMe = false;
    let notificaCount = 0;
    let classificaCount = 0;
    let fiscalizaCount = 0;

    for (const bar of linkedBars) {
      bar.processosRelacionados.forEach((p) => processosSet.add(p));
      if (bar.vinculoComUsuario) authoredByMe = true;
    }
    for (const item of matchingProducts) {
      const proc = normalizeProcessToken(item.product.processo);
      if (proc) processosSet.add(proc);
      if (item.authoredByMe) authoredByMe = true;
      if (item.systemId === 'NOTIFICA') notificaCount += 1;
      else if (item.systemId === 'CLASSIFICA') classificaCount += 1;
      else if (item.systemId === 'FISCALIZA') fiscalizaCount += 1;
    }

    const motivos: CadastroVinculoItem[] = [];
    if (linkedBars.length > 0) {
      motivos.push({
        tipo: 'barragem',
        label: 'Barragens vinculadas',
        quantidade: linkedBars.length,
        detalhe: linkedBars.map((b) => b.nomeBarragem).slice(0, 3).join(', '),
      });
    }
    if (notificaCount > 0) {
      motivos.push({
        tipo: 'documento_notifica',
        label: 'Documentos no Notifica',
        quantidade: notificaCount,
        detalhe: `${notificaCount} parecer/ofício/notificação`,
      });
    }
    if (classificaCount > 0) {
      motivos.push({
        tipo: 'documento_classifica',
        label: 'Documentos no Classifica',
        quantidade: classificaCount,
        detalhe: `${classificaCount} documento(s)`,
      });
    }
    if (fiscalizaCount > 0) {
      motivos.push({
        tipo: 'documento_fiscaliza',
        label: 'Documentos no Fiscaliza',
        quantidade: fiscalizaCount,
        detalhe: `${fiscalizaCount} documento(s)`,
      });
    }
    if (processosSet.size > 0) {
      motivos.push({
        tipo: 'processo',
        label: 'Processos administrativos',
        quantidade: processosSet.size,
        detalhe: Array.from(processosSet).slice(0, 3).join(', '),
      });
    }

    const vinculos = buildVinculoSummary(motivos);
    const rawCpfCnpj = String(emp.cpfCnpj || '');
    const visibleCpfCnpj = includeFullDoc
      ? rawCpfCnpj
      : deps.maskCpfCnpjValue(rawCpfCnpj, empDocNorm) || (rawCpfCnpj ? '***' : '');
    const visibleCpfNorm = includeFullDoc ? empDocNorm : '';

    return {
      id: empId,
      tipoCadastro: 'empreendedor',
      titulo: String(emp.nome || empId),
      subtitulo: [visibleCpfCnpj, emp.municipio, emp.uf].filter(Boolean).join(' · '),
      fonteOficial: emp.sourceSystem === 'ADMINISTRA' ? 'ADMINISTRA' : 'DERIVADO_NOTIFICA',
      sourceSystem: emp.sourceSystem || 'NOTIFICA',
      vinculoComUsuario: authoredByMe,
      processosRelacionados: Array.from(processosSet),
      documentosRelacionadosCount: matchingProducts.length,
      vinculos,
      exclusaoPermitidaPorVinculo: !vinculos.vinculado,
      exclusaoMotivoBloqueio: formatBlockedDeletionReason(vinculos),
      camposEditable: {
        nome: String(emp.nome || ''),
        cpfCnpj: visibleCpfCnpj,
        telefone: String(emp.telefone || ''),
        email: String(emp.email || ''),
        logradouro: String(emp.logradouro || ''),
        numero: String(emp.numero || ''),
        complemento: String(emp.complemento || ''),
        bairro: String(emp.bairro || ''),
        municipio: String(emp.municipio || ''),
        uf: String(emp.uf || ''),
        cep: String(emp.cep || ''),
        carMt: String(emp.carMt || ''),
      },
      nome: String(emp.nome || ''),
      tipoPessoa: emp.tipoPessoa === 'CNPJ' ? 'CNPJ' : 'CPF',
      cpfCnpj: visibleCpfCnpj,
      cpfCnpjNormalizado: visibleCpfNorm,
      telefone: optionalString(emp.telefone),
      email: optionalString(emp.email),
      logradouro: optionalString(emp.logradouro),
      numero: optionalString(emp.numero),
      complemento: optionalString(emp.complemento),
      bairro: optionalString(emp.bairro),
      municipio: optionalString(emp.municipio),
      uf: optionalString(emp.uf),
      cep: optionalString(emp.cep),
      carMt: optionalString(emp.carMt),
    };
  });

  // Build RTs view items
  const rtsView: ResponsavelTecnicoCadastroView[] = consolidatedRts.map((rt) => {
    const rtId = String(rt.id);
    const rtNameNorm = normalizeText(rt.nome);
    const arts = Array.isArray(rt.artsVinculadas) ? rt.artsVinculadas : [];

    const matchingProducts = allProducts.filter(({ row, product }) => {
      const pRtId = optionalString(row.responsavel_tecnico_id);
      const pRtIds = String(row.responsavel_tecnico_ids ?? '')
        .split(/[|;,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const pRtNames = [
        row.responsavel_tecnico_nomes,
        row.responsavel_tecnico_nome,
        row.responsaveis_tecnicos,
        row.rt_nome,
        row.responsavel_tecnico,
      ]
        .filter(Boolean)
        .join(',');
      return (
        (pRtId && pRtId === rtId) ||
        pRtIds.includes(rtId) ||
        (rtNameNorm && normalizeText(pRtNames).includes(rtNameNorm)) ||
        arts.some((a: any) => a.barragemId && product.barragemId === a.barragemId)
      );
    });

    const processosSet = new Set<string>();
    let authoredByMe = false;
    let notificaCount = 0;
    let classificaCount = 0;
    let fiscalizaCount = 0;

    for (const a of arts) {
      const p = normalizeProcessToken(a.processo);
      if (p) processosSet.add(p);
    }
    for (const item of matchingProducts) {
      const proc = normalizeProcessToken(item.product.processo);
      if (proc) processosSet.add(proc);
      if (item.authoredByMe) authoredByMe = true;
      if (item.systemId === 'NOTIFICA') notificaCount += 1;
      else if (item.systemId === 'CLASSIFICA') classificaCount += 1;
      else if (item.systemId === 'FISCALIZA') fiscalizaCount += 1;
    }

    const motivos: CadastroVinculoItem[] = [];
    if (arts.length > 0 || optionalString(rt.art)) {
      motivos.push({
        tipo: 'rt_art',
        label: 'ART(s) vinculada(s)',
        quantidade: Math.max(1, arts.length),
        detalhe: arts[0]?.art || String(rt.art || ''),
      });
    }
    if (notificaCount > 0) {
      motivos.push({
        tipo: 'documento_notifica',
        label: 'Documentos no Notifica',
        quantidade: notificaCount,
        detalhe: `${notificaCount} documento(s)`,
      });
    }
    if (classificaCount > 0) {
      motivos.push({
        tipo: 'documento_classifica',
        label: 'Documentos no Classifica',
        quantidade: classificaCount,
        detalhe: `${classificaCount} documento(s)`,
      });
    }
    if (fiscalizaCount > 0) {
      motivos.push({
        tipo: 'documento_fiscaliza',
        label: 'Documentos no Fiscaliza',
        quantidade: fiscalizaCount,
        detalhe: `${fiscalizaCount} documento(s)`,
      });
    }
    if (processosSet.size > 0) {
      motivos.push({
        tipo: 'processo',
        label: 'Processos administrativos',
        quantidade: processosSet.size,
        detalhe: Array.from(processosSet).slice(0, 3).join(', '),
      });
    }

    const vinculos = buildVinculoSummary(motivos);
    const visibleCpf = rt.cpf
      ? includeFullDoc
        ? String(rt.cpf)
        : deps.maskCpfCnpjValue(String(rt.cpf))
      : undefined;

    return {
      id: rtId,
      tipoCadastro: 'responsavel_tecnico',
      titulo: String(rt.nome || rtId),
      subtitulo: [
        rt.registroProfissional ? `Registro ${rt.registroProfissional}` : '',
        rt.formacaoProfissional || '',
        rt.art ? `ART ${rt.art}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      fonteOficial: rt.sourceSystem === 'ADMINISTRA' ? 'ADMINISTRA' : 'DERIVADO_NOTIFICA',
      sourceSystem: rt.sourceSystem || 'NOTIFICA',
      vinculoComUsuario: authoredByMe,
      processosRelacionados: Array.from(processosSet),
      documentosRelacionadosCount: matchingProducts.length,
      vinculos,
      exclusaoPermitidaPorVinculo: !vinculos.vinculado,
      exclusaoMotivoBloqueio: formatBlockedDeletionReason(vinculos),
      camposEditable: {
        nome: String(rt.nome || ''),
        registroProfissional: String(rt.registroProfissional || ''),
        formacaoProfissional: String(rt.formacaoProfissional || ''),
        cpf: visibleCpf || '',
        telefone: String(rt.telefone || ''),
        email: String(rt.email || ''),
      },
      nome: String(rt.nome || ''),
      registroProfissional: optionalString(rt.registroProfissional),
      formacaoProfissional: optionalString(rt.formacaoProfissional),
      cpf: visibleCpf,
      telefone: optionalString(rt.telefone),
      email: optionalString(rt.email),
      art: optionalString(rt.art),
      artsCount: arts.length,
    };
  });

  return {
    empreendedores: empreendedoresView,
    empreendimentos: empreendimentosView,
    responsaveisTecnicos: rtsView,
    barragens: barragensView,
    diagnostics: {
      administraConfigured: deps.isAdministraConfigured(),
      administraReachable,
      administraErrorCode,
      notificaConfigured: Boolean(notificaCfg),
      classificaConfigured: Boolean(classificaCfg),
      fiscalizaConfigured: Boolean(fiscalizaCfg),
    },
  };
}

function filterByEscopo<T extends CadastroBaseItem>(
  items: T[],
  escopo: CadastroEscopo
): T[] {
  if (escopo === 'meus') {
    return items.filter((item) => item.vinculoComUsuario);
  }
  if (escopo === 'processos') {
    return items.filter(
      (item) =>
        item.vinculoComUsuario ||
        item.processosRelacionados.length > 0 ||
        item.documentosRelacionadosCount > 0
    );
  }
  return items;
}

function filterByQuery<T extends AnyCadastroView>(
  items: T[],
  query: string,
  includeFullDoc: boolean
): T[] {
  const q = normalizeText(query);
  if (!q) return items;
  const digits = normalizeDigits(query);

  return items.filter((item) => {
    const parts: string[] = [
      item.id,
      item.titulo,
      item.subtitulo,
      ...item.processosRelacionados,
    ];
    if (item.tipoCadastro === 'empreendedor') {
      parts.push(item.nome, item.municipio || '', item.carMt || '');
      if (includeFullDoc) parts.push(item.cpfCnpj, item.cpfCnpjNormalizado);
    } else if (item.tipoCadastro === 'empreendimento') {
      parts.push(
        item.nomeEmpreendimento,
        item.car || '',
        item.municipio || '',
        item.empreendedorNome || '',
        ...item.barragensVinculadasNomes
      );
    } else if (item.tipoCadastro === 'responsavel_tecnico') {
      parts.push(
        item.nome,
        item.registroProfissional || '',
        item.formacaoProfissional || '',
        item.art || ''
      );
      if (includeFullDoc && item.cpf) parts.push(item.cpf);
    } else if (item.tipoCadastro === 'barragem') {
      parts.push(
        item.nomeBarragem,
        item.empreendimento || '',
        item.empreendedorNome || '',
        item.car || '',
        item.codigoSnisb || '',
        item.municipio || ''
      );
      if (includeFullDoc && item.empreendedorCpfCnpj) {
        parts.push(item.empreendedorCpfCnpj);
      }
    }

    const haystack = normalizeText(parts.filter(Boolean).join(' '));
    if (haystack.includes(q)) return true;
    if (includeFullDoc && digits.length >= 3) {
      const digitHaystack = parts.map((p) => normalizeDigits(p)).join(' ');
      if (digitHaystack.includes(digits)) return true;
    }
    return false;
  });
}

function findTargetCadastro(
  dataset: Awaited<ReturnType<typeof buildCadastrosDataset>>,
  tipoCadastro: CadastroEntityKind,
  registroId: string
): AnyCadastroView | null {
  const pool: AnyCadastroView[] =
    tipoCadastro === 'empreendedor'
      ? dataset.empreendedores
      : tipoCadastro === 'empreendimento'
        ? dataset.empreendimentos
        : tipoCadastro === 'responsavel_tecnico'
          ? dataset.responsaveisTecnicos
          : dataset.barragens;
  return pool.find((item) => item.id === registroId) || null;
}

function sanitizeOutboxSummaryForUi(
  row: AdministraOutboxRecord,
  includeFullDoc: boolean,
  maskCpfCnpjValue: (raw?: string, digitsHint?: string) => string | undefined
) {
  const rawDados =
    row.payload && isPlainObject(row.payload.dados)
      ? (row.payload.dados as Record<string, unknown>)
      : {};
  const cpfCnpjRaw = optionalString(rawDados.cpf_cnpj);
  const cpfCnpjVisible = cpfCnpjRaw
    ? includeFullDoc
      ? cpfCnpjRaw
      : maskCpfCnpjValue(cpfCnpjRaw) || '***'
    : undefined;

  return {
    id: row.id,
    operacao: row.operacao,
    entidadeTipo: row.entidade_tipo,
    estado: row.estado,
    solicitanteNome: row.solicitante_nome,
    solicitanteRole: row.solicitante_role,
    referenciaExterna: row.referencia_externa,
    entidadeNome: optionalString(rawDados.nome),
    cpfCnpj: cpfCnpjVisible,
    entidadeIdRetorno: row.entidade_id_retorno,
    solicitacaoIdRetorno: row.solicitacao_id_retorno,
    respostaCodigo: row.resposta_codigo,
    ultimoErro: row.ultimo_erro,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    processadoEm: row.processado_em,
  };
}

export function createEcosystemCadastrosRouter(deps: EcosystemCadastrosDeps) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const authUser = deps.getSessionIdentity(req);
    if (!authUser) {
      return res.status(401).json({
        ok: false,
        error: 'Usuário não autenticado.',
      });
    }

    const rawEscopo = String(req.query.escopo || 'processos')
      .trim()
      .toLowerCase() as CadastroEscopo;
    const escopo: CadastroEscopo = VALID_ESCOPOS.has(rawEscopo)
      ? rawEscopo
      : 'processos';
    const query = String(req.query.q || '').trim();
    const includeFullDoc = deps.canViewFullDocument(req);
    const canRequestChanges =
      authUser.perfil === 'Administrador' || authUser.perfil === 'Analista';

    const dataset = await buildCadastrosDataset(req, authUser, deps);

    const empreendedores = filterByQuery(
      filterByEscopo(dataset.empreendedores, escopo),
      query,
      includeFullDoc
    );
    const empreendimentos = filterByQuery(
      filterByEscopo(dataset.empreendimentos, escopo),
      query,
      includeFullDoc
    );
    const responsaveisTecnicos = filterByQuery(
      filterByEscopo(dataset.responsaveisTecnicos, escopo),
      query,
      includeFullDoc
    );
    const barragens = filterByQuery(
      filterByEscopo(dataset.barragens, escopo),
      query,
      includeFullDoc
    );

    return res.json({
      ok: true,
      escopo,
      usuario: {
        id: authUser.id,
        nome: deps.getAuthorDisplayName(authUser),
        perfil: authUser.perfil,
        podeSolicitarAlteracaoOuExclusao: canRequestChanges,
        documentoMascarado: !includeFullDoc,
      },
      totaisSemFiltroEscopo: {
        empreendedores: dataset.empreendedores.length,
        empreendimentos: dataset.empreendimentos.length,
        responsaveisTecnicos: dataset.responsaveisTecnicos.length,
        barragens: dataset.barragens.length,
      },
      empreendedores,
      empreendimentos,
      responsaveisTecnicos,
      barragens,
      diagnostics: dataset.diagnostics,
      capacidades: {
        fonteOficial: 'ADMINISTRA',
        consultaCadastros: true,
        cadastroEmpreendedorHabilitado: true,
        solicitacaoAlteracaoHabilitada: false,
        solicitacaoExclusaoHabilitada: false,
        acompanhamentoSolicitacoesHabilitado: false,
        exclusaoDiretaPermitida: false,
        alteracaoDiretaPermitida: false,
        statusesAcompanhamentoEsperados: [...SOLICITACAO_LIFECYCLE_STAGES],
        bloqueios: ECOSYSTEM_CADASTROS_BLOCKERS,
      },
    });
  });

  router.get('/solicitacoes', async (req, res) => {
    const authUser = deps.getSessionIdentity(req);
    if (!authUser) {
      return res.status(401).json({
        ok: false,
        error: 'Usuário não autenticado.',
      });
    }

    const includeFullDoc = deps.canViewFullDocument(req);
    let outboxEmpreendedor: Array<ReturnType<typeof sanitizeOutboxSummaryForUi>> =
      [];
    let outboxDisponivel = false;

    if (authUser.perfil !== 'Visualizador') {
      try {
        const store = deps.getOutboxStore
          ? deps.getOutboxStore()
          : createSupabaseAdministraOutboxStore({
              fetchImpl: deps.outboxFetchImpl,
            });
        const rows = await store.listRecent({
          limit: 30,
          solicitanteUserId:
            authUser.perfil === 'Administrador' ? undefined : authUser.id,
        });
        outboxDisponivel = true;
        outboxEmpreendedor = rows.map((row) =>
          sanitizeOutboxSummaryForUi(row, includeFullDoc, deps.maskCpfCnpjValue)
        );
      } catch {
        outboxDisponivel = false;
        outboxEmpreendedor = [];
      }
    }

    return res.json({
      ok: true,
      supported: false,
      code: 'ADMINISTRA_SOLICITACOES_CONTRACT_UNAVAILABLE',
      message:
        'O acompanhamento oficial de solicitações de alteração e exclusão ainda não possui contrato S2S no Administra nem tabela persistida no Notifica.',
      statusesOficiais: [...SOLICITACAO_LIFECYCLE_STAGES],
      items: [],
      outboxEmpreendedorDisponivel: outboxDisponivel,
      outboxEmpreendedor,
      bloqueios: ECOSYSTEM_CADASTROS_BLOCKERS,
    });
  });

  router.post('/solicitacao-alteracao', async (req, res) => {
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
        error:
          'Apenas Analista ou Administrador pode solicitar alterações cadastrais.',
      });
    }

    const body = isPlainObject(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_BODY',
        error: 'Corpo da requisição deve ser um objeto JSON.',
      });
    }

    const tipoCadastro = String(body.tipoCadastro || '').trim() as CadastroEntityKind;
    if (!VALID_ENTITY_KINDS.has(tipoCadastro)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_ENTITY_TYPE',
        error:
          'Tipo de cadastro inválido. Utilize empreendedor, empreendimento, responsavel_tecnico ou barragem.',
      });
    }

    const registroId = String(body.registroId || '').trim();
    if (!registroId) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_RECORD_ID',
        error: 'Informe o identificador do registro afetado.',
      });
    }

    const justificativa = String(body.justificativa || '').trim();
    if (justificativa.length < 5) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_JUSTIFICATION',
        error:
          'Informe uma justificativa técnica com ao menos 5 caracteres para a solicitação de alteração.',
      });
    }

    const alteracoes = isPlainObject(body.alteracoesPropostas)
      ? body.alteracoesPropostas
      : null;
    if (!alteracoes || Object.keys(alteracoes).length === 0) {
      return res.status(400).json({
        ok: false,
        code: 'EMPTY_CHANGES',
        error: 'Informe ao menos um campo com alteração proposta.',
      });
    }

    const allowedFields = EDITABLE_FIELDS_BY_KIND[tipoCadastro];
    const invalidFields = Object.keys(alteracoes).filter(
      (key) => !allowedFields.has(key)
    );
    if (invalidFields.length > 0) {
      return res.status(400).json({
        ok: false,
        code: 'FORBIDDEN_OR_UNKNOWN_FIELDS',
        error: `Campo(s) não permitido(s) para ${tipoCadastro}: ${invalidFields.join(', ')}.`,
      });
    }

    const dataset = await buildCadastrosDataset(req, authUser, deps);
    const target = findTargetCadastro(dataset, tipoCadastro, registroId);
    if (!target) {
      return res.status(404).json({
        ok: false,
        code: 'CADASTRO_NOT_FOUND',
        error:
          'Registro não encontrado entre os cadastros consultáveis pela sessão atual.',
      });
    }

    const effectiveChanges: Record<string, { anterior: string; proposto: string }> =
      {};
    for (const [key, rawNext] of Object.entries(alteracoes)) {
      const nextVal = String(rawNext ?? '').trim();
      const prevVal = String(target.camposEditable[key] ?? '').trim();
      if (nextVal !== prevVal) {
        effectiveChanges[key] = { anterior: prevVal, proposto: nextVal };
      }
    }

    if (Object.keys(effectiveChanges).length === 0) {
      return res.status(400).json({
        ok: false,
        code: 'NO_EFFECTIVE_DIFF',
        error:
          'Os valores propostos são iguais aos dados atuais do registro. Altere ao menos um campo.',
      });
    }

    return res.status(409).json({
      ok: false,
      blocked: true,
      simulated: false,
      code: 'ADMINISTRA_ALTERACAO_UNAVAILABLE',
      error:
        'Solicitação validada, mas o envio e o fluxo oficial de alteração cadastral estão bloqueados: o Administra atualmente habilita apenas cadastrar_empreendedor no S2S-V2 e o Notifica ainda não possui persistência dedicada de solicitações/histórico.',
      solicitanteVerificado: {
        userId: authUser.id,
        nome: deps.getAuthorDisplayName(authUser),
        email: authUser.email,
        perfil: authUser.perfil,
        matricula: authUser.matricula ?? null,
      },
      registroAfetado: {
        id: target.id,
        tipoCadastro: target.tipoCadastro,
        titulo: target.titulo,
        fonteOficial: target.fonteOficial,
      },
      alteracoesPropostas: effectiveChanges,
      missingRequirements: ECOSYSTEM_CADASTROS_BLOCKERS,
    });
  });

  router.post('/solicitacao-exclusao', async (req, res) => {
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
        error:
          'Apenas Analista ou Administrador pode solicitar exclusão cadastral.',
      });
    }

    const body = isPlainObject(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_BODY',
        error: 'Corpo da requisição deve ser um objeto JSON.',
      });
    }

    const tipoCadastro = String(body.tipoCadastro || '').trim() as CadastroEntityKind;
    if (!VALID_ENTITY_KINDS.has(tipoCadastro)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_ENTITY_TYPE',
        error:
          'Tipo de cadastro inválido. Utilize empreendedor, empreendimento, responsavel_tecnico ou barragem.',
      });
    }

    const registroId = String(body.registroId || '').trim();
    if (!registroId) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_RECORD_ID',
        error: 'Informe o identificador do registro afetado.',
      });
    }

    const justificativa = String(body.justificativa || '').trim();
    if (justificativa.length < 5) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_JUSTIFICATION',
        error:
          'Informe uma justificativa técnica com ao menos 5 caracteres para solicitar a exclusão.',
      });
    }

    const dataset = await buildCadastrosDataset(req, authUser, deps);
    const target = findTargetCadastro(dataset, tipoCadastro, registroId);
    if (!target) {
      return res.status(404).json({
        ok: false,
        code: 'CADASTRO_NOT_FOUND',
        error:
          'Registro não encontrado entre os cadastros consultáveis pela sessão atual.',
      });
    }

    if (target.vinculos.vinculado) {
      return res.status(409).json({
        ok: false,
        blocked: true,
        simulated: false,
        vinculado: true,
        code: 'REGISTRO_VINCULADO_EXCLUSAO_BLOQUEADA',
        error: target.exclusaoMotivoBloqueio,
        vinculos: target.vinculos.motivos,
        registroAfetado: {
          id: target.id,
          tipoCadastro: target.tipoCadastro,
          titulo: target.titulo,
        },
      });
    }

    return res.status(409).json({
      ok: false,
      blocked: true,
      simulated: false,
      vinculado: false,
      code: 'ADMINISTRA_EXCLUSAO_UNAVAILABLE',
      error:
        'Nenhum vínculo local/federado foi identificado, mas a solicitação de exclusão não pode ser enviada: a operação desativar/exclusão está bloqueada no S2S-V2 e o Administra não possui endpoint oficial de pedido de exclusão nem verificação integral de vínculos.',
      solicitanteVerificado: {
        userId: authUser.id,
        nome: deps.getAuthorDisplayName(authUser),
        email: authUser.email,
        perfil: authUser.perfil,
        matricula: authUser.matricula ?? null,
      },
      registroAfetado: {
        id: target.id,
        tipoCadastro: target.tipoCadastro,
        titulo: target.titulo,
        fonteOficial: target.fonteOficial,
      },
      missingRequirements: ECOSYSTEM_CADASTROS_BLOCKERS,
    });
  });

  return router;
}
