import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileCheck2,
  FileText,
  HardHat,
  Info,
  Link2,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  fetchCadastroSolicitacoes,
  fetchEcosystemCadastros,
  submitCadastroAlteracao,
  submitCadastroExclusao,
  type AnyCadastroView,
  type BarragemCadastroView,
  type CadastroEntityKind,
  type CadastroEscopo,
  type EcosystemCadastrosResponse,
  type EmpreendedorCadastroView,
  type EmpreendimentoCadastroView,
  type ResponsavelTecnicoCadastroView,
  type SolicitacaoLifecycleStatus,
  type SolicitacoesCadastrosResponse,
  type SubmitSolicitacaoResponse,
} from '../../data/ecosystemCadastrosRepository';
import { paginateItems } from '../../lib/barragemSearch';

const PAGE_SIZE = 15;

const ENTITY_TABS: Array<{
  kind: CadastroEntityKind;
  label: string;
}> = [
  { kind: 'empreendedor', label: 'Empreendedores' },
  { kind: 'empreendimento', label: 'Empreendimentos' },
  { kind: 'responsavel_tecnico', label: 'Responsáveis Técnicos' },
  { kind: 'barragem', label: 'Barragens' },
];

const SCOPE_OPTIONS: Array<{
  value: CadastroEscopo;
  label: string;
}> = [
  { value: 'processos', label: 'Processos com acesso' },
  { value: 'meus', label: 'Meus processos' },
  { value: 'todos', label: 'Todos do ecossistema' },
];

const FIELD_LABELS: Record<string, string> = {
  nome: 'Nome / Razão Social',
  cpfCnpj: 'CPF / CNPJ',
  telefone: 'Telefone',
  email: 'E-mail',
  logradouro: 'Logradouro',
  numero: 'Número',
  complemento: 'Complemento',
  bairro: 'Bairro',
  municipio: 'Município',
  uf: 'UF',
  cep: 'CEP',
  carMt: 'CAR/MT',
  nomeEmpreendimento: 'Nome do empreendimento',
  car: 'Código CAR',
  situacao: 'Situação',
  registroProfissional: 'Registro profissional (CREA/Conselho)',
  formacaoProfissional: 'Formação profissional',
  cpf: 'CPF',
  nomeBarragem: 'Nome da barragem',
  empreendimento: 'Empreendimento',
  codigoSnisb: 'Código SNISB',
  processoReferencia: 'Processo de referência',
  cursoAguaBarrado: 'Curso d’água barrado',
  usoPreponderante: 'Uso preponderante',
  situacaoEmpreendimento: 'Situação do empreendimento',
  tipoBarragem: 'Tipo de barragem',
  altura: 'Altura (m)',
  volume: 'Volume (m³)',
  classificacaoDPA: 'DPA',
  classificacaoCRI: 'CRI',
};

function getEntityKindLabel(kind: CadastroEntityKind): string {
  switch (kind) {
    case 'empreendedor':
      return 'Empreendedor';
    case 'empreendimento':
      return 'Empreendimento';
    case 'responsavel_tecnico':
      return 'Responsável Técnico';
    case 'barragem':
      return 'Barragem';
  }
}

function getSourceCategoryInfo(fonte: AnyCadastroView['fonteOficial']): {
  isOfficial: boolean;
  badgeLabel: string;
  originLabel: string;
  badgeClass: string;
  description: string;
} {
  if (fonte === 'ADMINISTRA') {
    return {
      isOfficial: true,
      badgeLabel: 'Cadastro oficial (Administra)',
      originLabel: 'Base oficial do Administra',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      description: 'Registro consultado diretamente na base oficial do Administra.',
    };
  }

  const originBySource: Record<
    Exclude<AnyCadastroView['fonteOficial'], 'ADMINISTRA'>,
    string
  > = {
    DERIVADO_ADMINISTRA: 'Derivada de dados vinculados ao Administra',
    DERIVADO_NOTIFICA: 'Derivada de documentos do Notifica',
    CLASSIFICA: 'Derivada de registros do Classifica',
    FISCALIZA: 'Derivada de registros do Fiscaliza',
  };

  return {
    isOfficial: false,
    badgeLabel: 'Referência derivada',
    originLabel: originBySource[fonte],
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    description:
      'Referência consolidada a partir de documentos ou registros relacionados, não constituindo consulta direta ao cadastro oficial do Administra.',
  };
}

function getSolicitacaoStatusLabel(status: SolicitacaoLifecycleStatus): string {
  switch (status) {
    case 'enviada':
      return 'Enviada';
    case 'em_analise':
      return 'Em análise';
    case 'aprovada':
      return 'Aprovada';
    case 'recusada':
      return 'Recusada';
  }
}

function getSolicitacaoStatusTextClass(status: SolicitacaoLifecycleStatus): string {
  switch (status) {
    case 'aprovada':
      return 'text-emerald-700';
    case 'recusada':
      return 'text-rose-700';
    case 'em_analise':
      return 'text-amber-700';
    default:
      return 'text-slate-700';
  }
}

function getSubmissionReceiptStatusInfo(estado: string): {
  label: string;
  badgeClass: string;
  helper?: string;
} {
  switch (estado) {
    case 'concluida':
      return {
        label: 'Envio concluído',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'aguardando_aprovacao':
      return {
        label: 'Aguardando aprovação',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'pendente':
    case 'processando':
      return {
        label: 'Em processamento',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      };
    case 'erro_temporario':
      return {
        label: 'Aguardando reenvio',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        helper: 'O envio não foi concluído no momento e aguarda nova tentativa.',
      };
    case 'conflito':
      return {
        label: 'Conflito de cadastro',
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        helper: 'Já existe registro correspondente ou divergente no destino.',
      };
    case 'rejeitada':
      return {
        label: 'Não aceito',
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        helper: 'Os dados informados não foram aceitos no envio.',
      };
    default:
      return {
        label: 'Registrado',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function renderEntityIcon(kind: CadastroEntityKind) {
  switch (kind) {
    case 'empreendedor':
      return <Building2 size={15} className="text-slate-600 shrink-0" />;
    case 'empreendimento':
      return <MapPin size={15} className="text-slate-600 shrink-0" />;
    case 'responsavel_tecnico':
      return <HardHat size={15} className="text-slate-600 shrink-0" />;
    case 'barragem':
      return <FileText size={15} className="text-slate-600 shrink-0" />;
  }
}

function formatIsoDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const MesaCadastrosSection: React.FC = () => {
  const [escopo, setEscopo] = useState<CadastroEscopo>('processos');
  const [activeEntity, setActiveEntity] = useState<CadastroEntityKind>('empreendedor');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [dataset, setDataset] = useState<EcosystemCadastrosResponse | null>(null);
  const [solicitacoes, setSolicitacoes] = useState<SolicitacoesCadastrosResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [solicitacoesLoading, setSolicitacoesLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [solicitacoesError, setSolicitacoesError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'detalhes' | 'alteracao' | 'exclusao'>('detalhes');

  // Form states (rendered only when backend capacidades enable official alteration/deletion)
  const [draftFields, setDraftFields] = useState<Record<string, string>>({});
  const [alteracaoJustificativa, setAlteracaoJustificativa] = useState('');
  const [exclusaoJustificativa, setExclusaoJustificativa] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<SubmitSolicitacaoResponse | null>(null);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadCadastros = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchEcosystemCadastros({
        escopo,
        q: debouncedQuery,
      });
      setDataset(res);
    } catch {
      setErrorMsg('Não foi possível carregar os cadastros no momento. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, [escopo, debouncedQuery]);

  const loadSolicitacoes = useCallback(async () => {
    setSolicitacoesLoading(true);
    setSolicitacoesError(null);
    try {
      const res = await fetchCadastroSolicitacoes();
      setSolicitacoes(res);
    } catch {
      setSolicitacoesError('Não foi possível consultar as informações de envio no momento.');
    } finally {
      setSolicitacoesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCadastros();
  }, [loadCadastros]);

  useEffect(() => {
    void loadSolicitacoes();
  }, [loadSolicitacoes]);

  const entityLists = useMemo(() => {
    return {
      empreendedor: dataset?.empreendedores || [],
      empreendimento: dataset?.empreendimentos || [],
      responsavel_tecnico: dataset?.responsaveisTecnicos || [],
      barragem: dataset?.barragens || [],
    };
  }, [dataset]);

  const currentList: AnyCadastroView[] = useMemo(() => {
    return entityLists[activeEntity] || [];
  }, [entityLists, activeEntity]);

  useEffect(() => {
    setPage(1);
  }, [activeEntity, escopo, debouncedQuery]);

  const paged = useMemo(
    () => paginateItems(currentList, page, PAGE_SIZE),
    [currentList, page]
  );

  // Auto-select first item in current filtered list when needed
  useEffect(() => {
    if (paged.items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !currentList.some((item) => item.id === selectedId)) {
      setSelectedId(paged.items[0].id);
    }
  }, [paged.items, currentList, selectedId]);

  const selectedRecord: AnyCadastroView | null = useMemo(
    () => currentList.find((item) => item.id === selectedId) || null,
    [currentList, selectedId]
  );

  const alteracaoHabilitada = Boolean(dataset?.capacidades.solicitacaoAlteracaoHabilitada);
  const exclusaoHabilitada = Boolean(dataset?.capacidades.solicitacaoExclusaoHabilitada);

  // Sync draft form fields whenever selected record or enabled capabilities change
  useEffect(() => {
    if (selectedRecord) {
      setDraftFields({ ...selectedRecord.camposEditable });
    } else {
      setDraftFields({});
    }
    setAlteracaoJustificativa('');
    setExclusaoJustificativa('');
    setSubmitResult(null);
    setActionMode('detalhes');
  }, [selectedRecord?.id, selectedRecord?.tipoCadastro, alteracaoHabilitada, exclusaoHabilitada]);

  const proposedDiff = useMemo(() => {
    if (!selectedRecord) return [];
    const changes: Array<{ field: string; label: string; anterior: string; proposto: string }> = [];
    for (const [key, prevRaw] of Object.entries(selectedRecord.camposEditable)) {
      const prev = String(prevRaw ?? '').trim();
      const next = String(draftFields[key] ?? '').trim();
      if (prev !== next) {
        changes.push({
          field: key,
          label: FIELD_LABELS[key] || key,
          anterior: prev || '—',
          proposto: next || '—',
        });
      }
    }
    return changes;
  }, [selectedRecord, draftFields]);

  const handleSubmitAlteracao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord || !alteracaoHabilitada) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      const changedPayload: Record<string, string> = {};
      for (const item of proposedDiff) {
        changedPayload[item.field] = String(draftFields[item.field] ?? '').trim();
      }
      const res = await submitCadastroAlteracao({
        tipoCadastro: selectedRecord.tipoCadastro,
        registroId: selectedRecord.id,
        justificativa: alteracaoJustificativa.trim(),
        alteracoesPropostas: changedPayload,
      });
      setSubmitResult(res);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitExclusao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord || !exclusaoHabilitada || selectedRecord.vinculos.vinculado) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      const res = await submitCadastroExclusao({
        tipoCadastro: selectedRecord.tipoCadastro,
        registroId: selectedRecord.id,
        justificativa: exclusaoJustificativa.trim(),
      });
      setSubmitResult(res);
    } finally {
      setSubmitting(false);
    }
  };

  const canRequest = Boolean(dataset?.usuario.podeSolicitarAlteracaoOuExclusao);
  const selectedSourceInfo = selectedRecord
    ? getSourceCategoryInfo(selectedRecord.fonteOficial)
    : null;

  return (
    <div className="space-y-4">
      {/* Governance & Source Notice */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-slate-900">
            <Info size={16} className="text-slate-600 shrink-0" />
            <h3 className="text-sm font-black tracking-tight">
              Cadastros do ecossistema
            </h3>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            O Administra é a fonte oficial dos cadastros. Barragens exibidas como{' '}
            <span className="font-semibold text-emerald-800">Cadastro oficial (Administra)</span>{' '}
            vêm diretamente da base oficial; os demais registros são exibidos como{' '}
            <span className="font-semibold text-slate-900">Referência derivada</span>{' '}
            de documentos e sistemas integrados. Alterações e exclusões diretas não são feitas por este painel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              void loadCadastros();
              void loadSolicitacoes();
            }}
            disabled={loading || solicitacoesLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw
              size={15}
              className={loading || solicitacoesLoading ? 'animate-spin' : ''}
            />
            <span>Atualizar cadastros</span>
          </button>
        </div>
      </div>

      {/* Controls Bar: Scope + Entity Selector + Search */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Entity Sub-tabs */}
          <div
            className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 gap-1"
            role="tablist"
            aria-label="Tipo de cadastro do ecossistema"
          >
            {ENTITY_TABS.map((tab) => {
              const count = entityLists[tab.kind].length;
              const isSelected = activeEntity === tab.kind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveEntity(tab.kind)}
                  className={`px-3.5 py-2 min-h-[36px] rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`tabular-nums text-xs ${
                      isSelected ? 'text-slate-200' : 'text-slate-600'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scope Selector */}
          <div
            className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 gap-1"
            role="group"
            aria-label="Escopo de acesso"
          >
            {SCOPE_OPTIONS.map((opt) => {
              const active = escopo === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setEscopo(opt.value)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 border border-slate-300 shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search Input + Summary */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="relative flex-1">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar cadastros por nome, município, CAR, SNISB, processo ou registro..."
              className="w-full pl-10 pr-3 py-2.5 min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 text-sm font-medium text-slate-900 placeholder:text-slate-500 outline-none focus:border-slate-600 focus:bg-white"
            />
          </div>

          <div className="text-xs font-semibold text-slate-600 tabular-nums shrink-0">
            Exibindo {paged.total} de{' '}
            {activeEntity === 'empreendedor'
              ? dataset?.totaisSemFiltroEscopo.empreendedores ?? 0
              : activeEntity === 'empreendimento'
                ? dataset?.totaisSemFiltroEscopo.empreendimentos ?? 0
                : activeEntity === 'responsavel_tecnico'
                  ? dataset?.totaisSemFiltroEscopo.responsaveisTecnicos ?? 0
                  : dataset?.totaisSemFiltroEscopo.barragens ?? 0}{' '}
            registros no ecossistema
          </div>
        </div>

        {dataset?.usuario.documentoMascarado && (
          <div className="flex items-center gap-2 text-xs text-slate-700 pt-1">
            <Lock size={14} className="text-slate-600 shrink-0" />
            <span>
              Perfil Visualizador: dados sensíveis de CPF/CNPJ permanecem mascarados nesta visualização.
            </span>
          </div>
        )}
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-2.5 text-sm text-rose-800">
          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
          <div className="space-y-1">
            <p className="font-bold">Não foi possível consultar os cadastros</p>
            <p>{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Split Panel: List + Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700">
              {getEntityKindLabel(activeEntity)}s ({paged.total})
            </span>
            <span className="text-xs font-semibold text-slate-600 tabular-nums">
              Página {paged.page} de {paged.totalPages}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-600 flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin text-slate-600" />
              <span>Consultando cadastros...</span>
            </div>
          ) : paged.items.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800">
                Nenhum registro encontrado neste escopo
              </p>
              <p className="text-sm text-slate-600">
                Ajuste o termo de busca ou altere o filtro de escopo para ampliar a consulta.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {paged.items.map((item) => {
                const isSelected = selectedRecord?.id === item.id;
                const sourceInfo = getSourceCategoryInfo(item.fonteOficial);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-4 py-4 transition-colors cursor-pointer block ${
                      isSelected ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2">
                          {renderEntityIcon(item.tipoCadastro)}
                          <span
                            className={`text-sm font-bold truncate ${
                              isSelected ? 'text-slate-950' : 'text-slate-900'
                            }`}
                          >
                            {item.titulo}
                          </span>
                        </div>
                        {item.subtitulo && (
                          <p className="text-xs sm:text-sm text-slate-700 truncate">
                            {item.subtitulo}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-bold ${sourceInfo.badgeClass}`}
                          >
                            {sourceInfo.badgeLabel}
                          </span>
                          <span>
                            {item.processosRelacionados.length > 0
                              ? `${item.processosRelacionados.length} processo(s)`
                              : 'Sem processo associado'}{' '}
                            · {item.documentosRelacionadosCount} doc(s)
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right space-y-1">
                        <p
                          className={`text-xs font-bold ${
                            item.vinculos.vinculado
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                          }`}
                        >
                          {item.vinculos.vinculado
                            ? `Vinculado (${item.vinculos.motivos.length})`
                            : 'Sem vínculo identificado'}
                        </p>
                        {item.vinculoComUsuario && (
                          <p className="text-xs font-medium text-slate-600">
                            Meus processos
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {paged.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={paged.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Anterior</span>
              </button>
              <span className="text-xs font-semibold text-slate-700 tabular-nums">
                Página {paged.page} de {paged.totalPages}
              </span>
              <button
                type="button"
                disabled={paged.page >= paged.totalPages}
                onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <span>Próxima</span>
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>

        {/* Right Detail & Requests Panel */}
        <div className="xl:col-span-6 space-y-4">
          {!selectedRecord || !selectedSourceInfo ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
              Selecione um cadastro na lista para visualizar dados detalhados e vínculos identificados.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {/* Record Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {getEntityKindLabel(selectedRecord.tipoCadastro)}
                      </span>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-bold ${selectedSourceInfo.badgeClass}`}
                      >
                        {selectedSourceInfo.badgeLabel}
                      </span>
                    </div>
                    <h4 className="text-base sm:text-lg font-black text-slate-900 break-words">
                      {selectedRecord.titulo}
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                      Origem: {selectedSourceInfo.originLabel}. {selectedSourceInfo.description}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-600 tabular-nums">
                    ID: {selectedRecord.id}
                  </span>
                </div>

                {/* Action tabs only appear when official alteration/deletion support exists */}
                {(alteracaoHabilitada || exclusaoHabilitada) && (
                  <div
                    className="inline-flex flex-wrap rounded-lg border border-slate-300 bg-slate-100 p-1 gap-1 pt-1"
                    role="tablist"
                    aria-label="Ações do registro"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={actionMode === 'detalhes'}
                      onClick={() => {
                        setActionMode('detalhes');
                        setSubmitResult(null);
                      }}
                      className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                        actionMode === 'detalhes'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      Dados e vínculos
                    </button>
                    {alteracaoHabilitada && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={actionMode === 'alteracao'}
                        onClick={() => {
                          setActionMode('alteracao');
                          setSubmitResult(null);
                        }}
                        className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                          actionMode === 'alteracao'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <Edit3 size={14} />
                        <span>Solicitar alteração</span>
                      </button>
                    )}
                    {exclusaoHabilitada && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={actionMode === 'exclusao'}
                        onClick={() => {
                          setActionMode('exclusao');
                          setSubmitResult(null);
                        }}
                        className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                          actionMode === 'exclusao'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <Trash2 size={14} />
                        <span>Solicitar exclusão</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Tab 1: Details & Links */}
              {actionMode === 'detalhes' && (
                <div className="divide-y divide-slate-200">
                  <div className="p-4 sm:p-5 space-y-3">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Dados cadastrais consultados
                    </h5>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
                      {renderDetailPairs(selectedRecord).map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-xs font-semibold text-slate-600">
                            {label}
                          </dt>
                          <dd className="font-semibold text-slate-900 break-words tabular-nums">
                            {value || '—'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  {/* Related Processes */}
                  <div className="p-4 sm:p-5 space-y-2">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Processos e documentos relacionados
                    </h5>
                    <p className="text-sm text-slate-700 tabular-nums">
                      Documentos vinculados no ecossistema:{' '}
                      <span className="font-bold text-slate-900">
                        {selectedRecord.documentosRelacionadosCount}
                      </span>
                    </p>
                    {selectedRecord.processosRelacionados.length > 0 ? (
                      <p className="text-sm text-slate-700 tabular-nums">
                        Processos:{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {selectedRecord.processosRelacionados.join(' · ')}
                        </span>
                      </p>
                    ) : (
                      <p className="text-sm text-slate-600">
                        Nenhum número de processo administrativo identificado neste registro.
                      </p>
                    )}
                  </div>

                  {/* Links Assessment */}
                  <div className="p-4 sm:p-5 space-y-3 bg-slate-50/70">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <Link2 size={15} className="text-slate-600" />
                        <span>Vínculos identificados</span>
                      </h5>
                      <span
                        className={`text-xs font-bold ${
                          selectedRecord.vinculos.vinculado
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                        }`}
                      >
                        {selectedRecord.vinculos.vinculado
                          ? 'Registro vinculado'
                          : 'Sem vínculo identificado'}
                      </span>
                    </div>

                    {selectedRecord.vinculos.motivos.length > 0 ? (
                      <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                        {selectedRecord.vinculos.motivos.map((m) => (
                          <li
                            key={`${m.tipo}-${m.label}`}
                            className="px-3.5 py-2.5 text-sm flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900">{m.label}</p>
                              <p className="text-xs text-slate-600 truncate">
                                {m.detalhe}
                              </p>
                            </div>
                            <span className="font-bold text-slate-900 tabular-nums shrink-0">
                              {m.quantidade}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-700">
                        Nenhum vínculo ativo foi localizado entre barragens, responsáveis técnicos, processos ou documentos consultados.
                      </p>
                    )}

                    <p className="text-xs text-slate-600 leading-relaxed">
                      Registros com vínculos ativos não podem ser excluídos diretamente.
                    </p>
                  </div>

                  {/* Honest, non-technical unavailability message when alteration/deletion is not yet supported */}
                  {(!alteracaoHabilitada || !exclusaoHabilitada) && (
                    <div className="p-4 sm:p-5 bg-slate-50/40">
                      <div className="bg-white border border-slate-200 rounded-xl p-4 text-sm text-slate-700 flex items-start gap-2.5">
                        <Info size={16} className="text-slate-600 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          As solicitações de alteração e exclusão cadastral ainda não estão disponíveis neste painel porque dependem de habilitação no fluxo oficial do Administra.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Request Alteration (only rendered if official support is enabled) */}
              {actionMode === 'alteracao' && alteracaoHabilitada && (
                <div className="p-4 sm:p-5 space-y-4">
                  {!canRequest ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 flex items-start gap-2.5">
                      <Lock size={16} className="text-slate-600 shrink-0 mt-0.5" />
                      <span>
                        Seu perfil (Visualizador) permite apenas consultar registros. Solicitações de alteração cadastral são restritas a Analista e Administrador.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitAlteracao} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {Object.keys(selectedRecord.camposEditable).map((field) => (
                          <div key={field} className="space-y-1.5">
                            <label
                              htmlFor={`edit-${field}`}
                              className="block text-xs font-bold text-slate-700"
                            >
                              {FIELD_LABELS[field] || field}
                            </label>
                            <input
                              id={`edit-${field}`}
                              type="text"
                              value={draftFields[field] ?? ''}
                              onChange={(e) =>
                                setDraftFields((prev) => ({
                                  ...prev,
                                  [field]: e.target.value,
                                }))
                              }
                              className="w-full px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-300 bg-white text-sm text-slate-900 outline-none focus:border-slate-500"
                            />
                          </div>
                        ))}
                      </div>

                      {proposedDiff.length > 0 && (
                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-700">
                            Resumo das alterações propostas ({proposedDiff.length})
                          </div>
                          <div className="divide-y divide-slate-200">
                            {proposedDiff.map((c) => (
                              <div
                                key={c.field}
                                className="px-3.5 py-2.5 text-sm grid grid-cols-1 sm:grid-cols-3 gap-2"
                              >
                                <span className="font-bold text-slate-900">{c.label}</span>
                                <span className="text-slate-600 line-through break-words">
                                  {c.anterior}
                                </span>
                                <span className="text-slate-900 font-semibold break-words">
                                  {c.proposto}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label
                          htmlFor="alteracao-justificativa"
                          className="block text-xs font-bold text-slate-700"
                        >
                          Justificativa da solicitação de alteração *
                        </label>
                        <textarea
                          id="alteracao-justificativa"
                          rows={3}
                          value={alteracaoJustificativa}
                          onChange={(e) => setAlteracaoJustificativa(e.target.value)}
                          placeholder="Descreva a motivação técnica ou documental para corrigir este cadastro..."
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-500 outline-none focus:border-slate-500"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="submit"
                          disabled={
                            submitting ||
                            proposedDiff.length === 0 ||
                            alteracaoJustificativa.trim().length < 5
                          }
                          className="inline-flex items-center gap-2 px-4 py-2 min-h-[38px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
                        >
                          {submitting ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : (
                            <Send size={15} />
                          )}
                          <span>Enviar solicitação de alteração</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {submitResult && renderSubmitFeedback(submitResult)}
                </div>
              )}

              {/* Tab 3: Request Deletion (only rendered if official support is enabled) */}
              {actionMode === 'exclusao' && exclusaoHabilitada && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm text-slate-700 space-y-1">
                    <p className="font-bold text-slate-900">
                      Exclusão controlada para análise
                    </p>
                    <p className="text-xs sm:text-sm leading-relaxed">
                      Solicitar exclusão não apaga o registro diretamente. O cadastro permanece ativo no Administra até a análise e aprovação pelo fluxo oficial.
                    </p>
                  </div>

                  {selectedRecord.vinculos.vinculado ? (
                    <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4 space-y-2.5 text-sm text-rose-900">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="font-bold">
                            Solicitação de exclusão indisponível por vínculo existente
                          </p>
                          <p>{selectedRecord.exclusaoMotivoBloqueio}</p>
                        </div>
                      </div>

                      <ul className="divide-y divide-rose-200 border border-rose-200 rounded-lg bg-white text-slate-800">
                        {selectedRecord.vinculos.motivos.map((m) => (
                          <li
                            key={`${m.tipo}-${m.label}`}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="font-bold text-slate-900">{m.label}</p>
                              <p className="text-xs text-slate-600">{m.detalhe}</p>
                            </div>
                            <span className="font-bold tabular-nums">{m.quantidade}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : !canRequest ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 flex items-start gap-2.5">
                      <Lock size={16} className="text-slate-600 shrink-0 mt-0.5" />
                      <span>
                        Seu perfil (Visualizador) não tem permissão para solicitar exclusão cadastral.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitExclusao} className="space-y-3.5">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="exclusao-justificativa"
                          className="block text-xs font-bold text-slate-700"
                        >
                          Justificativa para solicitar exclusão *
                        </label>
                        <textarea
                          id="exclusao-justificativa"
                          rows={3}
                          value={exclusaoJustificativa}
                          onChange={(e) => setExclusaoJustificativa(e.target.value)}
                          placeholder="Explique por que o registro deve passar pela análise oficial de exclusão..."
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-500 outline-none focus:border-slate-500"
                        />
                      </div>

                      <div className="flex items-center justify-end">
                        <button
                          type="submit"
                          disabled={submitting || exclusaoJustificativa.trim().length < 5}
                          className="inline-flex items-center gap-2 px-4 py-2 min-h-[38px] rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
                        >
                          {submitting ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : (
                            <Trash2 size={15} />
                          )}
                          <span>Solicitar exclusão para análise</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {submitResult && renderSubmitFeedback(submitResult)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Official Request Tracking Section (Alteration & Deletion Requests Only) */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1">
            <h4 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <Clock size={16} className="text-slate-600" />
              <span>Acompanhamento de solicitações de alteração e exclusão</span>
            </h4>
            <p className="text-xs sm:text-sm text-slate-600">
              Acompanhe pedidos enviados para análise oficial no Administra.
            </p>
          </div>
          {solicitacoesLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <Loader2 size={14} className="animate-spin" />
              <span>Consultando...</span>
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-200">
          {solicitacoesError && (
            <div className="p-4 text-sm text-rose-800 bg-rose-50">
              {solicitacoesError}
            </div>
          )}

          {solicitacoes && !solicitacoes.supported && (
            <div className="p-4 sm:p-5 text-sm text-slate-700 flex items-start gap-2.5 bg-slate-50/50">
              <Info size={16} className="text-slate-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                O envio e o acompanhamento de solicitações de alteração e exclusão ainda não estão disponíveis neste painel. Quando o fluxo oficial for liberado no Administra, seus pedidos aparecerão aqui com a respectiva decisão.
              </p>
            </div>
          )}

          {solicitacoes && solicitacoes.supported && solicitacoes.items.length === 0 && (
            <div className="p-4 sm:p-5 text-sm text-slate-600">
              Nenhuma solicitação de alteração ou exclusão enviada até o momento.
            </div>
          )}

          {solicitacoes && solicitacoes.supported && solicitacoes.items.length > 0 && (
            <div className="divide-y divide-slate-200">
              {solicitacoes.items.map((reqItem) => (
                <div key={reqItem.id} className="p-4 space-y-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-900">
                        {reqItem.tipoSolicitacao === 'exclusao'
                          ? 'Solicitação de exclusão'
                          : 'Solicitação de alteração'}{' '}
                        — {reqItem.registroTitulo}
                      </p>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {getEntityKindLabel(reqItem.tipoCadastro)} · Solicitante:{' '}
                        {reqItem.solicitanteNome} · {formatIsoDate(reqItem.dataSolicitacao)}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold ${getSolicitacaoStatusTextClass(
                        reqItem.status
                      )}`}
                    >
                      Status: {getSolicitacaoStatusLabel(reqItem.status)}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    Justificativa: {reqItem.justificativaSolicitante}
                  </p>
                  {reqItem.justificativaDecisao && (
                    <p className="text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      Justificativa da decisão: {reqItem.justificativaDecisao}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Separate Section: Receipts of New Empreendedor Registrations Sent from Notifica */}
      {solicitacoes && solicitacoes.outboxEmpreendedorDisponivel && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <h4 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                <FileCheck2 size={16} className="text-slate-600" />
                <span>Comprovantes de novos empreendedores enviados pelo Notifica</span>
              </h4>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Histórico dos envios de cadastro de empreendedor originados no Notifica. Não representa cadastro oficial completo nem pedido de alteração ou exclusão.
              </p>
            </div>
            <span className="text-xs font-bold text-slate-600 tabular-nums shrink-0">
              {solicitacoes.outboxEmpreendedor.length} registro(s)
            </span>
          </div>

          <div className="p-4 sm:p-5">
            {solicitacoes.outboxEmpreendedor.length === 0 ? (
              <p className="text-sm text-slate-600">
                Nenhum envio de novo empreendedor registrado pelo Notifica até o momento.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">Empreendedor informado</th>
                      <th className="px-3.5 py-2.5">Responsável pelo envio</th>
                      <th className="px-3.5 py-2.5">Situação do envio</th>
                      <th className="px-3.5 py-2.5">Data do envio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {solicitacoes.outboxEmpreendedor.map((op) => {
                      const statusInfo = getSubmissionReceiptStatusInfo(op.estado);
                      return (
                        <tr key={op.id} className="bg-white">
                          <td className="px-3.5 py-3">
                            <p className="font-bold text-slate-900">
                              {op.entidadeNome || 'Empreendedor enviado pelo Notifica'}
                            </p>
                            {op.cpfCnpj && (
                              <p className="text-xs text-slate-600 tabular-nums">
                                {op.cpfCnpj}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-slate-700">
                            {op.solicitanteNome} ({op.solicitanteRole})
                          </td>
                          <td className="px-3.5 py-3">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-bold ${statusInfo.badgeClass}`}
                            >
                              {statusInfo.label}
                            </span>
                            {statusInfo.helper && (
                              <p className="text-xs text-slate-600 mt-1">
                                {statusInfo.helper}
                              </p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-slate-700 tabular-nums">
                            {formatIsoDate(op.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

function renderDetailPairs(record: AnyCadastroView): Array<[string, string | undefined]> {
  if (record.tipoCadastro === 'empreendedor') {
    const emp = record as EmpreendedorCadastroView;
    const endereco = [emp.logradouro, emp.numero, emp.complemento, emp.bairro]
      .filter(Boolean)
      .join(', ');
    return [
      ['Nome / Razão Social', emp.nome],
      ['Tipo / CPF-CNPJ', `${emp.tipoPessoa} · ${emp.cpfCnpj || '—'}`],
      ['Telefone', emp.telefone],
      ['E-mail', emp.email],
      ['Endereço', endereco || undefined],
      ['Município / UF', [emp.municipio, emp.uf].filter(Boolean).join(' / ') || undefined],
      ['CEP', emp.cep],
      ['CAR/MT', emp.carMt],
    ];
  }
  if (record.tipoCadastro === 'empreendimento') {
    const empd = record as EmpreendimentoCadastroView;
    return [
      ['Nome do empreendimento', empd.nomeEmpreendimento],
      ['CAR', empd.car],
      ['Município / UF', [empd.municipio, empd.uf].filter(Boolean).join(' / ') || undefined],
      ['Empreendedor vinculado', empd.empreendedorNome],
      ['Situação', empd.situacao],
      [
        'Barragens vinculadas',
        empd.barragensVinculadasNomes.length > 0
          ? empd.barragensVinculadasNomes.join(', ')
          : undefined,
      ],
    ];
  }
  if (record.tipoCadastro === 'responsavel_tecnico') {
    const rt = record as ResponsavelTecnicoCadastroView;
    return [
      ['Nome completo', rt.nome],
      ['Registro profissional', rt.registroProfissional],
      ['Formação profissional', rt.formacaoProfissional],
      ['CPF', rt.cpf],
      ['Telefone', rt.telefone],
      ['E-mail', rt.email],
      ['ART principal', rt.art],
      ['Total de ARTs vinculadas', String(rt.artsCount)],
    ];
  }
  const bar = record as BarragemCadastroView;
  return [
    ['Nome da barragem', bar.nomeBarragem],
    ['Empreendimento', bar.empreendimento],
    [
      'Empreendedor',
      [bar.empreendedorNome, bar.empreendedorCpfCnpj].filter(Boolean).join(' · ') ||
        undefined,
    ],
    ['CAR', bar.car],
    ['Código SNISB', bar.codigoSnisb],
    ['Processo de referência', bar.processoReferencia],
    ['Município / UF', [bar.municipio, bar.uf].filter(Boolean).join(' / ') || undefined],
    ['Curso d’água barrado', bar.cursoAguaBarrado],
    ['Uso preponderante', bar.usoPreponderante],
    ['Situação', bar.situacaoEmpreendimento],
    ['Tipo de barragem', bar.tipoBarragem],
    [
      'Altura / Volume',
      [bar.altura ? `${bar.altura} m` : '', bar.volume ? `${bar.volume} m³` : '']
        .filter(Boolean)
        .join(' · ') || undefined,
    ],
    [
      'Classificação DPA / CRI',
      [bar.classificacaoDPA, bar.classificacaoCRI].filter(Boolean).join(' · ') || undefined,
    ],
  ];
}

function renderSubmitFeedback(res: SubmitSolicitacaoResponse) {
  return (
    <div
      className={`border rounded-xl p-4 text-sm space-y-2 ${
        res.ok
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
        <p>
          {res.ok
            ? 'Solicitação registrada para análise.'
            : res.error || 'Não foi possível concluir a solicitação no momento.'}
        </p>
      </div>

      {res.alteracoesPropostas && Object.keys(res.alteracoesPropostas).length > 0 && (
        <div className="bg-white border border-amber-200 rounded-lg p-3 space-y-1">
          <p className="text-xs font-bold text-slate-800">
            Campos informados:
          </p>
          {Object.entries(res.alteracoesPropostas).map(([field, diff]) => (
            <p key={field} className="text-xs text-slate-700">
              <span className="font-bold">{FIELD_LABELS[field] || field}:</span>{' '}
              {diff.anterior || '—'} → {diff.proposto || '—'}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
