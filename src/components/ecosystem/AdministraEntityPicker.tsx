import React, { useContext, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  GitPullRequest,
  Loader2,
  PencilLine,
  PlusCircle,
  RefreshCw,
  Save,
  Search,
  UserCheck,
  Waves,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { EcosystemContext } from '../../contexts/EcosystemContext';
import {
  BarragemCanonica,
  ChangeRequestTargetType,
  ECOSYSTEM_SYSTEM_LABELS,
  EmpreendedorCanonico,
  ResponsavelTecnicoCanonico,
} from '../../types/ecosystem';
import { normalizeDocumentNumber } from '../../lib/security';
import { normalizeCarCode, normalizeSearchText } from '../../data/localAdministraRepository';
import {
  describeBarragemRelationship,
  normalizeLookupText,
  paginateItems,
  searchBarragens,
} from '../../lib/barragemSearch';
import { authFetch } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { ChangeRequestModal } from './ChangeRequestModal';
import { RelatedDocumentsPanel, type RelatedDocumentItem } from './RelatedDocumentsPanel';

interface AdministraEntityPickerProps {
  readOnly?: boolean;
  currentDocumentId?: string;
  selectedEmpreendedorId?: string;
  selectedBarragemId?: string;
  cpfCnpj?: string;
  codigoSnisb?: string;
  nomeBarragem?: string;
  processo?: string;
  onSelectEmpreendedor: (empreendedor: EmpreendedorCanonico) => void;
  onSelectBarragem: (barragem: BarragemCanonica) => void;
  onSelectRT?: (rt: ResponsavelTecnicoCanonico, selectedArt?: string) => void;
  onOpenRelatedDocument?: (item: RelatedDocumentItem) => void;
  onClearLinks?: () => void;
  onSaveToAdministra?: () => Promise<void>;
  savingToAdministra?: boolean;
  onRegisterEmpreendedor?: () => Promise<void>;
  onRegisterBarragem?: () => Promise<void>;
  onRegisterRT?: () => Promise<void>;
  hasPendingEmpreendedor?: boolean;
  hasPendingBarragem?: boolean;
  hasPendingRT?: boolean;
  registeringEntity?: 'empreendedor' | 'barragem' | 'rt' | null;
  unregisteredRtNames?: string[];
  barragemCount?: number;
}

export const AdministraEntityPicker: React.FC<AdministraEntityPickerProps> = ({
  readOnly = false,
  currentDocumentId,
  selectedEmpreendedorId,
  selectedBarragemId,
  cpfCnpj: _cpfCnpj,
  codigoSnisb,
  nomeBarragem,
  processo,
  onSelectEmpreendedor,
  onSelectBarragem,
  onSelectRT,
  onOpenRelatedDocument,
  onClearLinks,
  onSaveToAdministra,
  savingToAdministra = false,
  onRegisterEmpreendedor,
  onRegisterBarragem,
  onRegisterRT,
  hasPendingEmpreendedor = false,
  hasPendingBarragem = false,
  hasPendingRT = false,
  registeringEntity = null,
  unregisteredRtNames = [],
  barragemCount,
}) => {
  const {
    empreendedores,
    barragens,
    responsaveisTecnicos,
    officialEmpreendedores,
    localEmpreendedores,
    officialBarragens,
    localBarragens,
    localResponsaveisTecnicos,
    loading,
    refreshEcosystem,
    canEditDirectly,
    linkArtToRT,
  } = useContext(EcosystemContext);
  const { canEdit } = useAuth();
  const effectiveReadOnly = readOnly || !canEdit;

  const [empQuery, setEmpQuery] = useState('');
  const [barQuery, setBarQuery] = useState('');
  const [rtQuery, setRtQuery] = useState('');
  const [empPage, setEmpPage] = useState(1);
  const [barPage, setBarPage] = useState(1);
  const [rtPage, setRtPage] = useState(1);
  const [stagedRtId, setStagedRtId] = useState('');
  const [newArtInput, setNewArtInput] = useState('');
  const [savingArt, setSavingArt] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [remoteEmpHits, setRemoteEmpHits] = useState<EmpreendedorCanonico[]>([]);
  const [remoteBarHits, setRemoteBarHits] = useState<BarragemCanonica[]>([]);
  const [remoteRtHits, setRemoteRtHits] = useState<ResponsavelTecnicoCanonico[]>([]);

  const [changeModalState, setChangeModalState] = useState<{
    isOpen: boolean;
    targetType: ChangeRequestTargetType;
    record: EmpreendedorCanonico | BarragemCanonica | ResponsavelTecnicoCanonico | null;
  }>({
    isOpen: false,
    targetType: 'EMPREENDEDOR',
    record: null,
  });

  useEffect(() => {
    setEmpPage(1);
  }, [empQuery]);

  useEffect(() => {
    setBarPage(1);
  }, [barQuery, selectedEmpreendedorId]);

  useEffect(() => {
    setRtPage(1);
  }, [rtQuery]);

  useEffect(() => {
    const q = barQuery.trim() || empQuery.trim() || rtQuery.trim();
    const hasQuery = q.length >= 2;
    if ((!hasQuery && !selectedEmpreendedorId) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      if (!hasQuery) {
        setRemoteEmpHits([]);
        setRemoteBarHits([]);
        setRemoteRtHits([]);
      }
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (hasQuery) params.set('q', q);
        if (selectedEmpreendedorId) params.set('empreendedorId', selectedEmpreendedorId);
        params.set('includeUnlinked', 'true');
        params.set('page', '1');
        params.set('pageSize', '250');
        const res = await authFetch(`/api/registry/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.empreendedores)) setRemoteEmpHits(data.empreendedores);
        if (Array.isArray(data.barragens)) setRemoteBarHits(data.barragens);
        if (Array.isArray(data.responsaveisTecnicos)) setRemoteRtHits(data.responsaveisTecnicos);
      } catch {
        // Ignore aborted or offline requests
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [empQuery, barQuery, rtQuery, selectedEmpreendedorId]);

  const allEmpreendedores = useMemo(() => {
    if (remoteEmpHits.length === 0) return empreendedores;
    const seen = new Set(empreendedores.map((e) => e.id));
    return [...empreendedores, ...remoteEmpHits.filter((e) => !seen.has(e.id))];
  }, [empreendedores, remoteEmpHits]);

  const allBarragens = useMemo(() => {
    if (remoteBarHits.length === 0) return barragens;
    const seen = new Set(barragens.map((b) => b.id));
    return [...barragens, ...remoteBarHits.filter((b) => !seen.has(b.id))];
  }, [barragens, remoteBarHits]);

  const allResponsaveisTecnicos = useMemo(() => {
    if (remoteRtHits.length === 0) return responsaveisTecnicos;
    const seen = new Set(responsaveisTecnicos.map((r) => r.id));
    return [...responsaveisTecnicos, ...remoteRtHits.filter((r) => !seen.has(r.id))];
  }, [responsaveisTecnicos, remoteRtHits]);

  const selectedEmpreendedor = useMemo(
    () => allEmpreendedores.find((e) => e.id === selectedEmpreendedorId) || null,
    [allEmpreendedores, selectedEmpreendedorId]
  );

  const selectedBarragem = useMemo(
    () => allBarragens.find((b) => b.id === selectedBarragemId) || null,
    [allBarragens, selectedBarragemId]
  );

  const localEmpIdSet = useMemo(() => new Set(localEmpreendedores.map((e) => e.id)), [localEmpreendedores]);
  const officialEmpIdSet = useMemo(() => new Set(officialEmpreendedores.map((e) => e.id)), [officialEmpreendedores]);
  const remoteEmpHitIdSet = useMemo(() => new Set(remoteEmpHits.map((e) => e.id)), [remoteEmpHits]);
  const localBarIdSet = useMemo(() => new Set(localBarragens.map((b) => b.id)), [localBarragens]);
  const officialBarIdSet = useMemo(() => new Set(officialBarragens.map((b) => b.id)), [officialBarragens]);
  const remoteBarHitIdSet = useMemo(() => new Set(remoteBarHits.map((b) => b.id)), [remoteBarHits]);
  const localRtIdSet = useMemo(
    () => new Set(localResponsaveisTecnicos.map((r) => r.id)),
    [localResponsaveisTecnicos]
  );

  const isLocalSelectedEmp = Boolean(
    selectedEmpreendedor &&
      localEmpIdSet.has(selectedEmpreendedor.id) &&
      !officialEmpIdSet.has(selectedEmpreendedor.id) &&
      !remoteEmpHitIdSet.has(selectedEmpreendedor.id)
  );
  const isLocalSelectedBar = Boolean(
    selectedBarragem &&
      localBarIdSet.has(selectedBarragem.id) &&
      !officialBarIdSet.has(selectedBarragem.id) &&
      !remoteBarHitIdSet.has(selectedBarragem.id)
  );

  const filteredEmpreendedoresAll = useMemo(() => {
    const raw = empQuery.trim();
    if (!raw) return allEmpreendedores;

    const textQ = normalizeLookupText(raw);
    const digitsQ = normalizeDocumentNumber(raw);
    const carQ = normalizeCarCode(raw);

    return allEmpreendedores.filter((e) => {
      if (normalizeLookupText(e.id).includes(textQ)) return true;
      if (normalizeLookupText(e.nome).includes(textQ)) return true;
      if (normalizeLookupText(e.municipio).includes(textQ)) return true;
      if ((e.cpfCnpj || '').toLowerCase().includes(raw.toLowerCase())) return true;
      if (digitsQ.length >= 2 && (e.cpfCnpjNormalizado || normalizeDocumentNumber(e.cpfCnpj)).includes(digitsQ)) {
        return true;
      }
      if (carQ.length >= 3 && normalizeCarCode(e.carMt).includes(carQ)) return true;
      if (normalizeSearchText(e.carMt).includes(textQ)) return true;
      return false;
    });
  }, [allEmpreendedores, empQuery]);

  const pagedEmpreendedores = useMemo(
    () => paginateItems(filteredEmpreendedoresAll, empPage, 25),
    [filteredEmpreendedoresAll, empPage]
  );

  const filteredBarragensAll = useMemo(() => {
    return searchBarragens(allBarragens, {
      query: barQuery,
      empreendedorId: selectedEmpreendedorId || undefined,
      includeUnlinked: true,
      empreendedores: allEmpreendedores,
    });
  }, [allBarragens, barQuery, selectedEmpreendedorId, allEmpreendedores]);

  const pagedBarragens = useMemo(
    () => paginateItems(filteredBarragensAll, barPage, 25),
    [filteredBarragensAll, barPage]
  );

  const filteredRTsAll = useMemo(() => {
    const raw = rtQuery.trim();
    if (!raw) return allResponsaveisTecnicos;
    const textQ = normalizeLookupText(raw);
    const digitsQ = normalizeDocumentNumber(raw);
    return allResponsaveisTecnicos.filter(
      (rt) =>
        normalizeLookupText(rt.id).includes(textQ) ||
        normalizeLookupText(rt.nome).includes(textQ) ||
        normalizeLookupText(rt.registroProfissional).includes(textQ) ||
        normalizeLookupText(rt.art).includes(textQ) ||
        (rt.artsVinculadas || []).some((a) => normalizeLookupText(a.art).includes(textQ)) ||
        (digitsQ.length >= 2 && normalizeDocumentNumber(rt.cpf || '').includes(digitsQ))
    );
  }, [allResponsaveisTecnicos, rtQuery]);

  const pagedRTs = useMemo(
    () => paginateItems(filteredRTsAll, rtPage, 25),
    [filteredRTsAll, rtPage]
  );

  const stagedRt = useMemo(
    () => allResponsaveisTecnicos.find((rt) => rt.id === stagedRtId) || null,
    [allResponsaveisTecnicos, stagedRtId]
  );

  const stagedRtArts = useMemo(() => {
    if (!stagedRt) return [];
    const entries: Array<{
      art: string;
      barragemNome?: string;
      empreendedorNome?: string;
      createdAt?: string;
    }> = [];
    const seen = new Set<string>();
    const addEntry = (
      artValue?: string,
      barragemNome?: string,
      empreendedorNome?: string,
      createdAt?: string
    ) => {
      const trimmed = (artValue || '').trim();
      if (!trimmed) return;
      const key = trimmed.toUpperCase();
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({ art: trimmed, barragemNome, empreendedorNome, createdAt });
    };
    (stagedRt.artsVinculadas || []).forEach((item) =>
      addEntry(item.art, item.barragemNome, item.empreendedorNome, item.createdAt)
    );
    addEntry(stagedRt.art);
    return entries;
  }, [stagedRt]);

  const selectedBarragemRelationship = useMemo(
    () =>
      selectedBarragem
        ? describeBarragemRelationship(selectedBarragem, { selectedEmpreendedorId })
        : null,
    [selectedBarragem, selectedEmpreendedorId]
  );

  const externalLinkedRecords = useMemo(() => {
    const list: Array<{
      type: ChangeRequestTargetType;
      label: string;
      record: EmpreendedorCanonico | BarragemCanonica;
    }> = [];
    if (selectedEmpreendedor && !canEditDirectly(selectedEmpreendedor.sourceSystem)) {
      list.push({
        type: 'EMPREENDEDOR',
        label: `Empreendedor: ${selectedEmpreendedor.nome}`,
        record: selectedEmpreendedor,
      });
    }
    if (selectedBarragem && !canEditDirectly(selectedBarragem.sourceSystem)) {
      list.push({
        type: 'BARRAGEM',
        label: `Barragem: ${selectedBarragem.nomeBarragem}`,
        record: selectedBarragem,
      });
    }
    return list;
  }, [selectedEmpreendedor, selectedBarragem, canEditDirectly]);

  const handleSelectEmpItem = (emp: EmpreendedorCanonico) => {
    onSelectEmpreendedor(emp);
    setEmpQuery('');
    // Also auto-link single barrage if entrepreneur has exactly one registered barrage
    const empBarragens = barragens.filter((b) => b.empreendedorId === emp.id);
    if (empBarragens.length === 1 && !selectedBarragemId) {
      onSelectBarragem(empBarragens[0]);
    }
  };

  const handleStageRtItem = (rt: ResponsavelTecnicoCanonico) => {
    setStagedRtId(rt.id);
    setRtQuery('');
    setNewArtInput('');
    onSelectRT?.(rt);
  };

  const handleSaveNewArt = async () => {
    if (!stagedRt) return;
    const cleanArt = newArtInput.trim();
    if (!cleanArt) {
      toast.error('Digite o número da nova ART para salvar e vincular.');
      return;
    }

    setSavingArt(true);
    try {
      const targetBarragemNome =
        nomeBarragem?.trim() || selectedBarragem?.nomeBarragem || undefined;
      const targetEmpreendedorNome = selectedEmpreendedor?.nome || undefined;
      const res = await linkArtToRT({
        rtId: stagedRt.id,
        rtNome: stagedRt.nome,
        registroProfissional: stagedRt.registroProfissional,
        formacaoProfissional: stagedRt.formacaoProfissional,
        cpf: stagedRt.cpf,
        art: cleanArt,
        barragemId: selectedBarragemId || undefined,
        barragemNome: targetBarragemNome,
        empreendedorId: selectedEmpreendedorId || undefined,
        empreendedorNome: targetEmpreendedorNome,
      });
      if (!res.success || !res.data) {
        throw new Error(res.message || 'Erro ao salvar ART no Administra.');
      }
      const updatedRt = res.data;
      setStagedRtId(updatedRt.id);
      setNewArtInput('');
      onSelectRT?.(updatedRt, cleanArt);
      toast.success(`ART ${cleanArt} salva no Administra e vinculada a ${updatedRt.nome}!`);
    } catch (error: any) {
      toast.error(error?.message || 'Erro ao salvar ART no Administra.');
    } finally {
      setSavingArt(false);
    }
  };

  return (
    <div className="rounded-2xl sm:rounded-3xl border-2 border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-slate-50 p-4 sm:p-5 md:p-6 space-y-4 sm:space-y-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-200/70 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20 shrink-0">
            <Database size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                Base Central • Administra Barragens
              </h3>
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-xs font-black uppercase tracking-wider">
                Ecossistema CSB
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 font-medium mt-0.5">
              Consulte por <strong className="text-slate-800">Nome, CPF/CNPJ ou CAR/MT</strong> ({empreendedores.length} empreendedores,{' '}
              {barragens.length} barragens, {responsaveisTecnicos.length} RTs).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {!effectiveReadOnly && onSaveToAdministra && (
            <button
              type="button"
              disabled={loading || refreshing || savingToAdministra}
              onClick={onSaveToAdministra}
              className="px-3.5 py-2 min-h-[36px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
              title="Salvar ou atualizar Empreendedor, Barragem e RT diretamente no Administra"
            >
              {savingToAdministra ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {selectedEmpreendedorId || selectedBarragemId ? 'Atualizar no Administra' : 'Salvar no Administra'}
            </button>
          )}

          {!effectiveReadOnly && (
            <button
              type="button"
              disabled={loading || refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshEcosystem();
                } finally {
                  setRefreshing(false);
                }
              }}
              className="px-3.5 py-2 min-h-[36px] rounded-xl border border-emerald-300 bg-white text-xs font-bold text-emerald-800 hover:bg-emerald-50 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw size={14} className={loading || refreshing ? 'animate-spin' : ''} />
              Atualizar Base
            </button>
          )}

          {(selectedEmpreendedorId || selectedBarragemId) && !effectiveReadOnly && onClearLinks && (
            <button
              type="button"
              onClick={onClearLinks}
              className="px-3.5 py-2 min-h-[36px] rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:text-rose-700 hover:border-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <X size={14} /> Desvincular Seleção
            </button>
          )}
        </div>
      </div>

      {/* Pickers */}
      {!effectiveReadOnly && (
        <div className="grid grid-cols-1 gap-4">
          {/* Empreendedor Picker */}
          <div className="space-y-1.5 relative">
            <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Building2 size={14} className="text-emerald-600" /> Buscar Empreendedor (Nome, CPF/CNPJ ou CAR)
            </label>
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={empQuery}
                onChange={(e) => setEmpQuery(e.target.value)}
                placeholder="Nome, CPF/CNPJ ou CAR/MT..."
                className="w-full pl-10 pr-10 py-2.5 min-h-[42px] bg-white border border-slate-300 rounded-t-xl text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 outline-none"
              />
              {empQuery && (
                <button
                  type="button"
                  onClick={() => setEmpQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                  aria-label="Limpar busca de empreendedor"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {empQuery.trim().length > 0 && (
              <div className="rounded-xl border border-emerald-300 bg-white shadow-lg max-h-72 overflow-y-auto divide-y divide-slate-100">
                {pagedEmpreendedores.items.length === 0 ? (
                  <p className="p-3.5 text-sm text-slate-600">
                    Nenhum empreendedor encontrado para "{empQuery}". Você pode preencher manualmente nos campos abaixo.
                  </p>
                ) : (
                  pagedEmpreendedores.items.map((emp) => (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => handleSelectEmpItem(emp)}
                      className="w-full text-left px-4 py-3 hover:bg-emerald-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-black text-slate-900 break-words">{emp.nome}</p>
                        <p className="text-xs font-semibold text-slate-600 break-words">
                          {emp.cpfCnpj || 'S/Doc'}
                          {emp.carMt ? ` • CAR: ${emp.carMt}` : ''}
                          {emp.municipio ? ` • ${emp.municipio}/${emp.uf || 'MT'}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black uppercase">
                        Usar
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            <select
              value={selectedEmpreendedorId || ''}
              onChange={(e) => {
                const found = allEmpreendedores.find((item) => item.id === e.target.value);
                if (found) handleSelectEmpItem(found);
              }}
              className="w-full px-3.5 py-2.5 min-h-[42px] bg-white border border-t-0 border-slate-300 rounded-b-xl text-sm font-bold text-slate-900 focus:border-emerald-600 outline-none"
            >
              <option value="">
                {allEmpreendedores.length === 0
                  ? 'Nenhum empreendedor na base (será salvo ao concluir)'
                  : `-- Escolher empreendedor (${pagedEmpreendedores.total}) --`}
              </option>
              {selectedEmpreendedor &&
                !pagedEmpreendedores.items.some((item) => item.id === selectedEmpreendedor.id) && (
                  <option value={selectedEmpreendedor.id}>
                    {selectedEmpreendedor.nome} {selectedEmpreendedor.cpfCnpj ? `(${selectedEmpreendedor.cpfCnpj})` : ''}{' '}
                    [{ECOSYSTEM_SYSTEM_LABELS[selectedEmpreendedor.sourceSystem].shortName}]
                  </option>
                )}
              {pagedEmpreendedores.items.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nome} {emp.cpfCnpj ? `(${emp.cpfCnpj})` : ''}{' '}
                  {emp.carMt ? `[CAR: ${emp.carMt}]` : ''}{' '}
                  [{localEmpIdSet.has(emp.id) && !officialEmpIdSet.has(emp.id) && !remoteEmpHitIdSet.has(emp.id)
                    ? 'Local no navegador'
                    : ECOSYSTEM_SYSTEM_LABELS[emp.sourceSystem].shortName}]
                </option>
              ))}
            </select>
            {pagedEmpreendedores.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <span className="tabular-nums font-medium">
                  Página {pagedEmpreendedores.page} de {pagedEmpreendedores.totalPages} ({pagedEmpreendedores.total} empreendedores)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={empPage <= 1}
                    onClick={() => setEmpPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Anterior
                  </button>
                  <button
                    type="button"
                    disabled={empPage >= pagedEmpreendedores.totalPages}
                    onClick={() => setEmpPage((p) => Math.min(pagedEmpreendedores.totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Próxima <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Barragem Picker */}
          <div className="space-y-1.5 relative">
            <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Waves size={14} className="text-emerald-600" /> Buscar Barragem (Nome, SNISB, CAR, Município, Processo ou ID)
            </label>
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={barQuery}
                onChange={(e) => setBarQuery(e.target.value)}
                placeholder="Nome, SNISB, CAR, município, processo ou ID..."
                className="w-full pl-10 pr-10 py-2.5 min-h-[42px] bg-white border border-slate-300 rounded-t-xl text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 outline-none"
              />
              {barQuery && (
                <button
                  type="button"
                  onClick={() => setBarQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                  aria-label="Limpar busca de barragem"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {barQuery.trim().length > 0 && (
              <div className="rounded-xl border border-emerald-300 bg-white shadow-lg max-h-72 overflow-y-auto divide-y divide-slate-100">
                {pagedBarragens.items.length === 0 ? (
                  <p className="p-3.5 text-sm text-slate-600">
                    Nenhuma barragem encontrada para "{barQuery}".
                  </p>
                ) : (
                  pagedBarragens.items.map((bar) => {
                    const rel = describeBarragemRelationship(bar, { selectedEmpreendedorId });
                    return (
                      <button
                        key={bar.id}
                        type="button"
                        onClick={() => {
                          onSelectBarragem(bar);
                          setBarQuery('');
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-emerald-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-black text-slate-900 break-words">
                            {bar.nomeBarragem || bar.empreendimento || bar.id}
                          </p>
                          <p className="text-xs font-semibold text-slate-600 break-words">
                            {bar.municipio || 'Município não informado'}
                            {bar.codigoSnisb ? ` • SNISB: ${bar.codigoSnisb}` : ''}
                            {bar.car ? ` • CAR: ${bar.car}` : ''}
                            {bar.empreendedorNome ? ` • ${bar.empreendedorNome}` : ''}
                          </p>
                          <p className="text-xs font-semibold text-slate-600">
                            {rel.label} · {rel.coordinatesLabel}
                          </p>
                        </div>
                        <span className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black uppercase">
                          Usar
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            <select
              value={selectedBarragemId || ''}
              onChange={(e) => {
                const found = allBarragens.find((item) => item.id === e.target.value);
                if (found) onSelectBarragem(found);
              }}
              className="w-full px-3.5 py-2.5 min-h-[42px] bg-white border border-t-0 border-slate-300 rounded-b-xl text-sm font-bold text-slate-900 focus:border-emerald-600 outline-none"
            >
              <option value="">
                {allBarragens.length === 0
                  ? 'Nenhuma barragem na base (será salva ao concluir)'
                  : `-- Escolher barragem (${pagedBarragens.total}) --`}
              </option>
              {selectedBarragem &&
                !pagedBarragens.items.some((item) => item.id === selectedBarragem.id) && (
                  <option value={selectedBarragem.id}>
                    {selectedBarragem.nomeBarragem || selectedBarragem.id}{' '}
                    {selectedBarragem.codigoSnisb ? `[SNISB: ${selectedBarragem.codigoSnisb}]` : ''} —{' '}
                    {selectedBarragem.municipio || 'MT'} [
                    {describeBarragemRelationship(selectedBarragem, { selectedEmpreendedorId }).label}]
                  </option>
                )}
              {pagedBarragens.items.map((bar) => {
                const rel = describeBarragemRelationship(bar, { selectedEmpreendedorId });
                const isLocalBar =
                  localBarIdSet.has(bar.id) && !officialBarIdSet.has(bar.id) && !remoteBarHitIdSet.has(bar.id);
                return (
                  <option key={bar.id} value={bar.id}>
                    {bar.nomeBarragem || bar.empreendimento || bar.id}{' '}
                    {bar.codigoSnisb ? `[SNISB: ${bar.codigoSnisb}]` : ''} — {bar.municipio || 'Sem município'} [
                    {isLocalBar ? 'Local no navegador' : rel.label}
                    {!rel.hasCoordinates ? ' · coord. indisponíveis' : ''}]
                  </option>
                );
              })}
            </select>
            {pagedBarragens.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <span className="tabular-nums font-medium">
                  Página {pagedBarragens.page} de {pagedBarragens.totalPages} ({pagedBarragens.total} barragens)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={barPage <= 1}
                    onClick={() => setBarPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Anterior
                  </button>
                  <button
                    type="button"
                    disabled={barPage >= pagedBarragens.totalPages}
                    onClick={() => setBarPage((p) => Math.min(pagedBarragens.totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Próxima <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RT Picker */}
          {onSelectRT && (
            <div className="space-y-2 relative">
              <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <UserCheck size={14} className="text-emerald-600" /> Vincular RT da Base
              </label>
              <div className="relative">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={rtQuery}
                  onChange={(e) => setRtQuery(e.target.value)}
                  placeholder="Filtrar RT, CREA, CPF ou ART..."
                  className="w-full pl-10 pr-10 py-2.5 min-h-[42px] bg-white border border-slate-300 rounded-t-xl text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 outline-none"
                />
                {rtQuery && (
                  <button
                    type="button"
                    onClick={() => setRtQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                    aria-label="Limpar busca de RT"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              {rtQuery.trim().length > 0 && (
                <div className="rounded-xl border border-emerald-300 bg-white shadow-lg max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {pagedRTs.items.length === 0 ? (
                    <p className="p-3.5 text-sm text-slate-600">
                      Nenhum RT encontrado para "{rtQuery}". Preencha manualmente abaixo para cadastrar no Administra.
                    </p>
                  ) : (
                    pagedRTs.items.map((rt) => (
                      <button
                        key={rt.id}
                        type="button"
                        onClick={() => handleStageRtItem(rt)}
                        className="w-full text-left px-4 py-3 hover:bg-emerald-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-black text-slate-900 break-words">{rt.nome}</p>
                          <p className="text-xs font-semibold text-slate-600 break-words">
                            {rt.registroProfissional || 'Sem CREA/Registro'}
                            {rt.cpf ? ` • CPF: ${rt.cpf}` : ''}
                            {rt.formacaoProfissional ? ` • ${rt.formacaoProfissional}` : ''}
                            {rt.art ? ` • ART: ${rt.art}` : ''}
                            {rt.artsVinculadas && rt.artsVinculadas.length > 0
                              ? ` (${rt.artsVinculadas.length} ART${rt.artsVinculadas.length > 1 ? 's' : ''} no Administra)`
                              : ''}
                          </p>
                        </div>
                        <span className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black uppercase">
                          Selecionar
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <select
                value={stagedRtId}
                onChange={(e) => {
                  const found = allResponsaveisTecnicos.find((rt) => rt.id === e.target.value);
                  if (found) {
                    handleStageRtItem(found);
                  } else {
                    setStagedRtId('');
                    setNewArtInput('');
                  }
                }}
                className="w-full px-3.5 py-2.5 min-h-[42px] bg-white border border-t-0 border-slate-300 rounded-b-xl text-sm font-bold text-slate-900 focus:border-emerald-600 outline-none"
              >
                <option value="">
                  {allResponsaveisTecnicos.length === 0
                    ? 'Nenhum RT na base ainda'
                    : `-- Escolher RT e vincular/cadastrar ART (${pagedRTs.total}) --`}
                </option>
                {pagedRTs.items.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.nome} {rt.registroProfissional ? `(${rt.registroProfissional})` : ''}
                    {rt.art ? ` • ART: ${rt.art}` : ''} [
                    {localRtIdSet.has(rt.id)
                      ? 'Local no navegador'
                      : ECOSYSTEM_SYSTEM_LABELS[rt.sourceSystem].shortName}]
                  </option>
                ))}
              </select>
              {pagedRTs.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                  <span className="tabular-nums font-medium">
                    Página {pagedRTs.page} de {pagedRTs.totalPages} ({pagedRTs.total} RTs)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={rtPage <= 1}
                      onClick={() => setRtPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft size={14} /> Anterior
                    </button>
                    <button
                      type="button"
                      disabled={rtPage >= pagedRTs.totalPages}
                      onClick={() => setRtPage((p) => Math.min(pagedRTs.totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      Próxima <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}

              {stagedRt && (
                <div className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-3 shadow-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-black uppercase tracking-wider text-emerald-800">
                        RT Selecionado para Vínculo de ART
                      </p>
                      <p className="text-sm sm:text-base font-black text-slate-900 break-words">{stagedRt.nome}</p>
                      <p className="text-xs font-semibold text-slate-600 break-words">
                        {stagedRt.registroProfissional || 'Sem CREA/Registro'}
                        {stagedRt.cpf ? ` • CPF: ${stagedRt.cpf}` : ''}
                        {stagedRt.formacaoProfissional ? ` • ${stagedRt.formacaoProfissional}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStagedRtId('');
                        setNewArtInput('');
                      }}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                      aria-label="Fechar vínculo de ART"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {stagedRtArts.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-black uppercase tracking-wider text-slate-600">
                        ARTs já salvas no Administra (clique para usar)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {stagedRtArts.map((entry) => (
                          <button
                            key={entry.art}
                            type="button"
                            onClick={() => {
                              onSelectRT(stagedRt, entry.art);
                              toast.success(`ART ${entry.art} aplicada ao documento.`);
                            }}
                            className="px-3.5 py-2 min-h-[38px] rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold flex flex-col items-start transition-colors cursor-pointer text-left"
                          >
                            <span>ART: {entry.art}</span>
                            {(entry.barragemNome || entry.empreendedorNome) && (
                              <span className="text-xs font-medium text-emerald-800">
                                {[entry.barragemNome, entry.empreendedorNome].filter(Boolean).join(' • ')}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2.5 border-t border-slate-200 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Cadastrar Nova ART no Administra
                      </label>
                      <span className="text-xs font-semibold text-slate-600">
                        Empreendimento:{' '}
                        <strong className="text-slate-800">
                          {nomeBarragem?.trim() ||
                            selectedBarragem?.nomeBarragem ||
                            selectedEmpreendedor?.nome ||
                            'Vínculo do documento atual'}
                        </strong>
                      </span>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={newArtInput}
                        onChange={(e) => setNewArtInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveNewArt();
                          }
                        }}
                        placeholder="Digite a nova ART (ex.: MT20260012345)..."
                        className="flex-1 px-3.5 py-2.5 min-h-[42px] bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-500 focus:border-emerald-600 focus:bg-white outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingArt || !newArtInput.trim()}
                        onClick={() => void handleSaveNewArt()}
                        className="px-4 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {savingArt ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <PlusCircle size={15} />
                        )}
                        Salvar ART no Administra e Vincular
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Selected entities + Register pending entities */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {selectedEmpreendedor ? (
            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border ${
                isLocalSelectedEmp
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <CheckCircle2
                size={16}
                className={`${isLocalSelectedEmp ? 'text-amber-700' : 'text-emerald-600'} shrink-0`}
              />
              <span>
                {isLocalSelectedEmp
                  ? `Empreendedor local no navegador (${selectedEmpreendedor.nome}) • Sem confirmação oficial ao vivo do Administra`
                  : (
                    <>
                      Empreendedor vinculado no Administra ({selectedEmpreendedor.nome}) • Origem:{' '}
                      <strong>{ECOSYSTEM_SYSTEM_LABELS[selectedEmpreendedor.sourceSystem].shortName}</strong>
                    </>
                  )}
              </span>
            </div>
          ) : (
            !effectiveReadOnly && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs font-bold border bg-amber-50 border-amber-200 text-amber-950">
                <div className="flex items-center gap-2">
                  <Database size={15} className="text-amber-700 shrink-0" />
                  <span>
                    Empreendedor não vinculado — salvo apenas no rascunho local até cadastrar no Administra.
                  </span>
                </div>
                {onRegisterEmpreendedor && hasPendingEmpreendedor && (
                  <button
                    type="button"
                    disabled={registeringEntity !== null}
                    onClick={() => void onRegisterEmpreendedor()}
                    className="px-3.5 py-2 min-h-[34px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {registeringEntity === 'empreendedor' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <PlusCircle size={14} />
                    )}
                    Cadastrar Empreendedor na Base de Dados
                  </button>
                )}
              </div>
            )
          )}

          {selectedBarragem && !hasPendingBarragem ? (
            <div
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border ${
                isLocalSelectedBar
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <CheckCircle2
                size={16}
                className={`${isLocalSelectedBar ? 'text-amber-700' : 'text-emerald-600'} shrink-0`}
              />
              <span>
                {isLocalSelectedBar
                  ? `Barragem local no navegador (${selectedBarragem.nomeBarragem || selectedBarragem.id}) • Sem confirmação oficial do Administra`
                  : `${selectedBarragemRelationship?.label || 'Administra — vínculo oficial'} (${selectedBarragem.nomeBarragem || selectedBarragem.id})`}
                {typeof barragemCount === 'number' && barragemCount > 1 ? ` (${barragemCount} no documento)` : ''}
                {selectedBarragemRelationship && !selectedBarragemRelationship.hasCoordinates
                  ? ' • coordenadas indisponíveis'
                  : ''}
              </span>
            </div>
          ) : (
            !effectiveReadOnly && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs font-bold border bg-amber-50 border-amber-200 text-amber-950">
                <div className="flex items-center gap-2">
                  <Waves size={15} className="text-amber-700 shrink-0" />
                  <span>
                    {typeof barragemCount === 'number' && barragemCount > 1
                      ? 'Existem barragens pendentes de cadastro na base Administra.'
                      : 'Barragem não vinculada — temporária no rascunho até cadastrar na base.'}
                  </span>
                </div>
                {onRegisterBarragem && hasPendingBarragem && (
                  <button
                    type="button"
                    disabled={registeringEntity !== null}
                    onClick={() => void onRegisterBarragem()}
                    className="px-3.5 py-2 min-h-[34px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {registeringEntity === 'barragem' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <PlusCircle size={14} />
                    )}
                    Cadastrar Barragem na Base de Dados
                  </button>
                )}
              </div>
            )
          )}

          {!effectiveReadOnly && hasPendingRT && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs font-bold border bg-amber-50 border-amber-200 text-amber-950">
              <div className="flex items-center gap-2">
                <UserCheck size={15} className="text-amber-700 shrink-0" />
                <span>
                  RT(s) pendente(s) no Administra
                  {unregisteredRtNames.length > 0 ? `: ${unregisteredRtNames.join(', ')}` : ''}.
                </span>
              </div>
              {onRegisterRT && (
                <button
                  type="button"
                  disabled={registeringEntity !== null}
                  onClick={() => void onRegisterRT()}
                  className="px-3.5 py-2 min-h-[34px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {registeringEntity === 'rt' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <PlusCircle size={14} />
                  )}
                  Cadastrar Responsável Técnico na Base de Dados
                </button>
              )}
            </div>
          )}

          {!effectiveReadOnly && (
            <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 border border-blue-200 text-blue-900">
              <PencilLine size={15} className="text-blue-700 shrink-0" />
              Documentos do Notifica podem ser salvos e concluídos normalmente; escritas na base do Administra estão temporariamente indisponíveis.
            </span>
          )}
        </div>
      </div>

      {/* Optional cross-system request shortcut if originating outside Notifica */}
      {externalLinkedRecords.length > 0 && !effectiveReadOnly && (
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            <strong className="text-slate-900">Registro vinculado a outro módulo ({externalLinkedRecords.map((item) => item.label).join(' / ')}):</strong>{' '}
            Ao editar nos campos abaixo e salvar o documento, a versão atualizada será salva normalmente. Caso deseje formalizar uma solicitação de revisão ao administrador de origem, use a opção ao lado.
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {externalLinkedRecords.map((item) => (
              <button
                key={item.record.id}
                type="button"
                onClick={() =>
                  setChangeModalState({
                    isOpen: true,
                    targetType: item.type,
                    record: item.record,
                  })
                }
                className="px-3.5 py-2 min-h-[36px] bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <GitPullRequest size={14} />
                Solicitar Revisão ({item.type === 'EMPREENDEDOR' ? 'Empreendedor' : 'Barragem'})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Related Ecosystem Documents (collapsible, on-demand, paginated) */}
      <RelatedDocumentsPanel
        barragemId={selectedBarragemId}
        empreendedorId={selectedEmpreendedorId}
        processo={processo}
        codigoSnisb={codigoSnisb || selectedBarragem?.codigoSnisb}
        nomeBarragem={nomeBarragem || selectedBarragem?.nomeBarragem}
        excludeId={currentDocumentId}
        defaultExpanded={false}
        onOpenLocalDocument={onOpenRelatedDocument}
      />

      <ChangeRequestModal
        isOpen={changeModalState.isOpen}
        onClose={() => setChangeModalState((prev) => ({ ...prev, isOpen: false }))}
        targetType={changeModalState.targetType}
        record={changeModalState.record}
      />
    </div>
  );
};
