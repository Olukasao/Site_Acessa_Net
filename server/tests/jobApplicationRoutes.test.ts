import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createContainer } from "../src/container.js";

function testContainer() {
  // Mesmo setup de adminMarketingRoutes.test.ts: SQLite em memoria, SGP so
  // "habilitado" pro container subir (nenhuma chamada real).
  return createContainer({
    env: "test",
    sqlitePath: ":memory:",
    sgp: { basicUsername: "test", basicPassword: "test" }
  });
}

const pdfBase64 = Buffer.from("%PDF-1.4\n% curriculo de teste\n").toString("base64");

function payload(overrides: Record<string, unknown> = {}) {
  return {
    name: "Maria da Silva",
    email: "maria@example.com",
    phone: "(11) 99999-0000",
    area: "Atendimento",
    message: "Tenho experiência com atendimento ao cliente.",
    file: { name: "curriculo.pdf", data: pdfBase64 },
    ...overrides
  };
}

describe("POST /api/careers/applications", () => {
  it("aceita um PDF sem login e grava no banco", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const response = await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload() });

    expect(response.statusCode).toBe(201);
    const id = response.json().id as number;
    const saved = await container.jobApplications.findById(id);
    expect(saved?.name).toBe("Maria da Silva");
    expect(saved?.status).toBe("novo");
    expect(saved?.fileMime).toBe("application/pdf");
    const file = await container.jobApplications.getFile(id);
    expect(file?.data.subarray(0, 4).toString()).toBe("%PDF");
    await app.close();
  });

  it("aceita DOCX de verdade, recusa DOC antigo e ZIP renomeado para .docx", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const send = (file: { name: string; bytes: Buffer }) =>
      app.inject({
        method: "POST",
        url: "/api/careers/applications",
        remoteAddress: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        payload: payload({ file: { name: file.name, data: file.bytes.toString("base64") } })
      });

    // DOCX = ZIP com partes em word/ (o nome da parte aparece no cabecalho do arquivo local).
    const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....word/document.xml....")]);
    const ok = await send({ name: "curriculo.docx", bytes: docx });
    expect(ok.statusCode).toBe(201);
    expect((await container.jobApplications.findById(ok.json().id as number))?.fileMime).toContain("wordprocessingml");

    // DOC antigo (OLE2) nao e mais aceito.
    const oleDoc = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(64)]);
    expect((await send({ name: "curriculo.doc", bytes: oleDoc })).statusCode).toBe(400);

    // ZIP qualquer renomeado para .docx: assinatura bate, mas nao tem word/.
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....fotos/ferias.jpg....")]);
    expect((await send({ name: "curriculo.docx", bytes: zip })).statusCode).toBe(400);
    await app.close();
  });

  it("recusa extensao nao permitida", async () => {
    const app = await buildApp(testContainer());
    const response = await app.inject({
      method: "POST",
      url: "/api/careers/applications",
      payload: payload({ file: { name: "virus.exe", data: pdfBase64 } })
    });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it("recusa arquivo cujo conteudo nao bate com a extensao", async () => {
    const app = await buildApp(testContainer());
    const response = await app.inject({
      method: "POST",
      url: "/api/careers/applications",
      payload: payload({ file: { name: "curriculo.pdf", data: Buffer.from("MZ executavel").toString("base64") } })
    });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it("recusa arquivo acima de 5 MB", async () => {
    const big = Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(5 * 1024 * 1024 + 10)]).toString("base64");
    const app = await buildApp(testContainer());
    const response = await app.inject({
      method: "POST",
      url: "/api/careers/applications",
      payload: payload({ file: { name: "curriculo.pdf", data: big } })
    });
    expect([400, 413]).toContain(response.statusCode);
    await app.close();
  });

  it("finge sucesso e nao grava quando o campo isca vem preenchido", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const response = await app.inject({
      method: "POST",
      url: "/api/careers/applications",
      payload: payload({ website: "http://spam.example" })
    });
    expect(response.statusCode).toBe(201);
    const list = await container.jobApplications.list({ page: 1, limit: 10 });
    expect(list.total).toBe(0);
    await app.close();
  });

  it("limita envios repetidos do mesmo IP", async () => {
    const app = await buildApp(testContainer());
    const codes: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload() });
      codes.push(response.statusCode);
    }
    expect(codes.slice(0, 3)).toEqual([201, 201, 201]);
    expect(codes[3]).toBe(429);
    await app.close();
  });
});

describe("rotas admin de curriculos", () => {
  it("exigem autenticacao de admin", async () => {
    const app = await buildApp(testContainer());
    for (const url of ["/admin/api/job-applications", "/admin/api/job-applications/summary", "/admin/api/job-applications/1/file"]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode).toBe(401);
    }
    await app.close();
  });
});

describe("download do curriculo", () => {
  async function tokenFor(app: Awaited<ReturnType<typeof buildApp>>, container: ReturnType<typeof testContainer>, role: "admin" | "editor" | "viewer" | "vendedor") {
    const { hashPassword } = await import("../src/security/hash.js");
    const email = `${role}@acessanet.test`;
    await container.adminUsers.create({ id: `adm_${role}`, email, name: `Admin ${role}`, passwordHash: await hashPassword("Senha-de-teste-123"), role });
    const response = await app.inject({ method: "POST", url: "/admin/api/auth/login", payload: { email, password: "Senha-de-teste-123" }, remoteAddress: `10.7.0.${role.length}` });
    expect(response.statusCode).toBe(200);
    return `Bearer ${response.json().accessToken as string}`;
  }

  it("so admin baixa, como anexo, e o download vai para a auditoria", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const created = await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload({ file: { name: "Currículo João.pdf", data: pdfBase64 } }) });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as number;

    const actions: string[] = [];
    const record = container.adminAuditLog.record.bind(container.adminAuditLog);
    container.adminAuditLog.record = async (input) => { actions.push(input.action); return record(input); };

    for (const role of ["editor", "viewer", "vendedor"] as const) {
      const denied = await app.inject({ method: "GET", url: `/admin/api/job-applications/${id}/download`, headers: { authorization: await tokenFor(app, container, role) } });
      expect(denied.statusCode).toBe(403);
    }
    expect(actions).not.toContain("DOWNLOAD_JOB_APPLICATION");

    const admin = await tokenFor(app, container, "admin");
    const ok = await app.inject({ method: "GET", url: `/admin/api/job-applications/${id}/download`, headers: { authorization: admin } });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["content-disposition"]).toContain("attachment;");
    expect(ok.headers["content-disposition"]).toContain(`filename*=UTF-8''${encodeURIComponent("Currículo João.pdf")}`);
    expect(ok.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect(actions).toContain("DOWNLOAD_JOB_APPLICATION");

    const missing = await app.inject({ method: "GET", url: "/admin/api/job-applications/999999/download", headers: { authorization: admin } });
    expect(missing.statusCode).toBe(404);
    await app.close();
  });
});

describe("exclusao de curriculo (LGPD)", () => {
  async function tokenFor(app: Awaited<ReturnType<typeof buildApp>>, container: ReturnType<typeof testContainer>, role: "admin" | "editor" | "vendedor") {
    const { hashPassword } = await import("../src/security/hash.js");
    const email = `del-${role}@acessanet.test`;
    await container.adminUsers.create({ id: `del_${role}`, email, name: `Admin ${role}`, passwordHash: await hashPassword("Senha-de-teste-123"), role });
    const response = await app.inject({ method: "POST", url: "/admin/api/auth/login", payload: { email, password: "Senha-de-teste-123" }, remoteAddress: `10.8.0.${role.length}` });
    expect(response.statusCode).toBe(200);
    return `Bearer ${response.json().accessToken as string}`;
  }

  it("so admin exclui; some de vez e a auditoria guarda so o numero", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const id = (await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload() })).json().id as number;

    const audits: Array<{ action: string; afterSnapshot?: Record<string, unknown> }> = [];
    const record = container.adminAuditLog.record.bind(container.adminAuditLog);
    container.adminAuditLog.record = async (input) => { audits.push(input); return record(input); };

    for (const role of ["editor", "vendedor"] as const) {
      const denied = await app.inject({ method: "DELETE", url: `/admin/api/job-applications/${id}`, headers: { authorization: await tokenFor(app, container, role) } });
      expect(denied.statusCode).toBe(403);
    }
    expect(await container.jobApplications.findById(id)).not.toBeNull();

    const admin = await tokenFor(app, container, "admin");
    const ok = await app.inject({ method: "DELETE", url: `/admin/api/job-applications/${id}`, headers: { authorization: admin } });
    expect(ok.statusCode).toBe(200);
    expect(await container.jobApplications.findById(id)).toBeNull();
    expect(await container.jobApplications.getFile(id)).toBeNull();
    const entry = audits.find((item) => item.action === "DELETE_JOB_APPLICATION");
    expect(entry?.afterSnapshot).toEqual({ applicationId: id });

    const again = await app.inject({ method: "DELETE", url: `/admin/api/job-applications/${id}`, headers: { authorization: admin } });
    expect(again.statusCode).toBe(404);
    await app.close();
  });

  it("limpeza automatica apaga so os mais antigos que o corte", async () => {
    const container = testContainer();
    const app = await buildApp(container);
    const oldId = (await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload(), remoteAddress: "10.8.1.1" })).json().id as number;
    const newId = (await app.inject({ method: "POST", url: "/api/careers/applications", payload: payload({ email: "joao@example.com" }), remoteAddress: "10.8.1.2" })).json().id as number;
    const db = (container.jobApplications as unknown as { db: { prepare(sql: string): { run(...args: unknown[]): unknown } } }).db;
    db.prepare("UPDATE job_applications SET created_at = ? WHERE id = ?").run("2024-01-10T12:00:00.000Z", oldId);

    const cut = new Date();
    cut.setUTCMonth(cut.getUTCMonth() - 12);
    expect(await container.jobApplications.purgeOlderThan(cut)).toBe(1);
    expect(await container.jobApplications.findById(oldId)).toBeNull();
    expect(await container.jobApplications.findById(newId)).not.toBeNull();
    await app.close();
  });
});
