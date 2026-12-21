import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppContainer } from "../container.js";
import { requireAuth } from "../auth/authenticate.js";
import { AppError } from "../errors.js";
import { safeEqual } from "../security/hash.js";
import { parseBody, parseQuery } from "../routes/validation.js";

const contractQuery = z.object({ contractId: z.string().trim().min(1).max(64) });
const changeBody = z
  .object({
    contractId: z.string().trim().min(1).max(64),
    newPassword: z.string().min(1).max(200),
    bands: z.array(z.enum(["2.4GHz", "5GHz"])).max(2).optional(), // ignorado: a senha sempre vale para as duas redes
    currentPassword: z.string().min(1).max(200)
  })
  .strict();
const nameBody = z
  .object({
    contractId: z.string().trim().min(1).max(64),
    // so o nome: o sistema acrescenta " 2.4" e " 5G" e troca as duas redes juntas
    name: z.string().min(1).max(60),
    currentPassword: z.string().min(1).max(200)
  })
  .strict();
const revealBody = z.object({ contractId: z.string().trim().min(1).max(64), currentPassword: z.string().min(1).max(200) }).strict();
const claimBody = z
  .object({
    agentId: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
    max: z.number().int().min(1).max(10).default(3),
    // sinal de vida do agente: modo seguro ligado e versao
    dryRun: z.boolean().optional(),
    version: z.string().max(32).optional(),
    /** Espera longa: segura a resposta ate chegar tarefa (maximo 20 s). */
    waitMs: z.number().int().min(0).max(20_000).optional()
  })
  .strict();
const confirmBody = z.object({ connected: z.boolean() }).strict();
const inventoryBody = z
  .object({
    agentId: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
    entries: z
      .array(
        z
          .object({
            contractId: z.string().regex(/^\d{1,12}$/),
            vendor: z.string().max(32).nullable(),
            model: z.string().max(64).nullable(),
            management: z.enum(["available", "offline", "unsupported", "requires_validation", "unreachable", "not_identified"]),
            certSubject: z.string().max(120).nullable().optional(),
            certFp: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional()
          })
          .strict()
      )
      .min(1)
      .max(200)
  })
  .strict();
const jobParams = z.object({ jobId: z.string().uuid() });
const staffPasswordBody = z
  .object({ contrato: z.string().regex(/^\d{1,12}$/), senha: z.string().min(1).max(200), por: z.string().max(80).optional() })
  .strict();
const staffNameBody = z.object({ contrato: z.string().regex(/^\d{1,12}$/), nome: z.string().min(1).max(60), por: z.string().max(80).optional() }).strict();
const staffConfirmBody = z.object({ conectou: z.boolean() }).strict();

/**
 * "Gerenciar meu Wi-Fi" na Central do Assinante.
 * - Cliente: so informa o CONTRATO (conferido contra a sessao). IP, porta, roteador e credenciais nunca vem do navegador.
 * - Agente interno (server/router-agent): busca as tarefas e devolve o resultado, com token proprio (ROUTER_AGENT_TOKEN).
 */
export async function registerRouterWifiRoutes(app: FastifyInstance, container: AppContainer) {
  const service = container.routerWifiService;

  /** Para a tela decidir se oferece a troca (sem criar tarefa nem consultar o roteador). */
  app.get("/api/customer/wifi/availability", async (request) => {
    const auth = requireAuth(request);
    const { contractId } = parseQuery(contractQuery, request.query);
    return service.availability(auth.customerId, contractId);
  });

  app.get("/api/customer/wifi/status", async (request) => {
    const auth = requireAuth(request);
    const { contractId } = parseQuery(contractQuery, request.query);
    return service.status(auth.customerId, contractId);
  });

  app.get("/api/customer/wifi/networks", async (request) => {
    const auth = requireAuth(request);
    const { contractId } = parseQuery(contractQuery, request.query);
    return service.networks(auth.customerId, contractId);
  });

  app.post("/api/customer/wifi/password", async (request, reply) => {
    const auth = requireAuth(request);
    const body = parseBody(changeBody, request.body);
    const job = await service.changePassword({
      customerId: auth.customerId,
      cpfHash: auth.cpfHash,
      ip: request.ip,
      contractId: body.contractId,
      newPassword: body.newPassword,
      currentPassword: body.currentPassword
    });
    // Registro sem a senha: so o fato, o contrato e as redes.
    request.log.info({ tag: "ROUTER_WIFI", jobId: job.id, contractId: body.contractId, bands: "2.4GHz,5GHz" }, "[ROUTER_WIFI] troca de senha pedida");
    await container.centralActivityService.safeRecordAuthenticated({
      auth,
      request,
      eventType: "CUSTOM",
      page: "internet",
      contractId: body.contractId,
      metadata: { action: "WIFI_PASSWORD_CHANGE", bands: "2.4GHz,5GHz" }
    });
    reply.code(202);
    return { job };
  });

  /** Troca o NOME do Wi-Fi (sempre as duas redes, mantendo 2.4 e 5G no final). */
  app.post("/api/customer/wifi/name", async (request, reply) => {
    const auth = requireAuth(request);
    const body = parseBody(nameBody, request.body);
    const job = await service.changeName({ customerId: auth.customerId, cpfHash: auth.cpfHash, ip: request.ip, contractId: body.contractId, name: body.name, currentPassword: body.currentPassword });
    request.log.info({ tag: "ROUTER_WIFI", jobId: job.id, contractId: body.contractId }, "[ROUTER_WIFI] troca de nome pedida");
    await container.centralActivityService.safeRecordAuthenticated({
      auth,
      request,
      eventType: "CUSTOM",
      page: "internet",
      contractId: body.contractId,
      metadata: { action: "WIFI_NAME_CHANGE" }
    });
    reply.code(202);
    return { job };
  });

  /** Historico das ultimas trocas (senha e nome). Nunca traz senha. */
  app.get("/api/customer/wifi/history", async (request) => {
    const auth = requireAuth(request);
    const { contractId } = parseQuery(contractQuery, request.query);
    return service.history(auth.customerId, contractId);
  });

  /** Mostra a ultima senha definida pela Central. Exige a senha da Central de novo; nunca vai para cache nem para o log. */
  app.post("/api/customer/wifi/last-password", async (request, reply) => {
    const auth = requireAuth(request);
    const body = parseBody(revealBody, request.body);
    const out = await service.revealLastPassword({ customerId: auth.customerId, cpfHash: auth.cpfHash, contractId: body.contractId, currentPassword: body.currentPassword });
    reply.header("Cache-Control", "no-store");
    request.log.info({ tag: "ROUTER_WIFI", contractId: body.contractId }, "[ROUTER_WIFI] ultima senha exibida ao titular");
    await container.centralActivityService.safeRecordAuthenticated({
      auth,
      request,
      eventType: "CUSTOM",
      page: "internet",
      contractId: body.contractId,
      metadata: { action: "WIFI_PASSWORD_REVEAL" }
    });
    return out;
  });

  app.get("/api/customer/wifi/jobs/:jobId", async (request) => {
    const auth = requireAuth(request);
    const { jobId } = parseQuery(jobParams, request.params);
    return { job: await service.getJob(auth.customerId, jobId) };
  });

  /** "Conseguiu conectar?" -- sim fecha o pedido; nao abre o chamado (sem a senha). */
  app.post("/api/customer/wifi/jobs/:jobId/confirm", async (request) => {
    const auth = requireAuth(request);
    const { jobId } = parseQuery(jobParams, request.params);
    const body = parseBody(confirmBody, request.body);
    const out = await service.confirm({ customerId: auth.customerId, jobId, connected: body.connected });
    request.log.info({ tag: "ROUTER_WIFI", jobId, connected: body.connected, ticketOpened: out.ticketOpened }, "[ROUTER_WIFI] resposta do cliente");
    return out;
  });

  registerStaffRoutes(app, container);

  const token = container.config.routerWifi.agentToken;
  if (!token || token.length < 32) return;

  const requireAgent = (request: FastifyRequest) => {
    const header = request.headers.authorization;
    const provided = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!provided || !safeEqual(provided, token)) throw new AppError(401, "ROUTER_AGENT_TOKEN_REQUIRED", "Token ausente ou invalido.");
  };

  app.post("/api/internal/router-agent/claim", async (request) => {
    requireAgent(request);
    const body = parseBody(claimBody, request.body ?? {});
    return { jobs: await service.claim(body.agentId, body.max, { dryRun: body.dryRun, version: body.version, waitMs: body.waitMs }) };
  });

  /** Inventario so-leitura enviado pelo agente (fabricante/modelo por contrato, sem senha). */
  app.post("/api/internal/router-agent/inventory", async (request) => {
    requireAgent(request);
    const body = parseBody(inventoryBody, request.body);
    return { saved: await service.saveInventory(body.entries.map((e) => ({ ...e, certSubject: e.certSubject ?? null, certFp: e.certFp ?? null }))) };
  });

  app.post("/api/internal/router-agent/jobs/:jobId", async (request) => {
    requireAgent(request);
    const { jobId } = parseQuery(jobParams, request.params);
    return service.report(jobId, request.body);
  });
}

/**
 * Trocas pedidas pela EQUIPE no Workspace (aba Roteador do cliente), pelo chat interno com token proprio
 * (ROUTER_WIFI_STAFF_TOKEN). Mesma fila, mesmo agente e mesmo aviso ao cliente da Central. A senha nunca vai para o log.
 */
function registerStaffRoutes(app: FastifyInstance, container: AppContainer) {
  const staffToken = container.config.routerWifi.staffToken;
  if (!staffToken || staffToken.length < 32) return;
  const service = container.routerWifiService;
  const requireStaff = (request: FastifyRequest) => {
    const header = request.headers.authorization;
    const provided = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!provided || !safeEqual(provided, staffToken)) throw new AppError(401, "STAFF_TOKEN_REQUIRED", "Token ausente ou invalido.");
  };

  app.post("/api/integracoes/wifi/equipe/senha", async (request, reply) => {
    requireStaff(request);
    const body = parseBody(staffPasswordBody, request.body);
    const job = await service.staffChangePassword({ contractId: body.contrato, newPassword: body.senha, requestedBy: body.por });
    request.log.info({ tag: "ROUTER_WIFI", jobId: job.id, contractId: body.contrato, byStaff: true }, "[ROUTER_WIFI] troca de senha pedida pela equipe");
    reply.header("Cache-Control", "no-store");
    reply.code(202);
    return { job };
  });

  app.post("/api/integracoes/wifi/equipe/nome", async (request, reply) => {
    requireStaff(request);
    const body = parseBody(staffNameBody, request.body);
    const job = await service.staffChangeName({ contractId: body.contrato, name: body.nome, requestedBy: body.por });
    request.log.info({ tag: "ROUTER_WIFI", jobId: job.id, contractId: body.contrato, byStaff: true }, "[ROUTER_WIFI] troca de nome pedida pela equipe");
    reply.code(202);
    return { job };
  });

  app.get("/api/integracoes/wifi/equipe/tarefas/:jobId", async (request, reply) => {
    requireStaff(request);
    const { jobId } = parseQuery(jobParams, request.params);
    reply.header("Cache-Control", "no-store");
    return { job: await service.staffGetJob(jobId) };
  });

  app.post("/api/integracoes/wifi/equipe/tarefas/:jobId/conectou", async (request) => {
    requireStaff(request);
    const { jobId } = parseQuery(jobParams, request.params);
    const body = parseBody(staffConfirmBody, request.body);
    const out = await service.staffConfirm({ jobId, connected: body.conectou });
    request.log.info({ tag: "ROUTER_WIFI", jobId, connected: body.conectou, ticketOpened: out.ticketOpened, byStaff: true }, "[ROUTER_WIFI] resposta da equipe");
    return out;
  });
}
