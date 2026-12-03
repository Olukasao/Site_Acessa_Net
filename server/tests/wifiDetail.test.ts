import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { WifiDetailRepository, abbreviateName } from "../src/analytics/wifiDetail.js";

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE wifi_visitors (id TEXT PRIMARY KEY, full_name TEXT, email TEXT, phone TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE wifi_consents (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, purpose TEXT, granted INTEGER, version TEXT, created_at TEXT);
    CREATE TABLE wifi_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, username TEXT, password_hash TEXT, ap_mac TEXT, client_mac TEXT, ssid TEXT, status TEXT, expires_at TEXT, authorized_at TEXT, created_at TEXT);
  `);
  db.prepare("INSERT INTO wifi_visitors VALUES ('a','Maria da Silva','m@x.com','11999999999','2026-11-18T13:00:00.000Z','')").run();
  db.prepare("INSERT INTO wifi_visitors VALUES ('b','Joao','j@x.com','11888888888','2026-12-02T13:00:00.000Z','')").run();
  db.prepare("INSERT INTO wifi_consents (visitor_id,purpose,granted,version,created_at) VALUES ('a','marketing',1,'1','')").run();
  const s = db.prepare("INSERT INTO wifi_sessions (visitor_id,username,password_hash,ap_mac,client_mac,ssid,status,expires_at,authorized_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
  // 18/11 10:00 em Brasilia = 13:00Z (antes do periodo consultado)
  s.run("a", "u1", "h", "ap1", "aa:bb:cc:dd:ee:01", "Rede", "authorized", "", "x", "2026-11-18T13:00:00.000Z");
  // 02/12 22:30 em Brasilia = 01:30Z de 03/12 -> conta no dia 02 e na hora 22
  s.run("a", "u2", "h", "ap1", "aa:bb:cc:dd:ee:01", "Rede", "authorized", "", "x", "2026-12-03T01:30:00.000Z");
  s.run("b", "u3", "h", "ap1", "aa:bb:cc:dd:ee:02", "Rede", "pending", "", null, "2026-12-02T14:00:00.000Z");
  return new WifiDetailRepository(async (sql, params) => db.prepare(sql).all(...params) as Array<Record<string, unknown>>);
}

describe("WifiDetailRepository", () => {
  it("abrevia o nome", () => {
    expect(abbreviateName("Maria da Silva")).toBe("Maria S.");
    expect(abbreviateName("Joao")).toBe("Joao");
  });

  it("agrega em horario de Brasilia e separa novos de recorrentes", async () => {
    const repo = setup();
    const d = await repo.detail({ from: new Date("2026-12-01T03:00:00.000Z"), to: new Date("2026-12-04T03:00:00.000Z") }, new Date("2026-12-03T12:00:00.000Z"));
    expect(d.totals.sessions).toBe(2);
    expect(d.totals.authorized).toBe(1);
    expect(d.totals.uniquePeople).toBe(2);
    expect(d.totals.returningPeople).toBe(1);
    expect(d.totals.newPeople).toBe(1);
    expect(d.totals.sessionsAllTime).toBe(3);
    expect(d.byHour[22]?.value).toBe(1);
    expect(d.byHour[11]?.value).toBe(1);
    expect(d.byDay.map((x) => x.day)).toEqual(["2026-12-02"]);
    expect(d.sessions[0]?.person).toBe("Maria S.");
    expect(d.sessions[0]?.visitNumber).toBe(2);
    expect(d.sessions[0]?.device).toBe("ee01");
    expect(JSON.stringify(d)).not.toMatch(/@x\.com|1199999|1188888/);
  });

  it("lista quem aceitou ofertas, com contato", async () => {
    const repo = setup();
    const r = await repo.offerLeads();
    expect(r.total).toBe(1);
    expect(r.items[0]?.name).toBe("Maria da Silva");
    expect(r.items[0]?.visits).toBe(2);
    expect(r.items[0]?.email).toBe("m@x.com");
    expect(r.items[0]?.phone).toBe("11999999999");
    // quem nao aceitou nao aparece
    expect(JSON.stringify(r)).not.toMatch(/j@x\.com/);
  });

  it("sem tabelas devolve zeros", async () => {
    const repo = new WifiDetailRepository(async () => { throw new Error("no such table"); });
    const d = await repo.detail({ from: new Date("2026-12-01"), to: new Date("2026-12-02") });
    expect(d.totals.sessions).toBe(0);
    expect(d.peakHour).toBeNull();
  });
});
