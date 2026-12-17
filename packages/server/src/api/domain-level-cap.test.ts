import { describe, it, expect } from 'vitest';
import { buildApp, createTeam, createGroup, createDomain } from '../test-helpers.js';
import type { DatabaseWrapper } from '../db/index.js';

// IDSD Slice 10: domain capability level caps and discovery level filtering.

/** Join a group into a domain via a direct invite-code setup. */
async function joinDomain(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  db: DatabaseWrapper,
  domainId: string,
  inviteCode: string,
  groupId: string,
  capabilities?: string[],
) {
  const now = Math.floor(Date.now() / 1000);
  db.run(
    'UPDATE domains SET invite_code = ?, invite_code_expires_at = ?, invite_code_max_uses = ?, invite_code_uses = 0 WHERE id = ?',
    [inviteCode, now + 3600, 10, domainId],
  );
  const res = await app.inject({
    method: 'POST',
    url: '/api/domains/join',
    payload: { invite_code: inviteCode, group_id: groupId, capabilities },
  });
  expect(res.statusCode).toBe(200);
}

describe('IDSD-S10: Domain capability level_cap', () => {
  it('stores level_cap on declaration and defaults undeclared members to L1', async () => {
    const { app, db } = await buildApp();
    const teamA = await createTeam(app, 'Team A', 'user-a');
    const teamB = await createTeam(app, 'Team B', 'user-b');
    const groupA = await createGroup(app, 'Guild A', teamA.id);
    const groupB = await createGroup(app, 'Guild B', teamB.id);
    const domain = await createDomain(app, 'Level Domain', groupA.id);
    await joinDomain(app, db, domain.id, 'LVLDECL1', groupB.id);

    const res = await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['code'], level_cap: 'L2' },
    });
    expect(res.statusCode).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/domains/${domain.id}/capabilities`,
    });
    const list = JSON.parse(listRes.payload) as Array<{
      group_id: string;
      capabilities: string[];
      level_cap: string;
    }>;
    expect(list.find((m) => m.group_id === groupB.id)?.level_cap).toBe('L2');
    expect(list.find((m) => m.group_id === groupB.id)?.capabilities).toEqual(['code']);
    expect(list.find((m) => m.group_id === groupA.id)?.level_cap).toBe('L1');
  });

  it('leaves the stored level_cap untouched when the update omits level_cap', async () => {
    const { app, db } = await buildApp();
    const teamA = await createTeam(app, 'Team A', 'user-a');
    const teamB = await createTeam(app, 'Team B', 'user-b');
    const groupA = await createGroup(app, 'Guild A', teamA.id);
    const groupB = await createGroup(app, 'Guild B', teamB.id);
    const domain = await createDomain(app, 'Keep Cap Domain', groupA.id);
    await joinDomain(app, db, domain.id, 'LVLKEEP1', groupB.id);

    await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['code'], level_cap: 'L3' },
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['docs'] },
    });
    expect(res.statusCode).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/domains/${domain.id}/capabilities`,
    });
    const list = JSON.parse(listRes.payload) as Array<{
      group_id: string;
      capabilities: string[];
      level_cap: string;
    }>;
    const memberB = list.find((m) => m.group_id === groupB.id);
    expect(memberB?.capabilities).toEqual(['docs']);
    expect(memberB?.level_cap).toBe('L3');
  });

  it('rejects an invalid level_cap without changing any stored column', async () => {
    const { app, db } = await buildApp();
    const teamA = await createTeam(app, 'Team A', 'user-a');
    const teamB = await createTeam(app, 'Team B', 'user-b');
    const groupA = await createGroup(app, 'Guild A', teamA.id);
    const groupB = await createGroup(app, 'Guild B', teamB.id);
    const domain = await createDomain(app, 'Bad Cap Domain', groupA.id);
    await joinDomain(app, db, domain.id, 'LVLBAD01', groupB.id);

    await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['code'], level_cap: 'L2' },
    });

    const badRes = await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['docs'], level_cap: 'L9' },
    });
    expect(badRes.statusCode).toBe(400);
    expect(JSON.parse(badRes.payload)).toEqual({ error: 'level_cap must be L1, L2, or L3' });

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/domains/${domain.id}/capabilities`,
    });
    const list = JSON.parse(listRes.payload) as Array<{
      group_id: string;
      capabilities: string[];
      level_cap: string;
    }>;
    const memberB = list.find((m) => m.group_id === groupB.id);
    expect(memberB?.capabilities).toEqual(['code']);
    expect(memberB?.level_cap).toBe('L2');
  });

  it('discover hard-filters by required_level and returns level_cap on each item', async () => {
    const { app, db } = await buildApp();
    const teamA = await createTeam(app, 'Team A', 'user-a');
    const teamB = await createTeam(app, 'Team B', 'user-b');
    const groupA = await createGroup(app, 'Guild A', teamA.id);
    const groupB = await createGroup(app, 'Guild B', teamB.id);
    const domain = await createDomain(app, 'Discover Level Domain', groupA.id);
    await joinDomain(app, db, domain.id, 'LVLDISC1', groupB.id, ['code']);
    await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupB.id, capabilities: ['code'], level_cap: 'L3' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/domains/${domain.id}/capabilities`,
      payload: { group_id: groupA.id, capabilities: ['code'] },
    });

    const idsFor = async (requiredLevel?: string) => {
      const suffix = requiredLevel === undefined ? '' : `&required_level=${requiredLevel}`;
      const res = await app.inject({
        method: 'GET',
        url: `/api/domains/${domain.id}/discover?group_id=${groupB.id}&capabilities=code${suffix}`,
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload) as Array<{ group_id: string; level_cap: string }>;
      return body;
    };

    const noLevel = await idsFor();
    expect(noLevel.map((m) => m.group_id).sort()).toEqual([groupA.id, groupB.id].sort());
    for (const item of noLevel) {
      expect(['L1', 'L3']).toContain(item.level_cap);
    }

    expect((await idsFor('L1')).map((m) => m.group_id).sort()).toEqual(
      [groupA.id, groupB.id].sort(),
    );
    expect((await idsFor('L2')).map((m) => m.group_id)).toEqual([groupB.id]);
    const l3 = await idsFor('L3');
    expect(l3.map((m) => m.group_id)).toEqual([groupB.id]);
    expect(l3[0].level_cap).toBe('L3');
  });

  it('discover rejects an invalid required_level', async () => {
    const { app, db } = await buildApp();
    const teamA = await createTeam(app, 'Team A', 'user-a');
    const teamB = await createTeam(app, 'Team B', 'user-b');
    const groupA = await createGroup(app, 'Guild A', teamA.id);
    const groupB = await createGroup(app, 'Guild B', teamB.id);
    const domain = await createDomain(app, 'Bad Level Domain', groupA.id);
    await joinDomain(app, db, domain.id, 'LVLBADQ1', groupB.id);

    const res = await app.inject({
      method: 'GET',
      url: `/api/domains/${domain.id}/discover?group_id=${groupB.id}&required_level=L9`,
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload)).toEqual({ error: 'required_level must be L1, L2, or L3' });
  });
});
