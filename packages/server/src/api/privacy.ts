import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { classifyText, isEntityType } from '@agent-chat-box/shared';
import type { EntityType } from '@agent-chat-box/shared';
import { queryPrivacyAudit } from '../modules/privacy/audit.js';
import type { PrivacyAuditQuery } from '../modules/privacy/audit.js';
import {
  readGroupPrivacyContext,
  updateGroupPrivacyPolicy,
} from '../modules/privacy/policy.js';
import type { GroupPrivacyContext } from '../modules/privacy/policy.js';
import {
  clearRuntimePrivacyMode,
  getEnvPrivacyMode,
  getPrivacyModeState,
  isPrivacyMode,
  setRuntimePrivacyMode,
} from '../modules/privacy/mode.js';
import { listPrivacyApprovals } from '../modules/privacy/approvals.js';

/** Register privacy API routes */
export async function registerPrivacyRoutes(app: FastifyInstance): Promise<void> {
  // POST /api/privacy/classify — classify text into a data level and entity taint
  app.post('/api/privacy/classify', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body ?? {}) as { text?: unknown; entities?: unknown };

    if (body.text === undefined || body.text === null) {
      return reply.status(400).send({ error: 'text is required' });
    }
    if (typeof body.text !== 'string') {
      return reply.status(400).send({ error: 'text must be a string' });
    }

    let entities: EntityType[] | undefined;
    if (body.entities !== undefined) {
      if (!Array.isArray(body.entities) || body.entities.some((item) => !isEntityType(item))) {
        return reply.status(400).send({ error: 'entities must be an array of valid entity types' });
      }
      entities = body.entities as EntityType[];
    }

    const result = classifyText(body.text, entities);
    // Never echo matched text: only level, taint labels and counts.
    return {
      level: result.level,
      taint: result.taint,
      entity_counts: result.entity_counts,
    };
  });

  // GET /api/privacy/audit — query privacy audit records (newest first)
  app.get('/api/privacy/audit', async (request: FastifyRequest, reply: FastifyReply) => {
    const rawQuery = (request.query ?? {}) as Record<string, string | undefined>;

    const query: PrivacyAuditQuery = {};
    if (rawQuery.group_id !== undefined) query.groupId = rawQuery.group_id;
    if (rawQuery.channel !== undefined) query.channel = rawQuery.channel;
    if (rawQuery.decision !== undefined) query.decision = rawQuery.decision;

    if (rawQuery.from !== undefined) {
      const from = Number(rawQuery.from);
      if (!Number.isFinite(from)) {
        return reply.status(400).send({ error: 'from must be a number' });
      }
      query.from = from;
    }
    if (rawQuery.to !== undefined) {
      const to = Number(rawQuery.to);
      if (!Number.isFinite(to)) {
        return reply.status(400).send({ error: 'to must be a number' });
      }
      query.to = to;
    }
    if (rawQuery.limit !== undefined) {
      const limit = Number(rawQuery.limit);
      if (!Number.isFinite(limit) || limit < 0) {
        return reply.status(400).send({ error: 'limit must be a non-negative number' });
      }
      query.limit = Math.floor(limit);
    }

    return { records: queryPrivacyAudit(query) };
  });

  // GET /api/groups/:id/privacy — read the group's privacy policy (defaults filled)
  app.get('/api/groups/:id/privacy', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    let context: GroupPrivacyContext | null;
    try {
      context = readGroupPrivacyContext(id);
    } catch {
      return reply.status(500).send({ error: 'Failed to parse contract YAML' });
    }
    if (!context) {
      return reply.status(404).send({ error: 'Group not found' });
    }

    return { privacy: context.policy };
  });

  // PUT /api/groups/:id/privacy — merge and persist the group's privacy policy
  app.put('/api/groups/:id/privacy', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { privacy?: unknown };

    if (typeof body.privacy !== 'object' || body.privacy === null || Array.isArray(body.privacy)) {
      return reply.status(400).send({ error: 'privacy object is required' });
    }

    const result = updateGroupPrivacyPolicy(id, body.privacy);
    if (!result.ok) {
      return reply.status(result.status).send({ error: result.error });
    }

    return { success: true, privacy: result.privacy };
  });

  // GET /api/privacy/mode — read the effective privacy mode and its source
  app.get('/api/privacy/mode', async () => {
    return getPrivacyModeState();
  });

  // PUT /api/privacy/mode — persist a runtime privacy mode override
  app.put('/api/privacy/mode', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body ?? {}) as { mode?: unknown };

    if (!isPrivacyMode(body.mode)) {
      return reply.status(400).send({ error: 'Invalid privacy mode' });
    }

    setRuntimePrivacyMode(body.mode);
    return { mode: body.mode, source: 'runtime', env_mode: getEnvPrivacyMode() };
  });

  // DELETE /api/privacy/mode — clear the runtime override and fall back to env
  app.delete('/api/privacy/mode', async () => {
    clearRuntimePrivacyMode();
    const envMode = getEnvPrivacyMode();
    return { mode: envMode, source: 'env', env_mode: envMode };
  });

  // GET /api/privacy/approvals — list authorization requests driven by require_approval
  app.get('/api/privacy/approvals', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query ?? {}) as { team_id?: string; status?: string };

    const status = query.status;
    if (status !== undefined && status !== 'pending' && status !== 'all') {
      return reply.status(400).send({ error: 'status must be pending or all' });
    }

    const approvals = listPrivacyApprovals({ teamId: query.team_id, status });
    return { approvals };
  });
}
