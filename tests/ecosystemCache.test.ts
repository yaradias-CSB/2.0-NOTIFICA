import test from "node:test";
import assert from "node:assert/strict";
import { LocalAdministraRepository } from "../src/data/localAdministraRepository.ts";
import { LocalEcosystemRepository, createEmptyDiagnostics } from "../src/data/localEcosystemRepository.ts";
import type { BarragemCanonica, EmpreendedorCanonico, ResponsavelTecnicoCanonico } from "../src/types/ecosystem.ts";

function createMockStorage(initial: Record<string, unknown> = {}) {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(initial)) {
    map.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  return {
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, String(value));
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
      clear: () => {
        map.clear();
      },
    },
  };
}

async function withMockBrowserEnv<T>(
  options: {
    initialStorage?: Record<string, unknown>;
    onLine?: boolean;
  },
  run: (ctx: { storageMap: Map<string, string> }) => Promise<T>
): Promise<T> {
  const { map, storage } = createMockStorage(options.initialStorage);
  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  Object.defineProperty(globalThis, "window", {
    value: {},
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: options.onLine ?? true },
    configurable: true,
    writable: true,
  });

  try {
    return await run({ storageMap: map });
  } finally {
    if (prevWindowDesc) Object.defineProperty(globalThis, "window", prevWindowDesc);
    else delete (globalThis as Record<string, unknown>).window;

    if (prevStorageDesc) Object.defineProperty(globalThis, "localStorage", prevStorageDesc);
    else delete (globalThis as Record<string, unknown>).localStorage;

    if (prevNavigatorDesc) Object.defineProperty(globalThis, "navigator", prevNavigatorDesc);
    else delete (globalThis as Record<string, unknown>).navigator;
  }
}

test("LocalAdministraRepository invalida cache legado obsoleto sem apagar dados não relacionados e sem reexibir excluídos", async () => {
  const deletedEmp: EmpreendedorCanonico = {
    id: "emp-deleted-1",
    nome: "EMPREENDEDOR EXCLUÍDO NO ADMINISTRA",
    cpfCnpj: "11.111.111/0001-11",
    cpfCnpjNormalizado: "11111111000111",
    tipoPessoa: "CNPJ",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const legacyClassificaEmp: EmpreendedorCanonico = {
    id: "emp-legacy-classifica-1",
    nome: "EMPREENDEDOR CACHE CLASSIFICA",
    cpfCnpj: "22.222.222/0001-22",
    cpfCnpjNormalizado: "22222222000122",
    tipoPessoa: "CNPJ",
    sourceSystem: "CLASSIFICA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const deletedBar: BarragemCanonica = {
    id: "bar-deleted-1",
    empreendedorId: "emp-deleted-1",
    nomeBarragem: "Barragem Excluída",
    municipio: "Cuiabá",
    uf: "MT",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
  };
  const officialBar: BarragemCanonica = {
    id: "bar-oficial-1",
    empreendedorId: "emp-oficial-1",
    nomeBarragem: "Barragem Oficial Ativa",
    municipio: "Sinop",
    uf: "MT",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
  };
  const staleRt: ResponsavelTecnicoCanonico = {
    id: "rt-stale-1",
    nome: "RT Cache Obsoleto",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  await withMockBrowserEnv(
    {
      initialStorage: {
        administra_barragens_empreendedores: [deletedEmp, legacyClassificaEmp],
        administra_barragens_barragens: [deletedBar],
        administra_barragens_rts: [staleRt],
        notifica_csb_pareceres: [{ id: "parecer-intacto-1", processo: "100/2026" }],
      },
    },
    async ({ storageMap }) => {
      const fetchMock = (async () =>
        new Response(
          JSON.stringify({
            remoteEnabled: true,
            empreendedores: [],
            barragens: [officialBar],
            responsaveisTecnicos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as typeof fetch;

      const repo = new LocalAdministraRepository(fetchMock);
      repo.invalidateCache();

      const snapshot = await repo.getRegistrySnapshot();
      assert.equal(snapshot.bootstrapStatus, "ok");
      assert.deepEqual(snapshot.isOfficialSource, {
        empreendedores: false,
        barragens: true,
        responsaveisTecnicos: false,
      });
      assert.equal(snapshot.officialEmpreendedores.length, 0);
      assert.equal(snapshot.localEmpreendedores.length, 0);
      assert.equal(snapshot.officialBarragens.length, 1);
      assert.equal(snapshot.officialBarragens[0]?.id, "bar-oficial-1");
      assert.equal(snapshot.localBarragens.length, 0);
      assert.equal(snapshot.officialResponsaveisTecnicos.length, 0);
      assert.equal(snapshot.localResponsaveisTecnicos.length, 0);
      assert.deepEqual(snapshot.invalidatedLegacyCounts, {
        empreendedores: 2,
        barragens: 1,
        responsaveisTecnicos: 1,
      });

      // Cache legado foi limpo das chaves do navegador e não reaparece nas consultas
      assert.deepEqual(JSON.parse(storageMap.get("administra_barragens_empreendedores") || "[]"), []);
      assert.deepEqual(
        JSON.parse(storageMap.get("administra_barragens_barragens") || "[]").map((b: BarragemCanonica) => b.id),
        ["bar-oficial-1"]
      );
      assert.deepEqual(JSON.parse(storageMap.get("administra_barragens_rts") || "[]"), []);

      const empsAfter = await repo.getEmpreendedores();
      const barsAfter = await repo.getBarragens();
      const rtsAfter = await repo.getResponsaveisTecnicos();
      assert.equal(empsAfter.length, 0);
      assert.deepEqual(
        barsAfter.map((b) => b.id),
        ["bar-oficial-1"]
      );
      assert.equal(rtsAfter.length, 0);

      // Demais chaves do Notifica permanecem intactas
      const pareceres = JSON.parse(storageMap.get("notifica_csb_pareceres") || "[]");
      assert.equal(pareceres.length, 1);
      assert.equal(pareceres[0]?.id, "parecer-intacto-1");
    }
  );
});

test("LocalAdministraRepository preserva registros locais legítimos/pendentes separados dos oficiais e permite remoção individual", async () => {
  const staleRemoteEmp: EmpreendedorCanonico = {
    id: "emp-stale-remote",
    nome: "Empreendedor Cache Antigo",
    cpfCnpj: "11.111.111/0001-11",
    cpfCnpjNormalizado: "11111111000111",
    tipoPessoa: "CNPJ",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const localNotificaEmp: EmpreendedorCanonico = {
    id: "emp_1700000000_abc12",
    nome: "Empreendedor Criado Localmente",
    cpfCnpj: "33.333.333/0001-33",
    cpfCnpjNormalizado: "33333333000133",
    tipoPessoa: "CNPJ",
    sourceSystem: "NOTIFICA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const pendingChangeEmp: EmpreendedorCanonico = {
    id: "emp-with-pending-cr",
    nome: "Empreendedor Com Pendência",
    cpfCnpj: "44.444.444/0001-44",
    cpfCnpjNormalizado: "44444444000144",
    tipoPessoa: "CNPJ",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const localBar: BarragemCanonica = {
    id: "bar_1700000000_xyz99",
    empreendedorId: localNotificaEmp.id,
    nomeBarragem: "Barragem Rascunho Local",
    municipio: "Sorriso",
    uf: "MT",
    sourceSystem: "NOTIFICA",
    registryOwnerSystem: "ADMINISTRA",
  };
  const localRt: ResponsavelTecnicoCanonico = {
    id: "rt_1700000000_rt01",
    nome: "Eng. Local Pendente",
    sourceSystem: "NOTIFICA",
    registryOwnerSystem: "ADMINISTRA",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  await withMockBrowserEnv(
    {
      initialStorage: {
        administra_barragens_empreendedores: [staleRemoteEmp, localNotificaEmp, pendingChangeEmp],
        administra_barragens_barragens: [localBar],
        administra_barragens_rts: [localRt],
        notifica_csb_change_requests: [
          {
            id: "cr-1",
            targetId: pendingChangeEmp.id,
            status: "PENDENTE",
          },
        ],
      },
    },
    async ({ storageMap }) => {
      const fetchMock = (async () =>
        new Response(
          JSON.stringify({
            remoteEnabled: true,
            empreendedores: [],
            barragens: [],
            responsaveisTecnicos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as typeof fetch;

      const repo = new LocalAdministraRepository(fetchMock);
      repo.invalidateCache();

      const snapshot = await repo.getRegistrySnapshot();
      assert.equal(snapshot.bootstrapStatus, "ok");
      assert.equal(snapshot.officialEmpreendedores.length, 0);
      assert.equal(snapshot.officialBarragens.length, 0);
      assert.equal(snapshot.officialResponsaveisTecnicos.length, 0);
      assert.deepEqual(
        snapshot.localEmpreendedores.map((e) => e.id).sort(),
        [localNotificaEmp.id, pendingChangeEmp.id].sort()
      );
      assert.deepEqual(
        snapshot.localBarragens.map((b) => b.id),
        [localBar.id]
      );
      assert.deepEqual(
        snapshot.localResponsaveisTecnicos.map((r) => r.id),
        [localRt.id]
      );
      assert.equal(snapshot.invalidatedLegacyCounts.empreendedores, 1);

      // Remoção individual de registro local não apaga outros registros pendentes
      await repo.removeLocalEntry("empreendedores", localNotificaEmp.id);
      const storedEmps = JSON.parse(storageMap.get("administra_barragens_empreendedores") || "[]");
      assert.deepEqual(
        storedEmps.map((e: EmpreendedorCanonico) => e.id),
        [pendingChangeEmp.id]
      );
      assert.equal(JSON.parse(storageMap.get("administra_barragens_barragens") || "[]").length, 1);
      assert.equal(JSON.parse(storageMap.get("administra_barragens_rts") || "[]").length, 1);
    }
  );
});

test("LocalAdministraRepository diferencia resposta vazia válida, não configurada, erro de autenticação, erro de servidor, rede e offline", async () => {
  const staleAdministraBar: BarragemCanonica = {
    id: "bar-cache-antigo",
    empreendedorId: "emp-1",
    nomeBarragem: "Barragem Cacheada Antiga",
    municipio: "Cuiabá",
    uf: "MT",
    sourceSystem: "ADMINISTRA",
    registryOwnerSystem: "ADMINISTRA",
  };

  // 1. Não configurada
  await withMockBrowserEnv(
    { initialStorage: { administra_barragens_barragens: [staleAdministraBar] } },
    async () => {
      const repo = new LocalAdministraRepository(
        (async () =>
          new Response(
            JSON.stringify({ remoteEnabled: false, empreendedores: [], barragens: [], responsaveisTecnicos: [] }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as typeof fetch
      );
      repo.invalidateCache();
      const snap = await repo.getRegistrySnapshot();
      assert.equal(snap.bootstrapStatus, "unconfigured");
      assert.equal(snap.isOfficialSource.barragens, false);
      assert.equal(snap.officialBarragens.length, 0);
      assert.equal(snap.localBarragens.length, 0);
    }
  );

  // 2. Erro de autenticação (401/403)
  await withMockBrowserEnv(
    { initialStorage: { administra_barragens_barragens: [staleAdministraBar] } },
    async () => {
      const repo = new LocalAdministraRepository(
        (async () =>
          new Response(
            JSON.stringify({ error: "Sessão inválida" }),
            { status: 401, headers: { "Content-Type": "application/json" } }
          )) as typeof fetch
      );
      repo.invalidateCache();
      const snap = await repo.getRegistrySnapshot();
      assert.equal(snap.bootstrapStatus, "auth_error");
      assert.equal(snap.errorCode, "HTTP_401");
      assert.equal(snap.officialBarragens.length, 0);
      assert.equal(snap.localBarragens.length, 0);
    }
  );

  // 3. Falha upstream (502): não promove cache antigo e preserva chave local sem sobrescrever
  await withMockBrowserEnv(
    { initialStorage: { administra_barragens_barragens: [staleAdministraBar] } },
    async ({ storageMap }) => {
      const repo = new LocalAdministraRepository(
        (async () =>
          new Response(
            JSON.stringify({ error: "Administra indisponível", errorCode: "ADMINISTRA_HTTP_ERROR" }),
            { status: 502, headers: { "Content-Type": "application/json" } }
          )) as typeof fetch
      );
      repo.invalidateCache();
      const snap = await repo.getRegistrySnapshot();
      assert.equal(snap.bootstrapStatus, "upstream_error");
      assert.equal(snap.errorCode, "ADMINISTRA_HTTP_ERROR");
      assert.equal(snap.officialBarragens.length, 0);
      assert.equal(snap.localBarragens.length, 0);
      assert.equal(JSON.parse(storageMap.get("administra_barragens_barragens") || "[]").length, 1);
    }
  );

  // 4. Falha de rede e Offline
  await withMockBrowserEnv({}, async () => {
    const netRepo = new LocalAdministraRepository(
      (async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch
    );
    netRepo.invalidateCache();
    const netSnap = await netRepo.getRegistrySnapshot();
    assert.equal(netSnap.bootstrapStatus, "network_error");
  });

  await withMockBrowserEnv({ onLine: false }, async () => {
    const offlineRepo = new LocalAdministraRepository(
      (async () => {
        throw new Error("should not call fetch while offline");
      }) as typeof fetch
    );
    offlineRepo.invalidateCache();
    const offSnap = await offlineRepo.getRegistrySnapshot();
    assert.equal(offSnap.bootstrapStatus, "offline");
  });
});

test("LocalEcosystemRepository.getIntegratedSystemsData diferencia resposta vazia válida, não configurada, auth_error e falhas sem disfarçar cache antigo", async () => {
  const cachedPayload = {
    empreendedores: [
      {
        id: "emp-cached-old",
        nome: "Empreendedor Cacheado Antigo",
        cpfCnpj: "55.555.555/0001-55",
        cpfCnpjNormalizado: "55555555000155",
        tipoPessoa: "CNPJ",
        sourceSystem: "ADMINISTRA",
        registryOwnerSystem: "ADMINISTRA",
      },
    ],
    barragens: [],
    responsaveisTecnicos: [],
    products: [],
    diagnostics: createEmptyDiagnostics(),
    fetchedAt: "2026-01-01T00:00:00.000Z",
  };

  // 1. Resposta vazia válida limpa cache integrado antigo
  await withMockBrowserEnv(
    { initialStorage: { notifica_csb_integrated_systems_cache: cachedPayload } },
    async ({ storageMap }) => {
      const diagnostics = createEmptyDiagnostics();
      diagnostics.ADMINISTRA.remoteConfigured = true;
      diagnostics.ADMINISTRA.reachable = true;

      const repo = new LocalEcosystemRepository(
        {} as any,
        (async () =>
          new Response(
            JSON.stringify({
              empreendedores: [],
              barragens: [],
              responsaveisTecnicos: [],
              products: [],
              diagnostics,
              fetchedAt: "2026-03-01T00:00:00.000Z",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )) as typeof fetch
      );

      const res = await repo.getIntegratedSystemsData();
      assert.equal(res.fetchStatus, "ok");
      assert.equal(res.usingCachedFallback, false);
      assert.equal(res.empreendedores.length, 0);
      const updatedCache = JSON.parse(storageMap.get("notifica_csb_integrated_systems_cache") || "{}");
      assert.equal(updatedCache.empreendedores.length, 0);
    }
  );

  // 2. Erro de autenticação (401/403) NÃO serve cache antigo
  await withMockBrowserEnv(
    { initialStorage: { notifica_csb_integrated_systems_cache: cachedPayload } },
    async () => {
      const repo = new LocalEcosystemRepository(
        {} as any,
        (async () =>
          new Response(JSON.stringify({ error: "Não autorizado" }), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          })) as typeof fetch
      );
      const res = await repo.getIntegratedSystemsData();
      assert.equal(res.fetchStatus, "auth_error");
      assert.equal(res.usingCachedFallback, false);
      assert.equal(res.empreendedores.length, 0);
    }
  );

  // 3. Fonte não configurada
  await withMockBrowserEnv({}, async () => {
    const diagnostics = createEmptyDiagnostics();
    const repo = new LocalEcosystemRepository(
      {} as any,
      (async () =>
        new Response(
          JSON.stringify({
            empreendedores: [],
            barragens: [],
            responsaveisTecnicos: [],
            products: [],
            diagnostics,
            fetchedAt: "2026-03-01T00:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as typeof fetch
    );
    const res = await repo.getIntegratedSystemsData();
    assert.equal(res.fetchStatus, "unconfigured");
    assert.equal(res.usingCachedFallback, false);
  });

  // 4. Falha de rede e Offline sinalizam usingCachedFallback e fetchStatus explícito
  await withMockBrowserEnv(
    { initialStorage: { notifica_csb_integrated_systems_cache: cachedPayload } },
    async () => {
      const repo = new LocalEcosystemRepository(
        {} as any,
        (async () => {
          throw new Error("Network timeout");
        }) as typeof fetch
      );
      const res = await repo.getIntegratedSystemsData();
      assert.equal(res.fetchStatus, "network_error");
      assert.equal(res.usingCachedFallback, true);
    }
  );

  await withMockBrowserEnv(
    { initialStorage: { notifica_csb_integrated_systems_cache: cachedPayload }, onLine: false },
    async () => {
      const repo = new LocalEcosystemRepository(
        {} as any,
        (async () => {
          throw new Error("should not call fetch");
        }) as typeof fetch
      );
      const res = await repo.getIntegratedSystemsData();
      assert.equal(res.fetchStatus, "offline");
      assert.equal(res.usingCachedFallback, true);
    }
  );
});
