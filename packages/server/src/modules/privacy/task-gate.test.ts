import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'crypto';
import { buildApp, createTeam, createGroup, createMachine, createAgent } from '../../test-helpers.js';
import { recordReputation } from '../reputation.js';

// IDSD Privacy Slice 3: trust gate on cross-team group task claims.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

const AUTO_CONTRACT = `authorization: auto
trust_threshold: 0
shared_capabilities:
  - code
  - review
  - test
`;

interface GateScenario {
  contract?: string;
  privacy?: Record<string, unknown>;
  agentCapabilities?: string[];
  /** Positive reputation points seeded for the claiming team in this group. */
  reputationEvents?: number;
}

async function setupGateGroup(options: GateScenario = {}) {
  const { app, db } = await buildApp();
  const teamA = await createTeam(app, 'Source Team', 'user-a');
  const teamB = await createTeam(app, 'Claim Team', 'user-b');
  const group = await createGroup(app, 'Gate Group', teamA.id);

  db.run('INSERT INTO group_members (group_id, team_id, role, joined_at) VALUES (?, ?, ?, ?)', [
    group.id,
    teamB.id,
    'member',
    0,
  ]);
  if (options.contract) {
    db.run('UPDATE groups SET contract_yaml = ? WHERE id = ?', [options.contract, group.id]);
  }
  db.save();

  const machine = await createMachine(app, 'Machine-B');
  const agent = await createAgent(
    app,
    machine.id,
    'Agent B',
    'claude',
    options.agentCapabilities ?? ['code', 'review'],
  );

  if (options.privacy) {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy: options.privacy },
    });
    expect(res.statusCode).toBe(200);
  }

  for (let i = 0; i < (options.reputationEvents ?? 0); i++) {
    recordReputation(teamB.id, group.id, 'task_completed', `warmup-task-${i}`);
  }

  return { app, db, teamA, teamB, group, agent };
}

async function publishTask(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  groupId: string,
  sourceTeamId: string,
  payload: {
    title: string;
    description?: string;
    required_capabilities?: string[];
  },
) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/groups/${groupId}/tasks`,
    payload: {
      ...payload,
      source_team_id: sourceTeamId,
      creator_id: 'user-a',
    },
  });
  expect(res.statusCode).toBe(201);
  return JSON.parse(res.payload) as { id: string; title: string };
}

async function claimTask(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  taskId: string,
  agentId: string,
  teamId: string,
) {
  return app.inject({
    method: 'POST',
    url: `/api/tasks/${taskId}/group-claim`,
    payload: { agent_id: agentId, team_id: teamId },
  });
}

async function taskAuditRecords(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  query = '',
): Promise<Array<Record<string, unknown>>> {
  const res = await app.inject({
    method: 'GET',
    url: `/api/privacy/audit?channel=task${query}`,
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.payload).records as Array<Record<string, unknown>>;
}

afterEach(() => {
  delete process.env.PRIVACY_MODE;
});

describe('Enforce mode: task gate allow', () => {
  it('auto-approves and reports allow when trust meets min_trust', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.5 }] },
      reputationEvents: 1,
    });
    const title = 'Gate allow task';
    const description = 'Handle the weekly report';
    const task = await publishTask(app, group.id, teamA.id, {
      title,
      description,
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body.privacy.decision).toBe('allow');
    expect(body.privacy.level).toBe('L1');
    expect(body.privacy.reason).toBe('trust_meets_min_trust');
    expect(typeof body.privacy.audit_id).toBe('string');

    const records = await taskAuditRecords(app);
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record.id).toBe(body.privacy.audit_id);
    expect(record.group_id).toBe(group.id);
    expect(record.task_id).toBe(task.id);
    expect(record.channel).toBe('task');
    expect(record.actor_id).toBe(agent.id);
    expect(record.actor_team_id).toBe(teamB.id);
    expect(record.level).toBe('L1');
    expect(record.decision).toBe('allow');
    expect(record.reason).toBe('trust_meets_min_trust');
    expect(record.entity_counts).toEqual({});
    expect(record.payload_hash).toBe(sha256(`${title}\n${description}`));
    expect(record.policy_id).toBe(group.id);
  });
});

describe('Enforce mode: task gate require_approval', () => {
  it('forces manual approval when trust is below min_trust, even under an auto contract', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.5 }] },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Gate approval task',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('pending_authorization');
    expect(body.auto_approved).toBeUndefined();
    expect(body.privacy.decision).toBe('require_approval');
    expect(body.privacy.reason).toBe('trust_below_min_trust');
    expect(body.privacy.level).toBe('L1');
    expect(typeof body.privacy.audit_id).toBe('string');

    const requireRecords = await taskAuditRecords(app, '&decision=require_approval');
    expect(requireRecords).toHaveLength(1);
    expect(requireRecords[0].reason).toBe('trust_below_min_trust');
    expect(await taskAuditRecords(app, '&decision=allow')).toHaveLength(0);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/authorizations/${body.authorization_request_id}/approve`,
    });
    expect(approveRes.statusCode).toBe(200);

    const taskRes = await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` });
    expect(JSON.parse(taskRes.payload).status).toBe('claimed');
  });
});

describe('Enforce mode: task gate deny', () => {
  it('blocks with 403 when the task level exceeds the capability max_level', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { capability_levels: [{ name: 'code', max_level: 'L1', min_trust: 0 }] },
    });
    const phone = '13800138000';
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Gate deny task',
      description: `call ${phone}`,
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(403);
    expect(res.payload).not.toContain(phone);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Task blocked by privacy policy');
    expect(body.code).toBe('PRIVACY_DENIED');
    expect(typeof body.audit_id).toBe('string');

    const taskRes = await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` });
    expect(JSON.parse(taskRes.payload).status).toBe('pending');

    const pendingRes = await app.inject({ method: 'GET', url: '/api/authorizations/pending' });
    expect(JSON.parse(pendingRes.payload)).toEqual([]);

    const records = await taskAuditRecords(app);
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record.id).toBe(body.audit_id);
    expect(record.decision).toBe('deny');
    expect(record.reason).toBe('capability_level_exceeded');
    expect(record.level).toBe('L2');
    expect(record.entity_counts).toEqual({ PHONE: 1 });
    expect(record.actor_id).toBe(agent.id);
    expect(record.actor_team_id).toBe(teamB.id);
    expect(record.task_id).toBe(task.id);
  });

  it('takes the strictest max_level across multiple required capabilities', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: {
        capability_levels: [
          { name: 'code', max_level: 'L3', min_trust: 0 },
          { name: 'review', max_level: 'L1', min_trust: 0 },
        ],
      },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Multi capability deny',
      description: 'call 13800138000',
      required_capabilities: ['code', 'review'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.payload).code).toBe('PRIVACY_DENIED');
    const records = await taskAuditRecords(app);
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('deny');
    expect(records[0].reason).toBe('capability_level_exceeded');
    expect(records[0].level).toBe('L2');
  });

  it('raises the task level through policy.default_level', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: {
        default_level: 'L2',
        capability_levels: [{ name: 'code', max_level: 'L1', min_trust: 0 }],
      },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Default level task',
      description: 'ordinary text',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(403);
    const records = await taskAuditRecords(app);
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('deny');
    expect(records[0].level).toBe('L2');
    expect(records[0].entity_counts).toEqual({});
  });
});

describe('Enforce mode: task gate boundary and strictest min_trust', () => {
  it('allows L3 when it is exactly within max_level and never echoes raw entities', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      privacy: { capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0 }] },
    });
    const idCard = '110101199003072316';
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'ID card task',
      description: `客户身份证 ${idCard}`,
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    expect(res.payload).not.toContain(idCard);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('pending_authorization');
    expect(body.privacy.decision).toBe('allow');
    expect(body.privacy.level).toBe('L3');
    expect(body.privacy.reason).toBe('trust_meets_min_trust');

    const records = await taskAuditRecords(app);
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('allow');
    expect(records[0].level).toBe('L3');
    expect(records[0].entity_counts).toEqual({ ID_CARD: 1 });
  });

  it('takes the strictest min_trust across multiple required capabilities', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: {
        capability_levels: [
          { name: 'code', max_level: 'L3', min_trust: 0 },
          { name: 'review', max_level: 'L3', min_trust: 1 },
        ],
      },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Multi capability trust',
      required_capabilities: ['code', 'review'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('pending_authorization');
    expect(body.privacy.decision).toBe('require_approval');
    expect(body.privacy.reason).toBe('trust_below_min_trust');
  });
});

describe('Task gate bypass paths', () => {
  const gatePrivacy = { capability_levels: [{ name: 'code', max_level: 'L1', min_trust: 1 }] };

  it('does not apply in default observe mode', async () => {
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: gatePrivacy,
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Observe task',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body).not.toHaveProperty('privacy');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });

  it('does not apply when PRIVACY_MODE=off', async () => {
    process.env.PRIVACY_MODE = 'off';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: gatePrivacy,
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Off task',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body).not.toHaveProperty('privacy');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });

  it('does not apply when the group has no capability_levels', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { max_inbound_level: 'L3' },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Legacy group task',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body).not.toHaveProperty('privacy');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });

  it('does not apply when the task has no required_capabilities', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: gatePrivacy,
    });
    const task = await publishTask(app, group.id, teamA.id, { title: 'No caps task' });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body).not.toHaveProperty('privacy');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });

  it('does not apply when required capabilities miss capability_levels', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { capability_levels: [{ name: 'review', max_level: 'L1', min_trust: 1 }] },
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Uncovered capability task',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe('claimed');
    expect(body.auto_approved).toBe(true);
    expect(body).not.toHaveProperty('privacy');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });
});

describe('Task gate ordering against existing pre-checks', () => {
  it('keeps capability validation ahead of the privacy gate', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupGateGroup({
      contract: AUTO_CONTRACT,
      privacy: { capability_levels: [{ name: 'code', max_level: 'L1', min_trust: 0 }] },
      agentCapabilities: [],
    });
    const task = await publishTask(app, group.id, teamA.id, {
      title: 'Capability first task',
      description: 'call 13800138000',
      required_capabilities: ['code'],
    });

    const res = await claimTask(app, task.id, agent.id, teamB.id);
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload).error_code).toBe('CAPABILITY_MISMATCH');
    expect(await taskAuditRecords(app)).toHaveLength(0);
  });
});
