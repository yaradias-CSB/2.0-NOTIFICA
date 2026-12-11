import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { LocalAdministraRepository } from "../src/data/localAdministraRepository.ts";

const { publicKey: TEST_PUBLIC_KEY, privateKey: TEST_PRIVATE_KEY } = crypto.generateKeyPairSync("ed25519");
const { publicKey: TEST_WRITE_PUBLIC_KEY, privateKey: TEST_WRITE_PRIVATE_KEY } =
  crypto.generateKeyPairSync("ed25519");
const TEST_KEY_ID = "registry-test-s2s-key";
const TEST_WRITE_KEY_ID = "notifica-ed25519-2026-write-01";
const EXPECTED_EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function createMockServiceRoleJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ role: "service_role", iss: "supabase" })).toString("base64url");
  return `${header}.${payload}.test-signature`;
}

process.env.NODE_ENV = "test";
process.env.NOTIFICA_SUPABASE_URL = "https://notifica-test.supabase.co";
process.env.NOTIFICA_SUPABASE_ANON_KEY = "test-anon-key-notifica-123456";
process.env.NOTIFICA_SUPABASE_SERVICE_ROLE_KEY = createMockServiceRoleJwt();
process.env.ADMINISTRA_API_URL = "https://administra-api.internal.test";
process.env.ADMINISTRA_S2S_KEY_ID = TEST_KEY_ID;
process.env.ADMINISTRA_S2S_PRIVATE_KEY_PEM = TEST_PRIVATE_KEY.export({
  type: "pkcs8",
  format: "pem",
}).toString();
process.env.NOTIFICA_S2S_KID = TEST_WRITE_KEY_ID;
process.env.NOTIFICA_S2S_PRIVATE_KEY = TEST_WRITE_PRIVATE_KEY.export({
  type: "pkcs8",
  format: "pem",
}).toString();

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const ANALYST_ID = "22222222-2222-4222-8222-222222222222";
const VIEWER_ID = "33333333-3333-4333-8333-333333333333";

const PERFIS: Array<{
  id: string;
  email: string;
  nome: string;
  perfil: string;
  status: string;
  matricula?: string | null;
}> = [
  { id: ADMIN_ID, email: "admin@sema.mt.gov.br", nome: "Admin Principal", perfil: "Administrador", status: "ativo", matricula: null },
  { id: ANALYST_ID, email: "analista@sema.mt.gov.br", nome: "Analista Silva", perfil: "Analista", status: "ativo", matricula: null },
  { id: VIEWER_ID, email: "visualizador@sema.mt.gov.br", nome: "Visualizador Costa", perfil: "Visualizador", status: "ativo", matricula: null },
];

const originalFetch = globalThis.fetch;
let registraWriteExternalCalls = 0;
let registraReadExternalCalls = 0;
let notificaDocWriteCalls = 0;
let administraOperacoesCalls: Array<{
  bodyText: string;
  body: Record<string, any>;
  consumerUserId: string;
  keyId: string;
  hasScope: boolean;
  hasAuth: boolean;
  hasConsumerRole: boolean;
}> = [];
let outboxRows = new Map<string, Record<string, any>>();
let mockAdministraOperacoesMode: "201" | "403_policy" = "201";

function resetCounters() {
  registraWriteExternalCalls = 0;
  registraReadExternalCalls = 0;
  notificaDocWriteCalls = 0;
  administraOperacoesCalls = [];
  outboxRows = new Map();
  mockAdministraOperacoesMode = "201";
  for (const perfil of PERFIS) {
    perfil.matricula = null;
  }
}

function installMockFetch(baseServerUrl: string) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (rawUrl.startsWith(baseServerUrl)) {
      return originalFetch(input, init);
    }

    const url = new URL(rawUrl);
    const method = String(init?.method || "GET").toUpperCase();
    const headers = new Headers(init?.headers);

    if (url.origin === "https://notifica-test.supabase.co") {
      if (url.pathname === "/auth/v1/user") {
        const token = (headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        const tokenMap: Record<string, { id: string; email: string }> = {
          "token-admin": { id: ADMIN_ID, email: "admin@sema.mt.gov.br" },
          "token-analyst": { id: ANALYST_ID, email: "analista@sema.mt.gov.br" },
          "token-viewer": { id: VIEWER_ID, email: "visualizador@sema.mt.gov.br" },
        };
        const user = tokenMap[token];
        if (!user) {
          return new Response(JSON.stringify({ error: "Invalid token" }), { status: 401 });
        }
        return new Response(
          JSON.stringify({ id: user.id, email: user.email, app_metadata: {}, user_metadata: {} }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.pathname === "/rest/v1/perfis_usuarios" && method === "GET") {
        const idFilter = url.searchParams.get("id");
        if (idFilter?.startsWith("eq.")) {
          const targetId = idFilter.slice(3);
          return new Response(JSON.stringify(PERFIS.filter((p) => p.id === targetId)), { status: 200 });
        }
        return new Response(JSON.stringify(PERFIS), { status: 200 });
      }

      if (url.pathname === "/rest/v1/pareceres" && method === "POST") {
        notificaDocWriteCalls += 1;
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        return new Response(JSON.stringify([{ id: body.id || "parecer-1", ...body }]), { status: 201 });
      }

      if (url.pathname === "/rest/v1/administra_operacoes_outbox") {
        if (method === "GET") {
          const keyFilter = url.searchParams.get("idempotency_key");
          const idFilter = url.searchParams.get("id");
          let found: Record<string, any> | null = null;
          if (keyFilter?.startsWith("eq.")) {
            const targetKey = keyFilter.slice(3);
            for (const row of outboxRows.values()) {
              if (row.idempotency_key === targetKey) {
                found = row;
                break;
              }
            }
          } else if (idFilter?.startsWith("eq.")) {
            found = outboxRows.get(idFilter.slice(3)) ?? null;
          }
          const accept = headers.get("Accept") || "";
          if (accept.includes("application/vnd.pgrst.object+json")) {
            return new Response(JSON.stringify(found), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response(JSON.stringify(found ? [found] : []), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        if (method === "POST") {
          const raw = typeof init?.body === "string" ? JSON.parse(init.body) : {};
          const nowIso = new Date().toISOString();
          const row = {
            ...raw,
            id: raw.id || crypto.randomUUID(),
            created_at: nowIso,
            updated_at: nowIso,
          };
          outboxRows.set(row.id, row);
          const accept = headers.get("Accept") || "";
          return new Response(
            JSON.stringify(accept.includes("application/vnd.pgrst.object+json") ? row : [row]),
            { status: 201, headers: { "Content-Type": "application/json" } }
          );
        }

        if (method === "PATCH") {
          const idFilter = url.searchParams.get("id");
          const targetId = idFilter?.startsWith("eq.") ? idFilter.slice(3) : "";
          const current = outboxRows.get(targetId);
          if (!current) {
            return new Response(JSON.stringify([]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          const expectedEstado = url.searchParams.get("estado");
          if (expectedEstado?.startsWith("eq.") && current.estado !== expectedEstado.slice(3)) {
            return new Response(JSON.stringify([]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          const patch = typeof init?.body === "string" ? JSON.parse(init.body) : {};
          const updated = { ...current, ...patch, updated_at: new Date().toISOString() };
          outboxRows.set(targetId, updated);
          const accept = headers.get("Accept") || "";
          return new Response(
            JSON.stringify(accept.includes("application/vnd.pgrst.object+json") ? updated : [updated]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
    }

    if (url.hostname.includes("supabase.co") && url.origin !== "https://notifica-test.supabase.co") {
      registraReadExternalCalls += 1;
      return new Response(JSON.stringify({ error: "Legacy Supabase must never be called" }), { status: 500 });
    }

    if (url.origin === "https://administra-api.internal.test") {
      if (method === "POST" && url.pathname === "/api/v2/operacoes") {
        const bodyText = typeof init?.body === "string" ? init.body : "";
        const bodySha = crypto.createHash("sha256").update(bodyText, "utf8").digest("hex");
        const contentTypeNormalized = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const keyId = headers.get("x-s2s-key-id") || "";
        const timestamp = headers.get("x-s2s-timestamp") || "";
        const jti = headers.get("x-s2s-jti") || "";
        const consumerUserId = headers.get("x-consumer-user-id") || "";
        const sig = headers.get("x-s2s-signature") || "";

        const canonicalMsg =
          `S2S-V2\n` +
          `POST\n` +
          `/api/v2/operacoes\n` +
          `\n` +
          `${contentTypeNormalized}\n` +
          `${bodySha}\n` +
          `${TEST_WRITE_KEY_ID}\n` +
          `${timestamp}\n` +
          `${jti}\n` +
          `${consumerUserId}|`;

        const verified =
          !headers.has("Authorization") &&
          !headers.has("x-consumer-role") &&
          !headers.has("x-s2s-scope") &&
          keyId === TEST_WRITE_KEY_ID &&
          (headers.get("x-s2s-body-sha256") || "") === bodySha &&
          Boolean(consumerUserId) &&
          Boolean(sig) &&
          crypto.verify(
            null,
            Buffer.from(canonicalMsg, "utf8"),
            TEST_WRITE_PUBLIC_KEY,
            Buffer.from(sig, "base64url")
          );

        if (!verified) {
          return new Response(JSON.stringify({ ok: false, code: "INVALID_SIGNATURE" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        const parsedBody = JSON.parse(bodyText) as Record<string, any>;
        administraOperacoesCalls.push({
          bodyText,
          body: parsedBody,
          consumerUserId,
          keyId,
          hasScope: headers.has("x-s2s-scope"),
          hasAuth: headers.has("Authorization"),
          hasConsumerRole: headers.has("x-consumer-role"),
        });

        if (mockAdministraOperacoesMode === "403_policy") {
          return new Response(
            JSON.stringify({
              ok: false,
              code: "POLICY_NOT_FOUND",
              message: "Política S2S de escrita não encontrada.",
            }),
            { status: 403, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(
          JSON.stringify({
            ok: true,
            codigo: "EMPREENDEDOR_CRIADO",
            entidade_id: "emp-adm-created-1",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }

      if (method !== "GET") {
        registraWriteExternalCalls += 1;
        return new Response(JSON.stringify({ error: "External write should not be called" }), { status: 500 });
      }

      if (headers.has("Authorization") || headers.has("apikey")) {
        return new Response(JSON.stringify({ error: "Authorization Bearer not accepted" }), { status: 401 });
      }

      const expectedCanonicalQuery =
        url.pathname === "/api/v2/barragens" ? "limit=500" : "";
      const contentTypeNormalized = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      const keyId = headers.get("x-s2s-key-id") || "";
      const timestamp = headers.get("x-s2s-timestamp") || "";
      const jti = headers.get("x-s2s-jti") || "";
      const canonicalMsg =
        `S2S-V2\n` +
        `${method}\n` +
        `${url.pathname}\n` +
        `${expectedCanonicalQuery}\n` +
        `${contentTypeNormalized}\n` +
        `${EXPECTED_EMPTY_BODY_SHA256}\n` +
        `${TEST_KEY_ID}\n` +
        `${timestamp}\n` +
        `${jti}\n` +
        `|`;
      const sig = headers.get("x-s2s-signature") || "";
      const verified =
        keyId === TEST_KEY_ID &&
        (headers.get("x-s2s-body-sha256") || "") === EXPECTED_EMPTY_BODY_SHA256 &&
        Boolean(sig) &&
        crypto.verify(null, Buffer.from(canonicalMsg, "utf8"), TEST_PUBLIC_KEY, Buffer.from(sig, "base64url"));

      if (!verified) {
        return new Response(JSON.stringify({ error: "Invalid S2S-V2 signature" }), { status: 401 });
      }

      registraReadExternalCalls += 1;
      if (url.pathname === "/api/v2/health") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.pathname === "/api/v2/barragens") {
        return new Response(
          JSON.stringify({
            success: true,
            apiVersion: "2.0",
            items: [
              {
                id: "bar-adm-1",
                empreendedorId: "emp-adm-1",
                nome: "Barragem Oficial",
                empreendimento: "Fazenda Oficial",
                car: "MT-5103403-OFICIAL",
                snisb: "SNISB-001",
                processo: "2026/000100",
                municipio: "Cuiabá",
                municipioIbge: "5103403",
                uf: "MT",
                cursoAgua: "Rio Cuiabá",
                latitude: -15.6,
                longitude: -56.1,
                altura: 15,
                volume: 100000,
                danoPotencial: "Alto",
                categoriaRisco: "Médio",
                classificadaEm: "2026-01-15T00:00:00.000Z",
                situacao: "Em operação",
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-02-01T00:00:00.000Z",
              },
            ],
            pagination: { limit: 500, hasMore: false, nextCursor: null },
            maskingPolicy: "S2S_MASKED",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: "Unconfirmed route called" }), { status: 404 });
    }

    return new Response(JSON.stringify({ error: "Not mocked" }), { status: 404 });
  }) as typeof fetch;
}

const serverModule = await import("../server.ts");
const app = serverModule.default;

let server: http.Server;
let baseUrl = "";

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      installMockFetch(baseUrl);
      resolve();
    });
  });
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(() => {
  resetCounters();
});

test("POST /api/registry/empreendedores usa S2S-V2 + outbox (derivando sessão no servidor) e demais operações não liberadas seguem 409", async () => {
  // 1. Auth & RBAC na rota de empreendedores
  const unauthEmp = await originalFetch(`${baseUrl}/api/registry/empreendedores`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "emp-local-1", nome: "Empresa X Ltda", cpfCnpj: "11.222.333/0001-81" }),
  });
  assert.equal(unauthEmp.status, 401);

  const viewerEmp = await originalFetch(`${baseUrl}/api/registry/empreendedores`, {
    method: "POST",
    headers: {
      Authorization: "Bearer token-viewer",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: "emp-local-1", nome: "Empresa X Ltda", cpfCnpj: "11.222.333/0001-81" }),
  });
  assert.equal(viewerEmp.status, 403);

  // 2. Analista envia cadastro com campos de autoria forjados -> servidor ignora autoria do cliente e assina com NOTIFICA_S2S_KID
  const empRes = await originalFetch(`${baseUrl}/api/registry/empreendedores`, {
    method: "POST",
    headers: {
      Authorization: "Bearer token-analyst",
      "Content-Type": "application/json",
      "x-consumer-user-id": "99999999-9999-4999-8999-999999999999",
    },
    body: JSON.stringify({
      id: "emp-notifica-ref-01",
      nome: "Empresa X Ltda",
      tipoPessoa: "CNPJ",
      cpfCnpj: "11.222.333/0001-81",
      cpfCnpjNormalizado: "11222333000181",
      uf: "mt",
      municipio: "Cuiabá",
      createdByAnalyst: "Falsificado",
      solicitanteUserId: "99999999-9999-4999-8999-999999999999",
      autorOrigem: { usuario: "forged", matricula: "FORGED-123" },
      sourceSystem: "NOTIFICA",
    }),
  });
  assert.equal(empRes.status, 201);
  const empPayload = (await empRes.json()) as Record<string, any>;
  assert.equal(empPayload.ok, true);
  assert.equal(empPayload.synced, true);
  assert.equal(empPayload.estado, "concluida");
  assert.equal(empPayload.entidadeIdRetorno, "emp-adm-created-1");
  assert.equal(empPayload.outbox.solicitante_user_id, ANALYST_ID);
  assert.equal(empPayload.outbox.solicitante_matricula, null);
  assert.equal(empPayload.item.id, "emp-adm-created-1");
  assert.equal(empPayload.item.createdByAnalyst, "Analista Silva");
  assert.equal(administraOperacoesCalls.length, 1);
  assert.equal(administraOperacoesCalls[0].consumerUserId, ANALYST_ID);
  assert.equal(administraOperacoesCalls[0].keyId, TEST_WRITE_KEY_ID);
  assert.equal(administraOperacoesCalls[0].hasAuth, false);
  assert.equal(administraOperacoesCalls[0].hasScope, false);
  assert.equal(administraOperacoesCalls[0].hasConsumerRole, false);
  assert.deepEqual(administraOperacoesCalls[0].body.autorOrigem, { usuario: ANALYST_ID });
  assert.equal("matricula" in administraOperacoesCalls[0].body.autorOrigem, false);
  assert.equal("tipo_pessoa" in administraOperacoesCalls[0].body.dados, false);
  assert.equal(administraOperacoesCalls[0].body.dados.cpf_cnpj, "11222333000181");
  assert.equal(administraOperacoesCalls[0].body.dados.uf, "MT");

  // 3. Barragem, RT, link-art e DELETE permanecem bloqueados com 409 sem requisição externa
  const blockedPostRoutes = [
    { path: "/api/registry/barragens", body: { nomeBarragem: "Barragem Y", municipio: "Cuiabá" } },
    { path: "/api/registry/rts", body: { nome: "RT Z", registroProfissional: "CREA 999" } },
    { path: "/api/registry/rts/link-art", body: { rtNome: "RT Z", art: "ART-2026-001" } },
  ];

  for (const route of blockedPostRoutes) {
    const unauth = await originalFetch(`${baseUrl}${route.path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(route.body),
    });
    assert.equal(unauth.status, 401);

    const viewerRes = await originalFetch(`${baseUrl}${route.path}`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token-viewer",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(route.body),
    });
    assert.equal(viewerRes.status, 403);

    for (const token of ["token-analyst", "token-admin"]) {
      const blockedRes = await originalFetch(`${baseUrl}${route.path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(route.body),
      });
      assert.equal(blockedRes.status, 409);
      const payload = (await blockedRes.json()) as {
        synced?: boolean;
        blocked?: boolean;
        code?: string;
        error?: string;
      };
      assert.equal(payload.synced, false);
      assert.equal(payload.blocked, true);
      assert.equal(payload.code, "ADMINISTRA_WRITE_BLOCKED");
      assert.ok(payload.error && payload.error.length > 10);
    }
  }

  for (const kind of ["empreendedores", "barragens", "rts", "responsaveis_tecnicos"]) {
    const unauthDel = await originalFetch(`${baseUrl}/api/registry/${kind}/id-1`, { method: "DELETE" });
    assert.equal(unauthDel.status, 401);

    const analystDel = await originalFetch(`${baseUrl}/api/registry/${kind}/id-1`, {
      method: "DELETE",
      headers: { Authorization: "Bearer token-analyst" },
    });
    assert.equal(analystDel.status, 403);

    const adminDel = await originalFetch(`${baseUrl}/api/registry/${kind}/id-1`, {
      method: "DELETE",
      headers: { Authorization: "Bearer token-admin" },
    });
    assert.equal(adminDel.status, 409);
    const payload = (await adminDel.json()) as {
      deleted?: boolean;
      blocked?: boolean;
      code?: string;
    };
    assert.equal(payload.deleted, false);
    assert.equal(payload.blocked, true);
    assert.equal(payload.code, "ADMINISTRA_WRITE_BLOCKED");
  }

  assert.equal(registraWriteExternalCalls, 0);
  assert.equal(registraReadExternalCalls, 0);
});

test("Rotas de leitura do Administra continuam protegidas (401) e usam somente /api/v2/barragens", async () => {
  const unauthBootstrap = await originalFetch(`${baseUrl}/api/registry/bootstrap`);
  assert.equal(unauthBootstrap.status, 401);

  const unauthSearch = await originalFetch(`${baseUrl}/api/registry/search?q=Oficial`);
  assert.equal(unauthSearch.status, 401);

  const authBootstrap = await originalFetch(`${baseUrl}/api/registry/bootstrap`, {
    headers: { Authorization: "Bearer token-viewer" },
  });
  assert.equal(authBootstrap.status, 200);
  const bootBody = (await authBootstrap.json()) as {
    remoteEnabled?: boolean;
    empreendedores: Array<{ id: string }>;
    barragens: Array<{
      id: string;
      nomeBarragem: string;
      empreendedorId: string;
      empreendimento?: string;
      codigoSnisb?: string;
      municipio: string;
      uf: string;
    }>;
    responsaveisTecnicos: Array<{ id: string }>;
  };
  assert.equal(bootBody.remoteEnabled, true);
  assert.equal(bootBody.empreendedores.length, 0);
  assert.equal(bootBody.barragens.length, 1);
  assert.equal(bootBody.barragens[0]?.id, "bar-adm-1");
  assert.equal(bootBody.barragens[0]?.nomeBarragem, "Barragem Oficial");
  assert.equal(bootBody.barragens[0]?.empreendedorId, "emp-adm-1");
  assert.equal(bootBody.barragens[0]?.empreendimento, "Fazenda Oficial");
  assert.equal(bootBody.barragens[0]?.codigoSnisb, "SNISB-001");
  assert.equal(bootBody.barragens[0]?.municipio, "Cuiabá");
  assert.equal(bootBody.barragens[0]?.uf, "MT");
  assert.equal(bootBody.responsaveisTecnicos.length, 0);

  const authSearch = await originalFetch(`${baseUrl}/api/registry/search?q=Fazenda%20Oficial`, {
    headers: { Authorization: "Bearer token-analyst" },
  });
  assert.equal(authSearch.status, 200);
  const searchBody = (await authSearch.json()) as {
    remoteEnabled?: boolean;
    empreendedores: Array<{ id: string }>;
    barragens: Array<{ id: string; nomeBarragem: string }>;
    responsaveisTecnicos: Array<{ id: string }>;
  };
  assert.equal(searchBody.remoteEnabled, true);
  assert.equal(searchBody.empreendedores.length, 0);
  assert.equal(searchBody.barragens[0]?.id, "bar-adm-1");
  assert.equal(searchBody.barragens[0]?.nomeBarragem, "Barragem Oficial");
  assert.equal(searchBody.responsaveisTecnicos.length, 0);
  assert.ok(registraReadExternalCalls > 0);
  assert.equal(registraWriteExternalCalls, 0);
});

test("Gravação de documentos próprios do Notifica permanece funcionando sem bloqueio", async () => {
  const saveDocRes = await originalFetch(`${baseUrl}/api/documents/pareceres`, {
    method: "POST",
    headers: {
      Authorization: "Bearer token-analyst",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      id: "parecer-notifica-1",
      processo: "123/2026",
      identificacaoEmpreendedor: "Empreendedor Local",
      municipio: "Cuiabá",
      status: "Concluído",
    }),
  });
  assert.equal(saveDocRes.status, 200);
  const docBody = (await saveDocRes.json()) as { synced?: boolean; item?: { id?: string } };
  assert.equal(docBody.synced, true);
  assert.equal(docBody.item?.id, "parecer-notifica-1");
  assert.equal(notificaDocWriteCalls, 1);
});

test("LocalAdministraRepository sincroniza empreendedor no Administra e falha explicitamente para operações bloqueadas ou política pendente sem corromper localStorage", async () => {
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storageMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    clear: () => {
      storageMap.clear();
    },
  };

  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;

  (globalThis as any).localStorage = mockLocalStorage;
  (globalThis as any).window = {};

  storageMap.set(
    "administra_barragens_empreendedores",
    JSON.stringify([
      {
        id: "emp-notifica-1",
        nome: "Existente",
        cpfCnpj: "123.456.789-01",
        cpfCnpjNormalizado: "12345678901",
        tipoPessoa: "CPF",
        sourceSystem: "NOTIFICA",
        registryOwnerSystem: "ADMINISTRA",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ])
  );
  storageMap.set("administra_barragens_barragens", JSON.stringify([]));
  storageMap.set("administra_barragens_rts", JSON.stringify([]));

  const clientFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = typeof input === "string" ? input : input.toString();
    const target = path.startsWith("http") ? path : `${baseUrl}${path}`;
    const headers = new Headers(init?.headers);
    headers.set("Authorization", "Bearer token-admin");
    return originalFetch(target, { ...init, headers });
  }) as typeof fetch;

  const repo = new LocalAdministraRepository(clientFetch);

  try {
    // 1. Quando política ainda não está ativa no Administra, falha explicitamente e mantém localStorage intacto
    mockAdministraOperacoesMode = "403_policy";
    await assert.rejects(
      () =>
        repo.saveEmpreendedor({
          nome: "Empreendedor Pendente Política",
          tipoPessoa: "CNPJ",
          cpfCnpj: "11.222.333/0001-81",
          sourceSystem: "NOTIFICA",
        }),
      /Política/i
    );
    const afterPendingEmps = JSON.parse(storageMap.get("administra_barragens_empreendedores") || "[]");
    assert.equal(afterPendingEmps.length, 1);
    assert.equal(afterPendingEmps[0].id, "emp-notifica-1");

    // 2. Quando Administra aceita (201), sincroniza empreendedor retornando ID remoto
    mockAdministraOperacoesMode = "201";
    const savedEmp = await repo.saveEmpreendedor({
      nome: "Novo Empreendedor Válido Ltda",
      tipoPessoa: "CNPJ",
      cpfCnpj: "11.222.333/0001-81",
      sourceSystem: "NOTIFICA",
    });
    assert.equal(savedEmp.id, "emp-adm-created-1");
    assert.equal(savedEmp.cpfCnpjNormalizado, "11222333000181");
    const savedEmps = JSON.parse(storageMap.get("administra_barragens_empreendedores") || "[]");
    assert.equal(savedEmps.length, 2);

    // 3. Demais operações continuam bloqueadas explicitamente com 409 sem persistência falsa
    await assert.rejects(
      () =>
        repo.saveBarragem({
          empreendedorId: "emp-notifica-1",
          nomeBarragem: "Barragem Não Salva",
          municipio: "Cuiabá",
          uf: "MT",
          sourceSystem: "NOTIFICA",
        }),
      /temporariamente indisponíveis|não foi realizado/i
    );
    assert.equal(JSON.parse(storageMap.get("administra_barragens_barragens") || "[]").length, 0);

    await assert.rejects(
      () =>
        repo.saveResponsavelTecnico({
          nome: "RT Não Salvo",
          sourceSystem: "NOTIFICA",
        }),
      /temporariamente indisponíveis|não foi realizado/i
    );
    assert.equal(JSON.parse(storageMap.get("administra_barragens_rts") || "[]").length, 0);

    await assert.rejects(
      () =>
        repo.linkArtToRT({
          rtNome: "RT Não Salvo",
          art: "ART-999",
        }),
      /temporariamente indisponíveis|não foi realizado/i
    );
    assert.equal(JSON.parse(storageMap.get("administra_barragens_rts") || "[]").length, 0);

    await assert.rejects(
      () => repo.deleteEmpreendedor("emp-notifica-1"),
      /temporariamente indisponíveis|não foi realizado/i
    );
    assert.equal(
      JSON.parse(storageMap.get("administra_barragens_empreendedores") || "[]").length,
      2
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
    if (prevLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevLocalStorage;
    }
  }
});

test("Operação S2S deriva matrícula do perfil verificado no servidor para outbox sem enviá-la em autorOrigem", async () => {
  const analystPerfil = PERFIS.find((p) => p.id === ANALYST_ID);
  assert.ok(analystPerfil);
  analystPerfil.matricula = "004512";

  const res = await originalFetch(`${baseUrl}/api/registry/empreendedores`, {
    method: "POST",
    headers: {
      Authorization: "Bearer token-analyst",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      id: "emp-notifica-mat-01",
      nome: "Empreendimento Matrícula Servidor Ltda",
      cpfCnpj: "11.222.333/0001-81",
      uf: "MT",
      municipio: "Cuiabá",
      solicitanteMatricula: "999999-FORJADA",
      autorOrigem: { usuario: "forged-user", matricula: "999999-FORJADA" },
    }),
  });

  assert.equal(res.status, 201);
  const json = (await res.json()) as Record<string, any>;
  assert.equal(json.outbox.solicitante_user_id, ANALYST_ID);
  assert.equal(json.outbox.solicitante_matricula, "004512");
  assert.equal(administraOperacoesCalls.length, 1);
  assert.deepEqual(administraOperacoesCalls[0].body.autorOrigem, { usuario: ANALYST_ID });
  assert.equal("matricula" in administraOperacoesCalls[0].body.autorOrigem, false);
});

