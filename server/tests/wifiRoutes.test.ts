import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createContainer, type AppContainer } from "../src/container.js";
import { hashPassword } from "../src/security/hash.js";
import { resumirCliquesAnuncios } from "../src/wifi/wifiRoutes.js";

const RADIUS_TOKEN = "token-do-radius-com-mais-de-32-caracteres!";

function testContainer(wifi: Record<string, unknown> = { radiusToken: RADIUS_TOKEN }) {
  return createContainer({ env: "test", sqlitePath: ":memory:", sgp: { basicUsername: "t", basicPassword: "t" }, wifi } as never);
}

let ipCounter = 0;
const freshIp = () => `10.9.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

function form(overrides: Record<string, unknown> = {}) {
  return {
    fullName: "Maria  da Silva",
    email: "Maria@Email.com",
    phone: "(11) 98888-7777",
    termsAccepted: true,
    marketingConsent: true,
    context: {
      loginUrl: "http://192.168.10.1:8080/cgi-bin/login",
      apMac: "AA:BB:CC:00:11:22",
      clientMac: "11-22-33-44-55-66",
      ssid: "AcessaNet Wi-Fi Padaria",
      origUrl: "http://example.com/noticia"
    },
    ...overrides
  };
}

const register = (app: FastifyInstance, payload: Record<string, unknown>, ip = freshIp()) =>
  app.inject({ method: "POST", url: "/api/wifi/cadastro", payload, remoteAddress: ip });

const authorize = (app: FastifyInstance, payload: Record<string, unknown>, token: string | null = RADIUS_TOKEN) =>
  app.inject({
    method: "POST",
    url: "/api/wifi/radius/authorize",
    payload,
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });

function credentials(redirectUrl: string) {
  const url = new URL(redirectUrl);
  return { username: url.searchParams.get("username")!, password: url.searchParams.get("password")!, url };
}

describe("cadastro do Wi-Fi público", () => {
  it("grava visitante + consentimentos e devolve o login do AP com credenciais temporárias", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const response = await register(app, form());
    expect(response.statusCode).toBe(201);
    const { username, password, url } = credentials(response.json().redirectUrl);
    expect(url.origin + url.pathname).toBe("http://192.168.10.1:8080/cgi-bin/login");
    expect(username).toMatch(/^wifi_[a-z0-9]+$/);
    expect(password.length).toBeGreaterThanOrEqual(20);
    expect(url.searchParams.get("redirect")).toBe("http://example.com/noticia");

    const leads = await container.wifi.listMarketingLeads(10);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ fullName: "Maria da Silva", email: "maria@email.com", phone: "11988887777", establishment: "AcessaNet Wi-Fi Padaria" });
    await app.close();
  });

  it("recusa login_url para fora da rede local (não vaza credenciais para outro site)", async () => {
    const app = await buildApp(testContainer());
    for (const loginUrl of ["https://evil.example.com/login", "javascript:alert(1)", "http://user:pass@192.168.0.1/", "http://8.8.8.8/login"]) {
      const response = await register(app, form({ context: { ...form().context, loginUrl } }));
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_LOGIN_URL");
    }
    await app.close();
  });

  it("o erro de login_url recusado mostra só protocolo e host (diagnóstico), sem caminho nem parâmetros", async () => {
    const app = await buildApp(testContainer());
    const response = await register(app, form({ context: { ...form().context, loginUrl: "https://portal.exemplo.net:8443/auth/login?token=SEGREDO&x=1" } }));
    expect(response.statusCode).toBe(400);
    const mensagem = response.json().error.message as string;
    expect(mensagem).toContain("[endereço recebido: https://portal.exemplo.net:8443]");
    expect(mensagem).not.toContain("SEGREDO");
    expect(mensagem).not.toContain("/auth/login");
    await app.close();
  });

  it("feed de marketing para o Workspace: exige token, só traz quem aceitou marketing e sem e-mail nem telefone", async () => {
    const FEED = "token-do-feed-com-mais-de-32-caracteres-123456";
    const container = createContainer({ env: "test", sqlitePath: ":memory:", sgp: { basicUsername: "t", basicPassword: "t" }, wifi: { radiusToken: RADIUS_TOKEN }, contractFeed: { token: FEED } } as never);
    const app = await buildApp(container);
    await register(app, form({ fullName: "Maria da Silva", email: "maria@email.com", phone: "(11) 98888-7777", marketingConsent: true }));
    await register(app, form({ fullName: "Joao Souza", email: "joao@email.com", phone: "(11) 97777-6666", marketingConsent: false }));
    const get = (token?: string) => app.inject({ method: "GET", url: "/api/integracoes/wifi/marketing", headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect((await get()).statusCode).toBe(401);
    expect((await get("errado")).statusCode).toBe(401);
    const ok = await get(FEED);
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({ name: "Maria S.", establishment: "AcessaNet Wi-Fi Padaria" });
    expect(Object.keys(body.items[0]).sort()).toEqual(["establishment", "id", "marketingConsentAt", "name"]);
    expect(JSON.stringify(body)).not.toMatch(/maria@email|98888|Silva|joao/i);
    await app.close();
  });

  it("aceita host extra liberado em WIFI_LOGIN_HOSTS", async () => {
    const app = await buildApp(testContainer({ radiusToken: RADIUS_TOKEN, loginHosts: ["portal.gwn.local"] }));
    const response = await register(app, form({ context: { ...form().context, loginUrl: "https://portal.gwn.local/login" } }));
    expect(response.statusCode).toBe(201);
    await app.close();
  });

  it("aberto fora do roteador: grava o cadastro sem gerar login", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const response = await register(app, form({ context: {} }));
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ registered: true, redirectUrl: null });
    await app.close();
  });

  it("valida os campos e exige aceitar as condições", async () => {
    const app = await buildApp(testContainer());
    for (const overrides of [{ termsAccepted: false }, { email: "x@" }, { phone: "1188887777" }, { fullName: "Al" }]) {
      expect((await register(app, form(overrides))).statusCode).toBe(400);
    }
    await app.close();
  });

  it("opt-in mais recente vale: quem desmarca sai do Marketing", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    await register(app, form());
    await register(app, form({ marketingConsent: false }));
    expect(await container.wifi.listMarketingLeads(10)).toHaveLength(0);
    await app.close();
  });

  it("limita cadastros por IP", async () => {
    const app = await buildApp(testContainer());
    const ip = "10.250.0.1";
    for (let i = 0; i < 10; i += 1) expect((await register(app, form(), ip)).statusCode).toBe(201);
    expect((await register(app, form(), ip)).statusCode).toBe(429);
    await app.close();
  });
});

describe("autorização pelo RADIUS", () => {
  it("aceita as credenciais certas e devolve o tempo de sessão", async () => {
    const app = await buildApp(testContainer());
    const { username, password } = credentials((await register(app, form())).json().redirectUrl);
    const ok = await authorize(app, { username, password, clientMac: "11:22:33:44:55:66" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().accept).toBe(true);
    expect(ok.json().sessionTimeout).toBeGreaterThan(3 * 3600);
    await app.close();
  });

  it("recusa senha errada, usuário inexistente e outro aparelho", async () => {
    const app = await buildApp(testContainer());
    const { username, password } = credentials((await register(app, form())).json().redirectUrl);
    expect((await authorize(app, { username, password: "errada" })).json().accept).toBe(false);
    expect((await authorize(app, { username: "wifi_naoexiste", password })).json().accept).toBe(false);
    expect((await authorize(app, { username, password, clientMac: "99:99:99:99:99:99" })).json().accept).toBe(false);
    await app.close();
  });

  it("recusa credencial vencida", async () => {
    const app = await buildApp(testContainer({ radiusToken: RADIUS_TOKEN, sessionHours: -1 }));
    const { username, password } = credentials((await register(app, form())).json().redirectUrl);
    expect((await authorize(app, { username, password })).json().accept).toBe(false);
    await app.close();
  });

  it("exige o token do RADIUS; sem token configurado a rota não existe", async () => {
    const app = await buildApp(testContainer());
    expect((await authorize(app, { username: "a", password: "b" }, null)).statusCode).toBe(401);
    expect((await authorize(app, { username: "a", password: "b" }, "token-errado")).statusCode).toBe(401);
    await app.close();

    const closed = await buildApp(testContainer({}));
    expect((await authorize(closed, { username: "a", password: "b" })).statusCode).toBe(404);
    await closed.close();
  });
});

describe("tela Marketing", () => {
  it("lista os cadastros do Wi-Fi com opt-in para o admin", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    await register(app, form());
    await container.adminUsers.create({ id: "adm", email: "a@x.test", name: "A", passwordHash: await hashPassword("Senha-de-teste-123"), role: "admin" });
    const login = await app.inject({ method: "POST", url: "/admin/api/auth/login", payload: { email: "a@x.test", password: "Senha-de-teste-123" } });
    const response = await app.inject({ method: "GET", url: "/admin/api/marketing/leads", headers: { authorization: `Bearer ${login.json().accessToken as string}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveLength(1);
    expect(response.json()[0]).toMatchObject({ fullName: "Maria da Silva", establishment: "AcessaNet Wi-Fi Padaria" });
    await app.close();
  });
});

describe("cliques nos anúncios da tela de espera", () => {
  const clique = (app: FastifyInstance, payload: Record<string, unknown>, ip = freshIp()) =>
    app.inject({ method: "POST", url: "/api/wifi/clique", payload, remoteAddress: ip });

  it("grava marca e tipo sem exigir login, e recusa valores inventados", async () => {
    const container = await testContainer();
    const app = await buildApp(container);
    expect((await clique(app, { brand: "kollect", kind: "instagram", ssid: "Wi-Fi Padaria" })).statusCode).toBe(204);
    expect((await clique(app, { brand: "projecta", kind: "site" })).statusCode).toBe(204);
    expect((await clique(app, { brand: "outra-marca", kind: "site" })).statusCode).toBe(400);
    expect((await clique(app, { brand: "kollect", kind: "virus" })).statusCode).toBe(400);
    const rows = await container.wifi.listAdClicks(new Date(Date.now() - 60_000), new Date(Date.now() + 60_000), 100);
    expect(rows.map((r) => `${r.brand}/${r.kind}`).sort()).toEqual(["kollect/instagram", "projecta/site"]);
    await app.close();
  });

  it("limita por IP", async () => {
    const container = await testContainer();
    const app = await buildApp(container);
    const ip = freshIp();
    let ultimo = 204;
    for (let i = 0; i < 40; i++) ultimo = (await clique(app, { brand: "kollect", kind: "site" }, ip)).statusCode;
    expect(ultimo).toBe(429);
    await app.close();
  });

  it("o resumo dos cliques reflete o que foi gravado", async () => {
    const container = await testContainer();
    const app = await buildApp(container);
    await clique(app, { brand: "acessanet", kind: "whatsapp" });
    const resumo = resumirCliquesAnuncios(await container.wifi.listAdClicks(new Date(Date.now() - 60_000), new Date(Date.now() + 60_000), 100));
    expect(resumo.total).toBe(1);
    expect(resumo.porMarca[0]).toMatchObject({ brand: "acessanet", total: 1, tipos: { whatsapp: 1 } });
    await app.close();
  });

  it("resume por marca, tipo e dia (horário de Brasília)", () => {
    const r = resumirCliquesAnuncios([
      { brand: "kollect", kind: "instagram", createdAt: "2026-12-09T01:30:00.000Z" }, // 08/12 22:30 em Brasília
      { brand: "kollect", kind: "site", createdAt: "2026-12-09T15:00:00.000Z" },
      { brand: "projecta", kind: "site", createdAt: "2026-12-09T16:00:00.000Z" }
    ]);
    expect(r.total).toBe(3);
    expect(r.porMarca.map((m) => [m.brand, m.total])).toEqual([["kollect", 2], ["projecta", 1]]);
    expect(r.porTipo).toEqual({ instagram: 1, site: 2 });
    expect(r.porDia).toEqual([{ dia: "2026-12-08", total: 1 }, { dia: "2026-12-09", total: 2 }]);
  });
});

export type { AppContainer };
