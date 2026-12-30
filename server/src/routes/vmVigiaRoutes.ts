import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContainer } from "../container.js";
import { AppError } from "../errors.js";
import { safeEqual } from "../security/hash.js";
import { parseBody } from "./validation.js";

const bodySchema = z
  .object({
    problemas: z
      .array(z.object({ id: z.string().trim().regex(/^[a-z0-9:_.-]{1,80}$/i), texto: z.string().trim().min(1).max(200) }).strict())
      .max(20),
    teste: z.boolean().optional()
  })
  .strict();

/**
 * "Estou vivo" do servidor do escritorio, um por minuto, com os problemas atuais (disco, servico parado, copia de
 * seguranca atrasada). Sistema a sistema, mesmo token do feed de marketing; so texto tecnico, nunca dado de cliente.
 * Ver src/vigia/vmVigia.ts.
 */
export async function registerVmVigiaRoutes(app: FastifyInstance, container: AppContainer) {
  const token = container.config.marketingFeed.token;
  if (!token) return;
  const feedToken: string = token;

  app.post("/api/integracoes/vigia/sinal", async (request, reply) => {
    const header = request.headers.authorization;
    const provided = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!provided || !safeEqual(provided, feedToken)) {
      throw new AppError(401, "FEED_TOKEN_REQUIRED", "Token ausente ou invalido.");
    }
    await container.persistentLimiter.consume("vigia_sinal:global", { limit: 20, windowMs: 60_000 });
    const input = parseBody(bodySchema, request.body);
    reply.header("Cache-Control", "no-store");
    // Sem o Telegram configurado nada e guardado: ao ligar, o primeiro sinal ja avisa o que estiver errado.
    if (!container.vmVigia) return { ok: true, celular: false };
    if (input.teste) return { ok: true, celular: true, enviado: await container.vmVigia.testar() };
    await container.vmVigia.sinal(input.problemas);
    return { ok: true, celular: true };
  });
}
