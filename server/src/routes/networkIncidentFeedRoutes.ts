import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContainer } from "../container.js";
import { AppError } from "../errors.js";
import { safeEqual } from "../security/hash.js";
import { PUSHED_INCIDENT_SOURCE } from "../repositories/networkIncidentRepository.js";
import { parseBody } from "./validation.js";

const MAX_QUEDAS = 50;
const MAX_CONTRATOS = 3000;

const quedaSchema = z
  .object({
    id: z.string().trim().regex(/^[a-z0-9:_-]{3,120}$/i),
    tipo: z.enum(["cto", "bairro"]),
    inicio: z.string().datetime({ offset: true }).nullable().optional(),
    contratos: z.array(z.string().trim().regex(/^\d{1,20}$/)).min(1).max(MAX_CONTRATOS)
  })
  .strict();

const bodySchema = z
  .object({
    quedas: z.array(quedaSchema).max(MAX_QUEDAS)
  })
  .strict();

/**
 * Quedas em massa por caixa (CTO) ou bairro detectadas pelo chat interno (que ja acompanha a OLT Cloud
 * para o Workspace). O chat manda a lista COMPLETA das quedas ativas a cada minuto; o que sumiu da lista
 * e encerrado, e o que parar de ser atualizado deixa de valer sozinho (PUSHED_INCIDENT_TTL_MS).
 * Com isso o cartao "instabilidade na sua regiao" da Central e do app aparece para os contratos afetados.
 *
 * Sistema a sistema, mesmo token do feed de marketing. So recebe contrato (numero) -- nunca nome,
 * endereco ou coordenada do cliente. Sem MARKETING_FEED_TOKEN a rota nem existe.
 */
export async function registerNetworkIncidentFeedRoutes(app: FastifyInstance, container: AppContainer) {
  const token = container.config.marketingFeed.token;
  if (!token) return;
  const feedToken: string = token;

  app.put("/api/integracoes/rede/quedas", async (request, reply) => {
    const header = request.headers.authorization;
    const provided = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!provided || !safeEqual(provided, feedToken)) {
      throw new AppError(401, "FEED_TOKEN_REQUIRED", "Token ausente ou invalido.");
    }
    await container.persistentLimiter.consume("rede_quedas:global", { limit: 20, windowMs: 60_000 });

    const input = parseBody(bodySchema, request.body);
    const ids: string[] = [];
    for (const queda of input.quedas) {
      const externalAlertId = `ws:${queda.id}`;
      const contracts = [...new Set(queda.contratos)];
      ids.push(externalAlertId);
      await container.networkIncidents.upsertActive({
        externalAlertId,
        source: PUSHED_INCIDENT_SOURCE,
        type: queda.tipo === "cto" ? "CTO_OUTAGE" : "AREA_OUTAGE",
        oltId: null,
        oltName: null,
        slot: null,
        pon: null,
        ponId: null,
        startedAt: queda.inicio ?? null,
        affectedDevicesCount: contracts.length,
        totalDevicesCount: null,
        mappedContractsCount: contracts.length,
        unmappedEquipmentCount: 0,
        mappingStatus: "OK",
        contracts
      });
    }
    await container.networkIncidents.resolveMissing(ids, PUSHED_INCIDENT_SOURCE);

    reply.header("Cache-Control", "no-store");
    return { ok: true, ativas: ids.length };
  });
}
