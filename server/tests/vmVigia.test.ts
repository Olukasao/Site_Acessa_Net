import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createContainer } from "../src/container.js";
import { VmVigia, createTelegramSend, duracao } from "../src/vigia/vmVigia.js";

const MIN = 60_000;
let dir: string;
let t: number;
let enviados: string[];
let telegramOk: boolean;
const novo = () => new VmVigia({ dir, now: () => t, send: async (x) => (telegramOk ? (enviados.push(x), true) : false) });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vigia-"));
  t = Date.parse("2026-12-28T14:00:00-03:00");
  enviados = [];
  telegramOk = true;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("VmVigia", () => {
  it("nunca recebeu sinal: nao inventa queda", async () => {
    await novo().verificar();
    expect(enviados).toEqual([]);
  });

  it("avisa a queda uma vez so e depois a volta, mesmo com o processo reciclado no meio", async () => {
    await novo().sinal([]);
    t += 4 * MIN;
    await novo().verificar();
    expect(enviados).toEqual([]);
    t += 2 * MIN;
    await novo().verificar();
    t += 30 * MIN;
    await novo().verificar();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toContain("sem sinal há 6 min");
    expect(enviados[0]).toContain("28/12 14:00");

    t += 23 * MIN;
    await novo().sinal([]);
    await novo().sinal([]);
    expect(enviados).toHaveLength(2);
    expect(enviados[1]).toContain("voltou");
    expect(enviados[1]).toContain("59 min");
  });

  it("dois processos ao mesmo tempo mandam um aviso so", async () => {
    await novo().sinal([]);
    t += 10 * MIN;
    await Promise.all([novo().verificar(), novo().verificar(), novo().verificar()]);
    expect(enviados).toHaveLength(1);
  });

  it("Telegram fora: tenta de novo em vez de perder o aviso", async () => {
    await novo().sinal([]);
    t += 10 * MIN;
    telegramOk = false;
    await novo().verificar();
    telegramOk = true;
    t += MIN;
    await novo().verificar();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toContain("há 11 min");
    telegramOk = false;
    await novo().sinal([]);
    telegramOk = true;
    await novo().sinal([]);
    expect(enviados).toHaveLength(2);
    expect(enviados[1]).toContain("voltou");
  });

  it("avisa so o que mudou nos problemas", async () => {
    const disco = { id: "disco", texto: "Disco com 92% usado" };
    await novo().sinal([disco]);
    await novo().sinal([{ ...disco, texto: "Disco com 93% usado" }]);
    expect(enviados).toHaveLength(1);
    await novo().sinal([]);
    expect(enviados).toHaveLength(2);
    expect(enviados[1]).toContain("Resolvido");
  });

  it("duracao em portugues", () => {
    expect([duracao(20_000), duracao(59 * MIN), duracao(60 * MIN), duracao(142 * MIN), duracao(39 * 60 * MIN), duracao(72 * 60 * MIN)]).toEqual(["1 min", "59 min", "1 h", "2 h 22 min", "39 h", "3 dias"]);
  });
});

describe("createTelegramSend", () => {
  it("sem token ou sem destinatario fica desligado; erro nao vaza o token", async () => {
    expect(createTelegramSend({ botToken: undefined, chatIds: ["1"] })).toBeNull();
    expect(createTelegramSend({ botToken: "x", chatIds: [] })).toBeNull();
    const falha = createTelegramSend({ botToken: "segredo", chatIds: ["1"] }, async () => { throw new Error("segredo"); });
    await expect(falha!("oi")).resolves.toBe(false);
  });
});

describe("POST /api/integracoes/vigia/sinal", () => {
  const TOKEN = "t".repeat(40);
  const montar = (token?: string) =>
    createContainer({ env: "test", sqlitePath: ":memory:", sgp: { enabled: true, basicUsername: "test", basicPassword: "test" }, marketingFeed: { token } });
  const post = (app: Awaited<ReturnType<typeof buildApp>>, payload: object, token = TOKEN) =>
    app.inject({ method: "POST", url: "/api/integracoes/vigia/sinal", headers: { authorization: `Bearer ${token}` }, payload });

  it("nao existe sem token, recusa token errado e corpo estranho", async () => {
    const sem = await buildApp(montar(undefined));
    expect((await post(sem, { problemas: [] })).statusCode).toBe(404);
    await sem.close();
    const app = await buildApp(montar(TOKEN));
    expect((await post(app, { problemas: [] }, "x".repeat(40))).statusCode).toBe(401);
    expect((await post(app, { problemas: [{ id: "a", texto: "b", cpf: "1" }] })).statusCode).toBe(400);
    const r = await post(app, { problemas: [] });
    expect(r.json()).toEqual({ ok: true, celular: false });
    await app.close();
  });

  it("com o Telegram ligado, guarda o sinal e manda o teste", async () => {
    const c = montar(TOKEN);
    c.vmVigia = novo();
    const app = await buildApp(c);
    expect((await post(app, { problemas: [] })).json()).toEqual({ ok: true, celular: true });
    expect(fs.existsSync(path.join(dir, "sinal.json"))).toBe(true);
    expect((await post(app, { problemas: [], teste: true })).json()).toEqual({ ok: true, celular: true, enviado: true });
    expect(enviados[0]).toContain("Teste");
    await app.close();
  });
});
