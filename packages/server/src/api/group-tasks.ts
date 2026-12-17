import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import yaml from 'js-yaml';
import { MSG, classifyText } from '@agent-chat-box/shared';
import { getDatabase } from '../db/index.js';
import { checkThreshold } from '../modules/reputation.js';
import { gateTaskClaim } from '../modules/privacy/task-gate.js';
import { broadcastToTeam } from '../ws/handler.js';
import { indexGroupTask } from '../federation/hub.js';

/** Register group task API routes */
export async function registerGroupTaskRoutes(app: FastifyInstance): Promise<void> {
  // POST /api/groups/:gid/tasks — publish group task
  app.post('/api/groups/:gid/tasks', async (request: FastifyRequest, reply: FastifyReply) => {
    const { gid } = request.params as { gid: string };
    const body = request.body as {
      title?: string;
      description?: string;
      priority?: string;
      tags?: string[];
      required_capabilities?: string[];
      source_team_id?: string;
      creator_id?: string;
      timeout_seconds?: number;
    };

    if (!body.title || typeof body.title !== 'string' || body.title.trim().length === 0) {
      return reply.status(400).send({ error: 'title is required' });
    }
    if (!body.source_team_id || typeof body.source_team_id !== 'string') {
      return reply.status(400).send({ error: 'source_team_id is required' });
    }
    if (!body.creator_id || typeof body.creator_id !== 'string') {
      return reply.status(400).send({ error: 'creator_id is required' });
    }

    const db = getDatabase();

    // Verify group exists
    const groupStmt = db.prepare('SELECT id, contract_yaml FROM groups WHERE id = ?');
    groupStmt.bind([gid]);
    if (!groupStmt.step()) {
      groupStmt.free();
      return reply.status(404).send({ error: 'Group not found' });
    }
    const group = groupStmt.getAsObject() as { id: string; contract_yaml: string };
    groupStmt.free();

    // Verify source team is member of group
    const memberStmt = db.prepare('SELECT team_id FROM group_members WHERE group_id = ? AND team_id = ?');
    memberStmt.bind([gid, body.source_team_id]);
    if (!memberStmt.step()) {
      memberStmt.free();
      return reply.status(403).send({ error: 'Team is not a member of this group' });
    }
    memberStmt.free();

    // Validate required_capabilities against contract shared_capabilities
    if (body.required_capabilities && body.required_capabilities.length > 0) {
      try {
        const contract = yaml.load(group.contract_yaml || '') as Record<string, unknown>;
        const sharedCaps = (contract.shared_capabilities as string[]) || [];
        const invalidCaps = body.required_capabilities.filter(cap => !sharedCaps.includes(cap));
        if (invalidCaps.length > 0) {
          return reply.status(400).send({
            error: `Capabilities not in group contract shared_capabilities: ${invalidCaps.join(', ')}`,
          });
        }
      } catch {
        // If YAML parsing fails, skip validation
      }
    }

    const taskId = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();
    const requiredLevel = classifyText(
      body.title.trim() + '\n' + (body.description || ''),
    ).level;

    try {
      // Create task
      // created_at uses milliseconds to stay consistent with other task creation paths
      db.run(
        `INSERT INTO tasks (id, title, description, priority, status, tags, creator_id, required_capabilities, is_group_task, source_team_id, timeout_seconds, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          taskId,
          body.title.trim(),
          body.description || '',
          body.priority || 'normal',
          'pending',
          JSON.stringify(body.tags || []),
          body.creator_id,
          JSON.stringify(body.required_capabilities || []),
          1, // is_group_task
          body.source_team_id,
          body.timeout_seconds || 3600,
          nowMs,
        ]
      );

      // Create group_tasks record
      db.run(
        `INSERT INTO group_tasks (task_id, group_id, source_team_id, authorization_status, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [taskId, gid, body.source_team_id, 'none', nowMs]
      );

      db.save();

      // Index task in federation queue for cross-team poll
      try {
        indexGroupTask(taskId, gid, body.source_team_id, body.required_capabilities || [], requiredLevel);
      } catch (err) {
        console.warn('[group-tasks] Failed to index group task in federation queue:', (err as Error).message);
      }

      return reply.status(201).send({
        id: taskId,
        title: body.title.trim(),
        group_id: gid,
        source_team_id: body.source_team_id,
        status: 'pending',
        required_level: requiredLevel,
        created_at: nowMs,
      });
    } catch (err) {
      const error = err as Error;
      return reply.status(500).send({ error: error.message });
    }
  });

  // GET /api/groups/:gid/tasks — list group tasks
  app.get('/api/groups/:gid/tasks', async (request: FastifyRequest, reply: FastifyReply) => {
    const { gid } = request.params as { gid: string };
    const { status } = request.query as { status?: string };

    const db = getDatabase();

    // Verify group exists
    const groupStmt = db.prepare('SELECT id FROM groups WHERE id = ?');
    groupStmt.bind([gid]);
    if (!groupStmt.step()) {
      groupStmt.free();
      return reply.status(404).send({ error: 'Group not found' });
    }
    groupStmt.free();

    let sql = `
      SELECT t.*, gt.authorization_status, gt.source_team_id as gt_source_team_id
      FROM tasks t
      JOIN group_tasks gt ON t.id = gt.task_id
      WHERE gt.group_id = ?
    `;
    const params: unknown[] = [gid];

    if (status) {
      sql += ' AND t.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY t.created_at DESC';

    const stmt = db.prepare(sql);
    stmt.bind(params);
    const tasks: Array<Record<string, unknown>> = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      tasks.push({
        ...row,
        isGroupTask: Boolean(row.is_group_task),
        sourceTeamId: ((row.gt_source_team_id as string | null) ?? (row.source_team_id as string | null)) ?? undefined,
        groupId: gid,
        authorizationStatus: (row.authorization_status as string | null) ?? undefined,
      });
    }
    stmt.free();

    return tasks;
  });

  // POST /api/tasks/:tid/group-claim — cross-team claim
  app.post('/api/tasks/:tid/group-claim', async (request: FastifyRequest, reply: FastifyReply) => {
    const { tid } = request.params as { tid: string };
    const body = request.body as { agent_id?: string; team_id?: string };

    if (!body.agent_id || typeof body.agent_id !== 'string') {
      return reply.status(400).send({ error: 'agent_id is required' });
    }
    if (!body.team_id || typeof body.team_id !== 'string') {
      return reply.status(400).send({ error: 'team_id is required' });
    }

    const db = getDatabase();

    // Get task
    const taskStmt = db.prepare('SELECT * FROM tasks WHERE id = ?');
    taskStmt.bind([tid]);
    if (!taskStmt.step()) {
      taskStmt.free();
      return reply.status(404).send({ error: 'Task not found' });
    }
    const task = taskStmt.getAsObject() as Record<string, unknown>;
    taskStmt.free();

    // Check task is group task and pending
    if (!task.is_group_task) {
      return reply.status(400).send({ error: 'Task is not a group task' });
    }
    if (task.status !== 'pending') {
      return reply.status(400).send({ error: 'Task is not available for claiming' });
    }

    // Get group task info
    const gtStmt = db.prepare('SELECT * FROM group_tasks WHERE task_id = ?');
    gtStmt.bind([tid]);
    if (!gtStmt.step()) {
      gtStmt.free();
      return reply.status(400).send({ error: 'Group task record not found' });
    }
    const groupTask = gtStmt.getAsObject() as { group_id: string; source_team_id: string };
    gtStmt.free();

    // Verify claiming team is member of the group
    const memberStmt = db.prepare('SELECT team_id FROM group_members WHERE group_id = ? AND team_id = ?');
    memberStmt.bind([groupTask.group_id, body.team_id]);
    if (!memberStmt.step()) {
      memberStmt.free();
      return reply.status(403).send({ error: 'Team is not a member of this group' });
    }
    memberStmt.free();

    // Cannot claim own team's task
    if (groupTask.source_team_id === body.team_id) {
      return reply.status(400).send({ error: 'Cannot claim your own team\'s task' });
    }

    // Validate capabilities (if task requires them)
    const requiredCaps = task.required_capabilities ? JSON.parse(task.required_capabilities as string) : [];
    if (requiredCaps.length > 0) {
      // Get agent capabilities
      const agentStmt = db.prepare('SELECT capabilities FROM agents WHERE id = ?');
      agentStmt.bind([body.agent_id]);
      if (!agentStmt.step()) {
        agentStmt.free();
        return reply.status(404).send({ error: 'Agent not found' });
      }
      const agentRow = agentStmt.getAsObject() as { capabilities: string };
      agentStmt.free();
      const agentCaps = JSON.parse(agentRow.capabilities || '[]');
      const missingCaps = requiredCaps.filter((cap: string) => !agentCaps.includes(cap));
      if (missingCaps.length > 0) {
        return reply.status(400).send({
          error: `Agent missing required capabilities: ${missingCaps.join(', ')}`,
          error_code: 'CAPABILITY_MISMATCH',
        });
      }
    }

    // Privacy trust gate: enforce mode only, and only when the task capabilities hit
    // the group's capability_levels entries. Deny stops the claim before any
    // authorization request is created.
    const privacyGate = gateTaskClaim({
      groupId: groupTask.group_id,
      taskId: tid,
      teamId: body.team_id,
      agentId: body.agent_id,
      title: (task.title as string | null) ?? '',
      description: (task.description as string | null) ?? '',
      requiredCapabilities: requiredCaps,
    });

    if (privacyGate?.decision === 'deny') {
      return reply.status(403).send({
        error: 'Task blocked by privacy policy',
        code: 'PRIVACY_DENIED',
        audit_id: privacyGate.auditId,
      });
    }

    const privacyField = privacyGate
      ? {
          decision: privacyGate.decision,
          level: privacyGate.level,
          reason: privacyGate.reason,
          audit_id: privacyGate.auditId,
        }
      : undefined;

    const now = Math.floor(Date.now() / 1000);
    const authRequestId = crypto.randomUUID();

    try {
      // Update task status to pending_authorization
      db.run('UPDATE tasks SET status = ? WHERE id = ?', ['pending_authorization', tid]);

      // Update group_tasks authorization_status
      db.run('UPDATE group_tasks SET authorization_status = ? WHERE task_id = ?', ['pending', tid]);

      // Create authorization request (5 min expiry)
      db.run(
        `INSERT INTO authorization_requests (id, group_task_id, requesting_team_id, requesting_agent_id, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [authRequestId, tid, body.team_id, body.agent_id, 'pending', now, now + 300]
      );

      db.save();

      // Notify the approving team when the privacy gate requires manual approval
      if (privacyGate?.decision === 'require_approval') {
        broadcastToTeam(groupTask.source_team_id, MSG.PRIVACY_APPROVAL, {
          auditId: privacyGate.auditId,
          groupId: groupTask.group_id,
          taskId: tid,
          authorizationRequestId: authRequestId,
          requiresTeamId: groupTask.source_team_id,
          requestingTeamId: body.team_id,
          level: privacyGate.level,
        });
      }

      // Check for auto authorization mode
      const groupStmt2 = db.prepare('SELECT contract_yaml FROM groups WHERE id = ?');
      groupStmt2.bind([groupTask.group_id]);
      let authMode = 'manual';
      let trustThreshold = 0.5;
      if (groupStmt2.step()) {
        const groupRow = groupStmt2.getAsObject() as { contract_yaml: string };
        try {
          const contract = yaml.load(groupRow.contract_yaml || '') as Record<string, unknown>;
          authMode = (contract.authorization as string) ?? 'manual';
          trustThreshold = (contract.trust_threshold as number) ?? 0.5;
        } catch {
          // Default to manual
        }
      }
      groupStmt2.free();

      // A privacy require_approval decision forces manual review even when the
      // group contract is auto and the trust_threshold is met.
      if (authMode === 'auto' && privacyGate?.decision !== 'require_approval') {
        // Check reputation threshold
        const meetsThreshold = checkThreshold(body.team_id, groupTask.group_id, trustThreshold);
        if (meetsThreshold) {
          // Auto-approve
          // claimed_at must be milliseconds (consistent with created_at and timeout checker)
          db.run(
            'UPDATE tasks SET status = ?, assignee_id = ?, claimed_at = ? WHERE id = ?',
            ['claimed', body.agent_id, Date.now(), tid]
          );
          db.run(
            'UPDATE group_tasks SET authorization_status = ?, authorized_at = ? WHERE task_id = ?',
            ['approved', now, tid]
          );
          db.run(
            'UPDATE authorization_requests SET status = ?, resolved_at = ? WHERE id = ?',
            ['approved', now, authRequestId]
          );
          db.save();

          broadcastToTeam(groupTask.source_team_id, MSG.AUTHORIZATION_APPROVED, {
            authorizationRequestId: authRequestId,
            taskId: tid,
            groupId: groupTask.group_id,
            requestingTeamId: body.team_id,
            requestingAgentId: body.agent_id,
            autoApproved: true,
          });
          broadcastToTeam(body.team_id, MSG.AUTHORIZATION_APPROVED, {
            authorizationRequestId: authRequestId,
            taskId: tid,
            groupId: groupTask.group_id,
            requestingTeamId: body.team_id,
            requestingAgentId: body.agent_id,
            autoApproved: true,
          });

          return {
            success: true,
            authorization_request_id: authRequestId,
            status: 'claimed',
            auto_approved: true,
            ...(privacyField ? { privacy: privacyField } : {}),
          };
        }
        // Below threshold: falls through to manual flow
      }

      broadcastToTeam(groupTask.source_team_id, MSG.AUTHORIZATION_REQUESTED, {
        authorizationRequestId: authRequestId,
        taskId: tid,
        groupId: groupTask.group_id,
        requestingTeamId: body.team_id,
        requestingAgentId: body.agent_id,
        expiresAt: now + 300,
      });

      return {
        success: true,
        authorization_request_id: authRequestId,
        status: 'pending_authorization',
        expires_at: now + 300,
        ...(privacyField ? { privacy: privacyField } : {}),
      };
    } catch (err) {
      const error = err as Error;
      return reply.status(500).send({ error: error.message });
    }
  });
}