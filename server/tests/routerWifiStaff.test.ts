import { constants, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { createContainer } from "../src/container.js";
import { hashPassword, sha256 } from "../src/security/hash.js";

const TOKEN = "agent_token_" + "t".repeat(40);
const STAFF_TOKEN = "staff_token_" + "s".repeat(40);
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PUBLIC_PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
let ip = 0;
const freshIp = () => `10.8.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`;

async function setup(over: Partial<{ staffToken: string | undefined; pilotContracts: string[] }> = {}) {
  const container = createContainer({
    env: "test", sqlitePath: ":memory:", sgp: { enabled: true, baseUrl: "http://sgp.invalid", basicUsername: "t", basicPassword: "t", chamado: {}, sign: {} },
    routerWifi: { enabled: true, agentToken: TOKEN, agentPublicKey: PUBLIC_PEM, pilotContracts: [], staffToken: STAFF_TOKEN, ...over }
  } as never);
  vi.spyOn(container.sgpClient, "consultCustomerByContract").mockRejectedValue(new Error("sem rede nos testes"));
  const app = await buildApp(container);
  container.store.upsertCustomer({ id: "customer_A", name: "customer_A", cpf: "39581323830", phone: "11999990000" });
  container.store.upsertContract({ id: "1001", customerId: "customer_A", addressLine: "x", city: "c", state: "SP", planName: "p", status: "ACTIVE" });
  const cpfHash = sha256("A");
  await container.authSessions.create({ id: "sess_A", sessionTokenHash: "h", customerId: "customer_A", cpfHash, expiresAt: new Date(Date.now() + 3_600_000) } as never);
  vi.spyOn(container.authProfiles, "findByCpfHash").mockImplementation(async (hash) =>
    hash === cpfHash ? ({ cpfHash, passwordHash: await hashPassword("Senha-Central-1") } as never) : null
  );
  const auth = `Bearer ${container.localPasswordAuthService.tokens.issueAccessToken("customer_A", "sess_A")}`;
  const tickets: Array<{ customerId: string; contractId: string; description: string }> = [];
  const notified: string[] = [];
  (container.routerWifiService as unknown as { hooks: unknown }).hooks = {
    openTicket: async (input: { customerId: string; contractId: string; description: string }) => (tickets.push(input), { protocol: "261221000001" }),
    notifyChanged: async (job: { id: string }) => void notified.push(job.id)
  };
  await container.routerWifiJobs.touchAgent("a1", false, "t", new Date());
  return { container, app, auth, tickets, notified };
}

const agent = { authorization: `Bearer ${TOKEN}` };
const staff = { authorization: `Bearer ${STAFF_TOKEN}` };
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("Wi-Fi: troca pedida pela equipe (Workspace)", () => {
  it("sem o token da equipe as rotas não existem; token errado 401; cliente nem escolhe outro campo", async () => {
    const off = await setup({ staffToken: undefined });
    const r = await off.app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026" }, remoteAddress: freshIp() });
    expect(r.statusCode).toBe(404);
    await off.app.close();

    const { app, container } = await setup();
    const bad = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: agent, payload: { contrato: "1001", senha: "Casa-Nova#2026" }, remoteAddress: freshIp() });
    expect(bad.statusCode).toBe(401);
    const extra = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026", ip: "100.64.0.1" }, remoteAddress: freshIp() });
    expect(extra.statusCode).toBe(400);
    const weak = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "fraca" }, remoteAddress: freshIp() });
    expect(weak.statusCode).toBe(422);
    expect(await container.routerWifiJobs.list(10)).toHaveLength(0);
    await app.close();
  });

  it("troca de senha: agente recebe só o necessário, conclui conferida, cliente é avisado e vê no histórico", async () => {
    const { app, auth, container, notified } = await setup();
    const created = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026", por: "Ana Souza" }, remoteAddress: freshIp() });
    expect(created.statusCode).toBe(202);
    expect(JSON.stringify(created.json())).not.toContain("Casa-Nova");
    const jobId = created.json().job.id as string;
    expect(created.json().job).toMatchObject({ tipo: "senha", estado: "pending", terminou: false });

    // uma troca por vez no mesmo roteador (inclusive contra a do cliente)
    const again = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Outra-Senha#1" }, remoteAddress: freshIp() });
    expect(again.statusCode).toBe(409);

    const [job] = (await app.inject({ method: "POST", url: "/api/internal/router-agent/claim", headers: agent, payload: { agentId: "a1" }, remoteAddress: freshIp() })).json().jobs;
    expect(job).toMatchObject({ id: jobId, contractId: "1001", kind: "change_password" });
    expect(job.params).toBeNull(); // o agente nunca recebe quem pediu
    expect(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(job.secretEnc, "base64")).toString()).toBe("Casa-Nova#2026");

    await app.inject({ method: "POST", url: `/api/internal/router-agent/jobs/${jobId}`, headers: agent, payload: { agentId: "a1", state: "completed", result: { bands: ["2.4GHz", "5GHz"], verified: true, vendor: "Stavix", model: "MP-G421R" } }, remoteAddress: freshIp() });
    await settle();
    const seen = (await app.inject({ method: "GET", url: `/api/integracoes/wifi/equipe/tarefas/${jobId}`, headers: staff, remoteAddress: freshIp() })).json().job;
    expect(seen).toMatchObject({ terminou: true, conferido: true, aceito: true, perguntarSeConectou: false, roteador: "Stavix MP-G421R" });
    expect(seen.mensagem).toMatch(/trocada e conferida/);
    expect(notified).toContain(jobId);

    // o titular ve a troca da equipe no historico e pode ver a ultima senha (com a senha da Central)
    const hist = (await app.inject({ method: "GET", url: "/api/customer/wifi/history?contractId=1001", headers: { authorization: auth }, remoteAddress: freshIp() })).json();
    expect(hist.items[0]).toMatchObject({ id: jobId, byStaff: true });
    expect(hist.lastPassword).not.toBeNull();
    const reveal = await app.inject({ method: "POST", url: "/api/customer/wifi/last-password", headers: { authorization: auth }, payload: { contractId: "1001", currentPassword: "Senha-Central-1" }, remoteAddress: freshIp() });
    expect(reveal.json().password).toBe("Casa-Nova#2026");

    // o cliente nao acompanha a tarefa da equipe pela rota dele, e a equipe nao acompanha a do cliente
    expect((await app.inject({ method: "GET", url: `/api/customer/wifi/jobs/${jobId}`, headers: { authorization: auth }, remoteAddress: freshIp() })).statusCode).toBe(404);
    const own = await app.inject({ method: "POST", url: "/api/customer/wifi/password", headers: { authorization: auth }, payload: { contractId: "1001", newPassword: "Casa-Dele#2026", currentPassword: "Senha-Central-1" }, remoteAddress: freshIp() });
    expect((await app.inject({ method: "GET", url: `/api/integracoes/wifi/equipe/tarefas/${own.json().job.id}`, headers: staff, remoteAddress: freshIp() })).statusCode).toBe(404);

    // feed do aviso da equipe marca quem pediu
    const feed = await container.routerWifiService.staffFeed(new Date(Date.now() - 60_000));
    expect(feed.find((f) => f.id === jobId)?.byStaff).toBe("Ana Souza");
    await app.close();
  });

  it("não trocou sozinho: abre o chamado dizendo que foi a equipe, com a senha escolhida", async () => {
    const { app, tickets } = await setup();
    const jobId = (await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026", por: "Ana Souza" }, remoteAddress: freshIp() })).json().job.id;
    await app.inject({ method: "POST", url: "/api/internal/router-agent/claim", headers: agent, payload: { agentId: "a1" }, remoteAddress: freshIp() });
    await app.inject({ method: "POST", url: `/api/internal/router-agent/jobs/${jobId}`, headers: agent, payload: { agentId: "a1", state: "failed", errorCode: "ROUTER_AUTH_FAILED" }, remoteAddress: freshIp() });
    await settle();
    const seen = (await app.inject({ method: "GET", url: `/api/integracoes/wifi/equipe/tarefas/${jobId}`, headers: staff, remoteAddress: freshIp() })).json().job;
    expect(seen).toMatchObject({ terminou: true, aceito: false, chamado: "261221000001" });
    expect(seen.mensagem).toMatch(/recusou o acesso/);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ customerId: "staff", contractId: "1001" });
    expect(tickets[0]!.description).toContain("pedida pela equipe no Workspace (por Ana Souza)");
    expect(tickets[0]!.description).toContain("Nova senha escolhida: Casa-Nova#2026");
    await app.close();
  });

  it("modelo que não deixa conferir: equipe responde se o cliente conectou; não conectou abre chamado", async () => {
    const { app, tickets, container } = await setup();
    const jobId = (await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026" }, remoteAddress: freshIp() })).json().job.id;
    await app.inject({ method: "POST", url: "/api/internal/router-agent/claim", headers: agent, payload: { agentId: "a1" }, remoteAddress: freshIp() });
    await app.inject({ method: "POST", url: `/api/internal/router-agent/jobs/${jobId}`, headers: agent, payload: { agentId: "a1", state: "completed", result: { bands: ["2.4GHz", "5GHz"], verified: false, accepted: true } }, remoteAddress: freshIp() });
    await settle();
    const seen = (await app.inject({ method: "GET", url: `/api/integracoes/wifi/equipe/tarefas/${jobId}`, headers: staff, remoteAddress: freshIp() })).json().job;
    expect(seen).toMatchObject({ aceito: true, conferido: false, perguntarSeConectou: true });
    expect(tickets).toHaveLength(0);
    const no = await app.inject({ method: "POST", url: `/api/integracoes/wifi/equipe/tarefas/${jobId}/conectou`, headers: staff, payload: { conectou: false }, remoteAddress: freshIp() });
    expect(no.json()).toMatchObject({ ticketOpened: true, job: { conectou: false, chamado: "261221000001" } });
    expect(tickets[0]!.description).toContain("A equipe informou que o cliente NÃO conseguiu conectar");
    expect(await container.routerWifiJobs.getLastPassword("1001")).toBeNull();
    // responder de novo: 409
    expect((await app.inject({ method: "POST", url: `/api/integracoes/wifi/equipe/tarefas/${jobId}/conectou`, headers: staff, payload: { conectou: true }, remoteAddress: freshIp() })).statusCode).toBe(409);
    await app.close();
  });

  it("troca de nome: o agente recebe os nomes novos, nunca quem pediu", async () => {
    const { app } = await setup();
    const r = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/nome", headers: staff, payload: { contrato: "1001", nome: "Casa Silva", por: "Ana" }, remoteAddress: freshIp() });
    expect(r.statusCode).toBe(202);
    expect(r.json().job).toMatchObject({ tipo: "nome", nomes: { "2.4GHz": "Casa Silva 2.4", "5GHz": "Casa Silva 5G" } });
    const [job] = (await app.inject({ method: "POST", url: "/api/internal/router-agent/claim", headers: agent, payload: { agentId: "a1" }, remoteAddress: freshIp() })).json().jobs;
    expect(job.params).toEqual({ names: { "2.4GHz": "Casa Silva 2.4", "5GHz": "Casa Silva 5G" } });
    await app.close();
  });

  it("agente fora do ar: não cria a tarefa; leitura diz se o modelo troca sozinho", async () => {
    const { app, container } = await setup();
    await container.routerWifiJobs.touchAgent("a1", false, "t", new Date(Date.now() - 10 * 60_000));
    const r = await app.inject({ method: "POST", url: "/api/integracoes/wifi/equipe/senha", headers: staff, payload: { contrato: "1001", senha: "Casa-Nova#2026" }, remoteAddress: freshIp() });
    expect(r.statusCode).toBe(503);
    expect(await container.routerWifiJobs.list(10)).toHaveLength(0);

    // leitura recente concluida: podeTrocar so quando o modelo esta validado
    const repo = container.routerWifiJobs;
    const st = await repo.create({ customerId: "staff", contractId: "1001", kind: "status", bands: [], secretEnc: null });
    await repo.claim("a1", 5, new Date());
    await repo.update(st.id, "a1", { state: "completed", result: { online: true, vendor: "Huawei", model: "EG8145V5", firmware: null, management: "available", bands: ["2.4GHz", "5GHz"], ssids: { "2.4GHz": "Casa 2.4" }, canChangePassword: true }, errorCode: null, now: new Date() });
    await container.routerWifiJobs.touchAgent("a1", false, "t", new Date());
    expect(await container.routerWifiService.staffRead("1001", 500)).toMatchObject({ estado: "ok", podeTrocar: true, nomes: { "2.4": "Casa 2.4" } });
    await app.close();
  });
});
