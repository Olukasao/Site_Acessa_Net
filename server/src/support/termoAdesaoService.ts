import { AppError } from "../errors.js";
import type { SgpUraClient } from "../integrations/sgp/sgpClient.js";
import type { InMemoryRateLimiter, RateLimitRule } from "../auth/rateLimiter.js";
import type { ContractSummary } from "../types.js";

const ACCEPT_RATE_LIMIT: RateLimitRule = { limit: 3, windowMs: 60_000 };
const MAX_TEXT_CHARS = 200_000;

export interface TermoAdesao {
  contractId: string;
  /** false quando o SGP nao tem termo para este contrato (nao ha o que aceitar). */
  available: boolean;
  /** true/false quando o SGP informa; null quando a resposta nao diz (nao presumimos). */
  accepted: boolean | null;
  acceptedAt: string | null;
  /** Texto puro (nunca HTML): a tela mostra como texto, sem risco de script vindo do SGP. */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML -> texto puro, preservando quebras de paragrafo/linha. */
export function htmlToText(input: string): string {
  return input
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|section)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const YES = new Set(["1", "true", "sim", "s", "aceito", "aceite"]);

/** Interpreta a resposta do SGP (a doc nao mostra o corpo): JSON com campos conhecidos, ou HTML/texto. */
export function parseTermoResponse(contractId: string, status: number, contentType: string, body: string): TermoAdesao {
  const empty: TermoAdesao = { contractId, available: false, accepted: null, acceptedAt: null, text: "" };
  if (status === 404 || !body.trim()) return empty;

  let text = body;
  let accepted: boolean | null = null;
  let acceptedAt: string | null = null;
  const trimmed = body.trim();
  if (/json/i.test(contentType) || trimmed.startsWith("{")) {
    try {
      const json = JSON.parse(trimmed) as Record<string, unknown>;
      const pick = (keys: string[]) => {
        for (const k of keys) if (typeof json[k] === "string" && (json[k] as string).trim()) return json[k] as string;
        return "";
      };
      text = pick(["termo", "texto", "conteudo", "html", "termoaceite", "termo_aceite", "msg", "mensagem"]);
      // Resposta real do SGP (conferida em 02/12/2026): aceite_status (bool), aceite_data, aceite_ip, aceite_metodo, aceite_hash, html.
      const flag = json["aceite_status"] ?? json["aceito"] ?? json["aceite"] ?? json["ja_aceitou"];
      if (flag !== undefined && flag !== null && flag !== "") accepted = YES.has(String(flag).trim().toLowerCase());
      const when = pick(["aceite_data", "data_aceite", "dataaceite", "aceito_em"]);
      acceptedAt = when || null;
      if (acceptedAt && accepted === null) accepted = true;
    } catch {
      text = body;
    }
  }
  const plain = htmlToText(text).slice(0, MAX_TEXT_CHARS);
  if (!plain) return empty;
  return { contractId, available: true, accepted, acceptedAt, text: plain };
}

export class TermoAdesaoService {
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly sgp: Pick<SgpUraClient, "getTermoAceite" | "acceptTermoAceite">,
    private readonly rateLimiter: InMemoryRateLimiter
  ) {}

  async get(contract: Pick<ContractSummary, "id">): Promise<TermoAdesao> {
    const r = await this.sgp.getTermoAceite(contract.id);
    return parseTermoResponse(contract.id, r.status, r.contentType, r.body);
  }

  /** Registra o aceite no SGP. So aceita se existe termo e ele ainda nao foi aceito (quando o SGP informa). */
  async accept(contract: Pick<ContractSummary, "id">): Promise<{ accepted: true; acceptedAt: string }> {
    const key = `termo-aceite:${contract.id}`;
    this.rateLimiter.consume(key, ACCEPT_RATE_LIMIT);
    if (this.inFlight.has(key)) throw new AppError(409, "TERMO_IN_PROGRESS", "O aceite ja esta sendo registrado.");
    this.inFlight.add(key);
    try {
      const atual = await this.get(contract);
      if (!atual.available) throw new AppError(404, "TERMO_NOT_AVAILABLE", "Nao ha termo de adesao disponivel para este contrato.");
      if (atual.accepted === true) throw new AppError(409, "TERMO_ALREADY_ACCEPTED", "Este termo ja foi aceito.");
      const r = await this.sgp.acceptTermoAceite(contract.id);
      if (r.status < 200 || r.status >= 300) {
        throw new AppError(502, "TERMO_ACCEPT_FAILED", "O sistema nao registrou o aceite. Tente novamente em instantes.", { upstreamStatus: r.status });
      }
      return { accepted: true, acceptedAt: new Date().toISOString() };
    } finally {
      this.inFlight.delete(key);
    }
  }
}
