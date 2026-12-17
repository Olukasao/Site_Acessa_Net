import { describe, expect, it } from "vitest";
import { isProbablyFilePath } from "../src/app.js";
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
