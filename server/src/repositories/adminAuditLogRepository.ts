import type { DatabaseSync } from "node:sqlite";
import type { Pool } from "mysql2/promise";

export type AdminAuditAction =
  | "AVISO_CRIADO"
  | "AVISO_EDITADO"
  | "AVISO_ATIVADO"
  | "AVISO_DESATIVADO"
  | "AVISO_EXCLUIDO"
  | "AVISO_PUBLICADO"
  | "ADMIN_LOGIN"
  | "ADMIN_LOGIN_FAILED"
  | "ADMIN_LOGIN_BLOCKED"
  | "ADMIN_LOGOUT"
  | "ADMIN_PASSWORD_CHANGED"
  | "ADMIN_EMAIL_CHANGED"
  | "VIEW_ANALYTICS"
  | "VIEW_CLIENT"
  | "VIEW_ACTIVITY"
  | "VIEW_BUG_REPORTS"
  | "VIEW_BUG_REPORT"
  | "UPDATE_BUG_REPORT"
  | "VIEW_CHAMADOS"
  | "VIEW_CHAMADO"
  | "EXPORT_CHAMADOS"
  | "VIEW_MARKETING_LEADS"
  | "VIEW_CONTRACT_MARKETING_LEADS"
  | "REMOVE_MARKETING_LEAD"
  | "VIEW_JOB_APPLICATIONS"
  | "VIEW_JOB_APPLICATION"
  | "DOWNLOAD_JOB_APPLICATION"
  | "DELETE_JOB_APPLICATION"
  | "UPDATE_JOB_APPLICATION"
  | "VIEW_PLAN_LEADS"
  | "UPDATE_PLAN_LEAD"
  | "VIEW_CONTRACT_REQUESTS"
  | "VIEW_CONTRACT_REQUEST"
  | "UPDATE_CONTRACT_REQUEST"
  | "CREATE_ADMIN_USER"
  | "UPDATE_ADMIN_USER"
  | "DELETE_ADMIN_USER"
  | "VIEW_SELLER_RANKING"
  | "VIEW_RATINGS"
  | "DELETE_RATING"
  | "VIEW_LOCATIONS"
  | "APPROVE_LOCATION"
  | "REJECT_LOCATION"
  | "DELETE_CONTRACT_RATINGS"
  | "VIEW_APP_CRASHES"
  | "UPDATE_APP_CRASH";

export interface AdminAuditLogInput {
  adminUserId?: string | null | undefined;
  adminEmail?: string | null | undefined;
  action: AdminAuditAction;
  noticeId?: string | null | undefined;
  ipHash?: string | null | undefined;
  userAgent?: string | null | undefined;
  /** So os campos relevantes que mudaram -- nunca o registro inteiro, nunca segredo. */
  beforeSnapshot?: Record<string, unknown> | null | undefined;
  afterSnapshot?: Record<string, unknown> | null | undefined;
}

export interface AdminAuditLogEntry extends AdminAuditLogInput {
  id: number;
  createdAt: Date;
}

export interface AdminAuditLogRepository {
  record(input: AdminAuditLogInput): Promise<void>;
  listByNotice(noticeId: string): Promise<AdminAuditLogEntry[]>;
  /** Logins recusados/bloqueados no Admin com id maior que `afterId` (mais antigo primeiro), para o aviso no Workspace. */
  listLoginFailures?(afterId: number, limit: number): Promise<AdminAuditLogEntry[]>;
  /** Os `limit` logins recusados mais recentes (mais novo primeiro), para a lista no Admin do Workspace. */
  listRecentLoginFailures?(limit: number): Promise<AdminAuditLogEntry[]>;
  /** Maior id de log de login recusado (0 se nenhum). */
  lastLoginFailureId?(): Promise<number>;
}

const LOGIN_FAILURE_ACTIONS = "('ADMIN_LOGIN_FAILED','ADMIN_LOGIN_BLOCKED')";

const USER_AGENT_MAX_LENGTH = 255;

interface AdminAuditLogRow {
  id: number;
  admin_user_id: string | null;
  admin_email: string | null;
  action: string;
  notice_id: string | null;
  ip_hash: string | null;
  user_agent: string | null;
  before_snapshot: string | null;
  after_snapshot: string | null;
  created_at: string;
}

function fromRow(row: AdminAuditLogRow): AdminAuditLogEntry {
  return {
    id: row.id,
    adminUserId: row.admin_user_id,
    adminEmail: row.admin_email,
    action: row.action as AdminAuditAction,
    noticeId: row.notice_id,
    ipHash: row.ip_hash,
    userAgent: row.user_agent,
    beforeSnapshot: row.before_snapshot ? (JSON.parse(row.before_snapshot) as Record<string, unknown>) : null,
    afterSnapshot: row.after_snapshot ? (JSON.parse(row.after_snapshot) as Record<string, unknown>) : null,
    createdAt: new Date(row.created_at)
  };
}

export class SqliteAdminAuditLogRepository implements AdminAuditLogRepository {
  constructor(private readonly db: DatabaseSync) {}

  async record(input: AdminAuditLogInput): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO admin_audit_logs
          (admin_user_id, admin_email, action, notice_id, ip_hash, user_agent, before_snapshot, after_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.adminUserId ?? null,
        input.adminEmail ?? null,
        input.action,
        input.noticeId ?? null,
        input.ipHash ?? null,
        input.userAgent ? input.userAgent.slice(0, USER_AGENT_MAX_LENGTH) : null,
        input.beforeSnapshot ? JSON.stringify(input.beforeSnapshot) : null,
        input.afterSnapshot ? JSON.stringify(input.afterSnapshot) : null
      );
  }

  async listByNotice(noticeId: string): Promise<AdminAuditLogEntry[]> {
    const rows = this.db
      .prepare("SELECT * FROM admin_audit_logs WHERE notice_id = ? ORDER BY created_at DESC")
      .all(noticeId) as unknown as AdminAuditLogRow[];

    return rows.map(fromRow);
  }

  async listLoginFailures(afterId: number, limit: number): Promise<AdminAuditLogEntry[]> {
    const rows = this.db
      .prepare(`SELECT * FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS} AND id > ? ORDER BY id ASC LIMIT ?`)
      .all(afterId, limit) as unknown as AdminAuditLogRow[];
    return rows.map(fromRow);
  }

  async listRecentLoginFailures(limit: number): Promise<AdminAuditLogEntry[]> {
    const rows = this.db
      .prepare(`SELECT * FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS} ORDER BY id DESC LIMIT ?`)
      .all(limit) as unknown as AdminAuditLogRow[];
    return rows.map(fromRow);
  }

  async lastLoginFailureId(): Promise<number> {
    const row = this.db.prepare(`SELECT MAX(id) AS id FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS}`).get() as { id: number | null } | undefined;
    return Number(row?.id ?? 0);
  }

}

export class MysqlAdminAuditLogRepository implements AdminAuditLogRepository {
  constructor(private readonly pool: Pool) {}

  async record(input: AdminAuditLogInput): Promise<void> {
    await this.pool.execute(
      `INSERT INTO admin_audit_logs
        (admin_user_id, admin_email, action, notice_id, ip_hash, user_agent, before_snapshot, after_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.adminUserId ?? null,
        input.adminEmail ?? null,
        input.action,
        input.noticeId ?? null,
        input.ipHash ?? null,
        input.userAgent ? input.userAgent.slice(0, USER_AGENT_MAX_LENGTH) : null,
        input.beforeSnapshot ? JSON.stringify(input.beforeSnapshot) : null,
        input.afterSnapshot ? JSON.stringify(input.afterSnapshot) : null
      ]
    );
  }

  async listByNotice(noticeId: string): Promise<AdminAuditLogEntry[]> {
    const [rows] = await this.pool.execute(
      "SELECT * FROM admin_audit_logs WHERE notice_id = ? ORDER BY created_at DESC",
      [noticeId]
    );
    return (rows as AdminAuditLogRow[]).map(fromRow);
  }

  async listLoginFailures(afterId: number, limit: number): Promise<AdminAuditLogEntry[]> {
    const [rows] = await this.pool.query(
      `SELECT * FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS} AND id > ? ORDER BY id ASC LIMIT ?`,
      [afterId, limit]
    );
    return (rows as AdminAuditLogRow[]).map(fromRow);
  }

  async listRecentLoginFailures(limit: number): Promise<AdminAuditLogEntry[]> {
    const [rows] = await this.pool.query(`SELECT * FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS} ORDER BY id DESC LIMIT ?`, [limit]);
    return (rows as AdminAuditLogRow[]).map(fromRow);
  }

  async lastLoginFailureId(): Promise<number> {
    const [rows] = await this.pool.query(`SELECT MAX(id) AS id FROM admin_audit_logs WHERE action IN ${LOGIN_FAILURE_ACTIONS}`);
    return Number((rows as Array<{ id: number | null }>)[0]?.id ?? 0);
  }

}
