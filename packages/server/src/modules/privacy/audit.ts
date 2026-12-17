import crypto from 'crypto';
import type { DataLevel, EntityType } from '@agent-chat-box/shared';
import { getDatabase } from '../../db/index.js';

export type PrivacyDecision = 'allow' | 'redact' | 'deny' | 'require_approval';
export type PrivacyChannel = 'chat' | 'task' | 'tool' | 'federation' | 'persist';

/** Audit write input. Only metadata and a payload hash — never raw content. */
export interface PrivacyAuditInput {
  groupId?: string | null;
  domainId?: string | null;
  taskId?: string | null;
  channel: PrivacyChannel | string;
  actorId?: string | null;
  actorTeamId?: string | null;
  receiverTeamId?: string | null;
  level: DataLevel;
  decision: PrivacyDecision | string;
  reason?: string | null;
  entityCounts?: Partial<Record<EntityType, number>>;
  payloadHash?: string | null;
  policyId?: string | null;
  attestationId?: string | null;
}

/** Audit record returned by the audit query API. */
export interface PrivacyAuditRecord {
  id: string;
  ts: number;
  group_id: string | null;
  domain_id: string | null;
  task_id: string | null;
  channel: string;
  actor_id: string | null;
  actor_team_id: string | null;
  receiver_team_id: string | null;
  level: string;
  decision: string;
  reason: string | null;
  entity_counts: Partial<Record<EntityType, number>>;
  payload_hash: string | null;
  policy_id: string | null;
  attestation_id: string | null;
}

/** SHA-256 hex digest (lowercase) of a payload. */
export function hashPayload(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Insert an audit record; returns the new audit id. */
export function writePrivacyAudit(input: PrivacyAuditInput): string {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const ts = Math.floor(Date.now() / 1000);

  db.run(
    `INSERT INTO privacy_audit (id, ts, group_id, domain_id, task_id, channel, actor_id, actor_team_id, receiver_team_id, level, decision, reason, entity_counts, payload_hash, policy_id, attestation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      ts,
      input.groupId ?? null,
      input.domainId ?? null,
      input.taskId ?? null,
      input.channel,
      input.actorId ?? null,
      input.actorTeamId ?? null,
      input.receiverTeamId ?? null,
      input.level,
      input.decision,
      input.reason ?? null,
      JSON.stringify(input.entityCounts ?? {}),
      input.payloadHash ?? null,
      input.policyId ?? null,
      input.attestationId ?? null,
    ],
  );
  db.save();
  return id;
}

export interface PrivacyAuditQuery {
  groupId?: string;
  channel?: string;
  decision?: string;
  from?: number;
  to?: number;
  limit?: number;
}

/**
 * Accept second-level timestamps as documented, and defensively normalise
 * millisecond inputs so either granularity filters sensibly.
 */
function normalizeTimestamp(value: number): number {
  return value > 1e11 ? Math.floor(value / 1000) : Math.trunc(value);
}

function parseEntityCounts(raw: unknown): Partial<Record<EntityType, number>> {
  if (typeof raw !== 'string' || raw.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Partial<Record<EntityType, number>>;
    }
  } catch {
    // Ignore malformed audit metadata; counts default to empty.
  }
  return {};
}

function rowToRecord(row: Record<string, unknown>): PrivacyAuditRecord {
  return {
    id: row.id as string,
    ts: row.ts as number,
    group_id: (row.group_id as string | null) ?? null,
    domain_id: (row.domain_id as string | null) ?? null,
    task_id: (row.task_id as string | null) ?? null,
    channel: row.channel as string,
    actor_id: (row.actor_id as string | null) ?? null,
    actor_team_id: (row.actor_team_id as string | null) ?? null,
    receiver_team_id: (row.receiver_team_id as string | null) ?? null,
    level: row.level as string,
    decision: row.decision as string,
    reason: (row.reason as string | null) ?? null,
    entity_counts: parseEntityCounts(row.entity_counts),
    payload_hash: (row.payload_hash as string | null) ?? null,
    policy_id: (row.policy_id as string | null) ?? null,
    attestation_id: (row.attestation_id as string | null) ?? null,
  };
}

/** Query audit records, newest first. */
export function queryPrivacyAudit(query: PrivacyAuditQuery = {}): PrivacyAuditRecord[] {
  const db = getDatabase();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.groupId !== undefined) {
    conditions.push('group_id = ?');
    params.push(query.groupId);
  }
  if (query.channel !== undefined) {
    conditions.push('channel = ?');
    params.push(query.channel);
  }
  if (query.decision !== undefined) {
    conditions.push('decision = ?');
    params.push(query.decision);
  }
  if (query.from !== undefined) {
    conditions.push('ts >= ?');
    params.push(normalizeTimestamp(query.from));
  }
  if (query.to !== undefined) {
    conditions.push('ts <= ?');
    params.push(normalizeTimestamp(query.to));
  }

  const requestedLimit =
    query.limit !== undefined && Number.isFinite(query.limit) ? Math.floor(query.limit) : 50;
  const limit = Math.max(0, Math.min(requestedLimit, 500));

  let sql = `SELECT id, ts, group_id, domain_id, task_id, channel, actor_id, actor_team_id, receiver_team_id, level, decision, reason, entity_counts, payload_hash, policy_id, attestation_id
     FROM privacy_audit`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(' AND ')}`;
  sql += ' ORDER BY ts DESC, rowid DESC LIMIT ?';
  params.push(limit);

  const records: PrivacyAuditRecord[] = [];
  const stmt = db.prepare(sql);
  stmt.bind(params);
  while (stmt.step()) {
    records.push(rowToRecord(stmt.getAsObject()));
  }
  stmt.free();

  return records;
}
