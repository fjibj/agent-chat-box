import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import { MSG } from '@agent-chat-box/shared';
import { getDatabase } from '../db/index.js';
import { getAgentById } from './agents.js';
import { getClients, broadcastToChannel, broadcastPrivacyDecision } from '../ws/handler.js';
import { checkAndWakeAgents } from '../modules/wake-engine.js';
import { gateMessageOutbound } from '../modules/privacy/gateway.js';

import type { Message, PrivacyLabel } from '@agent-chat-box/shared';

/** Resolve senderName for a message */
function resolveSenderName(msg: Message): Message {
  if (msg.senderName) return msg;
  if (msg.senderKind === 'agent') {
    const agent = getAgentById(msg.senderId);
    if (agent) msg.senderName = agent.name;
  } else if (msg.senderKind === 'human') {
    const clients = getClients();
    for (const client of clients.values()) {
      if (client.type === 'human' && client.id === msg.senderId && client.name) {
        msg.senderName = client.name;
        break;
      }
    }
  }
  return msg;
}

/** Parse the persisted privacy label, returning undefined for untagged messages */
function parsePrivacyJson(raw: unknown): PrivacyLabel | undefined {
  if (typeof raw !== 'string' || raw.length === 0) return undefined;
  try {
    return JSON.parse(raw) as PrivacyLabel;
  } catch {
    return undefined;
  }
}

/** Parse the persisted task association, returning undefined when absent or blank */
function parseTaskId(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  return raw;
}

/** Map a messages table row to a Message (attaches privacy only when tagged) */
function rowToMessage(row: Record<string, unknown>): Message {
  const privacy = parsePrivacyJson(row.privacy_json);
  const taskId = parseTaskId(row.task_id);
  return {
    id: row.id as string,
    channelId: row.channel_id as string,
    senderId: row.sender_id as string,
    senderKind: row.sender_kind as Message['senderKind'],
    senderName: row.sender_name as string | undefined,
    content: row.content as string,
    mentions: row.mentions ? JSON.parse(row.mentions as string) : undefined,
    replyTo: row.reply_to as string | undefined,
    attachments: row.attachments ? JSON.parse(row.attachments as string) : undefined,
    ...(privacy ? { privacy } : {}),
    ...(taskId ? { taskId } : {}),
    createdAt: row.created_at as number,
  };
}

/** Save message to database */
export function saveMessage(data: {
  channelId: string;
  senderId: string;
  senderKind: 'human' | 'agent' | 'system';
  senderName?: string;
  content: string;
  mentions?: string[];
  replyTo?: string;
  attachments?: Array<{ id: string; url: string; name: string; mime: string; size: number }>;
  privacy?: PrivacyLabel;
  taskId?: string;
}): Message {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const now = Date.now();
  const taskId = parseTaskId(data.taskId);

  db.run(
    `INSERT INTO messages (id, channel_id, sender_id, sender_kind, sender_name, content, mentions, reply_to, attachments, privacy_json, task_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.channelId,
      data.senderId,
      data.senderKind,
      data.senderName || null,
      data.content,
      data.mentions ? JSON.stringify(data.mentions) : null,
      data.replyTo || null,
      data.attachments ? JSON.stringify(data.attachments) : null,
      data.privacy ? JSON.stringify(data.privacy) : null,
      taskId ?? null,
      now,
    ],
  );
  db.save();

  return {
    id,
    channelId: data.channelId,
    senderId: data.senderId,
    senderKind: data.senderKind,
    senderName: data.senderName,
    content: data.content,
    mentions: data.mentions,
    replyTo: data.replyTo,
    attachments: data.attachments,
    ...(data.privacy ? { privacy: data.privacy } : {}),
    ...(taskId ? { taskId } : {}),
    createdAt: now,
  };
}

/** Get recent messages for a channel */
export function getRecentMessages(channelId: string, limit: number = 50): Message[] {
  const db = getDatabase();
  const messages: Message[] = [];
  const stmt = db.prepare(
    'SELECT id, channel_id, sender_id, sender_kind, sender_name, content, mentions, reply_to, attachments, privacy_json, task_id, created_at FROM messages WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?',
  );
  stmt.bind([channelId, limit]);

  while (stmt.step()) {
    messages.push(rowToMessage(stmt.getAsObject()));
  }
  stmt.free();

  return messages.reverse().map(resolveSenderName); // Oldest first
}

/** Register message API routes */
export async function registerMessageRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/channels/:id/messages — get channel messages
  app.get('/api/channels/:id/messages', async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { limit?: string; before?: string; after?: string };

    const limit = Math.min(parseInt(query.limit || '50', 10), 200);
    const db = getDatabase();

    let sql =
      'SELECT id, channel_id, sender_id, sender_kind, sender_name, content, mentions, reply_to, attachments, privacy_json, task_id, created_at FROM messages WHERE channel_id = ?';
    const params: unknown[] = [id];

    if (query.before) {
      sql += ' AND created_at < ?';
      params.push(parseInt(query.before, 10));
    }
    if (query.after) {
      sql += ' AND created_at > ?';
      params.push(parseInt(query.after, 10));
    }

    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const messages: Message[] = [];
    const stmt = db.prepare(sql);
    stmt.bind(params);

    while (stmt.step()) {
      messages.push(rowToMessage(stmt.getAsObject()));
    }
    stmt.free();

    return { messages: messages.reverse().map(resolveSenderName) }; // Oldest first
  });

  // POST /api/channels/:id/messages — send a message through the privacy gateway
  app.post('/api/channels/:id/messages', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as {
      content?: unknown;
      sender_id?: unknown;
      sender_kind?: unknown;
      sender_name?: unknown;
      mentions?: unknown;
      task_id?: unknown;
    };

    if (typeof body.content !== 'string' || body.content.length === 0) {
      return reply.status(400).send({ error: 'content is required' });
    }

    const validKinds = ['human', 'agent', 'system'];
    const senderKind = body.sender_kind === undefined ? 'human' : body.sender_kind;
    if (typeof senderKind !== 'string' || !validKinds.includes(senderKind)) {
      return reply.status(400).send({ error: 'sender_kind must be human, agent, or system' });
    }

    if (
      body.mentions !== undefined &&
      (!Array.isArray(body.mentions) || body.mentions.some((m) => typeof m !== 'string'))
    ) {
      return reply.status(400).send({ error: 'mentions must be an array of strings' });
    }

    if (body.task_id !== undefined && body.task_id !== null && typeof body.task_id !== 'string') {
      return reply.status(400).send({ error: 'task_id must be a string' });
    }

    const db = getDatabase();
    const checkStmt = db.prepare('SELECT id FROM channels WHERE id = ?');
    checkStmt.bind([id]);
    const channelExists = checkStmt.step();
    checkStmt.free();
    if (!channelExists) {
      return reply.status(404).send({ error: 'Channel not found' });
    }

    const senderId =
      typeof body.sender_id === 'string' && body.sender_id.length > 0
        ? body.sender_id
        : 'anonymous';
    const senderName =
      typeof body.sender_name === 'string' && body.sender_name.length > 0
        ? body.sender_name
        : undefined;

    // Shared privacy gateway: classify, tag and audit; enforce mode may redact or block.
    const gateway = gateMessageOutbound({
      channelId: id,
      content: body.content,
      senderId,
      senderKind,
    });

    if (gateway.decision === 'deny') {
      if (gateway.mode === 'enforce') {
        broadcastPrivacyDecision(id, {
          auditId: gateway.auditId,
          decision: gateway.decision,
          level: gateway.level,
        });
      }
      return reply.status(403).send({
        error: 'Message blocked by privacy policy',
        code: 'PRIVACY_DENIED',
        audit_id: gateway.auditId,
      });
    }

    const message = saveMessage({
      channelId: id,
      senderId,
      senderKind: senderKind as Message['senderKind'],
      senderName,
      content: gateway.content,
      mentions: body.mentions as string[] | undefined,
      privacy: gateway.privacy,
      taskId: typeof body.task_id === 'string' ? body.task_id : undefined,
    });

    broadcastToChannel(id, MSG.MSG_NEW, { message });
    if (gateway.mode === 'enforce') {
      broadcastPrivacyDecision(id, {
        auditId: gateway.auditId,
        decision: gateway.decision,
        level: gateway.level,
      });
    }
    checkAndWakeAgents(id, message);

    return reply.status(201).send({ message });
  });
}
