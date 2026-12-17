import { describe, it, expect, afterEach } from 'vitest';
import initSqlJs from 'sql.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket } from 'ws';
import { MSG } from '@agent-chat-box/shared';
import {
  buildApp,
  createTeam,
  createGroup,
  createMachine,
  createAgent,
} from '../../test-helpers.js';
import { DatabaseWrapper, migrate, setDatabase, resetDatabase } from '../../db/index.js';
import {
  getEffectivePrivacyMode,
  getEnvPrivacyMode,
  getRuntimePrivacyMode,
} from './mode.js';
import { getClients, getTeamClients } from '../../ws/handler.js';

// IDSD Privacy Slice 6: runtime privacy mode switch + privacy approvals.

const AUTO_CONTRACT = `authorization: auto
trust_threshold: 0
shared_capabilities:
  - code
  - review
  - test
`;

const MANUAL_CONTRACT = `authorization: manual
trust_threshold: 0.5
shared_capabilities:
  - code
  - review
  - test
`;

async function setupApprovalGroup(contract: string) {
  const { app, db } = await buildApp();
  const teamA = await createTeam(app, 'Source Team', 'user-a');
  const teamB = await createTeam(app, 'Claim Team', 'user-b');
  const group = await createGroup(app, 'Privacy Gate Group', teamA.id);

  db.run('INSERT INTO group_members (group_id, team_id, role, joined_at) VALUES (?, ?, ?, ?)', [
    group.id,
    teamB.id,
    'member',
    0,
  ]);
  db.run('UPDATE groups SET contract_yaml = ? WHERE id = ?', [contract, group.id]);
  db.save();

  const privacyRes = await app.inject({
    method: 'PUT',
    url: `/api/groups/${group.id}/privacy`,
    payload: { privacy: { capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.5 }] } },
  });
  expect(privacyRes.statusCode).toBe(200);

  const machine = await createMachine(app, 'Machine-B');
  const agent = await createAgent(app, machine.id, 'Agent B', 'claude', ['code', 'review']);

  return { app, db, teamA, teamB, group, agent };
}

async function publishTask(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  groupId: string,
  sourceTeamId: string,
  requiredCapabilities: string[],
) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/groups/${groupId}/tasks`,
    payload: {
      title: 'Privacy gated task',
      description: 'Handle the weekly report',
      source_team_id: sourceTeamId,
      creator_id: 'user-a',
      required_capabilities: requiredCapabilities,
    },
  });
  expect(res.statusCode).toBe(201);
  return JSON.parse(res.payload) as { id: string; title: string };
}

function claimTask(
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

afterEach(() => {
  delete process.env.PRIVACY_MODE;
  getClients().clear();
  getTeamClients().clear();
});

describe('Privacy mode state helpers', () => {
  it('reads PRIVACY_MODE with off / enforce and defaults every other value to observe', () => {
    delete process.env.PRIVACY_MODE;
    expect(getEnvPrivacyMode()).toBe('observe');
    process.env.PRIVACY_MODE = 'off';
    expect(getEnvPrivacyMode()).toBe('off');
    process.env.PRIVACY_MODE = 'enforce';
    expect(getEnvPrivacyMode()).toBe('enforce');
    process.env.PRIVACY_MODE = 'bogus';
    expect(getEnvPrivacyMode()).toBe('observe');
  });

  it('falls back to env when no runtime setting exists', async () => {
    await buildApp();
    expect(getRuntimePrivacyMode()).toBeNull();
    process.env.PRIVACY_MODE = 'enforce';
    expect(getEffectivePrivacyMode()).toBe('enforce');
  });
});

describe('Privacy mode API', () => {
  it('GET reports observe from env when nothing is set', async () => {
    const { app } = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.payload)).toEqual({
      mode: 'observe',
      source: 'env',
      env_mode: 'observe',
    });
  });

  it('GET reports enforce from env when PRIVACY_MODE=enforce', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(JSON.parse(res.payload)).toEqual({
      mode: 'enforce',
      source: 'env',
      env_mode: 'enforce',
    });
  });

  it('treats an invalid PRIVACY_MODE as observe', async () => {
    process.env.PRIVACY_MODE = 'bogus';
    const { app } = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(JSON.parse(res.payload)).toEqual({
      mode: 'observe',
      source: 'env',
      env_mode: 'observe',
    });
  });

  it('PUT persists a runtime override and DELETE falls back to env', async () => {
    const { app } = await buildApp();

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/privacy/mode',
      payload: { mode: 'enforce' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(JSON.parse(putRes.payload)).toEqual({
      mode: 'enforce',
      source: 'runtime',
      env_mode: 'observe',
    });

    const getRes = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(JSON.parse(getRes.payload)).toEqual({
      mode: 'enforce',
      source: 'runtime',
      env_mode: 'observe',
    });

    const delRes = await app.inject({ method: 'DELETE', url: '/api/privacy/mode' });
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.payload)).toEqual({
      mode: 'observe',
      source: 'env',
      env_mode: 'observe',
    });

    const getAfter = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(JSON.parse(getAfter.payload)).toEqual({
      mode: 'observe',
      source: 'env',
      env_mode: 'observe',
    });
  });

  it('rejects missing and invalid modes with 400 and leaves the state unchanged', async () => {
    const { app } = await buildApp();

    const bogus = await app.inject({
      method: 'PUT',
      url: '/api/privacy/mode',
      payload: { mode: 'bogus' },
    });
    expect(bogus.statusCode).toBe(400);
    expect(JSON.parse(bogus.payload)).toEqual({ error: 'Invalid privacy mode' });

    const missing = await app.inject({ method: 'PUT', url: '/api/privacy/mode', payload: {} });
    expect(missing.statusCode).toBe(400);
    expect(JSON.parse(missing.payload)).toEqual({ error: 'Invalid privacy mode' });

    const getRes = await app.inject({ method: 'GET', url: '/api/privacy/mode' });
    expect(JSON.parse(getRes.payload).mode).toBe('observe');
    expect(JSON.parse(getRes.payload).source).toBe('env');
  });

  it('runtime enforce applies to chat immediately and DELETE restores observe', async () => {
    const { app } = await buildApp();
    const content = 'call me 13800138000';

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/privacy/mode',
      payload: { mode: 'enforce' },
    });
    expect(putRes.statusCode).toBe(200);

    const denied = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content, sender_id: 'user-1' },
    });
    expect(denied.statusCode).toBe(403);
    const deniedBody = JSON.parse(denied.payload);
    expect(deniedBody.code).toBe('PRIVACY_DENIED');
    expect(denied.payload).not.toContain('13800138000');

    const auditRes = await app.inject({ method: 'GET', url: '/api/privacy/audit?decision=deny' });
    expect(JSON.parse(auditRes.payload).records).toHaveLength(1);

    const delRes = await app.inject({ method: 'DELETE', url: '/api/privacy/mode' });
    expect(delRes.statusCode).toBe(200);

    const allowed = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content, sender_id: 'user-1' },
    });
    expect(allowed.statusCode).toBe(201);
    const allowedBody = JSON.parse(allowed.payload);
    expect(allowedBody.message.privacy.redacted).toBe(false);
    expect(allowedBody.message.privacy.level).toBe('L2');
  });

  it('persists the runtime mode across a database reload', async () => {
    const { app, db } = await buildApp();
    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/privacy/mode',
      payload: { mode: 'enforce' },
    });
    expect(putRes.statusCode).toBe(200);

    // Re-open the exported database bytes to simulate a process restart.
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const wasmPath = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      '..',
      'node_modules',
      'sql.js',
      'dist',
      'sql-wasm.wasm',
    );
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const reloaded = new DatabaseWrapper(new SQL.Database(db.getRaw().export()));
    setDatabase(reloaded);

    expect(getRuntimePrivacyMode()).toBe('enforce');
    expect(getEffectivePrivacyMode()).toBe('enforce');
    resetDatabase();
  });
});

describe('Privacy schema migration v13 → v14', () => {
  it('creates privacy_settings and bumps user_version idempotently', async () => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const wasmPath = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      '..',
      'node_modules',
      'sql.js',
      'dist',
      'sql-wasm.wasm',
    );
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const db = new DatabaseWrapper(new SQL.Database());
    setDatabase(db);

    db.exec(`
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        sender_id TEXT NOT NULL,
        sender_kind TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at INTEGER
      );
      CREATE TABLE reputation_records (
        id TEXT PRIMARY KEY,
        team_id TEXT,
        group_id TEXT,
        domain_id TEXT,
        event_type TEXT NOT NULL,
        score_delta INTEGER NOT NULL,
        task_id TEXT,
        created_at INTEGER DEFAULT (unixepoch())
      );
    `);
    db.run('PRAGMA user_version = 13');

    migrate(db);

    const versionResult = db.exec('PRAGMA user_version');
    expect(versionResult[0].values[0][0]).toBe(14);

    const columns = db.exec('PRAGMA table_info(privacy_settings)')[0].values.map((v) => String(v[1]));
    expect(columns).toEqual(expect.arrayContaining(['key', 'value', 'updated_at']));

    expect(() => migrate(db)).not.toThrow();
    const versionAfter = db.exec('PRAGMA user_version');
    expect(versionAfter[0].values[0][0]).toBe(14);
    resetDatabase();
  });
});

describe('GET /api/privacy/approvals', () => {
  it('lists a require_approval authorization request for the approving team with full fields', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupApprovalGroup(AUTO_CONTRACT);
    const task = await publishTask(app, group.id, teamA.id, ['code']);

    const claimRes = await claimTask(app, task.id, agent.id, teamB.id);
    expect(claimRes.statusCode).toBe(200);
    const claimBody = JSON.parse(claimRes.payload);
    expect(claimBody.status).toBe('pending_authorization');
    expect(claimBody.privacy.decision).toBe('require_approval');

    const res = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamA.id}`,
    });
    expect(res.statusCode).toBe(200);
    const { approvals } = JSON.parse(res.payload);
    expect(approvals).toHaveLength(1);
    const item = approvals[0];
    expect(item.authorization_request_id).toBe(claimBody.authorization_request_id);
    expect(item.task_id).toBe(task.id);
    expect(item.group_id).toBe(group.id);
    expect(item.task_title).toBe('Privacy gated task');
    expect(item.level).toBe('L1');
    expect(item.reason).toBe('trust_below_min_trust');
    expect(item.audit_id).toBe(claimBody.privacy.audit_id);
    expect(item.requesting_team_id).toBe(teamB.id);
    expect(item.requesting_agent_id).toBe(agent.id);
    expect(item.requires_team_id).toBe(teamA.id);
    expect(item.status).toBe('pending');
    expect(typeof item.created_at).toBe('number');
    expect(typeof item.expires_at).toBe('number');

    // The claiming team is not the approver
    const otherTeam = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamB.id}`,
    });
    expect(JSON.parse(otherTeam.payload).approvals).toHaveLength(0);
  });

  it('removes approved requests from pending and exposes them via status=all', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupApprovalGroup(AUTO_CONTRACT);
    const task = await publishTask(app, group.id, teamA.id, ['code']);
    const claimBody = JSON.parse((await claimTask(app, task.id, agent.id, teamB.id)).payload);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/authorizations/${claimBody.authorization_request_id}/approve`,
    });
    expect(approveRes.statusCode).toBe(200);

    const taskRes = await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` });
    expect(JSON.parse(taskRes.payload).status).toBe('claimed');

    const pendingRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamA.id}`,
    });
    expect(JSON.parse(pendingRes.payload).approvals).toHaveLength(0);

    const allRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamA.id}&status=all`,
    });
    const all = JSON.parse(allRes.payload).approvals;
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe('approved');
  });

  it('rejects an unknown status value with 400 and returns empty for status=all with no rows', async () => {
    const { app } = await buildApp();

    const bogus = await app.inject({ method: 'GET', url: '/api/privacy/approvals?status=bogus' });
    expect(bogus.statusCode).toBe(400);
    expect(JSON.parse(bogus.payload)).toEqual({ error: 'status must be pending or all' });

    const allRes = await app.inject({ method: 'GET', url: '/api/privacy/approvals?status=all' });
    expect(allRes.statusCode).toBe(200);
    expect(JSON.parse(allRes.payload)).toEqual({ approvals: [] });
  });

  it('does not list manual authorization requests without a require_approval audit', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupApprovalGroup(MANUAL_CONTRACT);
    // Task without required capabilities never hits the privacy gate.
    const task = await publishTask(app, group.id, teamA.id, []);
    const claimRes = await claimTask(app, task.id, agent.id, teamB.id);
    expect(claimRes.statusCode).toBe(200);
    expect(JSON.parse(claimRes.payload).status).toBe('pending_authorization');

    const res = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamA.id}`,
    });
    expect(JSON.parse(res.payload).approvals).toHaveLength(0);
  });

  it('lists nothing when the gate is inactive in observe mode', async () => {
    const { app, teamA, teamB, group, agent } = await setupApprovalGroup(AUTO_CONTRACT);
    const task = await publishTask(app, group.id, teamA.id, ['code']);
    const claimRes = await claimTask(app, task.id, agent.id, teamB.id);
    expect(claimRes.statusCode).toBe(200);
    expect(JSON.parse(claimRes.payload).status).toBe('claimed');

    const res = await app.inject({
      method: 'GET',
      url: `/api/privacy/approvals?team_id=${teamA.id}`,
    });
    expect(JSON.parse(res.payload).approvals).toHaveLength(0);
  });
});

describe('privacy.approval WS event', () => {
  it('exposes the shared constant', () => {
    expect(MSG.PRIVACY_APPROVAL).toBe('privacy.approval');
  });

  it('broadcasts privacy.approval to the approving team when the gate requires approval', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, teamA, teamB, group, agent } = await setupApprovalGroup(AUTO_CONTRACT);

    const sent: string[] = [];
    const mockWs = {
      readyState: WebSocket.OPEN,
      send: (data: string) => {
        sent.push(data);
      },
    } as unknown as WebSocket;
    getClients().set('client-a', {
      ws: mockWs,
      type: 'human',
      id: 'client-a',
      authenticated: true,
    });
    getTeamClients().set(teamA.id, new Set(['client-a']));

    const task = await publishTask(app, group.id, teamA.id, ['code']);
    const claimRes = await claimTask(app, task.id, agent.id, teamB.id);
    expect(claimRes.statusCode).toBe(200);
    const claimBody = JSON.parse(claimRes.payload);
    expect(claimBody.status).toBe('pending_authorization');

    const frames = sent.map((raw) => JSON.parse(raw) as { type: string; data: unknown });
    const frame = frames.find((entry) => entry.type === MSG.PRIVACY_APPROVAL);
    expect(frame).toBeDefined();
    expect(frame?.data).toEqual({
      auditId: claimBody.privacy.audit_id,
      groupId: group.id,
      taskId: task.id,
      authorizationRequestId: claimBody.authorization_request_id,
      requiresTeamId: teamA.id,
      requestingTeamId: teamB.id,
      level: 'L1',
    });
  });
});
