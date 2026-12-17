import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildApp, createTeam, createGroup } from '../test-helpers.js';
import { getDatabase, resetDatabase } from '../db/index.js';
import { buildFedMsg } from './protocol.js';
import {
  getPeers,
  handleFederationConnection,
  indexGroupTask,
  registerFederationHubRoutes,
  stopHubHeartbeat,
} from './hub.js';

// IDSD Slice 10: federation poll level matching.

const ID_CARD = '110101199003072316';

interface MockWs {
  send: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  readyState: number;
  close: ReturnType<typeof vi.fn>;
}

function createMockWs(): MockWs {
  return {
    send: vi.fn(),
    on: vi.fn(),
    readyState: 1, // OPEN
    close: vi.fn(),
  };
}

afterEach(() => {
  for (const [teamId] of getPeers()) {
    getPeers().delete(teamId);
  }
  stopHubHeartbeat();
  resetDatabase();
});

async function setupHubWithPeer() {
  const { app, db } = await buildApp();
  await registerFederationHubRoutes(app);
  const teamA = await createTeam(app, 'Owner Team', 'user-a');
  const teamB = await createTeam(app, 'Runner Team', 'user-b');
  const group = await createGroup(app, 'Federation Group', teamA.id);

  const inviteCode = 'FEDLVL01';
  db.run('UPDATE groups SET invite_code = ? WHERE id = ?', [inviteCode, group.id]);
  db.save();

  const ws = createMockWs();
  handleFederationConnection(ws as unknown as Parameters<typeof handleFederationConnection>[0]);
  const messageHandler = ws.on.mock.calls.find(
    (call: unknown[]) => call[0] === 'message',
  )![1] as (raw: Buffer) => void;
  messageHandler(
    Buffer.from(
      JSON.stringify(
        buildFedMsg('federation.register', 'hub', {
          inviteCode,
          teamId: teamB.id,
          labels: [],
        }),
      ),
    ),
  );
  expect(getPeers().has(teamB.id)).toBe(true);

  return { app, db, teamA, teamB, group };
}

async function publishGroupTask(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  groupId: string,
  teamId: string,
  title: string,
  description = '',
) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/groups/${groupId}/tasks`,
    payload: { title, description, source_team_id: teamId, creator_id: 'user-a' },
  });
  expect(res.statusCode).toBe(201);
  return JSON.parse(res.payload) as { id: string; title: string; required_level: string };
}

describe('IDSD-S10: Federation poll level filtering', () => {
  it('stores required_level from task classification and filters poll by level_cap', async () => {
    const { app, teamA, teamB, group } = await setupHubWithPeer();

    const plain = await publishGroupTask(app, group.id, teamA.id, '普通任务');
    const sensitive = await publishGroupTask(app, group.id, teamA.id, `身份证 ${ID_CARD} 任务`);
    expect(plain.required_level).toBe('L1');
    expect(sensitive.required_level).toBe('L3');

    const poll = async (levelCap?: string) => {
      const suffix = levelCap === undefined ? '' : `&level_cap=${levelCap}`;
      const res = await app.inject({
        method: 'GET',
        url: `/api/federation/poll?team_id=${teamB.id}${suffix}`,
      });
      expect(res.statusCode).toBe(200);
      return JSON.parse(res.payload).tasks as Array<{
        taskId: string;
        requiredLevel: string;
      }>;
    };

    const all = await poll();
    expect(all).toHaveLength(2);
    const levelsByTask = new Map(all.map((t) => [t.taskId, t.requiredLevel]));
    expect(levelsByTask.get(plain.id)).toBe('L1');
    expect(levelsByTask.get(sensitive.id)).toBe('L3');

    const l1 = await poll('L1');
    expect(l1.map((t) => t.taskId)).toEqual([plain.id]);

    const l2 = await poll('L2');
    expect(l2.map((t) => t.taskId)).toEqual([plain.id]);

    const l3 = await poll('L3');
    expect(l3.map((t) => t.taskId).sort()).toEqual([plain.id, sensitive.id].sort());
  });

  it('returns 400 for an invalid level_cap on poll', async () => {
    const { app, teamB } = await setupHubWithPeer();
    const res = await app.inject({
      method: 'GET',
      url: `/api/federation/poll?team_id=${teamB.id}&level_cap=L9`,
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload)).toEqual({ error: 'level_cap must be L1, L2, or L3' });
  });

  it('defaults required_level to L1 when indexGroupTask is called without a level', async () => {
    const { group, teamA } = await setupHubWithPeer();
    const db = getDatabase();

    indexGroupTask('task-default-level', group.id, teamA.id, ['python']);
    indexGroupTask('task-explicit-level', group.id, teamA.id, ['python'], 'L2');

    const levelOf = (taskId: string) => {
      const stmt = db.prepare('SELECT required_level FROM federation_task_index WHERE task_id = ?');
      stmt.bind([taskId]);
      expect(stmt.step()).toBe(true);
      const row = stmt.getAsObject() as { required_level: string | null };
      stmt.free();
      return row.required_level;
    };

    expect(levelOf('task-default-level')).toBe('L1');
    expect(levelOf('task-explicit-level')).toBe('L2');
  });
});
