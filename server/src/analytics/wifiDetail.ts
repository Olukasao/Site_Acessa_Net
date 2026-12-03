import type { QueryFn, Point } from "./marketingStats.js";

/** Horario de Brasilia (UTC-3, sem horario de verao) a partir de um ISO em UTC. */
const BR_OFFSET_MS = 3 * 3600_000;
const toBr = (iso: string) => new Date(new Date(iso).getTime() - BR_OFFSET_MS);
const pad = (n: number) => String(n).padStart(2, "0");
const brDay = (iso: string) => {
  const d = toBr(iso);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** "Maria da Silva" -> "Maria S.": a equipe nao recebe nome inteiro, e-mail nem telefone. */
export function abbreviateName(fullName: string) {
  const parts = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  return last ? `${parts[0]} ${last.charAt(0).toUpperCase()}.` : parts[0]!;
}

export interface WifiDetailSession {
  id: number;
  at: string;
  authorizedAt: string | null;
  status: string;
  ssid: string;
  antenna: string;
  /** Final do MAC do aparelho (4 ultimos caracteres), suficiente para reconhecer repeticao. */
  device: string;
  person: string;
  marketingOptIn: boolean;
  /** Quantas vezes essa pessoa ja pediu acesso, contando esta. */
  visitNumber: number;
}

export interface WifiDetail {
  generatedAt: string;
  timezone: "America/Sao_Paulo";
  range: { from: string; to: string };
  totals: {
    sessions: number;
    authorized: number;
    notAuthorized: number;
    uniquePeople: number;
    uniqueDevices: number;
    newPeople: number;
    returningPeople: number;
    sessionsToday: number;
    sessions7d: number;
    sessions30d: number;
    sessionsAllTime: number;
    peopleAllTime: number;
    marketingOptIn: number;
    averagePerDay: number;
    activeDays: number;
  };
  peakHour: { hour: number; sessions: number } | null;
  peakDay: { day: string; sessions: number } | null;
  firstSessionAt: string | null;
  lastSessionAt: string | null;
  byDay: Array<{ day: string; sessions: number; authorized: number; people: number }>;
  byHour: Point[];
  byWeekday: Point[];
  /** 7 linhas (domingo=0) x 24 colunas (hora de Brasilia). */
  heatmap: number[][];
  byAntenna: Point[];
  bySsid: Point[];
  byStatus: Point[];
  visitsPerPerson: Point[];
  sessions: WifiDetailSession[];
  truncated: boolean;
}

const MAX_ROWS = 20_000;
const LIST_LIMIT = 200;
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const STATUS: Record<string, string> = { pending: "Aguardando", authorized: "Liberada", expired: "Expirada", denied: "Negada" };

const tally = (values: string[], limit = 12): Point[] => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v || "—", (m.get(v || "—") ?? 0) + 1);
  return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, limit);
};

export interface WifiOfferLead {
  id: string;
  /** Dados do cadastro de quem aceitou receber ofertas (consentimento de marketing concedido). */
  name: string;
  email: string;
  phone: string;
  consentAt: string;
  registeredAt: string;
  ssid: string;
  visits: number;
  lastAccessAt: string | null;
}

export class WifiDetailRepository {
  constructor(private readonly run: QueryFn) {}

  private async rows(sql: string, params: Array<string | number> = []) {
    try {
      return await this.run(sql, params);
    } catch {
      return [];
    }
  }

  private async count(sql: string, params: Array<string | number> = []) {
    const [row] = await this.rows(sql, params);
    const n = Number(row?.value ?? 0);
    return Number.isFinite(n) ? n : 0;
  }

  async detail(range: { from: Date; to: Date }, now = new Date()): Promise<WifiDetail> {
    const p = [range.from.toISOString(), range.to.toISOString()];
    const rows = await this.rows(
      `SELECT s.id AS id, s.visitor_id AS visitor_id, s.client_mac AS client_mac, s.ap_mac AS ap_mac, s.ssid AS ssid, s.status AS status,
              s.created_at AS created_at, s.authorized_at AS authorized_at, v.full_name AS full_name, v.created_at AS visitor_created_at
       FROM wifi_sessions s LEFT JOIN wifi_visitors v ON v.id = s.visitor_id
       WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at ASC LIMIT ${MAX_ROWS}`,
      p
    );
    const optInRows = await this.rows(
      `SELECT c.visitor_id AS visitor_id, c.granted AS granted FROM wifi_consents c
       WHERE c.purpose = 'marketing' AND c.id = (SELECT MAX(c2.id) FROM wifi_consents c2 WHERE c2.visitor_id = c.visitor_id AND c2.purpose = 'marketing')`
    );
    const optIn = new Set(optInRows.filter((r) => Number(r.granted) === 1).map((r) => String(r.visitor_id)));

    // Quantas visitas cada pessoa ja tinha antes do periodo (para "visita numero N" e novos x recorrentes).
    const before = new Map<string, number>();
    for (const r of await this.rows(`SELECT visitor_id, COUNT(*) AS value FROM wifi_sessions WHERE created_at < ? GROUP BY visitor_id`, [p[0]!])) {
      before.set(String(r.visitor_id), Number(r.value));
    }

    const seen = new Map<string, number>();
    const people = new Set<string>();
    const devices = new Set<string>();
    const returning = new Set<string>();
    const dayMap = new Map<string, { sessions: number; authorized: number; people: Set<string> }>();
    const hours = Array.from({ length: 24 }, () => 0);
    const weekdays = Array.from({ length: 7 }, () => 0);
    const heatmap = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    const list: WifiDetailSession[] = [];
    let authorized = 0;

    for (const r of rows) {
      const at = String(r.created_at);
      const visitor = String(r.visitor_id);
      const br = toBr(at);
      const h = br.getUTCHours();
      const wd = br.getUTCDay();
      hours[h]!++;
      weekdays[wd]!++;
      heatmap[wd]![h]!++;
      const isAuth = Boolean(r.authorized_at);
      if (isAuth) authorized++;
      people.add(visitor);
      const mac = String(r.client_mac ?? "");
      if (mac) devices.add(mac.toLowerCase());
      const day = brDay(at);
      const d = dayMap.get(day) ?? { sessions: 0, authorized: 0, people: new Set<string>() };
      d.sessions++;
      if (isAuth) d.authorized++;
      d.people.add(visitor);
      dayMap.set(day, d);
      const n = (seen.get(visitor) ?? before.get(visitor) ?? 0) + 1;
      seen.set(visitor, n);
      if ((before.get(visitor) ?? 0) > 0) returning.add(visitor);
      list.push({
        id: Number(r.id),
        at,
        authorizedAt: r.authorized_at ? String(r.authorized_at) : null,
        status: STATUS[String(r.status)] ?? String(r.status ?? "—"),
        ssid: String(r.ssid ?? "") || "—",
        antenna: String(r.ap_mac ?? "") || "—",
        device: mac ? mac.replace(/[^0-9a-f]/gi, "").slice(-4).toLowerCase() : "—",
        person: abbreviateName(String(r.full_name ?? "")) || "—",
        marketingOptIn: optIn.has(visitor),
        visitNumber: n
      });
    }

    const byDay = [...dayMap]
      .map(([day, v]) => ({ day, sessions: v.sessions, authorized: v.authorized, people: v.people.size }))
      .sort((a, b) => a.day.localeCompare(b.day));
    const maxHour = hours.reduce((best, v, i) => (v > hours[best]! ? i : best), 0);
    const peakDay = byDay.reduce<{ day: string; sessions: number } | null>((best, d) => (!best || d.sessions > best.sessions ? { day: d.day, sessions: d.sessions } : best), null);

    const brStartToday = (() => {
      const b = new Date(now.getTime() - BR_OFFSET_MS);
      return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) + BR_OFFSET_MS).toISOString();
    })();
    const [today, d7, d30, allTime, peopleAll] = await Promise.all([
      this.count("SELECT COUNT(*) AS value FROM wifi_sessions WHERE created_at >= ?", [brStartToday]),
      this.count("SELECT COUNT(*) AS value FROM wifi_sessions WHERE created_at >= ?", [new Date(now.getTime() - 7 * 86400000).toISOString()]),
      this.count("SELECT COUNT(*) AS value FROM wifi_sessions WHERE created_at >= ?", [new Date(now.getTime() - 30 * 86400000).toISOString()]),
      this.count("SELECT COUNT(*) AS value FROM wifi_sessions"),
      this.count("SELECT COUNT(*) AS value FROM wifi_visitors")
    ]);

    const perPerson = new Map<string, number>();
    for (const l of rows) perPerson.set(String(l.visitor_id), (perPerson.get(String(l.visitor_id)) ?? 0) + 1);
    const visitsPerPerson = tally([...perPerson.values()].map((n) => (n >= 4 ? "4 ou mais" : n === 1 ? "1 vez" : `${n} vezes`)));
    visitsPerPerson.sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));

    const days = Math.max(1, Math.round((range.to.getTime() - range.from.getTime()) / 86400000));
    return {
      generatedAt: now.toISOString(),
      timezone: "America/Sao_Paulo",
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      totals: {
        sessions: rows.length,
        authorized,
        notAuthorized: rows.length - authorized,
        uniquePeople: people.size,
        uniqueDevices: devices.size,
        newPeople: people.size - returning.size,
        returningPeople: returning.size,
        sessionsToday: today,
        sessions7d: d7,
        sessions30d: d30,
        sessionsAllTime: allTime,
        peopleAllTime: peopleAll,
        marketingOptIn: [...people].filter((v) => optIn.has(v)).length,
        averagePerDay: Math.round((rows.length / days) * 10) / 10,
        activeDays: byDay.length
      },
      peakHour: rows.length ? { hour: maxHour, sessions: hours[maxHour]! } : null,
      peakDay,
      firstSessionAt: rows[0] ? String(rows[0].created_at) : null,
      lastSessionAt: rows.length ? String(rows[rows.length - 1]!.created_at) : null,
      byDay,
      byHour: hours.map((value, i) => ({ label: pad(i), value })),
      byWeekday: weekdays.map((value, i) => ({ label: WEEKDAYS[i]!, value })),
      heatmap,
      byAntenna: tally(rows.map((r) => String(r.ap_mac ?? ""))),
      bySsid: tally(rows.map((r) => String(r.ssid ?? ""))),
      byStatus: tally(list.map((l) => l.status)),
      visitsPerPerson,
      sessions: list.slice(-LIST_LIMIT).reverse(),
      truncated: rows.length >= MAX_ROWS
    };
  }

  /** Quem aceitou receber promocoes e ofertas (consentimento de marketing mais recente = concedido). Com os dados de contato do cadastro (so quem aceitou). */
  async offerLeads(limit = 2000): Promise<{ total: number; items: WifiOfferLead[] }> {
    const rows = await this.rows(
      `SELECT v.id AS id, v.full_name AS full_name, v.email AS email, v.phone AS phone, v.created_at AS registered_at, c.created_at AS consent_at,
              (SELECT s.ssid FROM wifi_sessions s WHERE s.visitor_id = v.id ORDER BY s.id DESC LIMIT 1) AS ssid,
              (SELECT COUNT(*) FROM wifi_sessions s2 WHERE s2.visitor_id = v.id) AS visits,
              (SELECT MAX(s3.created_at) FROM wifi_sessions s3 WHERE s3.visitor_id = v.id) AS last_access
       FROM wifi_visitors v
       JOIN wifi_consents c ON c.visitor_id = v.id AND c.purpose = 'marketing'
         AND c.id = (SELECT MAX(c2.id) FROM wifi_consents c2 WHERE c2.visitor_id = v.id AND c2.purpose = 'marketing')
       WHERE c.granted = 1
       ORDER BY c.created_at DESC LIMIT ${Math.max(1, Math.min(5000, limit))}`
    );
    const items = rows.map((r) => ({
      id: String(r.id),
      name: String(r.full_name ?? "").trim(),
      email: String(r.email ?? "").trim(),
      phone: String(r.phone ?? "").trim(),
      consentAt: String(r.consent_at ?? ""),
      registeredAt: String(r.registered_at ?? ""),
      ssid: String(r.ssid ?? "") || "—",
      visits: Number(r.visits ?? 0),
      lastAccessAt: r.last_access ? String(r.last_access) : null
    }));
    return { total: items.length, items };
  }
}
