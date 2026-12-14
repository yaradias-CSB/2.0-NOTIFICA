import {
  BarragemCanonica,
  ChangeRequest,
  ChangeRequestTargetType,
  CURRENT_SYSTEM_ID,
  EcosystemProductSummary,
  EcosystemRemoteSystemDiagnostic,
  EcosystemSystemId,
  EmpreendedorCanonico,
  IntegratedSystemsDataPayload,
  RemoteSourceFetchStatus,
  ResponsavelTecnicoCanonico,
} from '../types/ecosystem';
import { AdministraRegistryRepository, EcosystemFederationRepository } from './types';
import {
  assertSafeId,
  normalizeDocumentNumber,
  safeJsonParse,
  sanitizeObject,
  stripSensitiveFields,
} from '../lib/security';
import { authFetch } from '../lib/supabase';

const ECOSYSTEM_STORAGE_KEYS = {
  CHANGE_REQUESTS: 'notifica_csb_change_requests',
  EXTERNAL_CLASSIFICA_PRODUCTS: 'ecosystem_classifica_products',
  EXTERNAL_FISCALIZA_PRODUCTS: 'ecosystem_fiscaliza_products',
  EXTERNAL_ADMINISTRA_PRODUCTS: 'ecosystem_administra_products',
  INTEGRATED_CACHE: 'notifica_csb_integrated_systems_cache',
} as const;

const EMPTY_DIAGNOSTIC = (systemId: EcosystemSystemId): EcosystemRemoteSystemDiagnostic => ({
  systemId,
  remoteConfigured: false,
  reachable: false,
  authDenied: false,
  empreendedoresCount: 0,
  barragensCount: 0,
  rtsCount: 0,
  productsCount: 0,
});

export function createEmptyDiagnostics(): Record<EcosystemSystemId, EcosystemRemoteSystemDiagnostic> {
  return {
    ADMINISTRA: EMPTY_DIAGNOSTIC('ADMINISTRA'),
    CLASSIFICA: EMPTY_DIAGNOSTIC('CLASSIFICA'),
    NOTIFICA: EMPTY_DIAGNOSTIC('NOTIFICA'),
    FISCALIZA: EMPTY_DIAGNOSTIC('FISCALIZA'),
  };
}

function normalizeText(value?: string): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = safeJsonParse<unknown[]>(raw, []);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (err) {
    console.warn(`Erro ao ler ${key}:`, err);
    return [];
  }
}

function writeList<T>(key: string, items: T[]): void {
  try {
    const cleaned = items.map((item) => stripSensitiveFields(item));
    localStorage.setItem(key, JSON.stringify(cleaned));
  } catch (err) {
    console.warn(`Erro ao salvar ${key}:`, err);
  }
}

function readCachedIntegrated(): IntegratedSystemsDataPayload {
  try {
    const raw = localStorage.getItem(ECOSYSTEM_STORAGE_KEYS.INTEGRATED_CACHE);
    const fallback: IntegratedSystemsDataPayload = {
      empreendedores: [],
      barragens: [],
      responsaveisTecnicos: [],
      products: [],
      diagnostics: createEmptyDiagnostics(),
      fetchedAt: '',
    };
    const parsed = safeJsonParse<IntegratedSystemsDataPayload>(raw, fallback);
    if (!parsed || !Array.isArray(parsed.empreendedores)) return fallback;
    return parsed;
  } catch {
    return {
      empreendedores: [],
      barragens: [],
      responsaveisTecnicos: [],
      products: [],
      diagnostics: createEmptyDiagnostics(),
      fetchedAt: '',
    };
  }
}

function hasCachedIntegratedItems(payload: IntegratedSystemsDataPayload): boolean {
  return (
    payload.empreendedores.length > 0 ||
    payload.barragens.length > 0 ||
    payload.responsaveisTecnicos.length > 0 ||
    payload.products.length > 0
  );
}

function emptyIntegratedPayload(
  fetchStatus: RemoteSourceFetchStatus,
  diagnostics = createEmptyDiagnostics(),
  extra?: { errorCode?: string; errorMessage?: string }
): IntegratedSystemsDataPayload {
  return {
    empreendedores: [],
    barragens: [],
    responsaveisTecnicos: [],
    products: [],
    diagnostics,
    fetchedAt: '',
    fetchStatus,
    usingCachedFallback: false,
    errorCode: extra?.errorCode,
    errorMessage: extra?.errorMessage,
  };
}

export class LocalEcosystemRepository implements EcosystemFederationRepository {
  constructor(
    private readonly administraRepo: AdministraRegistryRepository,
    private readonly fetchImpl: typeof fetch = authFetch
  ) {}

  async getChangeRequests(): Promise<ChangeRequest[]> {
    return readList<ChangeRequest>(ECOSYSTEM_STORAGE_KEYS.CHANGE_REQUESTS).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async createChangeRequest(input: {
    targetType: ChangeRequestTargetType;
    targetId: string;
    targetLabel: string;
    targetOwnerSystem: EcosystemSystemId;
    requestedByName: string;
    justification: string;
    currentSnapshot: Record<string, unknown>;
    proposedChanges: Record<string, unknown>;
  }): Promise<ChangeRequest> {
    const clean = sanitizeObject(stripSensitiveFields(input));
    const safeTargetId = assertSafeId(clean.targetId, 'ID do registro');
    const justification = (clean.justification || '').trim();
    if (!justification || justification.length < 5) {
      throw new Error('Informe uma justificativa técnica com ao menos 5 caracteres.');
    }

    const proposedKeys = Object.keys(clean.proposedChanges || {}).filter((k) => {
      const val = clean.proposedChanges[k];
      return val !== undefined && val !== clean.currentSnapshot?.[k];
    });
    if (proposedKeys.length === 0) {
      throw new Error('Nenhuma alteração efetiva foi proposta.');
    }

    const filteredProposed: Record<string, unknown> = {};
    proposedKeys.forEach((k) => {
      filteredProposed[k] = clean.proposedChanges[k];
    });

    const now = new Date().toISOString();
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `cr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const request: ChangeRequest = {
      id,
      targetType: clean.targetType,
      targetId: safeTargetId,
      targetLabel: clean.targetLabel || safeTargetId,
      requestingSystem: CURRENT_SYSTEM_ID,
      targetOwnerSystem: clean.targetOwnerSystem,
      requestedByName: clean.requestedByName || 'Analista Notifica CSB',
      justification,
      currentSnapshot: clean.currentSnapshot || {},
      proposedChanges: filteredProposed,
      status: 'PENDENTE',
      createdAt: now,
      updatedAt: now,
    };

    const current = await this.getChangeRequests();
    writeList(ECOSYSTEM_STORAGE_KEYS.CHANGE_REQUESTS, [request, ...current]);
    return request;
  }

  async reviewChangeRequest(
    id: string,
    decision: 'APROVADA' | 'REPROVADA',
    reviewerName: string,
    reviewNotes?: string
  ): Promise<ChangeRequest> {
    const safeId = assertSafeId(id, 'ID da solicitação');
    const requests = await this.getChangeRequests();
    const targetReq = requests.find((r) => r.id === safeId);
    if (!targetReq) {
      throw new Error('Solicitação de alteração não encontrada.');
    }
    if (targetReq.status !== 'PENDENTE') {
      throw new Error('Esta solicitação já foi analisada.');
    }
    if (targetReq.targetOwnerSystem !== CURRENT_SYSTEM_ID) {
      throw new Error(
        `Apenas um analista ou administrador do sistema de origem (${targetReq.targetOwnerSystem}) pode aprovar ou reprovar esta solicitação.`
      );
    }

    if (decision === 'APROVADA') {
      await this.applyApprovedChanges(targetReq);
    }

    const now = new Date().toISOString();
    const updatedReq: ChangeRequest = {
      ...targetReq,
      status: decision,
      reviewedByName: sanitizeObject(reviewerName) || 'Analista Notifica CSB',
      reviewNotes: reviewNotes ? sanitizeObject(reviewNotes) : undefined,
      reviewedAt: now,
      updatedAt: now,
    };

    writeList(
      ECOSYSTEM_STORAGE_KEYS.CHANGE_REQUESTS,
      requests.map((r) => (r.id === safeId ? updatedReq : r))
    );
    return updatedReq;
  }

  private async applyApprovedChanges(request: ChangeRequest): Promise<void> {
    const patch = sanitizeObject(stripSensitiveFields(request.proposedChanges));
    if (request.targetType === 'EMPREENDEDOR') {
      const list = await this.administraRepo.getEmpreendedores();
      const existing = list.find((e) => e.id === request.targetId);
      if (!existing) throw new Error('Empreendedor de destino não encontrado.');
      await this.administraRepo.saveEmpreendedor(
        {
          ...existing,
          ...patch,
          id: existing.id,
        },
        { bypassOwnershipForApprovedRequest: true }
      );
    } else if (request.targetType === 'BARRAGEM') {
      const list = await this.administraRepo.getBarragens();
      const existing = list.find((b) => b.id === request.targetId);
      if (!existing) throw new Error('Barragem de destino não encontrada.');
      await this.administraRepo.saveBarragem(
        {
          ...existing,
          ...patch,
          id: existing.id,
        },
        { bypassOwnershipForApprovedRequest: true }
      );
    } else if (request.targetType === 'RESPONSAVEL_TECNICO') {
      const list = await this.administraRepo.getResponsaveisTecnicos();
      const existing = list.find((rt) => rt.id === request.targetId);
      if (!existing) throw new Error('Responsável Técnico de destino não encontrado.');
      await this.administraRepo.saveResponsavelTecnico(
        {
          ...existing,
          ...patch,
          id: existing.id,
        },
        { bypassOwnershipForApprovedRequest: true }
      );
    }
  }

  async getIntegratedSystemsData(system?: EcosystemSystemId): Promise<IntegratedSystemsDataPayload> {
    if (typeof window === 'undefined') {
      return emptyIntegratedPayload('unconfigured');
    }

    const cached = readCachedIntegrated();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ...cached,
        fetchStatus: 'offline',
        usingCachedFallback: hasCachedIntegratedItems(cached),
        errorCode: 'NETWORK_OFFLINE',
        errorMessage: 'Dispositivo offline. Não foi possível consultar os sistemas integrados.',
      };
    }

    try {
      const query = system ? `?system=${encodeURIComponent(system)}` : '';
      const response = await this.fetchImpl(`/api/ecosystem/integrated-data${query}`);
      const data = (await response
        .json()
        .catch(() => null)) as (Partial<IntegratedSystemsDataPayload> & {
        error?: string;
        errorCode?: string;
      }) | null;

      if (response.status === 401 || response.status === 403) {
        return emptyIntegratedPayload(
          'auth_error',
          {
            ...createEmptyDiagnostics(),
            ...(data?.diagnostics || {}),
          },
          {
            errorCode: data?.errorCode || `HTTP_${response.status}`,
            errorMessage:
              data?.error || 'Sessão expirada ou sem permissão para consultar os sistemas integrados.',
          }
        );
      }

      if (!response.ok || !data) {
        if (data?.diagnostics?.ADMINISTRA?.authDenied) {
          return emptyIntegratedPayload(
            'auth_error',
            {
              ...createEmptyDiagnostics(),
              ...data.diagnostics,
            },
            {
              errorCode: data.errorCode || data.diagnostics.ADMINISTRA.errorCode || `HTTP_${response.status}`,
              errorMessage: data.error || 'Permissão negada ao consultar o Administra.',
            }
          );
        }
        return {
          ...cached,
          diagnostics: {
            ...cached.diagnostics,
            ...(data?.diagnostics || {}),
          },
          fetchStatus: 'upstream_error',
          usingCachedFallback: hasCachedIntegratedItems(cached),
          errorCode: data?.errorCode || `HTTP_${response.status}`,
          errorMessage:
            data?.error || 'Não foi possível consultar os sistemas integrados no servidor.',
        };
      }

      const administraDiag = data.diagnostics?.ADMINISTRA;
      const administraError = Boolean(administraDiag?.errorCode);
      if ((system === 'ADMINISTRA' || !system) && administraError) {
        if (administraDiag?.authDenied) {
          return emptyIntegratedPayload(
            'auth_error',
            {
              ...createEmptyDiagnostics(),
              ...(data.diagnostics || {}),
            },
            {
              errorCode: administraDiag.errorCode,
              errorMessage: data.error || 'Permissão negada ao consultar o Administra.',
            }
          );
        }
        return {
          ...cached,
          diagnostics: {
            ...cached.diagnostics,
            ...(data.diagnostics || {}),
          },
          fetchStatus: 'upstream_error',
          usingCachedFallback: hasCachedIntegratedItems(cached),
          errorCode: administraDiag?.errorCode || data.errorCode,
          errorMessage: data.error || 'Falha ao consultar a base do Administra.',
        };
      }

      const incomingEmps = Array.isArray(data.empreendedores) ? (data.empreendedores as EmpreendedorCanonico[]) : [];
      const incomingBars = Array.isArray(data.barragens) ? (data.barragens as BarragemCanonica[]) : [];
      const incomingRts = Array.isArray(data.responsaveisTecnicos)
        ? (data.responsaveisTecnicos as ResponsavelTecnicoCanonico[])
        : [];
      const incomingProds = Array.isArray(data.products) ? (data.products as EcosystemProductSummary[]) : [];

      const mergedDiagnostics = system
        ? {
            ...cached.diagnostics,
            ...(data.diagnostics || {}),
          }
        : {
            ...createEmptyDiagnostics(),
            ...(data.diagnostics || {}),
          };

      const targetDiagList = system
        ? [mergedDiagnostics[system]]
        : Object.values(mergedDiagnostics);
      const anyConfigured = targetDiagList.some((d) => d?.remoteConfigured);
      const allAuthDenied =
        targetDiagList.some((d) => d?.authDenied) &&
        !targetDiagList.some((d) => d?.reachable);

      const resolvedStatus: RemoteSourceFetchStatus = !anyConfigured
        ? 'unconfigured'
        : allAuthDenied
          ? 'auth_error'
          : 'ok';

      const payload: IntegratedSystemsDataPayload = system
        ? {
            empreendedores: [
              ...cached.empreendedores.filter((e) => e.sourceSystem !== system),
              ...incomingEmps,
            ],
            barragens: [
              ...cached.barragens.filter((b) => b.sourceSystem !== system),
              ...incomingBars,
            ],
            responsaveisTecnicos: [
              ...cached.responsaveisTecnicos.filter((rt) => rt.sourceSystem !== system),
              ...incomingRts,
            ],
            products: [
              ...cached.products.filter((p) => p.systemId !== system),
              ...incomingProds,
            ],
            diagnostics: mergedDiagnostics,
            fetchedAt: data.fetchedAt || new Date().toISOString(),
            fetchStatus: resolvedStatus,
            usingCachedFallback: false,
          }
        : {
            empreendedores: incomingEmps,
            barragens: incomingBars,
            responsaveisTecnicos: incomingRts,
            products: incomingProds,
            diagnostics: mergedDiagnostics,
            fetchedAt: data.fetchedAt || new Date().toISOString(),
            fetchStatus: resolvedStatus,
            usingCachedFallback: false,
          };

      try {
        localStorage.setItem(
          ECOSYSTEM_STORAGE_KEYS.INTEGRATED_CACHE,
          JSON.stringify(stripSensitiveFields(payload))
        );
      } catch {
        // Ignore storage quota warning
      }

      return payload;
    } catch {
      return {
        ...cached,
        fetchStatus: 'network_error',
        usingCachedFallback: hasCachedIntegratedItems(cached),
        errorCode: 'NETWORK_ERROR',
        errorMessage: 'Falha de rede ao consultar os sistemas integrados.',
      };
    }
  }

  async getExternalProducts(): Promise<EcosystemProductSummary[]> {
    const cachedIntegrated = readCachedIntegrated().products;

    const classifica = readList<EcosystemProductSummary>(
      ECOSYSTEM_STORAGE_KEYS.EXTERNAL_CLASSIFICA_PRODUCTS
    ).map((p) => ({ ...p, systemId: 'CLASSIFICA' as const, readonly: true }));

    const fiscaliza = readList<EcosystemProductSummary>(
      ECOSYSTEM_STORAGE_KEYS.EXTERNAL_FISCALIZA_PRODUCTS
    ).map((p) => ({ ...p, systemId: 'FISCALIZA' as const, readonly: true }));

    const administra = readList<EcosystemProductSummary>(
      ECOSYSTEM_STORAGE_KEYS.EXTERNAL_ADMINISTRA_PRODUCTS
    ).map((p) => ({ ...p, systemId: 'ADMINISTRA' as const, readonly: true }));

    const combined = [...cachedIntegrated, ...classifica, ...fiscaliza, ...administra];
    const deduped = new Map<string, EcosystemProductSummary>();
    combined.forEach((item) => {
      const key = `${item.systemId}::${item.id}`;
      if (!deduped.has(key)) deduped.set(key, item);
    });
    return Array.from(deduped.values());
  }

  async findProductsByEntity(
    localProducts: EcosystemProductSummary[],
    criteria: {
      empreendedorId?: string;
      cpfCnpj?: string;
      barragemId?: string;
      codigoSnisb?: string;
      nomeBarragem?: string;
    }
  ): Promise<EcosystemProductSummary[]> {
    const external = await this.getExternalProducts();
    const all = [...localProducts, ...external];

    const cpfNorm = normalizeDocumentNumber(criteria.cpfCnpj || '');
    const snisbNorm = normalizeText(criteria.codigoSnisb);
    const barNorm = normalizeText(criteria.nomeBarragem);

    if (
      !criteria.empreendedorId &&
      !cpfNorm &&
      !criteria.barragemId &&
      !snisbNorm &&
      !barNorm
    ) {
      return [];
    }

    return all.filter((item) => {
      if (criteria.empreendedorId && item.empreendedorId === criteria.empreendedorId) return true;
      if (criteria.barragemId && item.barragemId === criteria.barragemId) return true;
      if (cpfNorm && normalizeDocumentNumber(item.empreendedorCpfCnpj || '') === cpfNorm) return true;
      if (snisbNorm && normalizeText(item.codigoSnisb) === snisbNorm) return true;
      if (barNorm && normalizeText(item.barragemNome) === barNorm) return true;
      return false;
    });
  }
}

