import { getDatabase } from '../../db/index.js';

/** Authorization request driven by a privacy gate require_approval decision. */
export interface PrivacyApprovalItem {
  authorization_request_id: string;
  task_id: string;
  group_id: string;
  task_title: string;
  level: string;
  reason: string | null;
  audit_id: string;
  requesting_team_id: string;
  requesting_agent_id: string;
  /** Team that has to approve (= group_tasks.source_team_id). */
  requires_team_id: string;
  /** authorization_requests.status */
  status: string;
  created_at: number;
  expires_at: number;
}

export interface PrivacyApprovalQuery {
  teamId?: string;
  status?: 'pending' | 'all';
}

/**
 * List authorization requests whose task was gated by a privacy
 * require_approval audit record. Only the latest such audit per task counts.
 */
export function listPrivacyApprovals(query: PrivacyApprovalQuery = {}): PrivacyApprovalItem[] {
  const db = getDatabase();
  const status = query.status ?? 'pending';
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (status !== 'all') {
    conditions.push('ar.status = ?');
    params.push(status);
  }
  if (query.teamId !== undefined) {
    conditions.push('gt.source_team_id = ?');
    params.push(query.teamId);
  }

  let sql = `
    SELECT ar.id AS authorization_request_id,
           ar.group_task_id AS task_id,
           gt.group_id AS group_id,
           t.title AS task_title,
           pa.level AS level,
           pa.reason AS reason,
           pa.id AS audit_id,
           ar.requesting_team_id AS requesting_team_id,
           ar.requesting_agent_id AS requesting_agent_id,
           gt.source_team_id AS requires_team_id,
           ar.status AS status,
           ar.created_at AS created_at,
           ar.expires_at AS expires_at
    FROM authorization_requests ar
    JOIN group_tasks gt ON ar.group_task_id = gt.task_id
    JOIN tasks t ON ar.group_task_id = t.id
    JOIN privacy_audit pa ON pa.id = (
      SELECT pa2.id FROM privacy_audit pa2
      WHERE pa2.task_id = ar.group_task_id
        AND pa2.channel = 'task'
        AND pa2.decision = 'require_approval'
      ORDER BY pa2.ts DESC, pa2.rowid DESC
      LIMIT 1
    )
  `;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY ar.created_at ASC, ar.id ASC';

  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  const items: PrivacyApprovalItem[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as Record<string, unknown>;
    items.push({
      authorization_request_id: row.authorization_request_id as string,
      task_id: row.task_id as string,
      group_id: (row.group_id as string | null) ?? '',
      task_title: (row.task_title as string | null) ?? '',
      level: row.level as string,
      reason: (row.reason as string | null) ?? null,
      audit_id: row.audit_id as string,
      requesting_team_id: row.requesting_team_id as string,
      requesting_agent_id: row.requesting_agent_id as string,
      requires_team_id: row.requires_team_id as string,
      status: row.status as string,
      created_at: Number(row.created_at),
      expires_at: Number(row.expires_at),
    });
  }
  stmt.free();

  return items;
}
