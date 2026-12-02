import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "../src/auth/rateLimiter.js";
import { TermoAdesaoService, htmlToText, parseTermoResponse } from "../src/support/termoAdesaoService.js";

describe("htmlToText", () => {
  it("tira tags, scripts e entidades e mantem os paragrafos", () => {
    const t = htmlToText("<style>x{}</style><h1>TERMO</h1><p>Eu &amp; voc&ecirc;</p><script>alert(1)</script><p>Fim&nbsp;&#233;</p>");
    expect(t).not.toMatch(/alert|style|<|x\{\}/);
    expect(t).toContain("TERMO");
    expect(t).toContain("Eu & voc&ecirc;");
    expect(t.split("\n\n").length).toBeGreaterThanOrEqual(3);
  });
});

describe("parseTermoResponse", () => {
  it("HTML simples: disponivel e sem informacao de aceite", () => {
    const r = parseTermoResponse("3005", 200, "text/html", "<p>Clausula 1</p>");
    expect(r).toMatchObject({ available: true, accepted: null, text: "Clausula 1" });
  });
  it("JSON com campo de aceite", () => {
    const r = parseTermoResponse("3005", 200, "application/json", JSON.stringify({ termo: "<p>Texto</p>", aceito: "sim", data_aceite: "2026-12-01" }));
    expect(r).toMatchObject({ available: true, accepted: true, acceptedAt: "2026-12-01", text: "Texto" });
  });
  it("vazio ou 404: indisponivel", () => {
    expect(parseTermoResponse("1", 200, "text/html", "  ").available).toBe(false);
    expect(parseTermoResponse("1", 404, "text/html", "nao existe").available).toBe(false);
  });
});

describe("parseTermoResponse (formato real do SGP)", () => {
  it("aceite_status false = ainda nao aceitou", () => {
    const r = parseTermoResponse("3005", 200, "application/json", JSON.stringify({ aceite_status: false, aceite_data: "", html: "<html><head><title>T</title></head><body><p>Texto do termo</p></body></html>" }));
    expect(r).toMatchObject({ available: true, accepted: false, acceptedAt: null, text: "Texto do termo" });
  });
  it("aceite_status true com data = ja aceitou", () => {
    const r = parseTermoResponse("3005", 200, "application/json", JSON.stringify({ aceite_status: true, aceite_data: "2025-03-01 10:00", html: "<p>Termo</p>" }));
    expect(r).toMatchObject({ accepted: true, acceptedAt: "2025-03-01 10:00" });
  });
});

describe("TermoAdesaoService.accept", () => {
  const mk = (get: { status: number; body: string }, accept = { status: 200, body: "ok" }) => {
    const sgp = {
      getTermoAceite: vi.fn(async () => ({ contentType: "text/html", ...get })),
      acceptTermoAceite: vi.fn(async () => ({ contentType: "text/plain", ...accept }))
    };
    return { sgp, service: new TermoAdesaoService(sgp, new InMemoryRateLimiter()) };
  };

  it("aceita quando ha termo e registra no SGP", async () => {
    const { sgp, service } = mk({ status: 200, body: "<p>Termo</p>" });
    const r = await service.accept({ id: "3005" });
    expect(r.accepted).toBe(true);
    expect(sgp.acceptTermoAceite).toHaveBeenCalledWith("3005");
  });
  it("nao aceita sem termo", async () => {
    const { sgp, service } = mk({ status: 404, body: "" });
    await expect(service.accept({ id: "3005" })).rejects.toMatchObject({ code: "TERMO_NOT_AVAILABLE" });
    expect(sgp.acceptTermoAceite).not.toHaveBeenCalled();
  });
  it("nao repete aceite ja registrado", async () => {
    const { sgp, service } = mk({ status: 200, body: JSON.stringify({ termo: "T", aceito: true }) });
    await expect(service.accept({ id: "3005" })).rejects.toMatchObject({ code: "TERMO_ALREADY_ACCEPTED" });
    expect(sgp.acceptTermoAceite).not.toHaveBeenCalled();
  });
  it("erro do SGP no aceite vira erro, nao sucesso", async () => {
    const { service } = mk({ status: 200, body: "<p>T</p>" }, { status: 400, body: "erro" });
    await expect(service.accept({ id: "3005" })).rejects.toMatchObject({ code: "TERMO_ACCEPT_FAILED" });
  });
});

import { findSignatureRecords } from "../src/integrations/sgp/sgpClient.js";

describe("findSignatureRecords", () => {
  const termo = { id: 5, tipo: "Termo de Adesão", situacao: "Finalizado", finalizada: true, url_documento_assinado: "https://x/print/assinado/" };
  it("acha assinaturas em qualquer lugar do JSON, sem duplicar", () => {
    const r = findSignatureRecords({ contratos: [{ contratoId: 1, assinaturas: [termo, termo] }], outro: { lista: [{ id: 6, url_assinatura: "https://x/s/" }] } });
    expect(r.map((x) => x.id)).toEqual([5, 6]);
  });
  it("ignora objetos sem campos de assinatura", () => {
    expect(findSignatureRecords({ contratos: [{ id: 1, plano: "800" }] })).toEqual([]);
  });
});

import { mapRawSignature } from "../src/integrations/sgp/providers.js";

describe("mapRawSignature (formato real do SGP Sign)", () => {
  const raw = {
    status: [{ status: "Assinado Aguardando Validação", observacao: "x", data_cadastro: "30/11/2026 14:24:36" }],
    empresa: { data_assinatura: "", url_assinatura: "https://s.example/public/assinatura_eletronica/a/" },
    data_cadastro: "30/11/2026 11:57:15",
    id_documento: "db43b071",
    cliente: { data_assinatura: "30/11/2026 14:24:36", url_assinatura: "https://s.example/public/assinatura_eletronica/b/" },
    documento: { url_assinado: "", url_original: "https://s.example/public/assinatura_eletronica/db43b071/print/original/" },
    status_atual: "Assinado Aguardando Validação",
    tipo_documento: "Termo De Adesão"
  };
  it("aguardando validacao: o assinado ja existe e e montado a partir do original", () => {
    const s = mapRawSignature(raw, "42312");
    expect(s).toMatchObject({ id: "db43b071", title: "Termo De Adesão", status: "awaiting_validation", signedAt: "2026-11-30" });
    expect(s.documentUrl).toBe("https://s.example/public/assinatura_eletronica/db43b071/print/assinado/");
    expect(s.originalUrl).toContain("/print/original/");
    expect(s.signUrl).toBeUndefined();
  });
  it("cliente ainda nao assinou: sem link do assinado", () => {
    const s = mapRawSignature({ ...raw, status_atual: "Em Processamento", cliente: { data_assinatura: "", url_assinatura: "https://s.example/x/" } }, "42312");
    expect(s.status).toBe("pending");
    expect(s.documentUrl).toBeUndefined();
    expect(s.signUrl).toBe("https://s.example/x/");
  });
  it("validado: documento assinado disponivel", () => {
    const s = mapRawSignature({ ...raw, status_atual: "Finalizado", documento: { url_assinado: "https://s.example/p/print/assinado/", url_original: "" } }, "42312");
    expect(s.status).toBe("finished");
    expect(s.documentUrl).toContain("/print/assinado/");
  });
});
