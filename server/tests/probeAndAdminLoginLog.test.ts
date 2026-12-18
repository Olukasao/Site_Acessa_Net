import { describe, expect, it } from "vitest";
import { isProbablyFilePath, isRetiredAdminPath } from "../src/app.js";
import { maskLoginEmail } from "../src/routes/adminAuthRoutes.js";

describe("isProbablyFilePath", () => {
  it("marca caminhos de arquivo que robos procuram", () => {
    for (const url of [
      "/.env",
      "/.git/config",
      "/data/auth.sqlite",
      "/backups.zip",
      "/wp-login.php",
      "/wp-admin/",
      "/cgi-bin/x",
      "/secrets.json",
      "/var/run/secrets/kubernetes.io/serviceaccount/token?raw",
      "/.well-known/x"
    ]) {
      expect(isProbablyFilePath(url), url).toBe(true);
    }
  });

  it("deixa as rotas do site irem para o index.html", () => {
    for (const url of ["/", "/planos", "/cliente", "/cliente/guia-wifi", "/admin/clientes", "/contratar?plano=500.mega", "/trabalhe-conosco#vagas"]) {
      expect(isProbablyFilePath(url), url).toBe(false);
    }
  });
});

describe("maskLoginEmail", () => {
  it("guarda so o comeco e o dominio", () => {
    expect(maskLoginEmail(" Lucas@AcessaNet.com.br ")).toBe("lu***@acessanet.com.br");
    expect(maskLoginEmail("a@x.com")).toBe("a***@x.com");
    expect(maskLoginEmail("senhasemarroba")).toBe("se***");
  });
});

describe("isRetiredAdminPath", () => {
  it("o painel antigo em /admin vira 404; /bastidores e a API seguem", () => {
    for (const url of ["/admin", "/admin/", "/admin/login", "/admin/contratacoes?x=1", "/ADMIN"]) expect(isRetiredAdminPath(url), url).toBe(true);
    for (const url of ["/bastidores", "/bastidores/contratacoes", "/admin/api/auth/login", "/administrativo-x", "/"]) expect(isRetiredAdminPath(url), url).toBe(false);
  });
});

describe("GET /api/integracoes/seguranca/admin-login-falhas", () => {
  const FEED = "feed-token-de-teste-1234567890";
  async function app() {
    const { buildApp } = await import("../src/app.js");
    const { createContainer } = await import("../src/container.js");
    return buildApp(createContainer({ env: "test", sqlitePath: ":memory:", sgp: { basicUsername: "t", basicPassword: "t" }, contractFeed: { token: FEED } } as never));
  }

  it("exige o token do feed", async () => {
    const a = await app();
    expect((await a.inject({ method: "GET", url: "/api/integracoes/seguranca/admin-login-falhas" })).statusCode).toBe(401);
    await a.close();
  });

  it("devolve cada login recusado depois do id informado, sem senha", async () => {
    const a = await app();
    const auth = { authorization: `Bearer ${FEED}` };
    const inicio = (await a.inject({ method: "GET", url: "/api/integracoes/seguranca/admin-login-falhas", headers: auth })).json();
    expect(inicio.items).toEqual([]);

    const login = await a.inject({
      method: "POST",
      url: "/admin/api/auth/login",
      headers: { "x-forwarded-for": "203.0.113.9" },
      payload: { email: "invasor@exemplo.com", password: "senha-secreta-1" }
    });
    expect(login.statusCode).toBe(401);

    const res = await a.inject({ method: "GET", url: `/api/integracoes/seguranca/admin-login-falhas?depois=${inicio.ultimoId}`, headers: auth });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ bloqueado: false, email: "in***@exemplo.com", emailExiste: false });
    expect(typeof body.items[0].ip).toBe("string");
    expect(JSON.stringify(body)).not.toContain("senha-secreta-1");
    expect(body.ultimoId).toBe(body.items[0].id);

    const depois = (await a.inject({ method: "GET", url: `/api/integracoes/seguranca/admin-login-falhas?depois=${body.ultimoId}`, headers: auth })).json();
    expect(depois.items).toEqual([]);
    await a.close();
  });
});

describe("admin-login-falhas?recentes", () => {
  it("lista as mais recentes primeiro", async () => {
    const { buildApp } = await import("../src/app.js");
    const { createContainer } = await import("../src/container.js");
    const FEED = "feed-token-de-teste-1234567890";
    const a = await buildApp(createContainer({ env: "test", sqlitePath: ":memory:", sgp: { basicUsername: "t", basicPassword: "t" }, contractFeed: { token: FEED } } as never));
    for (const email of ["um@x.com", "dois@x.com"]) {
      await a.inject({ method: "POST", url: "/admin/api/auth/login", payload: { email, password: "errada-123" } });
    }
    const body = (await a.inject({ method: "GET", url: "/api/integracoes/seguranca/admin-login-falhas?recentes=10", headers: { authorization: `Bearer ${FEED}` } })).json();
    expect(body.items.map((i: { email: string }) => i.email)).toEqual(["do***@x.com", "um***@x.com"]);
    await a.close();
  });
});
