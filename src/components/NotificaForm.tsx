import React, { useState, useEffect, useContext, useMemo } from 'react';
import { 
  Save, Download, ArrowLeft, Eraser, FileDown, CheckCircle, CheckCircle2, Loader2, 
  MapPin, Phone, Building2, FileText, ClipboardList, Eye,
  ChevronDown, ChevronUp, Users, Plus, PlusCircle, X, Search, Globe, RefreshCw,
  Trash2, ArrowUp, ArrowDown, Crosshair, Database
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import ConfirmModal from './ui/ConfirmModal';
import { NotificacaoData, BarragemCoordenada } from '../types';
import { generateNotificacaoDoc } from '../services/docxService';
import { generateNotificacaoPDF } from '../services/pdfService';
import {
  buildNotificacaoText,
  buildNotificacaoSigaDocText,
  coordenadasGmsToStrings,
  stringsToCoordenadasGms,
} from '../services/documentTemplates';
import { logActivity } from '../lib/audit';
import { DataContext } from '../contexts/DataContext';
import { EcosystemContext } from '../contexts/EcosystemContext';
import { OPS_MUNICIPIOS, OPS_ANALISTA } from '../constants';
import { NotificacaoMiniMap } from './NotificacaoMiniMap';
import {
  BarragemCanonica,
  CURRENT_SYSTEM_ID,
  EmpreendedorCanonico,
} from '../types/ecosystem';
import { AdministraEntityPicker } from './ecosystem/AdministraEntityPicker';
import { CarCoordinateLookup } from './ecosystem/CarCoordinateLookup';
import { matchMunicipioMT } from '../services/carLookupService';

import { sanitizeObject } from '../lib/security';
import { getActiveAuthUser } from '../lib/supabase';
import RelatorioTecnicoSection from './RelatorioTecnicoSection';
import { useAuth } from '../contexts/AuthContext';
import { SolicitarVistoriaModal } from './SolicitarVistoriaModal';
import { formatCoordenadasSimplesString } from '../types/solicitacoesVistoria';
import {
  describeBarragemRelationship,
  searchBarragens,
} from '../lib/barragemSearch';
import {
  canUserEditDraft,
  canUserRectifyDocument,
  createRetificationDraft,
  isConcludedStatus,
} from '../lib/documentPermissions';
import {
  applyFieldProposals,
  detectNonEmptyFieldConflicts,
  type ConflictItem,
  type FieldProposal,
} from '../lib/formSelectionMerge';
import { EntityOverwriteModal } from './ui/EntityOverwriteModal';
import { RetificarDocumentoModal } from './ui/RetificarDocumentoModal';

interface NotificaFormProps {
  onBack: () => void;
  initialData?: NotificacaoData | null;
  readOnly?: boolean;
}

const INITIAL_DATA: NotificacaoData = {
  id: crypto.randomUUID(),
  empreendedorNome: '',
  tipoDocumentoIdentificacao: 'CPF',
  documentoIdentificacao: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  municipioCorrespondencia: '',
  ufCorrespondencia: 'MT',
  cepCorrespondencia: '',
  telefone: '',
  nomeFantasia: '',
  atividade: 'Barragem',
  carMt: '',
  lat: '',
  long: '',
  barragens: [],
  enderecoEmpreendimento: '',
  municipioEmpreendimento: OPS_MUNICIPIOS[0],
  cepEmpreendimento: '',
  numProcesso: '',
  prazoVencimento: '90',
  objetivo: 'Notificação para o cadastro e a classificação do Dano Potencial Associado e Categoria de Risco, para barragens.',
  notificacaoGerada: '',
  oficioGerado: '',
  dataNotificacao: new Date().toISOString().split('T')[0],
  analistas: [],
  textoNotificacao: '',
  textoSigaDoc: '',
  anotacoesInternas: '',
  status: 'Rascunho',
  tipo_documento: 'Notificação',
  situacao: 'Em aberto'
};

const formatGMS = (value: string): string => {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length === 0) return '';
  let formatted = digits.slice(0, 2);
  if (digits.length > 2) formatted += '°' + digits.slice(2, 4);
  if (digits.length > 4) formatted += "'" + digits.slice(4, 6);
  if (digits.length > 6) formatted += "," + digits.slice(6, 8);
  if (digits.length === 8) formatted += '"';
  return formatted;
};

const formatCPF = (v: string) => {
  v = v.replace(/\D/g, "");
  if (v.length > 11) v = v.slice(0, 11);
  if (v.length <= 3) return v;
  if (v.length <= 6) return v.replace(/(\d{3})(\d{0,3})/, "$1.$2");
  if (v.length <= 9) return v.replace(/(\d{3})(\d{3})(\d{0,3})/, "$1.$2.$3");
  return v.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, "$1.$2.$3-$4");
};

const formatCNPJ = (v: string) => {
  v = v.replace(/\D/g, "");
  if (v.length > 14) v = v.slice(0, 14);
  if (v.length <= 2) return v;
  if (v.length <= 5) return v.replace(/(\d{2})(\d{0,3})/, "$1.$2");
  if (v.length <= 8) return v.replace(/(\d{2})(\d{3})(\d{0,3})/, "$1.$2.$3");
  if (v.length <= 12) return v.replace(/(\d{2})(\d{3})(\d{3})(\d{0,4})/, "$1.$2.$3/$4");
  return v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})/, "$1.$2.$3/$4-$5");
};

const formatPhone = (v: string) => {
  v = v.replace(/\D/g, "");
  if (v.length > 11) v = v.slice(0, 11);
  if (v.length > 10) {
    return v.replace(/(\d{2})(\d{5})(\d{4})/, "($1)$2-$3");
  } else if (v.length > 2) {
    return v.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1)$2-$3");
  }
  return v;
};

const formatCEP = (v: string) => {
  v = v.replace(/\D/g, "");
  if (v.length > 8) v = v.slice(0, 8);
  return v.replace(/(\d{5})(\d{3})/, "$1-$2");
};

const formatCARMT = (v: string) => {
  const digits = v.replace(/\D/g, "");
  if (digits.length === 0) return "";
  let res = "MT" + digits.slice(0, 6);
  if (digits.length > 6) {
    res += "/" + digits.slice(6, 10);
  }
  return res;
};

const NotificaForm: React.FC<NotificaFormProps> = ({ onBack, initialData, readOnly: readOnlyProp }) => {
  const { refreshData, saveNotificacao } = useContext(DataContext);
  const {
    empreendedores: administraEmps,
    barragens: registraBarragens,
    saveEmpreendedor,
    saveBarragem,
    syncEntitiesFromForm,
    refreshEcosystem,
  } = useContext(EcosystemContext);
  const { user, profile, canEdit } = useAuth();
  const [savingAdministra, setSavingAdministra] = useState(false);
  const [registeringEntity, setRegisteringEntity] = useState<'empreendedor' | 'barragem' | null>(null);
  const [registeringBarragemIndex, setRegisteringBarragemIndex] = useState<number | null>(null);
  const [isSolicitarVistoriaOpen, setIsSolicitarVistoriaOpen] = useState(false);
  const [isRetificarOpen, setIsRetificarOpen] = useState(false);
  const [rowBarragemSearch, setRowBarragemSearch] = useState<Record<number, string>>({});
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    entityLabel: string;
    conflicts: ConflictItem[];
    onApply: (mode: 'empty_only' | 'overwrite_all') => void;
  } | null>(null);
  
  const [formData, setFormData] = useState<NotificacaoData>(() => {
    const base = initialData ? { ...INITIAL_DATA, ...initialData } : { ...INITIAL_DATA, id: crypto.randomUUID() };

    let initialBarragens: BarragemCoordenada[] = (base.barragens && Array.isArray(base.barragens) && base.barragens.length > 0)
      ? [...base.barragens]
      : [];

    if (initialBarragens.length === 0) {
      if (base.lat || base.long) {
        initialBarragens = [{
          id: base.barragemId || crypto.randomUUID(),
          barragemId: base.barragemId,
          nome: base.nomeFantasia || 'Barragem 1',
          lat: base.lat || '',
          long: base.long || ''
        }];
      } else {
        initialBarragens = [{
          id: base.barragemId || crypto.randomUUID(),
          barragemId: base.barragemId,
          nome: base.nomeFantasia || 'Barragem 1',
          lat: '',
          long: ''
        }];
      }
    }

    return {
      ...base,
      barragens: initialBarragens,
      lat: initialBarragens[0]?.lat || base.lat || '',
      long: initialBarragens[0]?.long || base.long || ''
    };
  });

  const currentActor = useMemo(
    () => ({
      userId: user?.id,
      perfilId: profile?.id,
      name: profile?.nome,
      email: user?.email,
      canEdit,
    }),
    [user?.id, profile?.id, profile?.nome, user?.email, canEdit]
  );

  const readOnly = Boolean(readOnlyProp) || !canEdit || !canUserEditDraft(formData, currentActor);
  const canRectify = canUserRectifyDocument(formData, canEdit);

  const [isTextoEdited, setIsTextoEdited] = useState(() => {
    return Boolean(initialData?.textoNotificacaoCustomizado);
  });

  const [isSaving, setIsSaving] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<number, boolean>>({ 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true });
  const [showAnalistaDropdown, setShowAnalistaDropdown] = useState(false);
  const [analistaSearch, setAnalistaSearch] = useState('');
  const analistaDropdownRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (analistaDropdownRef.current && !analistaDropdownRef.current.contains(event.target as Node)) {
        setShowAnalistaDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleAnalistaToggle = (fullName: string) => {
    const currentAnalistas = formData.analistas || [];
    if (currentAnalistas.includes(fullName)) {
      handleInputChange('analistas', currentAnalistas.filter(a => a !== fullName));
    } else {
      handleInputChange('analistas', [...currentAnalistas, fullName]);
    }
  };

  const handleManualAnalistaAdd = () => {
    if (!analistaSearch.trim()) return;
    const name = analistaSearch.trim();
    const isThiago = name.toLowerCase() === 'thiago silveira da silva';
    const cargo = isThiago ? 'Residente Técnico' : 'Analista de Meio Ambiente';
    const fullName = `${name} / ${cargo} – SEMA/MT`;
    const currentAnalistas = formData.analistas || [];
    if (!currentAnalistas.includes(fullName)) {
      handleInputChange('analistas', [...currentAnalistas, fullName]);
    }
    setAnalistaSearch('');
  };

  const filteredAnalistas = OPS_ANALISTA.filter(name => 
    name.toLowerCase().includes(analistaSearch.toLowerCase())
  );

  // Barragem atualmente em edição / selecionada como alvo de captura do minimapa
  const [activeBarragemIndex, setActiveBarragemIndex] = useState<number>(0);

  // Manipulação dinâmica de coordenadas de barragens e ordem hierárquica
  const handleAddBarragem = () => {
    setFormData(prev => {
      const current = prev.barragens || [];
      const newIndex = current.length + 1;
      const updated: BarragemCoordenada[] = [
        ...current,
        {
          id: crypto.randomUUID(),
          nome: `Barragem ${newIndex}`,
          lat: '',
          long: ''
        }
      ];
      setIsTextoEdited(false);
      // Seleciona imediatamente a nova barragem adicionada para edição
      setActiveBarragemIndex(current.length);
      return {
        ...prev,
        barragens: updated
      };
    });
    toast.success('Novo campo de coordenadas de barragem adicionado e selecionado para edição.');
  };

  const handleRemoveBarragem = (indexToRemove: number) => {
    setFormData(prev => {
      const current = prev.barragens || [];
      if (current.length <= 1) {
        toast.warning('A notificação deve conter pelo menos uma coordenada de barragem.');
        return prev;
      }
      const updated = current.filter((_, idx) => idx !== indexToRemove);
      setIsTextoEdited(false);
      setActiveBarragemIndex(prevIdx => {
        if (prevIdx === indexToRemove) return Math.max(0, indexToRemove - 1);
        if (prevIdx > indexToRemove) return prevIdx - 1;
        return prevIdx;
      });
      return {
        ...prev,
        barragens: updated,
        lat: updated[0]?.lat || '',
        long: updated[0]?.long || ''
      };
    });
    toast.info('Coordenada de barragem removida.');
  };

  const handleMoveBarragem = (index: number, direction: 'up' | 'down') => {
    setFormData(prev => {
      const current = [...(prev.barragens || [])];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= current.length) return prev;

      const item = current[index];
      current[index] = current[targetIndex];
      current[targetIndex] = item;

      setIsTextoEdited(false);
      // Mantém a barragem movimentada selecionada
      setActiveBarragemIndex(targetIndex);
      return {
        ...prev,
        barragens: current,
        lat: current[0]?.lat || '',
        long: current[0]?.long || ''
      };
    });
    toast.success(`Ordem alterada: barragem ${direction === 'up' ? 'subiu' : 'desceu'} na hierarquia.`);
  };

  const handleBarragemChange = (index: number, field: 'nome' | 'lat' | 'long' | 'codigoSnisb', value: string) => {
    setActiveBarragemIndex(index);
    setFormData(prev => {
      const current = [...(prev.barragens || [])];
      if (!current[index]) return prev;

      current[index] = {
        ...current[index],
        [field]: value
      };

      const updates: Partial<NotificacaoData> = {
        barragens: current
      };

      if (index === 0 && (field === 'lat' || field === 'long')) {
        updates[field] = value;
      }

      return {
        ...prev,
        ...updates
      };
    });
  };

  const applyAssignedAdministraBarragemToRow = (
    index: number,
    found: BarragemCanonica,
    mode: 'empty_only' | 'overwrite_all'
  ) => {
    const { lat: latStr, long: longStr } = coordenadasGmsToStrings(found.coordenadasGMS);
    setFormData((prev) => {
      const current = [...(prev.barragens || [])];
      if (!current[index]) return prev;
      const row = current[index];
      const nextRow: BarragemCoordenada = {
        ...row,
        id: found.id,
        barragemId: found.id,
        nome: mode === 'empty_only' && row.nome?.trim() ? row.nome : found.nomeBarragem || row.nome,
        codigoSnisb:
          mode === 'empty_only' && row.codigoSnisb?.trim()
            ? row.codigoSnisb
            : found.codigoSnisb || row.codigoSnisb,
        municipio:
          mode === 'empty_only' && row.municipio?.trim()
            ? row.municipio
            : found.municipio || row.municipio,
        lat: mode === 'empty_only' && row.lat?.trim() ? row.lat : latStr || row.lat,
        long: mode === 'empty_only' && row.long?.trim() ? row.long : longStr || row.long,
      };
      current[index] = nextRow;
      return {
        ...prev,
        barragens: current,
        barragemId: index === 0 ? found.id : prev.barragemId || found.id,
        empreendedorId: prev.empreendedorId || found.empreendedorId,
        nomeFantasia: index === 0 ? nextRow.nome || prev.nomeFantasia : prev.nomeFantasia,
        lat: index === 0 ? nextRow.lat || prev.lat : prev.lat,
        long: index === 0 ? nextRow.long || prev.long : prev.long,
      };
    });
    toast.success(`Barragem "${found.nomeBarragem || found.id}" vinculada do Administra.`);
  };

  const handleAssignAdministraBarragemToRow = (index: number, barragemId: string) => {
    if (!barragemId) {
      setFormData(prev => {
        const current = [...(prev.barragens || [])];
        if (!current[index]) return prev;
        current[index] = { ...current[index], barragemId: undefined };
        return { ...prev, barragens: current };
      });
      return;
    }

    const found = registraBarragens.find((b) => b.id === barragemId);
    if (!found) return;

    const currentRow = (formData.barragens || [])[index];
    if (!currentRow) return;
    const { lat: latStr, long: longStr } = coordenadasGmsToStrings(found.coordenadasGMS);
    const proposals: FieldProposal<BarragemCoordenada>[] = [
      { key: 'nome', label: `Nome (Barragem #${index + 1})`, incomingValue: found.nomeBarragem },
      { key: 'codigoSnisb', label: `SNISB (Barragem #${index + 1})`, incomingValue: found.codigoSnisb },
      { key: 'municipio', label: `Município (Barragem #${index + 1})`, incomingValue: found.municipio },
      { key: 'lat', label: `Latitude (Barragem #${index + 1})`, incomingValue: latStr },
      { key: 'long', label: `Longitude (Barragem #${index + 1})`, incomingValue: longStr },
    ];
    const conflicts = detectNonEmptyFieldConflicts(currentRow, proposals);
    if (conflicts.length > 0) {
      setPendingOverwrite({
        entityLabel: `barragem "${found.nomeBarragem || found.id}"`,
        conflicts,
        onApply: (mode) => applyAssignedAdministraBarragemToRow(index, found, mode),
      });
      return;
    }
    applyAssignedAdministraBarragemToRow(index, found, 'overwrite_all');
  };

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean; 
    title: string; 
    message: string; 
    onConfirm: () => void; 
    variant: 'danger' | 'warning' | 'info';
    confirmLabel?: string;
    cancelLabel?: string;
  }>({ 
    isOpen: false, 
    title: '', 
    message: '', 
    onConfirm: () => {}, 
    variant: 'warning',
    confirmLabel: 'Confirmar',
    cancelLabel: 'Cancelar'
  });

  useEffect(() => {
    const texto = buildNotificacaoText(formData);
    const sigaDoc = buildNotificacaoSigaDocText(formData);

    setFormData(prev => {
      const updates: Partial<NotificacaoData> = { textoSigaDoc: sigaDoc };
      if (!isTextoEdited) {
        updates.textoNotificacao = texto;
      }
      return { ...prev, ...updates };
    });
  }, [
    formData.empreendedorNome, 
    formData.tipoDocumentoIdentificacao, 
    formData.documentoIdentificacao, 
    formData.carMt,
    formData.municipioEmpreendimento,
    formData.lat, 
    formData.long, 
    formData.barragens,
    formData.prazoVencimento, 
    formData.objetivo, 
    formData.analistas,
    formData.dataNotificacao,
    formData.notificacaoGerada,
    isTextoEdited
  ]);

  const handleForceUpdateText = () => {
    const novoTexto = buildNotificacaoText(formData);
    const novoSigaDoc = buildNotificacaoSigaDocText(formData);
    setIsTextoEdited(false);
    setFormData(prev => ({
      ...prev,
      textoNotificacao: novoTexto,
      textoSigaDoc: novoSigaDoc,
      textoNotificacaoCustomizado: false,
    }));
    toast.success('Texto da notificação regenerado com as informações do formulário!');
  };

  const toggleSection = (section: number) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const handleInputChange = (field: keyof NotificacaoData, value: any) => {
    if (field !== 'textoNotificacao' && field !== 'textoSigaDoc') {
      setIsTextoEdited(false);
    }
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const syncNotificaEntitiesToAdministra = async (source: NotificacaoData) => {
    const sanitized = sanitizeObject(source);
    const activeBarragens =
      Array.isArray(sanitized.barragens) && sanitized.barragens.length > 0
        ? sanitized.barragens
        : [{
            id: sanitized.barragemId || crypto.randomUUID(),
            barragemId: sanitized.barragemId,
            nome: sanitized.nomeFantasia || 'Barragem 1',
            lat: sanitized.lat || '',
            long: sanitized.long || '',
          }];

    const primaryBarragemNome =
      activeBarragens[0]?.nome || sanitized.nomeFantasia || '';

    const barragensPayload = activeBarragens.map((b, idx) => ({
      existingBarragemId: b.barragemId || (idx === 0 ? sanitized.barragemId : undefined),
      nomeBarragem:
        b.nome ||
        (idx === 0 ? sanitized.nomeFantasia : '') ||
        `${sanitized.nomeFantasia || 'Barragem'} ${idx + 1}`.trim(),
      codigoSnisb: b.codigoSnisb,
      municipio: b.municipio || sanitized.municipioEmpreendimento,
      usoPreponderante: b.usoPreponderante,
      tipoBarragem: b.tipoBarragem,
      altura: b.altura,
      volume: b.volume,
      coordenadasGMS: stringsToCoordenadasGms(b.lat, b.long),
    }));

    const syncRes = await syncEntitiesFromForm({
      existingEmpreendedorId: sanitized.empreendedorId,
      existingBarragemId: sanitized.barragemId,
      empreendedorNome: sanitized.empreendedorNome,
      tipoPessoa: sanitized.tipoDocumentoIdentificacao,
      cpfCnpj: sanitized.documentoIdentificacao,
      telefone: sanitized.telefone,
      logradouro: sanitized.logradouro,
      numero: sanitized.numero,
      complemento: sanitized.complemento,
      bairro: sanitized.bairro,
      municipio: sanitized.municipioEmpreendimento,
      uf: sanitized.ufCorrespondencia,
      cep: sanitized.cepCorrespondencia,
      carMt: sanitized.carMt,
      nomeBarragem: primaryBarragemNome,
      processo: sanitized.numProcesso,
      coordenadasGMS: stringsToCoordenadasGms(
        activeBarragens[0]?.lat || sanitized.lat,
        activeBarragens[0]?.long || sanitized.long
      ),
      barragens: barragensPayload,
      analista: sanitized.analistas?.[0] || getActiveAuthUser()?.name || getActiveAuthUser()?.email || '',
    });

    const updatedBarragens = activeBarragens.map((b, idx) => ({
      ...b,
      barragemId: syncRes.barragemIds[idx] || b.barragemId,
    }));

    return {
      sanitizedFormData: {
        ...sanitized,
        barragens: updatedBarragens,
      },
      resolvedEmpreendedorId: syncRes.empreendedorId || sanitized.empreendedorId,
      resolvedBarragemId: syncRes.barragemIds[0] || syncRes.barragemId || sanitized.barragemId,
      resolvedBarragemIds: syncRes.barragemIds,
      syncRes,
    };
  };

  const handleSaveOnlyToAdministra = async () => {
    if (!formData.empreendedorNome && !formData.documentoIdentificacao && !(formData.barragens || []).some(b => b.nome)) {
      toast.error('Preencha ao menos o Empreendedor ou a(s) Barragem(ns) para salvar no Administra.');
      return;
    }
    setSavingAdministra(true);
    try {
      const {
        sanitizedFormData,
        resolvedEmpreendedorId,
        resolvedBarragemId,
        resolvedBarragemIds,
        syncRes,
      } = await syncNotificaEntitiesToAdministra(formData);

      setFormData(prev => ({
        ...prev,
        empreendedorId: resolvedEmpreendedorId,
        barragemId: resolvedBarragemId,
        barragemIds: resolvedBarragemIds,
        barragens: sanitizedFormData.barragens,
      }));
      await refreshEcosystem();
      toast.success(
        `Cadastro sincronizado no Administra (${resolvedBarragemIds.length || 1} barragem(ns)${
          syncRes.createdBarragemCount > 0 ? `, ${syncRes.createdBarragemCount} nova(s)` : ''
        }).`
      );
    } catch (error: any) {
      toast.error(error?.message || 'O cadastro no Administra não foi realizado.');
    } finally {
      setSavingAdministra(false);
    }
  };

  const normalizeLookupKey = (value?: string) =>
    (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const hasEmpreendedorManual = Boolean(
    formData.empreendedorNome?.trim() || formData.documentoIdentificacao?.trim()
  );

  const pendingBarragensIndices = (formData.barragens || [])
    .map((b, idx) => ({ b, idx }))
    .filter(
      ({ b }) =>
        !b.barragemId &&
        Boolean(
          b.nome?.trim() ||
            b.lat?.trim() ||
            b.long?.trim() ||
            b.codigoSnisb?.trim() ||
            formData.nomeFantasia?.trim()
        )
    );

  const handleRegisterEmpreendedor = async () => {
    const sanitized = sanitizeObject(formData);
    const nome = sanitized.empreendedorNome?.trim();
    if (!nome) {
      toast.error('Informe a Identificação do Empreendedor antes de cadastrar na base de dados.');
      return;
    }

    setRegisteringEntity('empreendedor');
    try {
      const digits = (sanitized.documentoIdentificacao || '').replace(/\D/g, '');
      const carNorm = normalizeLookupKey(sanitized.carMt).replace(/[^a-z0-9]/g, '');
      const nomeNorm = normalizeLookupKey(nome);

      const matched =
        (sanitized.empreendedorId
          ? administraEmps.find((e) => e.id === sanitized.empreendedorId)
          : undefined) ||
        (digits ? administraEmps.find((e) => (e.cpfCnpjNormalizado || '') === digits) : undefined) ||
        (carNorm
          ? administraEmps.find(
              (e) => normalizeLookupKey(e.carMt).replace(/[^a-z0-9]/g, '') === carNorm
            )
          : undefined) ||
        (!digits ? administraEmps.find((e) => normalizeLookupKey(e.nome) === nomeNorm) : undefined);

      const corrParts = (sanitized.municipioCorrespondencia || '').split('/');
      const municipioRes =
        corrParts[0]?.trim() || sanitized.municipioEmpreendimento || matched?.municipio;
      const ufRes = corrParts[1]?.trim() || sanitized.ufCorrespondencia || matched?.uf || 'MT';

      const res = await saveEmpreendedor(
        {
          ...(matched ? { id: matched.id } : {}),
          nome,
          tipoPessoa:
            sanitized.tipoDocumentoIdentificacao ||
            matched?.tipoPessoa ||
            (digits.length === 14 ? 'CNPJ' : 'CPF'),
          cpfCnpj: sanitized.documentoIdentificacao?.trim() || matched?.cpfCnpj || '',
          telefone: sanitized.telefone?.trim() || matched?.telefone,
          email: matched?.email,
          logradouro: sanitized.logradouro?.trim() || matched?.logradouro,
          numero: sanitized.numero?.trim() || matched?.numero,
          complemento: sanitized.complemento?.trim() || matched?.complemento,
          bairro: sanitized.bairro?.trim() || matched?.bairro,
          municipio: municipioRes,
          uf: ufRes,
          cep: sanitized.cepCorrespondencia?.trim() || matched?.cep,
          carMt: sanitized.carMt?.trim() || matched?.carMt,
          situacao: matched?.situacao || 'ativo',
          sourceSystem: matched?.sourceSystem || CURRENT_SYSTEM_ID,
          createdByAnalyst:
            matched?.createdByAnalyst ||
            sanitized.analistas?.[0] ||
            sanitized.analista ||
            getActiveAuthUser()?.name ||
            getActiveAuthUser()?.email ||
            '',
        },
        matched ? { allowEditFromForm: true } : undefined
      );

      if (!res.success || !res.data) {
        throw new Error(res.message || 'Erro ao cadastrar empreendedor na base de dados.');
      }

      setFormData((prev) => ({ ...prev, empreendedorId: res.data!.id }));
      await refreshEcosystem();
      toast.success(`Empreendedor "${res.data.nome}" cadastrado e vinculado na base Administra!`);
    } catch (error: any) {
      toast.error(error?.message || 'Erro ao cadastrar empreendedor no Administra.');
    } finally {
      setRegisteringEntity(null);
    }
  };

  const handleRegisterBarragem = async (targetIndex?: number) => {
    const sanitized = sanitizeObject(formData);
    const activeBarragens =
      Array.isArray(sanitized.barragens) && sanitized.barragens.length > 0
        ? sanitized.barragens
        : [
            {
              id: sanitized.barragemId || crypto.randomUUID(),
              barragemId: sanitized.barragemId,
              nome: sanitized.nomeFantasia || 'Barragem 1',
              lat: sanitized.lat || '',
              long: sanitized.long || '',
            },
          ];

    const indicesToRegister =
      typeof targetIndex === 'number'
        ? [targetIndex]
        : activeBarragens
            .map((b, idx) => ({ b, idx }))
            .filter(({ b }) => !b.barragemId)
            .map(({ idx }) => idx);

    if (indicesToRegister.length === 0) {
      toast.info('Todas as barragens já estão cadastradas e vinculadas no Administra.');
      return;
    }

    setRegisteringEntity('barragem');
    if (typeof targetIndex === 'number') {
      setRegisteringBarragemIndex(targetIndex);
    }

    try {
      const updatedBarragens = [...activeBarragens];
      let savedCount = 0;

      for (const idx of indicesToRegister) {
        const b = updatedBarragens[idx];
        if (!b) continue;

        const nomeBarragem =
          b.nome?.trim() ||
          (idx === 0 ? sanitized.nomeFantasia?.trim() : '') ||
          `${sanitized.nomeFantasia || 'Barragem'} ${idx + 1}`.trim();

        if (!nomeBarragem) {
          toast.error(`Informe o nome da Barragem #${idx + 1} antes de cadastrar.`);
          continue;
        }

        const snisbNorm = normalizeLookupKey(b.codigoSnisb);
        const nameNorm = normalizeLookupKey(nomeBarragem);
        const matched =
          (b.barragemId ? registraBarragens.find((item) => item.id === b.barragemId) : undefined) ||
          (snisbNorm
            ? registraBarragens.find((item) => normalizeLookupKey(item.codigoSnisb) === snisbNorm)
            : undefined) ||
          registraBarragens.find(
            (item) =>
              normalizeLookupKey(item.nomeBarragem) === nameNorm &&
              (!sanitized.empreendedorId ||
                !item.empreendedorId ||
                item.empreendedorId === sanitized.empreendedorId)
          );

        const res = await saveBarragem(
          {
            ...(matched ? { id: matched.id } : {}),
            empreendedorId: sanitized.empreendedorId || matched?.empreendedorId,
            empreendedorNome:
              sanitized.empreendedorNome?.trim() || matched?.empreendedorNome,
            empreendedorCpfCnpj:
              sanitized.documentoIdentificacao?.trim() || matched?.empreendedorCpfCnpj,
            nomeBarragem,
            codigoSnisb: b.codigoSnisb?.trim() || matched?.codigoSnisb,
            processo: sanitized.numProcesso?.trim() || matched?.processo,
            municipio:
              b.municipio?.trim() ||
              sanitized.municipioEmpreendimento ||
              matched?.municipio,
            uf: 'MT',
            usoPreponderante: b.usoPreponderante || matched?.usoPreponderante,
            tipoBarragem: b.tipoBarragem || matched?.tipoBarragem,
            altura: b.altura || matched?.altura,
            volume: b.volume || matched?.volume,
            coordenadasGMS:
              b.lat || b.long
                ? stringsToCoordenadasGms(b.lat, b.long)
                : matched?.coordenadasGMS,
            sourceSystem: matched?.sourceSystem || CURRENT_SYSTEM_ID,
            createdByAnalyst:
              matched?.createdByAnalyst ||
              sanitized.analistas?.[0] ||
              sanitized.analista ||
              getActiveAuthUser()?.name ||
              getActiveAuthUser()?.email ||
              '',
          },
          matched ? { allowEditFromForm: true } : undefined
        );

        if (!res.success || !res.data) {
          throw new Error(res.message || `Erro ao cadastrar Barragem #${idx + 1}.`);
        }

        updatedBarragens[idx] = {
          ...b,
          id: res.data.id,
          barragemId: res.data.id,
          nome: res.data.nomeBarragem || b.nome,
        };
        savedCount++;
      }

      if (savedCount > 0) {
        const allIds = updatedBarragens.map((item) => item.barragemId).filter(Boolean) as string[];
        setFormData((prev) => ({
          ...prev,
          barragens: updatedBarragens,
          barragemId: updatedBarragens[0]?.barragemId || prev.barragemId,
          barragemIds: allIds,
        }));
        await refreshEcosystem();
        toast.success(
          savedCount === 1
            ? 'Barragem cadastrada e vinculada na base Administra!'
            : `${savedCount} barragens cadastradas e vinculadas na base Administra!`
        );
      }
    } catch (error: any) {
      toast.error(error?.message || 'Erro ao cadastrar barragem no Administra.');
    } finally {
      setRegisteringEntity(null);
      setRegisteringBarragemIndex(null);
    }
  };

  const handleSave = async (status: 'Rascunho' | 'Concluído') => {
    if (readOnly) {
      toast.error('Este documento está bloqueado para edição direta.');
      return;
    }
    // Validation: Only mandatory for "Concluído"
    if (status === 'Concluído') {
      if (!formData.empreendedorNome || !formData.documentoIdentificacao || !formData.numProcesso) {
        toast.error('Por favor, preencha os campos obrigatórios (Empreendedor, CPF/CNPJ e Processo) para concluir.');
        return;
      }

      if (formData.tipoDocumentoIdentificacao === 'CPF' && formData.documentoIdentificacao.length < 14) {
        toast.error('CPF inválido.');
        return;
      }

      if (formData.tipoDocumentoIdentificacao === 'CNPJ' && formData.documentoIdentificacao.length < 18) {
        toast.error('CNPJ inválido.');
        return;
      }
    } else {
      if (!formData.empreendedorNome && !formData.numProcesso) {
        toast.error('Preencha ao menos o nome do empreendedor ou o número do processo para salvar o rascunho.');
        return;
      }
    }

    setIsSaving(true);
    try {
      const sanitizedFormData = sanitizeObject(formData);
      const isFinalizing = status === 'Concluído';

      const resolvedEmpreendedorId = sanitizedFormData.empreendedorId;
      const resolvedBarragemId = sanitizedFormData.barragemId;
      const resolvedBarragemIds =
        sanitizedFormData.barragemIds ||
        (sanitizedFormData.barragens || []).map((b) => b.barragemId).filter(Boolean) as string[];
      const hasUnlinkedEntities = !resolvedEmpreendedorId || pendingBarragensIndices.length > 0;

      const res = await saveNotificacao({
        ...sanitizedFormData,
        id: formData.id || undefined,
        empreendedorId: resolvedEmpreendedorId,
        barragemId: resolvedBarragemId,
        barragemIds: resolvedBarragemIds,
        textoNotificacaoCustomizado: isTextoEdited,
        sourceSystem: sanitizedFormData.sourceSystem || CURRENT_SYSTEM_ID,
        analista: formData.analistas?.[0] || getActiveAuthUser()?.name || getActiveAuthUser()?.email || '',
        numProcesso: formData.numProcesso || 'S/N',
        empreendedorNome: formData.empreendedorNome || 'Rascunho sem nome',
        documentoIdentificacao: formData.documentoIdentificacao || '',
        municipioEmpreendimento: formData.municipioEmpreendimento,
        oficioGerado: formData.oficioGerado,
        status: status,
        tipo_documento: 'Notificação'
      });

      if (!res.success) {
        toast.error('Erro ao salvar no banco de dados.');
        return;
      }

      setFormData(prev => ({
        ...prev,
        id: res.data?.id || prev.id,
        status,
        empreendedorId: resolvedEmpreendedorId,
        barragemId: resolvedBarragemId,
        barragemIds: resolvedBarragemIds,
        barragens: sanitizedFormData.barragens,
        sourceSystem: res.data?.sourceSystem || CURRENT_SYSTEM_ID,
      }));

      toast.success(
        isFinalizing
          ? 'Notificação concluída e salva no Notifica!'
          : 'Rascunho salvo no Notifica.'
      );
      if (isFinalizing && hasUnlinkedEntities) {
        toast.warning(
          'Cadastro no Administra não realizado: a notificação foi salva no Notifica sem gravar novos cadastros na base do Administra.'
        );
      }

      await refreshData();

      if (status === 'Concluído') {
        setConfirmModal({
          isOpen: true,
          title: 'Notificação Concluída!',
          message: 'O documento foi salvo com sucesso no Notifica. Deseja voltar para o painel de controle?',
          variant: 'info',
          confirmLabel: 'Voltar ao Painel',
          cancelLabel: 'Continuar aqui',
          onConfirm: () => {
            onBack();
          }
        });
      }
    } catch (error) {
      console.error('Erro inesperado ao salvar notificação:', error);
      toast.error('Erro inesperado ao salvar.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClear = () => {
    setConfirmModal({
      isOpen: true,
      title: 'Limpar Formulário',
      message: 'Tem certeza que deseja limpar todos os campos? Esta ação não pode ser desfeita.',
      variant: 'danger',
      onConfirm: () => {
        setFormData({ ...INITIAL_DATA, id: formData.id });
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        toast.info('Formulário limpo.');
      }
    });
  };

  const handleDownloadDocx = async () => {
    try {
      await generateNotificacaoDoc(formData);
      toast.success('Documento gerado com sucesso!');
      logActivity({
        action: 'DOWNLOAD_NOTIFICACAO',
        details: `Download da Notificação efetuada. Notificado: ${formData.interessado || formData.empreendedorNome || '---'}. Município: ${formData.municipioEmpreendimento || '---'}`
      });
    } catch (error) {
      toast.error('Erro ao gerar documento.');
    }
  };

  const handleDownloadPDF = async () => {
    try {
      await generateNotificacaoPDF(formData as any);
      toast.success('PDF da notificação gerado com sucesso!');
      logActivity({
        action: 'DOWNLOAD_NOTIFICACAO',
        details: `Download da Notificação (PDF) efetuada. Notificado: ${formData.interessado || formData.empreendedorNome || '---'}. Município: ${formData.municipioEmpreendimento || '---'}`
      });
    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      toast.error('Erro ao gerar PDF da notificação.');
    }
  };

  return (
    <div className="p-3 sm:p-4 md:p-6 max-w-5xl mx-auto pb-20 w-full">
      {/* Top Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-slate-200 pb-4 mb-5 static md:sticky md:top-[61px] bg-slate-50/95 backdrop-blur-sm z-20 gap-3 pt-1">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button onClick={onBack} className="min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 rounded-full text-slate-600 transition-colors shrink-0 cursor-pointer" aria-label="Voltar">
            <ArrowLeft size={22} />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">Nova Notificação</h1>
            <p className="text-sm text-slate-600 truncate">Preencha os dados para gerar o documento oficial</p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full md:w-auto">
          {!readOnly && (
            <>
              <button 
                onClick={handleClear}
                className="min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition-all shadow-sm cursor-pointer"
              >
                <Eraser size={15} /> Limpar
              </button>
              <button 
                onClick={() => handleSave('Rascunho')}
                disabled={isSaving}
                className="min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salvar Rascunho
              </button>
              <button 
                onClick={() => handleSave('Concluído')}
                disabled={isSaving}
                className="min-h-[40px] col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition-all shadow-md shadow-emerald-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />} Concluir
              </button>
            </>
          )}
          <button 
            onClick={handleDownloadPDF}
            className="min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700 transition-all shadow-md shadow-rose-200 cursor-pointer"
            title="Exportar Notificação em PDF"
          >
            <FileDown size={15} /> Salvar PDF
          </button>
          <button 
            onClick={handleDownloadDocx}
            className="min-h-[40px] flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-all shadow-md shadow-blue-200 cursor-pointer"
          >
            <FileDown size={15} /> Salvar Docx
          </button>
          {canRectify && (
            <button
              type="button"
              onClick={() => setIsRetificarOpen(true)}
              className="min-h-[40px] col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 transition-all shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw size={15} /> Retificar
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setIsSolicitarVistoriaOpen(true)}
              className="min-h-[40px] col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-all shadow-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardList size={15} /> Solicitar vistoria
            </button>
          )}
        </div>
      </div>

      {(readOnly || formData.retificadoDeId) && (
        <div className="mb-5 space-y-2 text-sm">
          {isConcludedStatus(formData.status) && (
            <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-wrap items-center justify-between gap-3">
              <span>
                Notificação concluída em modo somente leitura. Alterações exigem retificação auditável preservando o documento original.
              </span>
              {canRectify && (
                <button
                  type="button"
                  onClick={() => setIsRetificarOpen(true)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer"
                >
                  Abrir retificação auditável
                </button>
              )}
            </div>
          )}
          {!isConcludedStatus(formData.status) && readOnly && (
            <div className="p-3.5 rounded-xl border border-slate-300 bg-slate-100 text-slate-800">
              Visualização somente leitura: documento pertence a outro autor ou seu perfil não possui permissão de edição.
            </div>
          )}
          {formData.retificadoDeId && (
            <div className="p-3.5 rounded-xl border border-sky-300 bg-sky-50 text-sky-900">
              Retificação v{formData.versaoRetificacao || 2} originada de <strong>{formData.retificadoDeId}</strong>
              {formData.retificacaoJustificativa ? ` — Justificativa: ${formData.retificacaoJustificativa}` : ''}
            </div>
          )}
        </div>
      )}

      <div className="space-y-8">
        {/* Floating Navigation Menu */}
        <div className="fixed right-6 top-32 hidden lg:flex flex-col gap-2 z-40">
          {[
            { id: 1, icon: <Building2 size={16} />, label: 'Empreendedor' },
            { id: 2, icon: <MapPin size={16} />, label: 'Empreendimento' },
            { id: 'minimapa', icon: <Globe size={16} />, label: 'Minimapa' },
            { id: 3, icon: <ClipboardList size={16} />, label: 'Trâmites' },
            { id: 4, icon: <Eye size={16} />, label: 'Revisão' },
            { id: 5, icon: <CheckCircle size={16} />, label: 'Conclusão' },
            { id: 6, icon: <FileText size={16} />, label: 'Relatório Técnico' },
            { id: 7, icon: <FileText size={16} />, label: 'SigaDoc' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => {
                const targetId = typeof item.id === 'number' ? `section-${item.id}` : `section-${item.id}`;
                const el = document.getElementById(targetId);
                if (el) {
                  const offset = 100;
                  const bodyRect = document.body.getBoundingClientRect().top;
                  const elementRect = el.getBoundingClientRect().top;
                  const elementPosition = elementRect - bodyRect;
                  const offsetPosition = elementPosition - offset;

                  window.scrollTo({
                    top: offsetPosition,
                    behavior: 'smooth'
                  });
                  
                  if (typeof item.id === 'number' && !expandedSections[item.id]) {
                    toggleSection(item.id);
                  }
                }
              }}
              className="group flex items-center gap-3 p-3 bg-white border-2 border-slate-300 rounded-2xl shadow-lg hover:border-emerald-500 hover:shadow-emerald-200 transition-all text-slate-600 hover:text-emerald-700 cursor-pointer"
              title={item.label}
            >
              <div className="bg-slate-50 group-hover:bg-emerald-50 p-2 rounded-xl transition-colors">
                {item.icon}
              </div>
              <span className="text-xs font-bold uppercase tracking-wider pr-2 hidden group-hover:block whitespace-nowrap">
                {item.label}
              </span>
            </button>
          ))}
        </div>

        <AdministraEntityPicker
          readOnly={readOnly}
          currentDocumentId={formData.id}
          selectedEmpreendedorId={formData.empreendedorId}
          selectedBarragemId={formData.barragemId}
          cpfCnpj={formData.documentoIdentificacao}
          nomeBarragem={formData.nomeFantasia || formData.barragens?.[0]?.nome}
          processo={formData.numProcesso}
          barragemCount={formData.barragens?.length || 1}
          onSaveToAdministra={handleSaveOnlyToAdministra}
          savingToAdministra={savingAdministra}
          onRegisterEmpreendedor={handleRegisterEmpreendedor}
          onRegisterBarragem={() => handleRegisterBarragem()}
          hasPendingEmpreendedor={hasEmpreendedorManual && !formData.empreendedorId}
          hasPendingBarragem={pendingBarragensIndices.length > 0}
          registeringEntity={registeringEntity}
          onSelectEmpreendedor={(emp: EmpreendedorCanonico) => {
            const proposals: FieldProposal<NotificacaoData>[] = [
              { key: 'empreendedorNome', label: 'Nome / Razão Social', incomingValue: emp.nome },
              { key: 'tipoDocumentoIdentificacao', label: 'Tipo CPF/CNPJ', incomingValue: emp.tipoPessoa },
              { key: 'documentoIdentificacao', label: 'CPF/CNPJ', incomingValue: emp.cpfCnpj },
              { key: 'telefone', label: 'Telefone', incomingValue: emp.telefone },
              { key: 'logradouro', label: 'Logradouro', incomingValue: emp.logradouro },
              { key: 'numero', label: 'Número', incomingValue: emp.numero },
              { key: 'complemento', label: 'Complemento', incomingValue: emp.complemento },
              { key: 'bairro', label: 'Bairro', incomingValue: emp.bairro },
              {
                key: 'municipioCorrespondencia',
                label: 'Município de correspondência',
                incomingValue: emp.municipio ? `${emp.municipio}/${emp.uf || 'MT'}` : undefined,
              },
              { key: 'ufCorrespondencia', label: 'UF', incomingValue: emp.uf },
              { key: 'cepCorrespondencia', label: 'CEP', incomingValue: emp.cep },
              { key: 'carMt', label: 'CAR/MT', incomingValue: emp.carMt },
            ];
            const applySelection = (mode: 'empty_only' | 'overwrite_all') => {
              setFormData((prev) => ({
                ...applyFieldProposals(prev, proposals, mode),
                empreendedorId: emp.id,
              }));
            };
            const conflicts = detectNonEmptyFieldConflicts(formData, proposals);
            if (conflicts.length > 0) {
              setPendingOverwrite({
                entityLabel: `empreendedor "${emp.nome}"`,
                conflicts,
                onApply: applySelection,
              });
              return;
            }
            applySelection('overwrite_all');
          }}
          onSelectBarragem={(bar: BarragemCanonica) => {
            const nextIdx =
              activeBarragemIndex < (formData.barragens || []).length ? activeBarragemIndex : 0;
            const { lat: latStr, long: longStr } = coordenadasGmsToStrings(bar.coordenadasGMS);
            const activeRow = (formData.barragens || [])[nextIdx];
            const rowConflicts = activeRow
              ? detectNonEmptyFieldConflicts(activeRow, [
                  { key: 'nome', label: `Nome da barragem #${nextIdx + 1}`, incomingValue: bar.nomeBarragem },
                  { key: 'codigoSnisb', label: `SNISB #${nextIdx + 1}`, incomingValue: bar.codigoSnisb },
                  { key: 'municipio', label: `Município #${nextIdx + 1}`, incomingValue: bar.municipio },
                  { key: 'lat', label: `Latitude #${nextIdx + 1}`, incomingValue: latStr },
                  { key: 'long', label: `Longitude #${nextIdx + 1}`, incomingValue: longStr },
                ])
              : [];
            const applySelection = (mode: 'empty_only' | 'overwrite_all') => {
              setFormData((prev) => {
                const nextBarragens = [...(prev.barragens || [])];
                const targetIdx =
                  activeBarragemIndex < nextBarragens.length ? activeBarragemIndex : 0;
                if (nextBarragens.length > 0) {
                  const row = nextBarragens[targetIdx];
                  nextBarragens[targetIdx] = {
                    ...row,
                    id: bar.id,
                    barragemId: bar.id,
                    nome:
                      mode === 'empty_only' && row.nome?.trim()
                        ? row.nome
                        : bar.nomeBarragem || row.nome,
                    codigoSnisb:
                      mode === 'empty_only' && row.codigoSnisb?.trim()
                        ? row.codigoSnisb
                        : bar.codigoSnisb || row.codigoSnisb,
                    municipio:
                      mode === 'empty_only' && row.municipio?.trim()
                        ? row.municipio
                        : bar.municipio || row.municipio,
                    lat: mode === 'empty_only' && row.lat?.trim() ? row.lat : latStr || row.lat,
                    long: mode === 'empty_only' && row.long?.trim() ? row.long : longStr || row.long,
                  };
                }
                const targetRow = nextBarragens[targetIdx];
                return {
                  ...prev,
                  barragemId: targetIdx === 0 ? bar.id : prev.barragemId || bar.id,
                  empreendedorId: bar.empreendedorId || prev.empreendedorId,
                  nomeFantasia:
                    targetIdx === 0
                      ? targetRow?.nome || bar.nomeBarragem || prev.nomeFantasia
                      : prev.nomeFantasia,
                  municipioEmpreendimento:
                    mode === 'empty_only' && prev.municipioEmpreendimento?.trim()
                      ? prev.municipioEmpreendimento
                      : bar.municipio || prev.municipioEmpreendimento,
                  lat: targetIdx === 0 ? targetRow?.lat || prev.lat : prev.lat,
                  long: targetIdx === 0 ? targetRow?.long || prev.long : prev.long,
                  barragens: nextBarragens,
                };
              });
            };
            if (rowConflicts.length > 0) {
              setPendingOverwrite({
                entityLabel: `barragem "${bar.nomeBarragem || bar.id}"`,
                conflicts: rowConflicts,
                onApply: applySelection,
              });
              return;
            }
            applySelection('overwrite_all');
          }}
          onClearLinks={() => {
            setFormData(prev => ({
              ...prev,
              empreendedorId: undefined,
              barragemId: undefined,
              barragemIds: undefined,
              barragens: (prev.barragens || []).map((b) => ({ ...b, barragemId: undefined })),
            }));
          }}
        />

        {/* Topic 1 */}
        <section id="section-1" className="bg-white rounded-xl shadow-sm border border-slate-200 relative z-10">
          <button 
            onClick={() => toggleSection(1)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Building2 className="text-emerald-600" size={20} />
              <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">1. Identificação do Empreendedor</h2>
            </div>
            {expandedSections[1] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>
          
          <AnimatePresence>
            {expandedSections[1] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                <div className="p-6 pt-0 border-t border-slate-100">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Identificação do Empreendedor</label>
                      <input 
                        type="text" 
                        className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                        value={formData.empreendedorNome}
                        onChange={(e) => handleInputChange('empreendedorNome', e.target.value)}
                        placeholder="Ex: Fazenda Santa Yara Dias Ltda"
                        disabled={readOnly}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Tipo de Documento</label>
                      <div className="flex gap-2 p-1 bg-slate-100 border border-slate-200 rounded-xl">
                        {['CPF', 'CNPJ'].map(tipo => (
                          <button
                            key={tipo}
                            onClick={() => handleInputChange('tipoDocumentoIdentificacao', tipo)}
                            className={`flex-1 min-h-[38px] py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${formData.tipoDocumentoIdentificacao === tipo ? 'bg-white text-emerald-700 shadow-sm border border-slate-200' : 'text-slate-700 hover:text-slate-900'}`}
                            disabled={readOnly}
                          >
                            {tipo}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">{formData.tipoDocumentoIdentificacao}</label>
                      <input 
                        type="text" 
                        className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                        value={formData.documentoIdentificacao}
                        onChange={(e) => {
                          const val = e.target.value;
                          const formatted = formData.tipoDocumentoIdentificacao === 'CPF' ? formatCPF(val) : formatCNPJ(val);
                          handleInputChange('documentoIdentificacao', formatted);
                        }}
                        placeholder={formData.tipoDocumentoIdentificacao === 'CPF' ? "000.000.000-00" : "00.000.000/0000-00"}
                        disabled={readOnly}
                      />
                    </div>
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-4 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Logradouro</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.logradouro}
                          onChange={(e) => handleInputChange('logradouro', e.target.value)}
                          disabled={readOnly}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Número</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.numero}
                          onChange={(e) => handleInputChange('numero', e.target.value)}
                          disabled={readOnly}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Complemento</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.complemento}
                          onChange={(e) => handleInputChange('complemento', e.target.value)}
                          disabled={readOnly}
                        />
                      </div>
                    </div>
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Bairro</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.bairro}
                          onChange={(e) => handleInputChange('bairro', e.target.value)}
                          disabled={readOnly}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Município/UF</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.municipioCorrespondencia}
                          onChange={(e) => handleInputChange('municipioCorrespondencia', e.target.value)}
                          placeholder="Ex: Cuiabá/MT"
                          disabled={readOnly}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">CEP</label>
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.cepCorrespondencia}
                          onChange={(e) => handleInputChange('cepCorrespondencia', formatCEP(e.target.value))}
                          placeholder="00000-000"
                          disabled={readOnly}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Telefone</label>
                      <div className="relative">
                        <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                        <input 
                          type="text" 
                          className="w-full min-h-[42px] pl-10 pr-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                          value={formData.telefone}
                          onChange={(e) => handleInputChange('telefone', formatPhone(e.target.value))}
                          placeholder="(65)99999-9999"
                          disabled={readOnly}
                        />
                      </div>
                    </div>
                    {!readOnly && (
                      <div className="md:col-span-2 pt-3 border-t border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        {formData.empreendedorId ? (
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
                            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                            Empreendedor cadastrado e vinculado à base Administra.
                          </span>
                        ) : (
                          <>
                            <span className="text-xs font-semibold text-amber-800">
                              Empreendedor não vinculado no Administra (temporário apenas no rascunho).
                            </span>
                            <button
                              type="button"
                              disabled={registeringEntity !== null}
                              onClick={() => void handleRegisterEmpreendedor()}
                              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-sm disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              {registeringEntity === 'empreendedor' ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <PlusCircle size={15} />
                              )}
                              Cadastrar Empreendedor na Base de Dados
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Topic 2 */}
        <section id="section-2" className="bg-white rounded-xl shadow-sm border border-slate-200 relative z-10">
          <button 
            onClick={() => toggleSection(2)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <MapPin className="text-emerald-600" size={20} />
              <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">2. Identificação do Empreendimento</h2>
            </div>
            {expandedSections[2] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>

          <AnimatePresence>
            {expandedSections[2] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 bg-slate-100/50 rounded-[2rem] border border-slate-200 shadow-inner">
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Empreendimento (Fazenda/Barragem)</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.nomeFantasia}
                            onChange={(e) => handleInputChange('nomeFantasia', e.target.value)}
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Atividade</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.atividade}
                            onChange={(e) => handleInputChange('atividade', e.target.value)}
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">CAR/MT</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.carMt || ''}
                            onChange={(e) => handleInputChange('carMt', formatCARMT(e.target.value))}
                            placeholder="MT123456/2026"
                            disabled={readOnly}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Endereço do Empreendimento</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.enderecoEmpreendimento}
                            onChange={(e) => handleInputChange('enderecoEmpreendimento', e.target.value)}
                            placeholder="Ex: Fazenda Santa Yara Dias"
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Município</label>
                          <select 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 transition-all outline-none"
                            value={formData.municipioEmpreendimento}
                            onChange={(e) => handleInputChange('municipioEmpreendimento', e.target.value)}
                            disabled={readOnly}
                          >
                            {OPS_MUNICIPIOS.map(m => <option key={m} value={m}>{m}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">CEP</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.cepEmpreendimento}
                            onChange={(e) => handleInputChange('cepEmpreendimento', formatCEP(e.target.value))}
                            placeholder="18101-810"
                            disabled={readOnly}
                          />
                        </div>
                        {/* Coordenadas das Barragens (Formato GMS) - Múltiplas com Hierarquia */}
                        <div className="md:col-span-2 space-y-3 pt-2">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                            <div>
                              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                                Coordenadas das Barragens (Formato GMS)
                              </label>
                              <p className="text-xs text-slate-600 font-medium mt-0.5">
                                Adicione as barragens identificadas no imóvel. Use as setas para alterar a ordem hierárquica.
                              </p>
                            </div>
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={handleAddBarragem}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer shrink-0 self-start sm:self-auto"
                              >
                                <Plus size={15} />
                                <span>Adicionar Barragem (+)</span>
                              </button>
                            )}
                          </div>

                          {/* Lista ordenada de barragens */}
                          <div className="space-y-3">
                            {(formData.barragens && formData.barragens.length > 0 ? formData.barragens : [{ id: '1', nome: 'Barragem 1', lat: formData.lat || '', long: formData.long || '' }]).map((barragem, index, array) => {
                              const isSelected = activeBarragemIndex === index;
                              return (
                                <div 
                                  key={barragem.id || index}
                                  onClick={() => setActiveBarragemIndex(index)}
                                  className={`p-4 rounded-2xl shadow-xs transition-all cursor-pointer ${
                                    isSelected 
                                      ? 'bg-emerald-50/40 border-2 border-emerald-500 ring-4 ring-emerald-500/10 shadow-md' 
                                      : 'bg-white border-2 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-slate-100">
                                    <div className="flex flex-wrap items-center gap-2.5">
                                      <span className={`w-6 h-6 rounded-full font-black text-xs flex items-center justify-center shadow-xs transition-all ${
                                        isSelected 
                                          ? 'bg-emerald-600 text-white ring-2 ring-amber-400' 
                                          : 'bg-slate-600 text-white'
                                      }`}>
                                        {index + 1}
                                      </span>
                                      <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                                        Barragem #{index + 1}
                                      </span>
                                      
                                      {/* Indicador de Seleção Ativa */}
                                      {isSelected ? (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs">
                                          <Crosshair size={12} className="text-emerald-700 animate-spin-slow" />
                                          <span>Editando no Mapa</span>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveBarragemIndex(index);
                                          }}
                                          className="min-h-[32px] px-1 text-xs font-bold text-slate-600 hover:text-emerald-700 underline cursor-pointer"
                                        >
                                          Selecionar para o mapa
                                        </button>
                                      )}

                                      <input
                                        type="text"
                                        value={barragem.nome || ''}
                                        onFocus={() => setActiveBarragemIndex(index)}
                                        onChange={(e) => handleBarragemChange(index, 'nome', e.target.value)}
                                        placeholder={`Nome / Identificação da Barragem ${index + 1}`}
                                        disabled={readOnly}
                                        className="min-h-[38px] text-sm font-semibold px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 outline-none w-full sm:w-56"
                                      />

                                      <span
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold uppercase ${
                                          barragem.barragemId
                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                                        }`}
                                      >
                                        <Database size={12} />
                                        {barragem.barragemId ? 'Administra' : 'Não cadastrada'}
                                      </span>

                                      {!readOnly && !barragem.barragemId && (
                                        <button
                                          type="button"
                                          disabled={registeringEntity !== null}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleRegisterBarragem(index);
                                          }}
                                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                                        >
                                          {registeringEntity === 'barragem' &&
                                          (registeringBarragemIndex === index || registeringBarragemIndex === null) ? (
                                            <Loader2 size={14} className="animate-spin" />
                                          ) : (
                                            <PlusCircle size={14} />
                                          )}
                                          Cadastrar Barragem na Base de Dados
                                        </button>
                                      )}
                                    </div>

                                    {/* Botões de Ação Hierárquica e Exclusão */}
                                    {!readOnly && (
                                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                        <button
                                          type="button"
                                          onClick={() => handleMoveBarragem(index, 'up')}
                                          disabled={index === 0}
                                          title="Subir ordem hierárquica (mover para cima)"
                                          className={`min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                                            index === 0 
                                              ? 'border-slate-200 text-slate-400 cursor-not-allowed bg-slate-50' 
                                              : 'border-slate-300 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 cursor-pointer active:scale-95'
                                          }`}
                                        >
                                          <ArrowUp size={15} />
                                          <span className="hidden sm:inline text-xs">Subir</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => handleMoveBarragem(index, 'down')}
                                          disabled={index === array.length - 1}
                                          title="Descer ordem hierárquica (mover para baixo)"
                                          className={`min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                                            index === array.length - 1 
                                              ? 'border-slate-200 text-slate-400 cursor-not-allowed bg-slate-50' 
                                              : 'border-slate-300 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 cursor-pointer active:scale-95'
                                          }`}
                                        >
                                          <ArrowDown size={15} />
                                          <span className="hidden sm:inline text-xs">Descer</span>
                                        </button>

                                        {array.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveBarragem(index)}
                                            title="Excluir coordenada desta barragem"
                                            className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 ml-0.5 rounded-lg border border-red-300 text-red-600 hover:bg-red-50 hover:border-red-400 transition-all cursor-pointer active:scale-95"
                                          >
                                            <Trash2 size={15} />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {!readOnly && registraBarragens.length > 0 && (() => {
                                    const rowQuery = rowBarragemSearch[index] || '';
                                    const rowMatches = searchBarragens(registraBarragens, {
                                      query: rowQuery,
                                      empreendedorId: formData.empreendedorId,
                                      includeUnlinked: true,
                                    });
                                    return (
                                      <div className="mb-3 space-y-2" onClick={(e) => e.stopPropagation()}>
                                        <div className="relative">
                                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                                          <input
                                            type="text"
                                            value={rowQuery}
                                            onChange={(e) =>
                                              setRowBarragemSearch((prev) => ({
                                                ...prev,
                                                [index]: e.target.value,
                                              }))
                                            }
                                            placeholder={`Filtrar dentre ${registraBarragens.length} barragens (nome, SNISB, município ou ID)...`}
                                            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 outline-none"
                                          />
                                        </div>
                                        <select
                                          value={barragem.barragemId || ''}
                                          onChange={(e) => handleAssignAdministraBarragemToRow(index, e.target.value)}
                                          className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 focus:border-emerald-500 outline-none"
                                        >
                                          <option value="">
                                            -- Selecionar barragem ({rowMatches.length} encontrada(s)) ou manter cadastro local --
                                          </option>
                                          {rowMatches.map((b) => {
                                            const rel = describeBarragemRelationship(b, {
                                              selectedEmpreendedorId: formData.empreendedorId,
                                            });
                                            return (
                                              <option key={b.id} value={b.id}>
                                                {b.nomeBarragem || b.empreendimento || b.id}{' '}
                                                {b.codigoSnisb ? `[SNISB: ${b.codigoSnisb}]` : ''} —{' '}
                                                {b.municipio || 'Sem município'} [{rel.label}
                                                {!rel.hasCoordinates ? ' · coord. indisponíveis' : ''}]
                                              </option>
                                            );
                                          })}
                                        </select>
                                      </div>
                                    );
                                  })()}

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Latitude (S) — Barragem #{index + 1} {isSelected && '(Ativa)'}
                                      </label>
                                      <input 
                                        type="text" 
                                        className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border-2 font-bold text-slate-800 placeholder:text-slate-400 transition-all outline-none font-mono text-sm ${
                                          isSelected
                                            ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/20'
                                            : 'bg-slate-50/70 border-slate-300 focus:bg-white focus:border-emerald-600'
                                        }`}
                                        value={barragem.lat}
                                        onFocus={() => setActiveBarragemIndex(index)}
                                        onChange={(e) => handleBarragemChange(index, 'lat', formatGMS(e.target.value))}
                                        placeholder={`15°12'13,44"`}
                                        disabled={readOnly}
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Longitude (O) — Barragem #{index + 1} {isSelected && '(Ativa)'}
                                      </label>
                                      <input 
                                        type="text" 
                                        className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border-2 font-bold text-slate-800 placeholder:text-slate-400 transition-all outline-none font-mono text-sm ${
                                          isSelected
                                            ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/20'
                                            : 'bg-slate-50/70 border-slate-300 focus:bg-white focus:border-emerald-600'
                                        }`}
                                        value={barragem.long}
                                        onFocus={() => setActiveBarragemIndex(index)}
                                        onChange={(e) => handleBarragemChange(index, 'long', formatGMS(e.target.value))}
                                        placeholder={`56°00'00,00"`}
                                        disabled={readOnly}
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Código SNISB (Opcional)
                                      </label>
                                      <input 
                                        type="text" 
                                        className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border-2 bg-slate-50/70 border-slate-300 focus:bg-white focus:border-emerald-600 font-bold text-slate-800 placeholder:text-slate-400 transition-all outline-none text-sm"
                                        value={barragem.codigoSnisb || ''}
                                        onFocus={() => setActiveBarragemIndex(index)}
                                        onChange={(e) => handleBarragemChange(index, 'codigoSnisb', e.target.value)}
                                        placeholder="Ex: 12345"
                                        disabled={readOnly}
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Alerta de sincronização dinâmica com o mapa e documento */}
                          <div className="flex items-center justify-between gap-3 text-xs text-slate-700 bg-emerald-50/70 border border-emerald-200 px-4 py-2.5 rounded-xl">
                            <div className="flex items-center gap-2">
                              <MapPin size={16} className="text-emerald-600 shrink-0" />
                              <span className="font-semibold text-slate-800 text-xs">
                                {formData.barragens && formData.barragens.length > 0
                                  ? `Barragem selecionada para receber coordenadas do minimapa: #${activeBarragemIndex + 1} (${formData.barragens[activeBarragemIndex]?.nome || 'Sem nome'}).`
                                  : 'Digite as coordenadas das barragens para visualizá-las numeradas no minimapa.'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const el = document.getElementById('section-minimapa');
                                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                              className="min-h-[32px] text-xs font-bold text-emerald-700 hover:text-emerald-800 underline flex items-center gap-1 cursor-pointer shrink-0 ml-2"
                            >
                              Ver no Minimapa ↓
                            </button>
                          </div>

                          <div className="pt-2">
                            <CarCoordinateLookup
                              rawLat={formData.barragens?.[activeBarragemIndex]?.lat || formData.lat}
                              rawLong={formData.barragens?.[activeBarragemIndex]?.long || formData.long}
                              disabled={readOnly}
                              onApplyCar={(car) => {
                                setIsTextoEdited(false);
                                const matchedMun = matchMunicipioMT(car.municipio);
                                setFormData(prev => ({
                                  ...prev,
                                  carMt: car.codigoCar || prev.carMt,
                                  municipioEmpreendimento: matchedMun || prev.municipioEmpreendimento,
                                }));
                              }}
                              onApplyCadastro={(cad, primaryCar) => {
                                setIsTextoEdited(false);
                                const emp = cad.empreendedorCanonico;
                                const bar = cad.barragemCanonica;
                                const matchedMun = matchMunicipioMT(cad.municipio || primaryCar?.municipio);
                                const docVal = emp?.cpfCnpj || cad.cpfCnpj || '';
                                const digits = docVal.replace(/\D/g, '');
                                setFormData(prev => {
                                  const nextBarragens = [...(prev.barragens || [])];
                                  if (nextBarragens.length > 0 && (bar?.nomeBarragem || cad.nomeBarragem)) {
                                    const idx = activeBarragemIndex < nextBarragens.length ? activeBarragemIndex : 0;
                                    nextBarragens[idx] = {
                                      ...nextBarragens[idx],
                                      nome: bar?.nomeBarragem || cad.nomeBarragem || nextBarragens[idx].nome,
                                    };
                                  }
                                  return {
                                    ...prev,
                                    empreendedorId: cad.empreendedorId || prev.empreendedorId,
                                    barragemId: cad.barragemId || prev.barragemId,
                                    empreendedorNome: emp?.nome || cad.empreendedorNome || prev.empreendedorNome,
                                    tipoDocumentoIdentificacao:
                                      emp?.tipoPessoa || (digits.length === 14 ? 'CNPJ' : digits.length === 11 ? 'CPF' : prev.tipoDocumentoIdentificacao),
                                    documentoIdentificacao: docVal || prev.documentoIdentificacao,
                                    telefone: emp?.telefone || prev.telefone,
                                    logradouro: emp?.logradouro || prev.logradouro,
                                    numero: emp?.numero || prev.numero,
                                    complemento: emp?.complemento || prev.complemento,
                                    bairro: emp?.bairro || prev.bairro,
                                    municipioCorrespondencia: emp?.municipio
                                      ? `${emp.municipio}/${emp.uf || 'MT'}`
                                      : prev.municipioCorrespondencia,
                                    cepCorrespondencia: emp?.cep || prev.cepCorrespondencia,
                                    carMt: emp?.carMt || cad.carMt || primaryCar?.codigoCar || prev.carMt,
                                    nomeFantasia: bar?.nomeBarragem || cad.nomeBarragem || prev.nomeFantasia,
                                    municipioEmpreendimento: matchedMun || bar?.municipio || prev.municipioEmpreendimento,
                                    barragens: nextBarragens,
                                  };
                                });
                              }}
                            />
                          </div>
                        </div>
                      </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Minimapa logo abaixo o tópico 2 */}
        <section id="section-minimapa" className="relative z-10 scroll-mt-24">
          <NotificacaoMiniMap
            lat={formData.lat}
            long={formData.long}
            barragens={formData.barragens}
            activeBarragemIndex={activeBarragemIndex}
            municipio={formData.municipioEmpreendimento}
            nomeEmpreendimento={formData.nomeFantasia}
            carMt={formData.carMt}
            readOnly={readOnly}
            onSelectBarragemIndex={(idx) => setActiveBarragemIndex(idx)}
            relationshipSummary={(() => {
              const activeBar = formData.barragens?.[activeBarragemIndex] || formData.barragens?.[0];
              if (!activeBar?.barragemId) return 'sem vínculo no Administra';
              const found = registraBarragens.find((b) => b.id === activeBar.barragemId);
              const rel = describeBarragemRelationship(found || activeBar, {
                selectedEmpreendedorId: formData.empreendedorId,
                isAdministraRecord: Boolean(activeBar.barragemId),
              });
              return `${rel.label} · ${rel.coordinatesLabel}`;
            })()}
            onSelectCoords={(latGMS, longGMS) => {
              setFormData(prev => {
                const current = [...(prev.barragens || [])];
                const targetIdx = (activeBarragemIndex >= 0 && activeBarragemIndex < current.length)
                  ? activeBarragemIndex
                  : 0;

                if (current.length === 0) {
                  current.push({ id: crypto.randomUUID(), nome: 'Barragem 1', lat: latGMS, long: longGMS });
                } else {
                  current[targetIdx] = { ...current[targetIdx], lat: latGMS, long: longGMS };
                }
                setIsTextoEdited(false);
                return {
                  ...prev,
                  lat: current[0]?.lat || latGMS,
                  long: current[0]?.long || longGMS,
                  barragens: current
                };
              });
              const targetName = formData.barragens?.[activeBarragemIndex]?.nome || `Barragem #${activeBarragemIndex + 1}`;
              toast.success(`Coordenadas aplicadas na ${targetName}: Lat ${latGMS} / Long ${longGMS}`);
            }}
          />
        </section>

        {/* Topic 3 */}
        <section id="section-3" className={`bg-white rounded-xl shadow-sm border border-slate-200 relative transition-all ${showAnalistaDropdown ? 'z-50' : 'z-10'}`}>
          <button 
            onClick={() => toggleSection(3)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <ClipboardList className="text-emerald-600" size={20} />
              <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">3. Trâmites Administrativos</h2>
            </div>
            {expandedSections[3] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>

          <AnimatePresence>
            {expandedSections[3] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 bg-slate-100/50 rounded-[2rem] border border-slate-200 shadow-inner">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Nº do Processo</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.numProcesso}
                            onChange={(e) => handleInputChange('numProcesso', e.target.value)}
                            placeholder="SEMA-PRO1810/2026"
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center gap-2">
                            Situação da Notificação
                            {formData.situacao === 'Não cumprida no prazo' && (
                              <div className="flex items-center justify-center w-4 h-4 rounded-full bg-[#FF9800] shadow-sm">
                                <div className="w-3 h-3 rounded-full bg-[#7B3FE4] flex items-center justify-center text-xs text-white font-black leading-none border border-white/20">!</div>
                              </div>
                            )}
                          </label>
                          <select 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 transition-all outline-none"
                            value={formData.situacao || 'Em aberto'}
                            onChange={(e) => handleInputChange('situacao', e.target.value)}
                            disabled={readOnly}
                          >
                            <option value="Em aberto">Em aberto</option>
                            <option value="Cumprida">Cumprida</option>
                            <option value="Não cumprida no prazo">Não cumprida no prazo</option>
                            <option value="Arquivada">Arquivada</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Prazo de Vencimento (dias)</label>
                          <input 
                            type="number" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 transition-all outline-none"
                            value={formData.prazoVencimento}
                            onChange={(e) => handleInputChange('prazoVencimento', e.target.value)}
                            disabled={readOnly}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Objetivo</label>
                          <textarea 
                            rows={2}
                            className="w-full px-4 py-3 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 transition-all outline-none leading-relaxed"
                            value={formData.objetivo}
                            onChange={(e) => handleInputChange('objetivo', e.target.value)}
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Notificação Gerada (Nº)</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.notificacaoGerada}
                            onChange={(e) => handleInputChange('notificacaoGerada', e.target.value.replace(/\D/g, ''))}
                            placeholder="181000126"
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Ofício Gerado</label>
                          <input 
                            type="text" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition-all outline-none"
                            value={formData.oficioGerado}
                            onChange={(e) => handleInputChange('oficioGerado', e.target.value)}
                            placeholder="Ex: 123/2024/CSB"
                            disabled={readOnly}
                          />
                        </div>
                        
                        {/* Analistas Responsáveis */}
                        <div className="md:col-span-2 space-y-4 pt-4 border-t border-slate-200">
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                            <Users size={15} className="text-emerald-600" /> Analistas Responsáveis
                          </label>
                          
                          <div className="relative" ref={analistaDropdownRef}>
                            <div 
                              onClick={() => !readOnly && setShowAnalistaDropdown(!showAnalistaDropdown)}
                              className={`w-full px-4 py-3 bg-white border-2 border-slate-300 rounded-xl cursor-pointer flex justify-between items-center min-h-[48px] transition-all ${readOnly ? 'opacity-50 cursor-not-allowed' : 'hover:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10'}`}
                            >
                              <div className="flex flex-wrap gap-2">
                                {(formData.analistas || []).length > 0 ? (
                                  (formData.analistas || []).map(fullName => {
                                    const name = fullName.split('/')[0];
                                    return (
                                      <span key={fullName} className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-2 animate-in zoom-in-95 duration-200">
                                        {name}
                                        {!readOnly && (
                                          <X 
                                            size={14} 
                                            className="hover:text-emerald-950 cursor-pointer" 
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleAnalistaToggle(fullName);
                                            }}
                                          />
                                        )}
                                      </span>
                                    );
                                  })
                                ) : (
                                  <span className="text-slate-500 text-sm font-medium">Clique para selecionar os analistas...</span>
                                )}
                              </div>
                              <ChevronDown size={20} className={`text-slate-600 transition-transform duration-300 ${showAnalistaDropdown ? 'rotate-180' : ''}`} />
                            </div>

                            {showAnalistaDropdown && (
                              <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl max-h-80 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200 origin-top">
                                <div className="p-3 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
                                  <Search size={16} className="text-slate-500" />
                                  <input 
                                    type="text" 
                                    placeholder="Pesquisar ou digitar nome..."
                                    className="flex-1 bg-transparent border-none focus:ring-0 focus:outline-none text-sm font-bold text-slate-800 placeholder:text-slate-400"
                                    value={analistaSearch}
                                    onChange={(e) => setAnalistaSearch(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleManualAnalistaAdd();
                                      }
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    autoFocus
                                  />
                                  {analistaSearch && (
                                    <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleManualAnalistaAdd();
                                      }}
                                      className="min-w-[34px] min-h-[34px] flex items-center justify-center p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors shadow-sm cursor-pointer"
                                      title="Adicionar nome manualmente"
                                    >
                                      <Plus size={16} />
                                    </button>
                                  )}
                                </div>
                                <div className="overflow-y-auto flex-1 p-2 custom-scrollbar">
                                  {analistaSearch && !OPS_ANALISTA.some(n => n.toLowerCase() === analistaSearch.toLowerCase()) && (
                                    <div 
                                      onClick={() => handleManualAnalistaAdd()}
                                      className="flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all mb-2 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 border-dashed"
                                    >
                                      <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                                        <Plus size={16} />
                                      </div>
                                      <div className="flex flex-col">
                                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Adicionar Manualmente</span>
                                        <span className="text-sm font-bold">{analistaSearch}</span>
                                      </div>
                                    </div>
                                  )}
                                  {filteredAnalistas.map(name => {
                                    const isThiago = name === 'Thiago Silveira da Silva';
                                    const cargo = isThiago ? 'Residente Técnico' : 'Analista de Meio Ambiente';
                                    const fullName = `${name} / ${cargo} – SEMA/MT`;
                                    const isSelected = (formData.analistas || []).includes(fullName);
                                    return (
                                      <div 
                                        key={name}
                                        onClick={() => handleAnalistaToggle(fullName)}
                                        className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition-all mb-1 ${isSelected ? 'bg-emerald-50 text-emerald-800' : 'hover:bg-slate-50 text-slate-700'}`}
                                      >
                                        <span className={`text-sm ${isSelected ? 'font-bold' : 'font-medium'}`}>{name}</span>
                                        <div className={`w-5 h-5 rounded-lg border flex items-center justify-center transition-all ${isSelected ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'}`}>
                                          {isSelected && <CheckCircle size={14} strokeWidth={3} />}
                                        </div>
                                      </div>
                                    );
                                  })}
                                  {filteredAnalistas.length === 0 && !analistaSearch && (
                                    <div className="p-8 text-center space-y-2">
                                      <p className="text-sm text-slate-600">Nenhum analista encontrado.</p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">Data da Notificação</label>
                          <input 
                            type="date" 
                            className="w-full min-h-[42px] px-4 py-2.5 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-semibold text-slate-800 transition-all outline-none"
                            value={formData.dataNotificacao}
                            onChange={(e) => handleInputChange('dataNotificacao', e.target.value)}
                            disabled={readOnly}
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>

        {/* Topic 4 */}
        <section id="section-4" className="bg-white rounded-xl shadow-sm border border-slate-200 relative z-10">
          <button 
            onClick={() => toggleSection(4)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Eye className="text-emerald-600" size={20} />
              <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">4. Notificação - Revisão</h2>
            </div>
            {expandedSections[4] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>

          <AnimatePresence>
            {expandedSections[4] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                <div className="p-6 pt-0 border-t border-slate-100">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mt-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">Texto Gerado (Editável)</label>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Texto oficial gerado automaticamente a partir dos dados preenchidos nos tópicos anteriores.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleForceUpdateText}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer"
                        title="Forçar atualização do texto com as informações dos tópicos anteriores"
                      >
                        <RefreshCw size={14} />
                        <span>Atualizar</span>
                      </button>
                    </div>
                    <textarea 
                      rows={12}
                      className="w-full px-4 py-3 bg-white border-2 border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/10 text-sm font-medium text-slate-800 transition-all outline-none font-mono leading-relaxed"
                      value={formData.textoNotificacao}
                      onChange={(e) => {
                        setIsTextoEdited(true);
                        handleInputChange('textoNotificacao', e.target.value);
                      }}
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Topic 5 - Conclusão */}
        <section id="section-5" className="bg-slate-900 rounded-2xl shadow-xl text-white overflow-hidden">
          <button 
            onClick={() => toggleSection(5)}
            className="w-full flex items-center justify-between p-6 sm:p-8 hover:bg-slate-800 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-500 rounded-lg">
                <CheckCircle size={24} />
              </div>
              <div>
                <h2 className="text-xl font-bold">Conclusão da Notificação</h2>
                <p className="text-slate-300 text-sm">Revise o texto final e gere o documento oficial</p>
              </div>
            </div>
            {expandedSections[5] ? <ChevronUp size={24} className="text-slate-300" /> : <ChevronDown size={24} className="text-slate-300" />}
          </button>
          
          <AnimatePresence>
            {expandedSections[5] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                <div className="p-6 sm:p-8 pt-0 border-t border-slate-800">
                  <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 mb-8 max-h-96 overflow-y-auto custom-scrollbar mt-6">
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-200">
                      {formData.textoNotificacao}
                    </pre>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-4">
                    <button 
                      onClick={handleDownloadPDF}
                      className="min-h-[48px] flex-1 flex items-center justify-center gap-3 px-6 py-3.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-sm transition-all shadow-lg shadow-rose-600/20 cursor-pointer"
                    >
                      <FileDown size={20} /> SALVAR PDF
                    </button>
                    <button 
                      onClick={handleDownloadDocx}
                      className="min-h-[48px] flex-1 flex items-center justify-center gap-3 px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-sm transition-all shadow-lg shadow-blue-600/20 cursor-pointer"
                    >
                      <FileDown size={20} /> SALVAR DOCX
                    </button>
                    {!readOnly && (
                      <button 
                        onClick={() => handleSave('Concluído')}
                        disabled={isSaving}
                        className="min-h-[48px] flex-1 flex items-center justify-center gap-3 px-6 py-3.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-bold text-sm transition-all border border-slate-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {isSaving ? <Loader2 size={20} className="animate-spin" /> : <CheckCircle size={20} />} FINALIZAR NO SISTEMA
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Topic 6 - Relatório Técnico */}
        <section id="section-6" className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden relative z-10">
          <button 
            onClick={() => toggleSection(6)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-sm">
                <FileText size={22} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">TÓPICO 6 — RELATÓRIO TÉCNICO</h2>
                  <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs rounded-full uppercase">Novo Produto</span>
                </div>
                <p className="text-slate-600 text-sm mt-0.5">Vistoria remota com imagens de satélite, escala métrica, norte e exportação DOCX oficial</p>
              </div>
            </div>
            {expandedSections[6] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>

          <AnimatePresence>
            {expandedSections[6] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                <div className="p-6 pt-0 border-t border-slate-100">
                  <RelatorioTecnicoSection formData={formData} readOnly={readOnly} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Topic 7 - SIGADOC */}
        <section id="section-7" className="bg-white rounded-xl shadow-sm border border-slate-200 relative z-10">
          <button 
            onClick={() => toggleSection(7)}
            className="w-full flex items-center justify-between p-6 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <FileText className="text-blue-600" size={20} />
              <h2 className="text-lg font-bold text-slate-900 uppercase tracking-tight">7. OFÍCIO PARA O SIGADOC</h2>
            </div>
            {expandedSections[7] ? <ChevronUp size={20} className="text-slate-600" /> : <ChevronDown size={20} className="text-slate-600" />}
          </button>

          <AnimatePresence>
            {expandedSections[7] && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: 'easeInOut' }}
              >
                <div className="p-6 pt-0 border-t border-slate-100">
                  <p className="text-sm text-slate-600 mb-4 mt-4">Texto pré-formatado para copiar e inserir no sistema SigaDoc:</p>
                  <div className="bg-blue-50 p-4 rounded-xl border border-blue-200 relative group">
                    <textarea 
                      rows={8}
                      readOnly
                      className="w-full bg-transparent border-none focus:ring-0 font-medium text-slate-800 text-sm leading-relaxed resize-none outline-none"
                      value={formData.textoSigaDoc}
                    />
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(formData.textoSigaDoc || '');
                        toast.success('Texto copiado para a área de transferência!');
                      }}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center absolute top-2.5 right-2.5 p-2 bg-white border border-blue-300 rounded-lg text-blue-700 hover:bg-blue-600 hover:text-white transition-all shadow-sm opacity-90 sm:opacity-75 group-hover:opacity-100 cursor-pointer"
                      title="Copiar texto"
                    >
                      <ClipboardList size={16} />
                    </button>
                  </div>

                  {/* Anotações Internas */}
                  <div className="mt-8 pt-8 border-t border-slate-200">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-3 flex items-center gap-2">
                      <Eraser size={14} /> Anotações Internas (Apenas para conhecimento interno)
                    </label>
                    <textarea 
                      rows={4}
                      className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-300 rounded-xl focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 text-sm font-medium text-slate-800 placeholder:text-slate-400 transition-all outline-none leading-relaxed"
                      placeholder="Insira aqui observações que não devem constar no documento oficial..."
                      value={formData.anotacoesInternas}
                      onChange={(e) => handleInputChange('anotacoesInternas', e.target.value)}
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>

      <ConfirmModal 
        {...confirmModal} 
        onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))} 
      />

      {isSaving && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-2xl shadow-xl flex flex-col items-center gap-4">
            <Loader2 className="text-emerald-500 animate-spin" size={40} />
            <p className="font-bold text-slate-800">Salvando Notificação...</p>
          </div>
        </div>
      )}

      <SolicitarVistoriaModal
        isOpen={isSolicitarVistoriaOpen}
        onClose={() => setIsSolicitarVistoriaOpen(false)}
        multiTargets={
          (formData.barragens || []).length > 0
            ? (formData.barragens || []).map((b) => ({
                tipoReferencia: 'notificacao' as const,
                referenciaId: formData.id || '',
                processo: formData.numProcesso || '',
                barragemId: b.barragemId || formData.barragemId || '',
                nomeBarragem: b.nome || formData.nomeFantasia || '',
                municipio: b.municipio || formData.municipioEmpreendimento || '',
                coordenadas: formatCoordenadasSimplesString(b.lat || formData.lat, b.long || formData.long),
                empreendedorId: formData.empreendedorId || '',
                empreendedorNome: formData.empreendedorNome || '',
              }))
            : null
        }
        prefill={(() => {
          const activeBar = formData.barragens?.[activeBarragemIndex] || formData.barragens?.[0];
          return {
            tipoReferencia: 'notificacao',
            referenciaId: formData.id || '',
            processo: formData.numProcesso || '',
            barragemId: activeBar?.barragemId || formData.barragemId || '',
            nomeBarragem: activeBar?.nome || formData.nomeFantasia || '',
            municipio: formData.municipioEmpreendimento || '',
            coordenadas: formatCoordenadasSimplesString(
              activeBar?.lat || formData.lat,
              activeBar?.long || formData.long
            ),
            empreendedorId: formData.empreendedorId || '',
            empreendedorNome: formData.empreendedorNome || '',
          };
        })()}
      />

      <EntityOverwriteModal
        isOpen={Boolean(pendingOverwrite)}
        entityLabel={pendingOverwrite?.entityLabel || ''}
        conflicts={pendingOverwrite?.conflicts || []}
        onApplyEmptyOnly={() => {
          pendingOverwrite?.onApply('empty_only');
          setPendingOverwrite(null);
        }}
        onOverwriteAll={() => {
          pendingOverwrite?.onApply('overwrite_all');
          setPendingOverwrite(null);
        }}
        onCancel={() => setPendingOverwrite(null)}
      />

      <RetificarDocumentoModal
        isOpen={isRetificarOpen}
        doc={formData}
        onCancel={() => setIsRetificarOpen(false)}
        onConfirm={(justification) => {
          const draft = createRetificationDraft(formData, justification, currentActor);
          setFormData(draft);
          setIsRetificarOpen(false);
          toast.success('Rascunho de retificação criado. Edite os campos necessários e salve.');
        }}
      />
    </div>
  );
};

export default NotificaForm;
