import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppContainer } from "../container.js";
import { AppError } from "../errors.js";
import { requireAdminAuth } from "../auth/adminAuthenticate.js";
import { parseBody } from "./validation.js";
import { sha256 } from "../security/hash.js";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12, "Use pelo menos 12 caracteres.").max(128)
});

const changeEmailSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newEmail: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido.").max(254))
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(4096)
});

function clientIp(request: FastifyRequest) {
  return request.ip || "unknown";
}

function userAgent(request: FastifyRequest) {
  const value = request.headers["user-agent"];
  return Array.isArray(value) ? value[0] : value;
}

function clientIpHash(request: FastifyRequest) {
  return sha256(clientIp(request));
}

/**
 * E-mail digitado numa tentativa de login que falhou, mascarado: guarda o
 * bastante para reconhecer quem era ("lu***@acessanet.com.br") sem gravar
 * por inteiro algo que pode ser, por engano, a propria senha.
 */
export function maskLoginEmail(raw: string) {
  const value = raw.trim().toLowerCase().slice(0, 200);
  const at = value.lastIndexOf("@");
  if (at <= 0) return `${value.slice(0, 2)}***`;
  return `${value.slice(0, Math.min(2, at))}***${value.slice(at)}`;
}

export async function registerAdminAuthRoutes(app: FastifyInstance, container: AppContainer) {
  app.post("/admin/api/auth/login", async (request) => {
    const body = parseBody(loginSchema, request.body);
    let result;
    try {
      result = await container.adminAuthService.login({
        email: body.email,
        password: body.password,
        ip: clientIp(request),
        userAgent: userAgent(request)
      });
    } catch (error) {
      // Tentativa errada ou bloqueada no Admin: deixa rastro (IP, e-mail mascarado,
      // se o e-mail existe) para dar para investigar depois. Nunca a senha.
      if (error instanceof AppError && (error.statusCode === 401 || error.statusCode === 429)) {
        const blocked = error.statusCode === 429;
        const known = await container.adminUsers.findByEmail(body.email).catch(() => null);
        const emailMasked = maskLoginEmail(body.email);
        request.log.warn(
          { securityEvent: blocked ? "ADMIN_LOGIN_BLOCKED" : "ADMIN_LOGIN_FAILED", ip: clientIp(request), emailMasked, emailExists: Boolean(known) },
          "Admin login recusado"
        );
        await container.adminAuditLog
          .record({
            adminUserId: known?.id ?? null,
            adminEmail: emailMasked,
            action: blocked ? "ADMIN_LOGIN_BLOCKED" : "ADMIN_LOGIN_FAILED",
            ipHash: clientIpHash(request),
            userAgent: userAgent(request),
            afterSnapshot: { emailExists: Boolean(known) }
          })
          .catch(() => undefined);
      }
      throw error;
    }
    await container.adminAuditLog.record({
      adminUserId: result.admin.id,
      adminEmail: result.admin.email,
      action: "ADMIN_LOGIN",
      ipHash: clientIpHash(request),
      userAgent: userAgent(request),
      afterSnapshot: { role: result.admin.role }
    });
    return result;
  });

  app.post("/admin/api/auth/refresh", async (request) => {
    const body = parseBody(refreshSchema, request.body);
    return container.adminAuthService.refresh(body.refreshToken);
  });

  app.post("/admin/api/auth/logout", async (request) => {
    const admin = requireAdminAuth(request);
    const record = await container.adminUsers.findById(admin.adminUserId);
    await container.adminAuditLog.record({
      adminUserId: admin.adminUserId,
      adminEmail: record?.email ?? null,
      action: "ADMIN_LOGOUT",
      ipHash: clientIpHash(request),
      userAgent: userAgent(request)
    });
    await container.adminAuthService.logout(admin.adminUserId, admin.sessionId);
    return { ok: true };
  });

  app.post("/admin/api/auth/change-password", async (request) => {
    const admin = requireAdminAuth(request);
    const body = parseBody(changePasswordSchema, request.body);
    await container.adminAuthService.changePassword({
      adminUserId: admin.adminUserId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword
    });
    const record = await container.adminUsers.findById(admin.adminUserId);
    await container.adminAuditLog.record({
      adminUserId: admin.adminUserId,
      adminEmail: record?.email ?? null,
      action: "ADMIN_PASSWORD_CHANGED",
      ipHash: clientIpHash(request),
      userAgent: userAgent(request)
    });
    return { ok: true };
  });

  app.post("/admin/api/auth/change-email", async (request) => {
    const admin = requireAdminAuth(request);
    const body = parseBody(changeEmailSchema, request.body);
    const result = await container.adminAuthService.changeEmail({
      adminUserId: admin.adminUserId,
      currentPassword: body.currentPassword,
      newEmail: body.newEmail
    });
    await container.adminAuditLog.record({
      adminUserId: admin.adminUserId,
      adminEmail: result.email,
      action: "ADMIN_EMAIL_CHANGED",
      ipHash: clientIpHash(request),
      userAgent: userAgent(request),
      beforeSnapshot: { email: result.previousEmail },
      afterSnapshot: { email: result.email }
    });
    return { email: result.email };
  });

  app.get("/admin/api/auth/me", async (request) => {
    const admin = requireAdminAuth(request);
    const record = await container.adminUsers.findById(admin.adminUserId);
    if (!record) {
      throw new AppError(401, "AUTH_REQUIRED", "Sessao administrativa obrigatoria.");
    }
    return { id: record.id, name: record.name, email: record.email, role: record.role };
  });
}
