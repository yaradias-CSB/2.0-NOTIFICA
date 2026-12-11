import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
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
  UserCheck,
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

function getSourceLabel(fonte: AnyCadastroView['fonteOficial']): string {
  switch (fonte) {
    case 'ADMINISTRA':
      return 'Administra (Oficial)';
    case 'DERIVADO_ADMINISTRA':
      return 'Derivado do Administra';
    case 'DERIVADO_NOTIFICA':
      return 'Derivado de documentos/integrações';
    case 'CLASSIFICA':
      return 'Classifica CSB';
    case 'FISCALIZA':
      return 'Fiscaliza CSB';
  }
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

  // Form states for alteration/deletion requests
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
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao consultar cadastros do ecossistema.'
      );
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
    } catch (err) {
      setSolicitacoesError(
        err instanceof Error
          ? err.message
          : 'Erro ao consultar acompanhamento de solicitações.'
      );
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

  // Sync draft form fields whenever selected record changes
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
  }, [selectedRecord?.id, selectedRecord?.tipoCadastro]);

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
    if (!selectedRecord) return;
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
    if (!selectedRecord || selectedRecord.vinculos.vinculado) return;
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

  return (
    <div className="space-y-4">
      {/* Governance & Source Notice */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-900">
            <Info size={16} className="text-slate-600 shrink-0" />
            <h3 className="text-sm font-black tracking-tight">
              Cadastros do ecossistema — Fonte oficial: Administra
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Consulta vinculada aos processos e documentos acessíveis na sua sessão. Barragens são lidas diretamente do Administra; empreendedores, empreendimentos e responsáveis técnicos agregam referências do ecossistema enquanto os endpoints dedicados de leitura e revisão no Administra estão pendentes de habilitação. Alteração direta e exclusão física são bloqueadas.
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw
              size={14}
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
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
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar cadastros por nome, município, CAR, SNISB, processo ou registro..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 outline-none focus:border-slate-500 focus:bg-white"
            />
          </div>

          <div className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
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
          <div className="flex items-center gap-2 text-[11px] text-slate-600 pt-1">
            <Lock size={13} className="text-slate-500 shrink-0" />
            <span>
              Perfil Visualizador: CPF/CNPJ mascarado no servidor e envio de solicitações de alteração ou exclusão restrito a Analista/Administrador.
            </span>
          </div>
        )}
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-2.5 text-xs text-rose-800">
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
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              {getEntityKindLabel(activeEntity)}s ({paged.total})
            </span>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              Página {paged.page} de {paged.totalPages}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 size={15} className="animate-spin text-slate-500" />
              <span>Consultando cadastros no servidor...</span>
            </div>
          ) : paged.items.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-700">
                Nenhum registro encontrado neste escopo
              </p>
              <p className="text-xs text-slate-500">
                Ajuste o termo de busca ou altere o filtro de escopo para ampliar a consulta.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {paged.items.map((item) => {
                const isSelected = selectedRecord?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer block ${
                      isSelected ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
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
                          <p className="text-xs text-slate-600 truncate">
                            {item.subtitulo}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Fonte: {getSourceLabel(item.fonteOficial)} ·{' '}
                          {item.processosRelacionados.length > 0
                            ? `${item.processosRelacionados.length} processo(s)`
                            : 'Sem processo associado'}{' '}
                          · {item.documentosRelacionadosCount} doc(s)
                        </p>
                      </div>

                      <div className="shrink-0 text-right space-y-0.5">
                        <p
                          className={`text-[11px] font-bold ${
                            item.vinculos.vinculado
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                          }`}
                        >
                          {item.vinculos.vinculado
                            ? `Vinculado (${item.vinculos.motivos.length})`
                            : 'Sem vínculo local'}
                        </p>
                        {item.vinculoComUsuario && (
                          <p className="text-[10px] font-medium text-slate-500">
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
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                disabled={paged.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Anterior</span>
              </button>
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                Página {paged.page} de {paged.totalPages}
              </span>
              <button
                type="button"
                disabled={paged.page >= paged.totalPages}
                onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <span>Próxima</span>
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>

        {/* Right Detail & Requests Panel */}
        <div className="xl:col-span-6 space-y-4">
          {!selectedRecord ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              Selecione um cadastro na lista para visualizar dados detalhados, vínculos e opções de solicitação.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {/* Record Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {getEntityKindLabel(selectedRecord.tipoCadastro)} ·{' '}
                      {getSourceLabel(selectedRecord.fonteOficial)}
                    </p>
                    <h4 className="text-base font-black text-slate-900 break-words">
                      {selectedRecord.titulo}
                    </h4>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                    ID: {selectedRecord.id}
                  </span>
                </div>

                {/* Action Mode Segmented Tabs */}
                <div
                  className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 gap-1 pt-1"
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
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                      actionMode === 'detalhes'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Dados e vínculos
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={actionMode === 'alteracao'}
                    onClick={() => {
                      setActionMode('alteracao');
                      setSubmitResult(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      actionMode === 'alteracao'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Edit3 size={13} />
                    <span>Solicitar alteração</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={actionMode === 'exclusao'}
                    onClick={() => {
                      setActionMode('exclusao');
                      setSubmitResult(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      actionMode === 'exclusao'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Trash2 size={13} />
                    <span>Solicitar exclusão</span>
                  </button>
                </div>
              </div>

              {/* Tab 1: Details & Links */}
              {actionMode === 'detalhes' && (
                <div className="divide-y divide-slate-200">
                  <div className="p-4 sm:p-5 space-y-3">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Dados cadastrais consultados
                    </h5>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                      {renderDetailPairs(selectedRecord).map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-[11px] font-medium text-slate-500">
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
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Processos e documentos relacionados
                    </h5>
                    <p className="text-xs text-slate-700 tabular-nums">
                      Documentos vinculados no ecossistema:{' '}
                      <span className="font-bold">
                        {selectedRecord.documentosRelacionadosCount}
                      </span>
                    </p>
                    {selectedRecord.processosRelacionados.length > 0 ? (
                      <p className="text-xs text-slate-700 tabular-nums">
                        Processos:{' '}
                        <span className="font-mono font-semibold">
                          {selectedRecord.processosRelacionados.join(' · ')}
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Nenhum número de processo administrativo identificado neste registro.
                      </p>
                    )}
                  </div>

                  {/* Server-side Links Assessment */}
                  <div className="p-4 sm:p-5 space-y-2.5 bg-slate-50/70">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <Link2 size={14} className="text-slate-600" />
                        <span>Verificação de vínculos no servidor</span>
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
                          : 'Sem vínculo detectado'}
                      </span>
                    </div>

                    {selectedRecord.vinculos.motivos.length > 0 ? (
                      <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                        {selectedRecord.vinculos.motivos.map((m) => (
                          <li
                            key={`${m.tipo}-${m.label}`}
                            className="px-3 py-2 text-xs flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800">{m.label}</p>
                              <p className="text-[11px] text-slate-500 truncate">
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
                      <p className="text-xs text-slate-600">
                        Nenhum vínculo ativo localizado entre barragens, RTs/ARTs, processos ou documentos consultados.
                      </p>
                    )}

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {selectedRecord.vinculos.observacaoVerificacao}
                    </p>
                  </div>
                </div>
              )}

              {/* Tab 2: Request Alteration */}
              {actionMode === 'alteracao' && (
                <div className="p-4 sm:p-5 space-y-4">
                  {!canRequest ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex items-start gap-2">
                      <Lock size={15} className="text-slate-500 shrink-0 mt-0.5" />
                      <span>
                        Seu perfil (Visualizador) permite apenas consultar registros. Solicitações de alteração cadastral são restritas a Analista e Administrador.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitAlteracao} className="space-y-4">
                      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
                        <p className="font-bold">
                          Fluxo oficial de alteração cadastral no Administra
                        </p>
                        <p className="text-[11px] leading-relaxed">
                          O envio abaixo valida campos e autoria no servidor do Notifica. Atualmente o contrato S2S-V2 do Administra habilita somente <span className="font-mono">cadastrar_empreendedor</span>; operações de alteração ainda exigem habilitação oficial no Administra e tabela de solicitações.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {Object.keys(selectedRecord.camposEditable).map((field) => (
                          <div key={field} className="space-y-1">
                            <label
                              htmlFor={`edit-${field}`}
                              className="block text-[11px] font-bold text-slate-700"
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
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 outline-none focus:border-slate-500"
                            />
                          </div>
                        ))}
                      </div>

                      {proposedDiff.length > 0 && (
                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                            Resumo das alterações propostas ({proposedDiff.length})
                          </div>
                          <div className="divide-y divide-slate-200">
                            {proposedDiff.map((c) => (
                              <div
                                key={c.field}
                                className="px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2"
                              >
                                <span className="font-bold text-slate-800">{c.label}</span>
                                <span className="text-slate-500 line-through break-words">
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

                      <div className="space-y-1">
                        <label
                          htmlFor="alteracao-justificativa"
                          className="block text-[11px] font-bold text-slate-700"
                        >
                          Justificativa da solicitação de alteração *
                        </label>
                        <textarea
                          id="alteracao-justificativa"
                          rows={3}
                          value={alteracaoJustificativa}
                          onChange={(e) => setAlteracaoJustificativa(e.target.value)}
                          placeholder="Descreva a motivação técnica ou documental para corrigir este cadastro no Administra..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 outline-none focus:border-slate-500"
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
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
                        >
                          {submitting ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Send size={14} />
                          )}
                          <span>Enviar solicitação de alteração</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {submitResult && renderSubmitFeedback(submitResult)}
                </div>
              )}

              {/* Tab 3: Request Deletion */}
              {actionMode === 'exclusao' && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 space-y-1">
                    <p className="font-bold text-slate-900">
                      Exclusão controlada (sem exclusão física no Administra)
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      Solicitar exclusão não apaga o registro diretamente. Quando elegível, o registro permanece ativo no Administra até análise e aprovação pelo fluxo oficial. Registros vinculados são bloqueados pelo servidor.
                    </p>
                  </div>

                  {selectedRecord.vinculos.vinculado ? (
                    <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4 space-y-2.5 text-xs text-rose-900">
                      <div className="flex items-start gap-2">
                        <ShieldAlert size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="font-bold">
                            Solicitação de exclusão bloqueada por vínculo existente
                          </p>
                          <p>{selectedRecord.exclusaoMotivoBloqueio}</p>
                        </div>
                      </div>

                      <ul className="divide-y divide-rose-200 border border-rose-200 rounded-lg bg-white text-slate-800">
                        {selectedRecord.vinculos.motivos.map((m) => (
                          <li
                            key={`${m.tipo}-${m.label}`}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="font-bold text-slate-900">{m.label}</p>
                              <p className="text-[11px] text-slate-600">{m.detalhe}</p>
                            </div>
                            <span className="font-bold tabular-nums">{m.quantidade}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : !canRequest ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex items-start gap-2">
                      <Lock size={15} className="text-slate-500 shrink-0 mt-0.5" />
                      <span>
                        Seu perfil (Visualizador) não tem permissão para solicitar exclusão cadastral.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitExclusao} className="space-y-3">
                      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900">
                        Nenhum vínculo foi identificado nos dados consultados pelo Notifica. Ainda assim, o pedido oficial de exclusão aguarda habilitação da operação no Administra e verificação integral de vínculos na base oficial.
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="exclusao-justificativa"
                          className="block text-[11px] font-bold text-slate-700"
                        >
                          Justificativa para solicitar exclusão *
                        </label>
                        <textarea
                          id="exclusao-justificativa"
                          rows={3}
                          value={exclusaoJustificativa}
                          onChange={(e) => setExclusaoJustificativa(e.target.value)}
                          placeholder="Explique por que o registro deve passar pela análise oficial de inativação/exclusão..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 outline-none focus:border-slate-500"
                        />
                      </div>

                      <div className="flex items-center justify-end">
                        <button
                          type="submit"
                          disabled={submitting || exclusaoJustificativa.trim().length < 5}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
                        >
                          {submitting ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Trash2 size={14} />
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

      {/* Request Tracking Section */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Clock size={16} className="text-slate-600" />
              <span>Acompanhamento de solicitações cadastrais</span>
            </h4>
            <p className="text-xs text-slate-500">
              Estados oficiais previstos: Enviada · Em análise · Aprovada · Recusada (com justificativa da decisão).
            </p>
          </div>
          {solicitacoesLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Loader2 size={14} className="animate-spin" />
              <span>Consultando...</span>
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-200">
          {solicitacoesError && (
            <div className="p-4 text-xs text-rose-800 bg-rose-50">
              {solicitacoesError}
            </div>
          )}

          {/* Official Contract Blocker State */}
          {solicitacoes && !solicitacoes.supported && (
            <div className="p-4 sm:p-5 bg-amber-50/50 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-950">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    Acompanhamento oficial de alterações e exclusões indisponível ({solicitacoes.code})
                  </p>
                  <p className="text-amber-900">{solicitacoes.message}</p>
                </div>
              </div>

              <div className="divide-y divide-amber-200/80 border border-amber-200 rounded-xl bg-white">
                {solicitacoes.bloqueios.map((blk) => (
                  <div key={blk.codigo} className="p-3 text-xs space-y-1">
                    <p className="font-bold text-slate-900">{blk.titulo}</p>
                    <p className="text-slate-600">{blk.detalhe}</p>
                    <p className="text-[11px] text-slate-700 font-medium">
                      Pré-requisito: {blk.acaoNecessaria}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Official Alteration / Deletion Tracking List (when supported in future) */}
          {solicitacoes && solicitacoes.items.length > 0 && (
            <div className="divide-y divide-slate-200">
              {solicitacoes.items.map((reqItem) => (
                <div key={reqItem.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-900">
                        {reqItem.tipoSolicitacao === 'exclusao'
                          ? 'Solicitação de exclusão'
                          : 'Solicitação de alteração'}{' '}
                        — {reqItem.registroTitulo}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {getEntityKindLabel(reqItem.tipoCadastro)} · Solicitante:{' '}
                        {reqItem.solicitanteNome} · {formatIsoDate(reqItem.dataSolicitacao)}
                      </p>
                    </div>
                    <span
                      className={`font-bold ${getSolicitacaoStatusTextClass(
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
                    <p className="text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2">
                      Justificativa da decisão: {reqItem.justificativaDecisao}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Real S2S-V2 Empreendedor Outbox Rows (only cadastrar_empreendedor) */}
          {solicitacoes && solicitacoes.outboxEmpreendedorDisponivel && (
            <div className="p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <UserCheck size={14} className="text-slate-600" />
                  <span>
                    Operações S2S-V2 de cadastro de empreendedor (Administra Outbox)
                  </span>
                </h5>
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  {solicitacoes.outboxEmpreendedor.length}
                </span>
              </div>

              {solicitacoes.outboxEmpreendedor.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nenhuma operação S2S-V2 de cadastro de empreendedor registrada para seu escopo.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Empreendedor</th>
                        <th className="px-3 py-2">Solicitante</th>
                        <th className="px-3 py-2">Estado Outbox</th>
                        <th className="px-3 py-2">Retorno Administra</th>
                        <th className="px-3 py-2">Data</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {solicitacoes.outboxEmpreendedor.map((op) => (
                        <tr key={op.id} className="bg-white">
                          <td className="px-3 py-2">
                            <p className="font-bold text-slate-900">
                              {op.entidadeNome || op.referenciaExterna}
                            </p>
                            {op.cpfCnpj && (
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {op.cpfCnpj}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {op.solicitanteNome} ({op.solicitanteRole})
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-800">
                            {op.estado}
                            {op.ultimoErro && (
                              <p className="text-[11px] font-normal text-rose-700">
                                {op.ultimoErro}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600 font-mono tabular-nums">
                            {op.entidadeIdRetorno || op.solicitacaoIdRetorno || op.respostaCodigo || '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-600 tabular-nums">
                            {formatIsoDate(op.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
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
    ['Altura / Volume', [bar.altura ? `${bar.altura} m` : '', bar.volume ? `${bar.volume} m³` : ''].filter(Boolean).join(' · ') || undefined],
    ['Classificação DPA / CRI', [bar.classificacaoDPA, bar.classificacaoCRI].filter(Boolean).join(' · ') || undefined],
  ];
}

function renderSubmitFeedback(res: SubmitSolicitacaoResponse) {
  return (
    <div
      className={`border rounded-xl p-3.5 text-xs space-y-2 ${
        res.ok
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
        <div className="space-y-1">
          <p className="font-bold">
            {res.code || `HTTP ${res.httpStatus}`}
          </p>
          <p>{res.error || 'Solicitação não pôde ser concluída.'}</p>
        </div>
      </div>

      {res.solicitanteVerificado && (
        <p className="text-[11px] text-slate-700">
          Solicitante verificado no servidor:{' '}
          <span className="font-bold">
            {res.solicitanteVerificado.nome} ({res.solicitanteVerificado.perfil})
          </span>
        </p>
      )}

      {res.alteracoesPropostas && Object.keys(res.alteracoesPropostas).length > 0 && (
        <div className="bg-white border border-amber-200 rounded-lg p-2.5 space-y-1">
          <p className="text-[11px] font-bold text-slate-700">
            Diferenças validadas no servidor:
          </p>
          {Object.entries(res.alteracoesPropostas).map(([field, diff]) => (
            <p key={field} className="text-[11px] text-slate-700">
              <span className="font-bold">{FIELD_LABELS[field] || field}:</span>{' '}
              {diff.anterior || '—'} → {diff.proposto || '—'}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
