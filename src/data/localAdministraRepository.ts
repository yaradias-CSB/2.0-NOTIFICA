import {
  ArtVinculoCanonico,
  BarragemCanonica,
  CURRENT_SYSTEM_ID,
  EcosystemSystemId,
  EmpreendedorCanonico,
  RegistrySnapshot,
  RemoteSourceFetchStatus,
  ResponsavelTecnicoCanonico,
} from '../types/ecosystem';
import {
  AdministraRegistryRepository,
  FormEntitySyncInput,
  FormEntitySyncResult,
  LinkArtRTInput,
} from './types';
import {
  assertSafeId,
  formatCpfCnpj,
  normalizeDocumentNumber,
  safeJsonParse,
  sanitizeObject,
  stripSensitiveFields,
} from '../lib/security';
import { authFetch } from '../lib/supabase';

const ADMINISTRA_STORAGE_KEYS = {
  EMPREENDEDORES: 'administra_barragens_empreendedores',
  BARRAGENS: 'administra_barragens_barragens',
  RTS: 'administra_barragens_rts',
} as const;

const CHANGE_REQUESTS_STORAGE_KEY = 'notifica_csb_change_requests';
const LEGACY_REMOTE_CACHE_SYSTEMS = new Set<EcosystemSystemId>([
  'ADMINISTRA',
  'CLASSIFICA',
  'FISCALIZA',
]);

export function normalizeSearchText(value?: string): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeCarCode(value?: string): string {
  if (!value) return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

function isLocalTempId(id?: string | null): boolean {
  return Boolean(id && /^(emp|bar|rt)_\d+_/i.test(String(id)));
}

function readList<T>(key: string): T[] {
  try {
    if (typeof localStorage === 'undefined') return [];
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
    if (typeof localStorage === 'undefined') return;
    const cleaned = items.map((item) => stripSensitiveFields(item));
    localStorage.setItem(key, JSON.stringify(cleaned));
  } catch (err) {
    console.warn(`Erro ao salvar ${key}:`, err);
  }
}

function readPendingChangeRequestTargetIds(): Set<string> {
  try {
    const requests = readList<{ targetId?: string; status?: string }>(CHANGE_REQUESTS_STORAGE_KEY);
    const ids = new Set<string>();
    for (const req of requests) {
      if (req?.status === 'PENDENTE' && typeof req.targetId === 'string' && req.targetId.trim()) {
        ids.add(req.targetId.trim());
      }
    }
    return ids;
  } catch {
    return new Set<string>();
  }
}

export function isLegacyRemoteCacheItem(
  item: { id?: string; sourceSystem?: EcosystemSystemId | string },
  pendingTargetIds: Set<string> = new Set()
): boolean {
  if (!item) return false;
  if (item.id && pendingTargetIds.has(item.id)) return false;
  if (isLocalTempId(item.id)) return false;
  return Boolean(
    item.sourceSystem && LEGACY_REMOTE_CACHE_SYSTEMS.has(item.sourceSystem as EcosystemSystemId)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasValidCoordenadasGms(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as {
    lat?: { g?: unknown; m?: unknown; s?: unknown };
    long?: { g?: unknown; m?: unknown; s?: unknown };
  };
  const hasLat = Boolean(
    obj.lat && (isNonEmptyString(obj.lat.g) || isNonEmptyString(obj.lat.m) || isNonEmptyString(obj.lat.s))
  );
  const hasLong = Boolean(
    obj.long && (isNonEmptyString(obj.long.g) || isNonEmptyString(obj.long.m) || isNonEmptyString(obj.long.s))
  );
  return hasLat && hasLong;
}

function isEmptyMergeValue(key: string, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (key === 'coordenadasGMS') return !hasValidCoordenadasGms(value);
  return false;
}

function parseTimestampMs(value: unknown): number {
  if (!isNonEmptyString(value)) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergePreservingLocalRecord<T extends { id: string; updatedAt?: string | null }>(
  localItem: T,
  remoteItem: T,
  resolvedId: string
): T {
  const merged: Record<string, unknown> = { ...(localItem as Record<string, unknown>) };
  const localRecord = localItem as Record<string, unknown>;
  const remoteRecord = remoteItem as Record<string, unknown>;

  const localTs = parseTimestampMs(localRecord.updatedAt);
  const remoteTs = parseTimestampMs(remoteRecord.updatedAt);
  const remoteIsStrictlyNewer = remoteTs > 0 && localTs > 0 ? remoteTs > localTs : remoteTs > 0 && localTs === 0;

  for (const [key, remoteVal] of Object.entries(remoteRecord)) {
    if (key === 'id') continue;
    if (isEmptyMergeValue(key, remoteVal)) {
      continue;
    }

    if (key === 'updatedAt') {
      if (remoteTs > 0 && remoteIsStrictlyNewer) {
        merged[key] = remoteVal;
      }
      continue;
    }

    const localVal = localRecord[key];
    const localEmpty = isEmptyMergeValue(key, localVal);

    if (localEmpty) {
      merged[key] = remoteVal;
      continue;
    }

    if (key === 'coordenadasGMS' || key === 'createdAt') {
      continue;
    }

    if (remoteIsStrictlyNewer) {
      merged[key] = remoteVal;
    }
  }

  merged.id = resolvedId;
  return merged as T;
}

export function mergeByKey<T extends { id: string; updatedAt?: string | null }>(
  localItems: T[],
  remoteItems: T[],
  secondaryKeyFn?: (item: T) => string
): T[] {
  const byId = new Map<string, T>();
  const secondaryToLocalId = new Map<string, string>();

  for (const item of localItems) {
    byId.set(item.id, item);
    const secKey = secondaryKeyFn ? secondaryKeyFn(item) : '';
    if (secKey && !secondaryToLocalId.has(secKey)) {
      secondaryToLocalId.set(secKey, item.id);
    }
  }

  for (const item of remoteItems) {
    const secKey = secondaryKeyFn ? secondaryKeyFn(item) : '';
    const existingById = byId.get(item.id);
    if (existingById) {
      byId.set(item.id, mergePreservingLocalRecord(existingById, item, existingById.id));
      continue;
    }

    const matchedLocalId = secKey ? secondaryToLocalId.get(secKey) : undefined;
    if (matchedLocalId && isLocalTempId(matchedLocalId)) {
      const current = byId.get(matchedLocalId)!;
      byId.delete(matchedLocalId);
      byId.set(item.id, mergePreservingLocalRecord(current, item, item.id));
      if (secKey) secondaryToLocalId.delete(secKey);
      continue;
    }

    byId.set(item.id, item);
  }

  return Array.from(byId.values());
}

/**
 * Reconciles a localStorage cache against an authoritative live remote list (when remote IS the official source).
 * Matching local entries enrich/preserve local fields (e.g. coordenadasGMS) via mergeByKey.
 * Unmatched legacy remote-cache records are invalidated (removed).
 * Unmatched local/pending records (NOTIFICA, temp IDs, or pending ChangeRequests) are preserved separately.
 */
function reconcileAuthoritativeEntity<
  T extends { id: string; sourceSystem?: EcosystemSystemId | string; updatedAt?: string | null },
>(
  localItems: T[],
  remoteItems: T[],
  pendingTargetIds: Set<string>,
  secondaryKeyFn?: (item: T) => string
): {
  official: T[];
  local: T[];
  invalidatedCount: number;
  combinedForStorage: T[];
} {
  const remoteIds = new Set(remoteItems.map((r) => r.id));
  const remoteSecondaryKeys = new Set(
    secondaryKeyFn ? remoteItems.map((r) => secondaryKeyFn(r)).filter(Boolean) : []
  );

  const matchingLocal: T[] = [];
  const unmatchedLocal: T[] = [];
  let invalidatedCount = 0;

  for (const item of localItems) {
    const matchesById = remoteIds.has(item.id);
    const secKey = secondaryKeyFn ? secondaryKeyFn(item) : '';
    const matchesByTempSecondary = Boolean(isLocalTempId(item.id) && secKey && remoteSecondaryKeys.has(secKey));

    if (matchesById || matchesByTempSecondary) {
      matchingLocal.push(item);
      continue;
    }

    if (isLegacyRemoteCacheItem(item, pendingTargetIds)) {
      invalidatedCount += 1;
      continue;
    }

    unmatchedLocal.push(item);
  }

  const official = mergeByKey(matchingLocal, remoteItems, secondaryKeyFn);
  return {
    official,
    local: unmatchedLocal,
    invalidatedCount,
    combinedForStorage: [...official, ...unmatchedLocal],
  };
}

/**
 * Partitions stored items when the remote endpoint is NOT an official source for that entity
 * (e.g. /api/registry/bootstrap currently returns empreendedores: [] and responsaveisTecnicos: []).
 * Invalidates pure legacy remote cache records while preserving legitimate local/pending records.
 */
function partitionUnverifiedEntity<
  T extends { id: string; sourceSystem?: EcosystemSystemId | string },
>(
  localItems: T[],
  pendingTargetIds: Set<string>
): {
  preservedLocal: T[];
  invalidatedCount: number;
} {
  const preservedLocal: T[] = [];
  let invalidatedCount = 0;

  for (const item of localItems) {
    if (isLegacyRemoteCacheItem(item, pendingTargetIds)) {
      invalidatedCount += 1;
      continue;
    }
    preservedLocal.push(item);
  }

  return { preservedLocal, invalidatedCount };
}

type BootstrapPayload = {
  status: RemoteSourceFetchStatus;
  remoteEnabled: boolean;
  empreendedores: EmpreendedorCanonico[];
  barragens: BarragemCanonica[];
  responsaveisTecnicos: ResponsavelTecnicoCanonico[];
  errorCode?: string;
  errorMessage?: string;
  fetchedAt: string;
};

let inflightBootstrap: Promise<BootstrapPayload> | null = null;
let lastBootstrapResult: { ts: number; data: BootstrapPayload } | null = null;

function classifyBootstrapErrorCode(errorCode?: string): RemoteSourceFetchStatus {
  const normalized = String(errorCode || '').trim().toUpperCase();
  if (normalized === 'ADMINISTRA_AUTH_DENIED') return 'auth_error';
  if (normalized === 'ADMINISTRA_TIMEOUT' || normalized === 'ADMINISTRA_NETWORK_ERROR') {
    return 'network_error';
  }
  if (normalized === 'ADMINISTRA_UNCONFIGURED') return 'unconfigured';
  return 'upstream_error';
}

async function fetchRemoteBootstrap(fetchImpl: typeof fetch = authFetch): Promise<BootstrapPayload> {
  const nowIso = new Date().toISOString();
  if (typeof window === 'undefined') {
    return {
      status: 'unconfigured',
      remoteEnabled: false,
      empreendedores: [],
      barragens: [],
      responsaveisTecnicos: [],
      fetchedAt: nowIso,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      remoteEnabled: false,
      empreendedores: [],
      barragens: [],
      responsaveisTecnicos: [],
      errorCode: 'NETWORK_OFFLINE',
      errorMessage: 'Dispositivo offline. Não foi possível consultar o Administra.',
      fetchedAt: nowIso,
    };
  }
  if (lastBootstrapResult && Date.now() - lastBootstrapResult.ts < 2000) {
    return lastBootstrapResult.data;
  }
  if (inflightBootstrap) {
    return inflightBootstrap;
  }

  inflightBootstrap = (async () => {
    try {
      const res = await fetchImpl('/api/registry/bootstrap');
      const data = await res.json().catch(() => null);

      if (res.status === 401 || res.status === 403) {
        return {
          status: 'auth_error',
          remoteEnabled: false,
          empreendedores: [],
          barragens: [],
          responsaveisTecnicos: [],
          errorCode: data?.code || `HTTP_${res.status}`,
          errorMessage:
            data?.error || 'Sessão expirada ou sem autorização para consultar o Administra.',
          fetchedAt: new Date().toISOString(),
        };
      }

      if (!res.ok || !data || typeof data !== 'object') {
        return {
          status: 'upstream_error',
          remoteEnabled: false,
          empreendedores: [],
          barragens: [],
          responsaveisTecnicos: [],
          errorCode: data?.errorCode || `HTTP_${res.status}`,
          errorMessage: data?.error || 'Falha ao consultar a base do Administra.',
          fetchedAt: new Date().toISOString(),
        };
      }

      const remoteEnabled = Boolean(data.remoteEnabled);
      if (!remoteEnabled) {
        if (data.errorCode) {
          return {
            status: classifyBootstrapErrorCode(data.errorCode),
            remoteEnabled: false,
            empreendedores: [],
            barragens: [],
            responsaveisTecnicos: [],
            errorCode: String(data.errorCode),
            errorMessage: data.error || 'Falha ao consultar a base do Administra.',
            fetchedAt: new Date().toISOString(),
          };
        }
        return {
          status: 'unconfigured',
          remoteEnabled: false,
          empreendedores: [],
          barragens: [],
          responsaveisTecnicos: [],
          errorMessage: 'Integração com o Administra não está configurada no servidor.',
          fetchedAt: new Date().toISOString(),
        };
      }

      const payload: BootstrapPayload = {
        status: 'ok',
        remoteEnabled: true,
        empreendedores: Array.isArray(data.empreendedores) ? data.empreendedores : [],
        barragens: Array.isArray(data.barragens) ? data.barragens : [],
        responsaveisTecnicos: Array.isArray(data.responsaveisTecnicos) ? data.responsaveisTecnicos : [],
        fetchedAt: new Date().toISOString(),
      };
      lastBootstrapResult = { ts: Date.now(), data: payload };
      return payload;
    } catch {
      return {
        status: 'network_error',
        remoteEnabled: false,
        empreendedores: [],
        barragens: [],
        responsaveisTecnicos: [],
        errorCode: 'NETWORK_ERROR',
        errorMessage: 'Falha de rede ao consultar a base do Administra.',
        fetchedAt: new Date().toISOString(),
      };
    } finally {
      inflightBootstrap = null;
    }
  })();

  return inflightBootstrap;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const payload = await res.json();
    if (payload?.error) return String(payload.error);
    if (payload?.message) return String(payload.message);
  } catch {
    // Ignore non-JSON error body
  }
  return fallback;
}

async function syncRemoteItem<T>(
  path: string,
  item: T,
  fetchImpl: typeof fetch = authFetch
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('O cadastro no Administra não foi realizado porque o dispositivo está offline.');
  }
  const res = await fetchImpl(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(stripSensitiveFields(item)),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `O cadastro no Administra não foi realizado (HTTP ${res.status}).`));
  }
  const data = await res.json().catch(() => null);
  if (data?.synced && data?.item) {
    return data.item as T;
  }
  throw new Error(
    (data && (data.error || data.message)) ||
      'O cadastro no Administra não foi realizado.'
  );
}

async function deleteRemoteItem(
  path: string,
  fetchImpl: typeof fetch = authFetch
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('A exclusão no Administra não foi realizada porque o dispositivo está offline.');
  }
  const res = await fetchImpl(path, { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `A exclusão no Administra não foi realizada (HTTP ${res.status}).`));
  }
  const data = await res.json().catch(() => null);
  if (!data?.deleted) {
    throw new Error(
      (data && (data.error || data.message)) ||
        'A exclusão no Administra não foi realizada.'
    );
  }
}

export class LocalAdministraRepository implements AdministraRegistryRepository {
  constructor(private readonly fetchImpl: typeof fetch = authFetch) {}

  invalidateCache(): void {
    lastBootstrapResult = null;
  }

  async removeLocalEntry(
    kind: 'empreendedores' | 'barragens' | 'rts',
    id: string
  ): Promise<void> {
    const safeId = assertSafeId(id, 'ID do registro local');
    const storageKey =
      kind === 'empreendedores'
        ? ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES
        : kind === 'barragens'
          ? ADMINISTRA_STORAGE_KEYS.BARRAGENS
          : ADMINISTRA_STORAGE_KEYS.RTS;
    const current = readList<{ id: string }>(storageKey);
    const next = current.filter((item) => item?.id !== safeId);
    if (next.length !== current.length) {
      writeList(storageKey, next);
    }
  }

  async getRegistrySnapshot(): Promise<RegistrySnapshot> {
    const pendingTargetIds = readPendingChangeRequestTargetIds();
    const rawEmps = readList<EmpreendedorCanonico>(ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES);
    const rawBars = readList<BarragemCanonica>(ADMINISTRA_STORAGE_KEYS.BARRAGENS);
    const rawRts = readList<ResponsavelTecnicoCanonico>(ADMINISTRA_STORAGE_KEYS.RTS);

    const remote = await fetchRemoteBootstrap(this.fetchImpl);
    const canPruneStorageOnUnverified =
      remote.status === 'ok' || remote.status === 'unconfigured';

    // 1. Empreendedores: /api/registry/bootstrap currently returns empreendedores: []
    // (NOT an official live source unless remote returns non-empty items in a future contract).
    const empHasRemoteSource = remote.status === 'ok' && remote.empreendedores.length > 0;
    let officialEmps: EmpreendedorCanonico[] = [];
    let localEmps: EmpreendedorCanonico[] = [];
    let invalidatedEmps = 0;

    if (empHasRemoteSource) {
      const reconciled = reconcileAuthoritativeEntity(
        rawEmps,
        remote.empreendedores,
        pendingTargetIds,
        (e) => e.cpfCnpjNormalizado || normalizeSearchText(e.nome)
      );
      officialEmps = reconciled.official;
      localEmps = reconciled.local;
      invalidatedEmps = reconciled.invalidatedCount;
      writeList(ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES, reconciled.combinedForStorage);
    } else {
      const partitioned = partitionUnverifiedEntity(rawEmps, pendingTargetIds);
      localEmps = partitioned.preservedLocal;
      invalidatedEmps = partitioned.invalidatedCount;
      if (canPruneStorageOnUnverified && invalidatedEmps > 0) {
        writeList(ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES, localEmps);
      }
    }

    // 2. Barragens: /api/registry/bootstrap IS an official live source when status === 'ok' (GET /api/v2/barragens)
    const barHasRemoteSource = remote.status === 'ok';
    let officialBars: BarragemCanonica[] = [];
    let localBars: BarragemCanonica[] = [];
    let invalidatedBars = 0;

    if (barHasRemoteSource) {
      const reconciled = reconcileAuthoritativeEntity(
        rawBars,
        remote.barragens,
        pendingTargetIds,
        (b) => normalizeSearchText(b.codigoSnisb) || `${normalizeSearchText(b.nomeBarragem)}_${b.empreendedorId}`
      );
      officialBars = reconciled.official;
      localBars = reconciled.local;
      invalidatedBars = reconciled.invalidatedCount;
      writeList(ADMINISTRA_STORAGE_KEYS.BARRAGENS, reconciled.combinedForStorage);
    } else {
      // On error / unconfigured: DO NOT overwrite localStorage and DO NOT show stale ADMINISTRA cache as official data
      const partitioned = partitionUnverifiedEntity(rawBars, pendingTargetIds);
      localBars = partitioned.preservedLocal;
      invalidatedBars = partitioned.invalidatedCount;
    }

    // 3. RTs: /api/registry/bootstrap currently returns responsaveisTecnicos: []
    const rtHasRemoteSource = remote.status === 'ok' && remote.responsaveisTecnicos.length > 0;
    let officialRts: ResponsavelTecnicoCanonico[] = [];
    let localRts: ResponsavelTecnicoCanonico[] = [];
    let invalidatedRts = 0;

    if (rtHasRemoteSource) {
      const reconciled = reconcileAuthoritativeEntity(
        rawRts,
        remote.responsaveisTecnicos,
        pendingTargetIds,
        (rt) => normalizeSearchText(rt.nome)
      );
      officialRts = reconciled.official;
      localRts = reconciled.local;
      invalidatedRts = reconciled.invalidatedCount;
      writeList(ADMINISTRA_STORAGE_KEYS.RTS, reconciled.combinedForStorage);
    } else {
      const partitioned = partitionUnverifiedEntity(rawRts, pendingTargetIds);
      localRts = partitioned.preservedLocal;
      invalidatedRts = partitioned.invalidatedCount;
      if (canPruneStorageOnUnverified && invalidatedRts > 0) {
        writeList(ADMINISTRA_STORAGE_KEYS.RTS, localRts);
      }
    }

    return {
      officialEmpreendedores: officialEmps.sort((a, b) => (a.nome || '').localeCompare(b.nome || '')),
      localEmpreendedores: localEmps.sort((a, b) => (a.nome || '').localeCompare(b.nome || '')),
      officialBarragens: officialBars.sort((a, b) => (a.nomeBarragem || '').localeCompare(b.nomeBarragem || '')),
      localBarragens: localBars.sort((a, b) => (a.nomeBarragem || '').localeCompare(b.nomeBarragem || '')),
      officialResponsaveisTecnicos: officialRts.sort((a, b) => (a.nome || '').localeCompare(b.nome || '')),
      localResponsaveisTecnicos: localRts.sort((a, b) => (a.nome || '').localeCompare(b.nome || '')),
      bootstrapStatus: remote.status,
      isOfficialSource: {
        empreendedores: empHasRemoteSource,
        barragens: barHasRemoteSource,
        responsaveisTecnicos: rtHasRemoteSource,
      },
      invalidatedLegacyCounts: {
        empreendedores: invalidatedEmps,
        barragens: invalidatedBars,
        responsaveisTecnicos: invalidatedRts,
      },
      errorCode: remote.errorCode,
      errorMessage: remote.errorMessage,
      fetchedAt: remote.fetchedAt,
    };
  }

  async getEmpreendedores(): Promise<EmpreendedorCanonico[]> {
    const snapshot = await this.getRegistrySnapshot();
    return [...snapshot.officialEmpreendedores, ...snapshot.localEmpreendedores].sort((a, b) =>
      (a.nome || '').localeCompare(b.nome || '')
    );
  }

  async saveEmpreendedor(
    data: Omit<
      EmpreendedorCanonico,
      'id' | 'createdAt' | 'updatedAt' | 'registryOwnerSystem' | 'cpfCnpjNormalizado'
    > & { id?: string },
    options?: { bypassOwnershipForApprovedRequest?: boolean; allowEditFromForm?: boolean }
  ): Promise<EmpreendedorCanonico> {
    const now = new Date().toISOString();
    const clean = sanitizeObject(stripSensitiveFields(data));
    const current = readList<EmpreendedorCanonico>(ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES);

    const id = clean.id ? assertSafeId(clean.id, 'ID do empreendedor') : generateId('emp');
    const existing = current.find((e) => e.id === id);

    if (
      existing &&
      existing.sourceSystem !== CURRENT_SYSTEM_ID &&
      !options?.bypassOwnershipForApprovedRequest &&
      !options?.allowEditFromForm
    ) {
      throw new Error(
        `Alteração direta bloqueada: empreendedor inserido pelo sistema ${existing.sourceSystem}.`
      );
    }

    const cpfCnpjNorm = normalizeDocumentNumber(clean.cpfCnpj);
    if (cpfCnpjNorm) {
      const duplicate = current.find((e) => e.id !== id && e.cpfCnpjNormalizado === cpfCnpjNorm);
      if (duplicate && !options?.allowEditFromForm) {
        throw new Error(
          `Já existe um empreendedor cadastrado na base do Administra com este CPF/CNPJ (${duplicate.nome}).`
        );
      }
    }

    const savedLocal: EmpreendedorCanonico = {
      ...existing,
      ...clean,
      id,
      cpfCnpj: cpfCnpjNorm ? formatCpfCnpj(cpfCnpjNorm) : clean.cpfCnpj || existing?.cpfCnpj || '',
      cpfCnpjNormalizado: cpfCnpjNorm || existing?.cpfCnpjNormalizado || '',
      tipoPessoa: clean.tipoPessoa || (cpfCnpjNorm.length === 14 ? 'CNPJ' : 'CPF'),
      sourceSystem: existing?.sourceSystem || clean.sourceSystem || CURRENT_SYSTEM_ID,
      registryOwnerSystem: 'ADMINISTRA',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const synced = await syncRemoteItem('/api/registry/empreendedores', savedLocal, this.fetchImpl);
    const updatedList = [synced, ...current.filter((item) => item.id !== id)];
    writeList(ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES, updatedList);
    lastBootstrapResult = null;
    return synced;
  }

  async deleteEmpreendedor(id: string): Promise<void> {
    const safeId = assertSafeId(id, 'ID do empreendedor');
    const current = await this.getEmpreendedores();
    const existing = current.find((e) => e.id === safeId);
    if (!existing) return;

    if (existing.sourceSystem !== CURRENT_SYSTEM_ID) {
      throw new Error(
        `Exclusão bloqueada: este empreendedor pertence ao sistema ${existing.sourceSystem}.`
      );
    }

    await deleteRemoteItem(`/api/registry/empreendedores/${encodeURIComponent(safeId)}`, this.fetchImpl);
    writeList(
      ADMINISTRA_STORAGE_KEYS.EMPREENDEDORES,
      current.filter((e) => e.id !== safeId)
    );
    lastBootstrapResult = null;
  }

  async getBarragens(): Promise<BarragemCanonica[]> {
    const snapshot = await this.getRegistrySnapshot();
    return [...snapshot.officialBarragens, ...snapshot.localBarragens].sort((a, b) =>
      (a.nomeBarragem || '').localeCompare(b.nomeBarragem || '')
    );
  }

  async saveBarragem(
    data: Omit<BarragemCanonica, 'id' | 'createdAt' | 'updatedAt' | 'registryOwnerSystem'> & {
      id?: string;
    },
    options?: { bypassOwnershipForApprovedRequest?: boolean; allowEditFromForm?: boolean }
  ): Promise<BarragemCanonica> {
    const now = new Date().toISOString();
    const clean = sanitizeObject(stripSensitiveFields(data));
    const current = readList<BarragemCanonica>(ADMINISTRA_STORAGE_KEYS.BARRAGENS);

    const id = clean.id ? assertSafeId(clean.id, 'ID da barragem') : generateId('bar');
    const existing = current.find((b) => b.id === id);

    if (
      existing &&
      existing.sourceSystem !== CURRENT_SYSTEM_ID &&
      !options?.bypassOwnershipForApprovedRequest &&
      !options?.allowEditFromForm
    ) {
      throw new Error(
        `Alteração direta bloqueada: barragem inserida pelo sistema ${existing.sourceSystem}.`
      );
    }

    const snisbNorm = normalizeSearchText(clean.codigoSnisb);
    if (snisbNorm) {
      const duplicateSnisb = current.find(
        (b) => b.id !== id && normalizeSearchText(b.codigoSnisb) === snisbNorm
      );
      if (duplicateSnisb && !options?.allowEditFromForm) {
        throw new Error(
          `Já existe uma barragem cadastrada com este código SNISB (${duplicateSnisb.nomeBarragem}).`
        );
      }
    }

    const savedLocal: BarragemCanonica = {
      ...existing,
      ...clean,
      id,
      uf: clean.uf || existing?.uf || 'MT',
      sourceSystem: existing?.sourceSystem || clean.sourceSystem || CURRENT_SYSTEM_ID,
      registryOwnerSystem: 'ADMINISTRA',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const synced = await syncRemoteItem('/api/registry/barragens', savedLocal, this.fetchImpl);
    writeList(ADMINISTRA_STORAGE_KEYS.BARRAGENS, [
      synced,
      ...current.filter((item) => item.id !== id),
    ]);
    lastBootstrapResult = null;
    return synced;
  }

  async deleteBarragem(id: string): Promise<void> {
    const safeId = assertSafeId(id, 'ID da barragem');
    const current = await this.getBarragens();
    const existing = current.find((b) => b.id === safeId);
    if (!existing) return;

    if (existing.sourceSystem !== CURRENT_SYSTEM_ID) {
      throw new Error(
        `Exclusão bloqueada: esta barragem pertence ao sistema ${existing.sourceSystem}.`
      );
    }

    await deleteRemoteItem(`/api/registry/barragens/${encodeURIComponent(safeId)}`, this.fetchImpl);
    writeList(
      ADMINISTRA_STORAGE_KEYS.BARRAGENS,
      current.filter((b) => b.id !== safeId)
    );
    lastBootstrapResult = null;
  }

  async getResponsaveisTecnicos(): Promise<ResponsavelTecnicoCanonico[]> {
    const snapshot = await this.getRegistrySnapshot();
    return [
      ...snapshot.officialResponsaveisTecnicos,
      ...snapshot.localResponsaveisTecnicos,
    ].sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  }

  async saveResponsavelTecnico(
    data: Omit<
      ResponsavelTecnicoCanonico,
      'id' | 'createdAt' | 'updatedAt' | 'registryOwnerSystem'
    > & { id?: string },
    options?: { bypassOwnershipForApprovedRequest?: boolean; allowEditFromForm?: boolean }
  ): Promise<ResponsavelTecnicoCanonico> {
    const now = new Date().toISOString();
    const clean = sanitizeObject(stripSensitiveFields(data));
    const current = readList<ResponsavelTecnicoCanonico>(ADMINISTRA_STORAGE_KEYS.RTS);

    const id = clean.id ? assertSafeId(clean.id, 'ID do responsável técnico') : generateId('rt');
    const existing = current.find((rt) => rt.id === id);

    if (
      existing &&
      existing.sourceSystem !== CURRENT_SYSTEM_ID &&
      !options?.bypassOwnershipForApprovedRequest &&
      !options?.allowEditFromForm
    ) {
      throw new Error(
        `Alteração direta bloqueada: responsável técnico inserido pelo sistema ${existing.sourceSystem}.`
      );
    }

    const nameNorm = normalizeSearchText(clean.nome);
    if (nameNorm) {
      const duplicate = current.find((rt) => rt.id !== id && normalizeSearchText(rt.nome) === nameNorm);
      if (duplicate && !options?.allowEditFromForm) {
        throw new Error(`Responsável técnico "${duplicate.nome}" já está cadastrado na base.`);
      }
    }

    const savedLocal: ResponsavelTecnicoCanonico = {
      ...existing,
      ...clean,
      id,
      sourceSystem: existing?.sourceSystem || clean.sourceSystem || CURRENT_SYSTEM_ID,
      registryOwnerSystem: 'ADMINISTRA',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const synced = await syncRemoteItem('/api/registry/rts', savedLocal, this.fetchImpl);
    writeList(ADMINISTRA_STORAGE_KEYS.RTS, [synced, ...current.filter((item) => item.id !== id)]);
    lastBootstrapResult = null;
    return synced;
  }

  async linkArtToRT(input: LinkArtRTInput): Promise<ResponsavelTecnicoCanonico> {
    const now = new Date().toISOString();
    const clean = sanitizeObject(stripSensitiveFields(input));
    const art = String(clean.art || '').trim();
    const rtNome = String(clean.rtNome || '').trim();
    if (!art || !rtNome) {
      throw new Error('Informe o Responsável Técnico e o número da ART.');
    }

    const current = await this.getResponsaveisTecnicos();
    const existing =
      (clean.rtId ? current.find((r) => r.id === clean.rtId) : undefined) ||
      current.find((r) => normalizeSearchText(r.nome) === normalizeSearchText(rtNome));

    const rtId = existing?.id || clean.rtId || generateId('rt');
    const newArtEntry: ArtVinculoCanonico = {
      id: `rt_art_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      art,
      barragemId: clean.barragemId,
      barragemNome: clean.barragemNome,
      empreendedorId: clean.empreendedorId,
      empreendedorNome: clean.empreendedorNome,
      processo: clean.processo,
      situacao: 'ativo',
      createdAt: now,
    };

    const existingArts = Array.isArray(existing?.artsVinculadas) ? existing.artsVinculadas : [];
    const mergedArts = [
      newArtEntry,
      ...existingArts.filter(
        (a) => !(a.art === art && (a.barragemId || '') === (clean.barragemId || ''))
      ),
    ];

    const localRt: ResponsavelTecnicoCanonico = {
      ...(existing || {
        id: rtId,
        nome: rtNome,
        sourceSystem: CURRENT_SYSTEM_ID,
        registryOwnerSystem: 'ADMINISTRA',
        createdAt: now,
        updatedAt: now,
      }),
      id: rtId,
      nome: rtNome,
      registroProfissional: clean.registroProfissional || existing?.registroProfissional,
      formacaoProfissional: clean.formacaoProfissional || existing?.formacaoProfissional,
      cpf: clean.cpf || existing?.cpf,
      art,
      artsVinculadas: mergedArts,
      updatedAt: now,
    };

    const syncedRemote = await syncRemoteItem<ResponsavelTecnicoCanonico>(
      '/api/registry/rts/link-art',
      {
        rtId,
        rtNome,
        registroProfissional: localRt.registroProfissional,
        formacaoProfissional: localRt.formacaoProfissional,
        cpf: localRt.cpf,
        art,
        barragemId: clean.barragemId,
        barragemNome: clean.barragemNome,
        empreendedorId: clean.empreendedorId,
        empreendedorNome: clean.empreendedorNome,
        processo: clean.processo,
      } as unknown as ResponsavelTecnicoCanonico,
      this.fetchImpl
    );

    const finalRt: ResponsavelTecnicoCanonico =
      syncedRemote && (syncedRemote as any).id
        ? {
            ...localRt,
            ...syncedRemote,
            art,
            artsVinculadas: [
              ...(Array.isArray(syncedRemote.artsVinculadas) ? syncedRemote.artsVinculadas : []),
              ...mergedArts.filter(
                (m) =>
                  !(syncedRemote.artsVinculadas || []).some(
                    (s) => s.art === m.art && (s.barragemId || '') === (m.barragemId || '')
                  )
              ),
            ],
          }
        : localRt;

    const latestList = readList<ResponsavelTecnicoCanonico>(ADMINISTRA_STORAGE_KEYS.RTS);
    writeList(ADMINISTRA_STORAGE_KEYS.RTS, [
      finalRt,
      ...latestList.filter((item) => item.id !== finalRt.id && item.id !== rtId),
    ]);
    lastBootstrapResult = null;
    return finalRt;
  }

  async deleteResponsavelTecnico(id: string): Promise<void> {
    const safeId = assertSafeId(id, 'ID do responsável técnico');
    const current = await this.getResponsaveisTecnicos();
    const existing = current.find((rt) => rt.id === safeId);
    if (!existing) return;

    if (existing.sourceSystem !== CURRENT_SYSTEM_ID) {
      throw new Error(
        `Exclusão bloqueada: este responsável técnico pertence ao sistema ${existing.sourceSystem}.`
      );
    }

    await deleteRemoteItem(`/api/registry/responsaveis_tecnicos/${encodeURIComponent(safeId)}`, this.fetchImpl);
    writeList(
      ADMINISTRA_STORAGE_KEYS.RTS,
      current.filter((rt) => rt.id !== safeId)
    );
    lastBootstrapResult = null;
  }

  async syncFromFormSubmission(input: FormEntitySyncInput): Promise<FormEntitySyncResult> {
    const clean = sanitizeObject(stripSensitiveFields(input));
    let empreendedorId = clean.existingEmpreendedorId;
    const barragemIds: string[] = [];
    const responsavelTecnicoIds: string[] = [];

    let createdEmpreendedor = false;
    let createdBarragemCount = 0;
    let createdRTCount = 0;

    // Ensure local cache is hydrated with remote records before deduplicating
    const [empreendedores, barragens, rtsList] = await Promise.all([
      this.getEmpreendedores(),
      this.getBarragens(),
      this.getResponsaveisTecnicos(),
    ]);

    // 1. Empreendedor (create or update)
    const cpfCnpjNorm = normalizeDocumentNumber(clean.cpfCnpj || '');
    const empNomeNorm = normalizeSearchText(clean.empreendedorNome);
    const carNorm = normalizeCarCode(clean.carMt);

    let matchedEmp = empreendedorId
      ? empreendedores.find((e) => e.id === empreendedorId)
      : undefined;

    if (!matchedEmp && cpfCnpjNorm) {
      matchedEmp = empreendedores.find((e) => e.cpfCnpjNormalizado === cpfCnpjNorm);
    }
    if (!matchedEmp && carNorm) {
      matchedEmp = empreendedores.find((e) => normalizeCarCode(e.carMt) === carNorm);
    }
    if (!matchedEmp && empNomeNorm && !cpfCnpjNorm) {
      matchedEmp = empreendedores.find((e) => normalizeSearchText(e.nome) === empNomeNorm);
    }

    if (matchedEmp) {
      empreendedorId = matchedEmp.id;
      matchedEmp = await this.saveEmpreendedor(
        {
          ...matchedEmp,
          id: matchedEmp.id,
          nome: clean.empreendedorNome?.trim() || matchedEmp.nome,
          tipoPessoa: clean.tipoPessoa || matchedEmp.tipoPessoa || (cpfCnpjNorm.length === 14 ? 'CNPJ' : 'CPF'),
          cpfCnpj: clean.cpfCnpj?.trim() || matchedEmp.cpfCnpj,
          telefone: clean.telefone?.trim() || matchedEmp.telefone,
          logradouro: clean.logradouro?.trim() || matchedEmp.logradouro,
          numero: clean.numero?.trim() || matchedEmp.numero,
          complemento: clean.complemento?.trim() || matchedEmp.complemento,
          bairro: clean.bairro?.trim() || matchedEmp.bairro,
          municipio: clean.municipio?.trim() || matchedEmp.municipio,
          uf: clean.uf?.trim() || matchedEmp.uf || 'MT',
          cep: clean.cep?.trim() || matchedEmp.cep,
          carMt: clean.carMt?.trim() || matchedEmp.carMt,
          sourceSystem: matchedEmp.sourceSystem || CURRENT_SYSTEM_ID,
          createdByAnalyst: matchedEmp.createdByAnalyst || clean.analista,
        },
        { allowEditFromForm: true }
      );
    } else if (clean.empreendedorNome && clean.empreendedorNome.trim().length > 1) {
      const created = await this.saveEmpreendedor(
        {
          nome: clean.empreendedorNome.trim(),
          tipoPessoa: clean.tipoPessoa || (cpfCnpjNorm.length === 14 ? 'CNPJ' : 'CPF'),
          cpfCnpj: clean.cpfCnpj || '',
          telefone: clean.telefone,
          logradouro: clean.logradouro,
          numero: clean.numero,
          complemento: clean.complemento,
          bairro: clean.bairro,
          municipio: clean.municipio,
          uf: clean.uf || 'MT',
          cep: clean.cep,
          carMt: clean.carMt,
          sourceSystem: CURRENT_SYSTEM_ID,
          createdByAnalyst: clean.analista,
        },
        { allowEditFromForm: true }
      );
      empreendedorId = created.id;
      matchedEmp = created;
      createdEmpreendedor = true;
    }

    // 2. Barragem(ns) — supports single barragem OR multiple barragens (Notificação)
    const barragensQueue =
      Array.isArray(clean.barragens) && clean.barragens.length > 0
        ? clean.barragens
        : [
            {
              existingBarragemId: clean.existingBarragemId,
              nomeBarragem: clean.nomeBarragem || '',
              codigoSnisb: clean.codigoSnisb,
              municipio: clean.municipio,
              usoPreponderante: clean.usoPreponderante,
              tipoBarragem: clean.tipoBarragem,
              coordenadasGMS: clean.coordenadasGMS,
              altura: clean.altura,
              volume: clean.volume,
            },
          ];

    const workingBarragens = [...barragens];

    for (let idx = 0; idx < barragensQueue.length; idx++) {
      const barInput = barragensQueue[idx];
      const snisbNorm = normalizeSearchText(barInput.codigoSnisb);
      const barNomeTrim = (barInput.nomeBarragem || '').trim();
      const barNomeNorm = normalizeSearchText(barNomeTrim);
      const hasCoords = Boolean(
        barInput.coordenadasGMS?.lat?.g ||
          barInput.coordenadasGMS?.long?.g ||
          barInput.coordenadasGMS?.lat?.m ||
          barInput.coordenadasGMS?.long?.m
      );

      if (!barNomeTrim && !snisbNorm && !hasCoords && !barInput.existingBarragemId) {
        continue;
      }

      let matchedBar = barInput.existingBarragemId
        ? workingBarragens.find((b) => b.id === barInput.existingBarragemId)
        : undefined;

      if (!matchedBar && snisbNorm) {
        matchedBar = workingBarragens.find((b) => normalizeSearchText(b.codigoSnisb) === snisbNorm);
      }

      if (!matchedBar && barNomeNorm) {
        matchedBar = workingBarragens.find(
          (b) =>
            normalizeSearchText(b.nomeBarragem) === barNomeNorm &&
            (!empreendedorId || !b.empreendedorId || b.empreendedorId === empreendedorId)
        );
      }

      if (!matchedBar && hasCoords && empreendedorId) {
        matchedBar = workingBarragens.find(
          (b) =>
            b.empreendedorId === empreendedorId &&
            b.coordenadasGMS?.lat?.g === barInput.coordenadasGMS?.lat?.g &&
            b.coordenadasGMS?.lat?.m === barInput.coordenadasGMS?.lat?.m &&
            b.coordenadasGMS?.long?.g === barInput.coordenadasGMS?.long?.g &&
            b.coordenadasGMS?.long?.m === barInput.coordenadasGMS?.long?.m
        );
      }

      const resolvedName =
        barNomeTrim ||
        (clean.nomeBarragem && barragensQueue.length === 1 ? clean.nomeBarragem.trim() : '') ||
        (clean.nomeBarragem ? `${clean.nomeBarragem.trim()} - Barragem ${idx + 1}` : '') ||
        (barInput.codigoSnisb ? `Barragem (${barInput.codigoSnisb})` : '') ||
        `Barragem ${idx + 1}${matchedEmp?.nome ? ` - ${matchedEmp.nome}` : ''}`;

      if (matchedBar) {
        const savedBar = await this.saveBarragem(
          {
            ...matchedBar,
            id: matchedBar.id,
            empreendedorId: empreendedorId || matchedBar.empreendedorId || '',
            empreendedorNome: matchedEmp?.nome || clean.empreendedorNome || matchedBar.empreendedorNome,
            empreendedorCpfCnpj:
              matchedEmp?.cpfCnpj || clean.cpfCnpj || matchedBar.empreendedorCpfCnpj,
            nomeBarragem: barNomeTrim || matchedBar.nomeBarragem,
            codigoSnisb: barInput.codigoSnisb?.trim() || matchedBar.codigoSnisb,
            processoReferencia: clean.processo?.trim() || matchedBar.processoReferencia,
            municipio: barInput.municipio?.trim() || clean.municipio?.trim() || matchedBar.municipio || '',
            uf: clean.uf?.trim() || matchedBar.uf || 'MT',
            cursoAguaBarrado: clean.cursoAguaBarrado?.trim() || matchedBar.cursoAguaBarrado,
            usoPreponderante:
              barInput.usoPreponderante?.trim() ||
              clean.usoPreponderante?.trim() ||
              matchedBar.usoPreponderante,
            situacaoEmpreendimento:
              clean.situacaoEmpreendimento?.trim() || matchedBar.situacaoEmpreendimento,
            tipoBarragem:
              barInput.tipoBarragem?.trim() || clean.tipoBarragem?.trim() || matchedBar.tipoBarragem,
            coordenadasGMS:
              (hasCoords ? barInput.coordenadasGMS : undefined) ||
              clean.coordenadasGMS ||
              matchedBar.coordenadasGMS,
            altura: barInput.altura?.trim() || clean.altura?.trim() || matchedBar.altura,
            volume: barInput.volume?.trim() || clean.volume?.trim() || matchedBar.volume,
            larguraCoroamento: clean.larguraCoroamento?.trim() || matchedBar.larguraCoroamento,
            comprimentoCoroamento:
              clean.comprimentoCoroamento?.trim() || matchedBar.comprimentoCoroamento,
            classificacaoBarragem:
              clean.classificacaoBarragem?.trim() || matchedBar.classificacaoBarragem,
            classificacaoDPA: clean.classificacaoDPA?.trim() || matchedBar.classificacaoDPA,
            classificacaoCRI: clean.classificacaoCRI?.trim() || matchedBar.classificacaoCRI,
            portariaClassificacao:
              clean.portariaClassificacao?.trim() || matchedBar.portariaClassificacao,
            parecerClassificacao:
              clean.parecerClassificacao?.trim() || matchedBar.parecerClassificacao,
            sourceSystem: matchedBar.sourceSystem || CURRENT_SYSTEM_ID,
          },
          { allowEditFromForm: true }
        );
        if (!barragemIds.includes(savedBar.id)) barragemIds.push(savedBar.id);
      } else {
        const createdBar = await this.saveBarragem(
          {
            empreendedorId: empreendedorId || '',
            empreendedorNome: matchedEmp?.nome || clean.empreendedorNome,
            empreendedorCpfCnpj: matchedEmp?.cpfCnpj || clean.cpfCnpj,
            nomeBarragem: resolvedName,
            codigoSnisb: barInput.codigoSnisb,
            processoReferencia: clean.processo,
            municipio: barInput.municipio || clean.municipio || '',
            uf: clean.uf || 'MT',
            cursoAguaBarrado: clean.cursoAguaBarrado,
            usoPreponderante: barInput.usoPreponderante || clean.usoPreponderante,
            situacaoEmpreendimento: clean.situacaoEmpreendimento,
            tipoBarragem: barInput.tipoBarragem || clean.tipoBarragem,
            coordenadasGMS: hasCoords ? barInput.coordenadasGMS : clean.coordenadasGMS,
            altura: barInput.altura || clean.altura,
            volume: barInput.volume || clean.volume,
            larguraCoroamento: clean.larguraCoroamento,
            comprimentoCoroamento: clean.comprimentoCoroamento,
            classificacaoBarragem: clean.classificacaoBarragem,
            classificacaoDPA: clean.classificacaoDPA,
            classificacaoCRI: clean.classificacaoCRI,
            portariaClassificacao: clean.portariaClassificacao,
            parecerClassificacao: clean.parecerClassificacao,
            sourceSystem: CURRENT_SYSTEM_ID,
            createdByAnalyst: clean.analista,
          },
          { allowEditFromForm: true }
        );
        workingBarragens.unshift(createdBar);
        if (!barragemIds.includes(createdBar.id)) barragemIds.push(createdBar.id);
        createdBarragemCount += 1;
      }
    }

    // 3. Responsáveis Técnicos (create or update)
    if (Array.isArray(clean.responsaveisTecnicos) && clean.responsaveisTecnicos.length > 0) {
      let existingRTs = [...rtsList];
      for (const rtInput of clean.responsaveisTecnicos) {
        const rtName = (rtInput.nome || '').trim();
        if (!rtName) continue;
        const rtArt = (rtInput.art || clean.art || '').trim() || undefined;
        const matchedRT = existingRTs.find(
          (r) => normalizeSearchText(r.nome) === normalizeSearchText(rtName)
        );
        if (matchedRT) {
          const updatedRT = await this.saveResponsavelTecnico(
            {
              ...matchedRT,
              id: matchedRT.id,
              nome: rtName,
              registroProfissional:
                rtInput.registroProfissional?.trim() || matchedRT.registroProfissional,
              formacaoProfissional:
                rtInput.formacaoProfissional?.trim() || matchedRT.formacaoProfissional,
              cpf: rtInput.cpf?.trim() || matchedRT.cpf,
              art: rtArt || matchedRT.art,
              sourceSystem: matchedRT.sourceSystem || CURRENT_SYSTEM_ID,
            },
            { allowEditFromForm: true }
          );
          if (!responsavelTecnicoIds.includes(updatedRT.id)) {
            responsavelTecnicoIds.push(updatedRT.id);
          }
        } else {
          const createdRT = await this.saveResponsavelTecnico(
            {
              nome: rtName,
              registroProfissional: rtInput.registroProfissional,
              formacaoProfissional: rtInput.formacaoProfissional,
              cpf: rtInput.cpf,
              art: rtArt,
              sourceSystem: CURRENT_SYSTEM_ID,
              createdByAnalyst: clean.analista,
            },
            { allowEditFromForm: true }
          );
          existingRTs = [createdRT, ...existingRTs];
          responsavelTecnicoIds.push(createdRT.id);
          createdRTCount += 1;
        }
      }
    }

    return {
      empreendedorId,
      barragemId: barragemIds[0] || clean.existingBarragemId,
      barragemIds,
      responsavelTecnicoIds,
      createdEmpreendedor,
      createdBarragem: createdBarragemCount > 0,
      createdBarragemCount,
      createdRTCount,
    };
  }
}
