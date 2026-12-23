import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { createContainer } from "../src/container.js";
import { OltCloudClient } from "../src/integrations/oltcloud/oltCloudClient.js";
import { createDatabase } from "../src/repositories/sqlite.js";
import { PUSHED_INCIDENT_TTL_MS, SqliteNetworkIncidentRepository } from "../src/repositories/networkIncidentRepository.js";

const TOKEN = "t".repeat(40);
const URL_QUEDAS = "/api/integracoes/rede/quedas";

function container(token?: string) {
  return createContainer({
    env: "test",
    sqlitePath: ":memory:",
    sgp: { enabled: true, basicUsername: "test", basicPassword: "test" },
    marketingFeed: { token }
  });
}

const enviar = (app: Awaited<ReturnType<typeof buildApp>>, quedas: unknown[], token = TOKEN) =>
  app.inject({ method: "PUT", url: URL_QUEDAS, headers: { authorization: `Bearer ${token}` }, payload: { quedas } });

describe("PUT /api/integracoes/rede/quedas", () => {
  it("a rota nem existe sem MARKETING_FEED_TOKEN e recusa token errado", async () => {
    const semToken = await buildApp(container(undefined));
    expect((await semToken.inject({ method: "PUT", url: URL_QUEDAS, payload: { quedas: [] } })).statusCode).toBe(404);
    await semToken.close();

    const app = await buildApp(container(TOKEN));
    expect((await app.inject({ method: "PUT", url: URL_QUEDAS, payload: { quedas: [] } })).statusCode).toBe(401);
    expect((await enviar(app, [], "x".repeat(40))).statusCode).toBe(401);
    await app.close();
  });

  it("grava as quedas, liga os contratos e encerra a que sumiu da lista", async () => {
    const c = container(TOKEN);
    const app = await buildApp(c);
    const r = await enviar(app, [
      { id: "cto:CTO-12", tipo: "cto", inicio: "2026-12-23T10:00:00-03:00", contratos: ["100", "101", "101"] },
      { id: "bairro:centro", tipo: "bairro", inicio: null, contratos: ["200"] }
    ]);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, ativas: 2 });

    const cto = await c.networkIncidents.findActiveByContract("101");
    expect(cto?.type).toBe("CTO_OUTAGE");
    expect(cto?.source).toBe("WORKSPACE");
    expect(cto?.affectedDevicesCount).toBe(2);
    expect((await c.networkIncidents.findActiveByContract("200"))?.type).toBe("AREA_OUTAGE");

    expect((await enviar(app, [{ id: "bairro:centro", tipo: "bairro", contratos: ["200"] }])).statusCode).toBe(200);
    expect(await c.networkIncidents.findActiveByContract("101")).toBeNull();
    expect(await c.networkIncidents.findActiveByContract("200")).not.toBeNull();
    await app.close();
  });

  it("recusa dado que nao seja numero de contrato", async () => {
    const app = await buildApp(container(TOKEN));
    expect((await enviar(app, [{ id: "cto:1", tipo: "cto", contratos: ["Fulano da Silva"] }])).statusCode).toBe(400);
    expect((await enviar(app, [{ id: "cto:1", tipo: "cto", contratos: ["1"], endereco: "Rua X" }])).statusCode).toBe(400);
    await app.close();
  });
});

describe("NetworkIncidentRepository com duas fontes", () => {
  const base = {
    oltId: null, oltName: null, slot: null, pon: null, ponId: null, startedAt: null,
    affectedDevicesCount: 1, totalDevicesCount: null, mappedContractsCount: 1, unmappedEquipmentCount: 0, mappingStatus: "OK" as const
  };

  it("o sync da OLT Cloud nao encerra as quedas enviadas pelo chat (e vice-versa)", async () => {
    const repo = new SqliteNetworkIncidentRepository(createDatabase(":memory:"));
    await repo.upsertActive({ ...base, externalAlertId: "8821", contracts: ["1"] });
    await repo.upsertActive({ ...base, externalAlertId: "ws:cto:9", source: "WORKSPACE", type: "CTO_OUTAGE", contracts: ["2"] });

    await repo.resolveMissing([]);
    expect(await repo.findActiveByContract("1")).toBeNull();
    expect(await repo.findActiveByContract("2")).not.toBeNull();

    await repo.upsertActive({ ...base, externalAlertId: "8821", contracts: ["1"] });
    await repo.resolveMissing([], "WORKSPACE");
    expect(await repo.findActiveByContract("1")).not.toBeNull();
    expect(await repo.findActiveByContract("2")).toBeNull();
  });

  it("queda do chat sem atualizacao recente deixa de valer sozinha", async () => {
    const repo = new SqliteNetworkIncidentRepository(createDatabase(":memory:"));
    await repo.upsertActive({ ...base, externalAlertId: "ws:bairro:x", source: "WORKSPACE", type: "AREA_OUTAGE", contracts: ["3"] });
    expect(await repo.findActiveByContract("3")).not.toBeNull();
    const depois = Date.now() + PUSHED_INCIDENT_TTL_MS + 60_000;
    vi.spyOn(Date, "now").mockReturnValue(depois);
    expect(await repo.findActiveByContract("3")).toBeNull();
    vi.restoreAllMocks();
  });
});

describe("OltCloudClient.listAlerts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("le as ULTIMAS paginas (os alertas mais novos), nao a primeira", async () => {
    const pedidos: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      pedidos.push(url);
      const page = new URL(url).searchParams.get("page");
      const corpo = url.includes("page_size=1&") || url.endsWith("page_size=1")
        ? { count: 1700, results: [{ id: "antigo" }] }
        : { count: 1700, results: [{ id: `pagina-${page}` }] };
      return new Response(JSON.stringify(corpo), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const client = new OltCloudClient({ baseUrl: "https://olt.exemplo", token: "x", timeoutMs: 5000 });
    const alertas = await client.listAlerts();
    expect(alertas.map((a) => a.id)).toEqual(["pagina-3", "pagina-4"]);
    expect(pedidos.some((u) => u.includes("page=1&") || u.endsWith("page=1"))).toBe(false);
  });
});
