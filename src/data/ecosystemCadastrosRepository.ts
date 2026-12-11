import { authFetch } from '../lib/supabase';

export type CadastroEntityKind =
  | 'empreendedor'
  | 'empreendimento'
  | 'responsavel_tecnico'
  | 'barragem';

export type CadastroEscopo = 'meus' | 'processos' | 'todos';

export type SolicitacaoLifecycleStatus =
  | 'enviada'
  | 'em_analise'
  | 'aprovada'
  | 'recusada';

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

export interface EcosystemCadastrosBlocker {
  codigo: string;
  titulo: string;
  detalhe: string;
  acaoNecessaria: string;
}

export interface EcosystemCadastrosResponse {
  ok: boolean;
  escopo: CadastroEscopo;
  usuario: {
    id: string;
    nome: string;
    perfil: 'Administrador' | 'Analista' | 'Visualizador';
    podeSolicitarAlteracaoOuExclusao: boolean;
    documentoMascarado: boolean;
  };
  totaisSemFiltroEscopo: {
    empreendedores: number;
    empreendimentos: number;
    responsaveisTecnicos: number;
    barragens: number;
  };
  empreendedores: EmpreendedorCadastroView[];
  empreendimentos: EmpreendimentoCadastroView[];
  responsaveisTecnicos: ResponsavelTecnicoCadastroView[];
  barragens: BarragemCadastroView[];
  diagnostics: {
    administraConfigured: boolean;
    administraReachable: boolean;
    administraErrorCode?: string;
    notificaConfigured: boolean;
    classificaConfigured: boolean;
    fiscalizaConfigured: boolean;
  };
  capacidades: {
    fonteOficial: 'ADMINISTRA';
    consultaCadastros: boolean;
    cadastroEmpreendedorHabilitado: boolean;
    solicitacaoAlteracaoHabilitada: boolean;
    solicitacaoExclusaoHabilitada: boolean;
    acompanhamentoSolicitacoesHabilitado: boolean;
    exclusaoDiretaPermitida: boolean;
    alteracaoDiretaPermitida: boolean;
    statusesAcompanhamentoEsperados: SolicitacaoLifecycleStatus[];
    bloqueios: EcosystemCadastrosBlocker[];
  };
}

export interface OutboxEmpreendedorSummary {
  id: string;
  operacao: string;
  entidadeTipo: string;
  estado: string;
  solicitanteNome: string;
  solicitanteRole: string;
  referenciaExterna: string;
  entidadeNome?: string;
  cpfCnpj?: string;
  entidadeIdRetorno?: string | null;
  solicitacaoIdRetorno?: string | null;
  respostaCodigo?: string | null;
  ultimoErro?: string | null;
  createdAt: string;
  updatedAt: string;
  processadoEm?: string | null;
}

export interface SolicitacaoCadastroTrackingItem {
  id: string;
  tipoSolicitacao: 'alteracao' | 'exclusao';
  tipoCadastro: CadastroEntityKind;
  registroId: string;
  registroTitulo: string;
  solicitanteNome: string;
  dataSolicitacao: string;
  status: SolicitacaoLifecycleStatus;
  justificativaSolicitante: string;
  justificativaDecisao?: string;
  alteracoesPropostas?: Record<string, { anterior: string; proposto: string }>;
  historicoStatus?: Array<{
    status: SolicitacaoLifecycleStatus;
    data: string;
    responsavel?: string;
    observacao?: string;
  }>;
}

export interface SolicitacoesCadastrosResponse {
  ok: boolean;
  supported: boolean;
  code: string;
  message: string;
  statusesOficiais: SolicitacaoLifecycleStatus[];
  items: SolicitacaoCadastroTrackingItem[];
  outboxEmpreendedorDisponivel: boolean;
  outboxEmpreendedor: OutboxEmpreendedorSummary[];
  bloqueios: EcosystemCadastrosBlocker[];
}

export interface SubmitSolicitacaoResponse {
  ok: boolean;
  httpStatus: number;
  blocked?: boolean;
  simulated?: boolean;
  vinculado?: boolean;
  code?: string;
  error?: string;
  vinculos?: CadastroVinculoItem[];
  solicitanteVerificado?: {
    userId: string;
    nome: string;
    perfil: string;
  };
  registroAfetado?: {
    id: string;
    tipoCadastro: CadastroEntityKind;
    titulo: string;
    fonteOficial?: string;
  };
  alteracoesPropostas?: Record<string, { anterior: string; proposto: string }>;
  missingRequirements?: EcosystemCadastrosBlocker[];
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchEcosystemCadastros(params: {
  escopo: CadastroEscopo;
  q?: string;
}): Promise<EcosystemCadastrosResponse> {
  const sp = new URLSearchParams();
  sp.set('escopo', params.escopo);
  if (params.q?.trim()) {
    sp.set('q', params.q.trim());
  }
  const res = await authFetch(`/api/ecosystem/cadastros?${sp.toString()}`);
  const data = await parseJsonSafe<EcosystemCadastrosResponse & { error?: string }>(res);
  if (!res.ok || !data) {
    throw new Error(
      data?.error || 'Não foi possível consultar os cadastros do ecossistema.'
    );
  }
  return data;
}

export async function fetchCadastroSolicitacoes(): Promise<SolicitacoesCadastrosResponse> {
  const res = await authFetch('/api/ecosystem/cadastros/solicitacoes');
  const data = await parseJsonSafe<SolicitacoesCadastrosResponse & { error?: string }>(res);
  if (!res.ok || !data) {
    throw new Error(
      data?.error || 'Não foi possível carregar o acompanhamento de solicitações.'
    );
  }
  return data;
}

export async function submitCadastroAlteracao(input: {
  tipoCadastro: CadastroEntityKind;
  registroId: string;
  justificativa: string;
  alteracoesPropostas: Record<string, string>;
}): Promise<SubmitSolicitacaoResponse> {
  const res = await authFetch('/api/ecosystem/cadastros/solicitacao-alteracao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafe<Omit<SubmitSolicitacaoResponse, 'httpStatus'>>(res);
  return {
    ok: res.ok && Boolean(data?.ok),
    httpStatus: res.status,
    ...(data || {
      error: 'Falha ao enviar solicitação de alteração.',
    }),
  };
}

export async function submitCadastroExclusao(input: {
  tipoCadastro: CadastroEntityKind;
  registroId: string;
  justificativa: string;
}): Promise<SubmitSolicitacaoResponse> {
  const res = await authFetch('/api/ecosystem/cadastros/solicitacao-exclusao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafe<Omit<SubmitSolicitacaoResponse, 'httpStatus'>>(res);
  return {
    ok: res.ok && Boolean(data?.ok),
    httpStatus: res.status,
    ...(data || {
      error: 'Falha ao enviar solicitação de exclusão.',
    }),
  };
}
