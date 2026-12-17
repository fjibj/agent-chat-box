import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'crypto';
import { buildApp, createTeam, createGroup } from '../test-helpers.js';

// IDSD Privacy Slice 1: privacy contract, classification and observe-mode audit.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

const DEFAULT_POLICY = {
  version: 1,
  default_level: 'L1',
  max_inbound_level: 'L1',
  outbound: { auto_redact: false, entities: [], mode: 'placeholder' },
  logging: { store_content: true, store_metadata: true, retention_days: 30 },
  model_tier: 'normal',
  require_attestation: false,
  capability_levels: [],
};

afterEach(() => {
  delete process.env.PRIVACY_MODE;
});

describe('Group privacy policy API', () => {
  it('GET returns defaults for a group without a privacy section', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const res = await app.inject({ method: 'GET', url: `/api/groups/${group.id}/privacy` });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.privacy).toEqual(DEFAULT_POLICY);
  });

  it('PUT stores a full policy and GET reads it back', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const privacy = {
      version: 1,
      default_level: 'L2',
      max_inbound_level: 'L3',
      outbound: { auto_redact: true, entities: ['ID_CARD', 'BANK_CARD'], mode: 'hash' },
      logging: { store_content: false, store_metadata: true, retention_days: 14 },
      model_tier: 'confidential',
      require_attestation: true,
      capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.8 }],
    };

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy },
    });
    expect(putRes.statusCode).toBe(200);
    const putBody = JSON.parse(putRes.payload);
    expect(putBody.success).toBe(true);
    expect(putBody.privacy).toEqual(privacy);

    const getRes = await app.inject({ method: 'GET', url: `/api/groups/${group.id}/privacy` });
    expect(getRes.statusCode).toBe(200);
    expect(JSON.parse(getRes.payload).privacy).toEqual(privacy);
  });

  it('PUT merges a partial policy with defaults', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy: { default_level: 'L2', max_inbound_level: 'L2' } },
    });
    expect(putRes.statusCode).toBe(200);
    const putBody = JSON.parse(putRes.payload);
    expect(putBody.privacy.default_level).toBe('L2');
    expect(putBody.privacy.max_inbound_level).toBe('L2');
    expect(putBody.privacy.outbound).toEqual(DEFAULT_POLICY.outbound);
    expect(putBody.privacy.logging).toEqual(DEFAULT_POLICY.logging);

    const getRes = await app.inject({ method: 'GET', url: `/api/groups/${group.id}/privacy` });
    expect(JSON.parse(getRes.payload).privacy).toEqual(putBody.privacy);
  });

  it('PUT preserves every other contract field and exposes privacy through the contract endpoint', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const contractBefore = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/groups/${group.id}/contract` })).payload,
    ).contract;

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy: { default_level: 'L3' } },
    });
    expect(putRes.statusCode).toBe(200);

    const contractAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/groups/${group.id}/contract` })).payload,
    ).contract;

    expect(contractAfter.shared_capabilities).toEqual(contractBefore.shared_capabilities);
    expect(contractAfter.authorization).toEqual(contractBefore.authorization);
    expect(contractAfter.trust_threshold).toEqual(contractBefore.trust_threshold);
    expect(contractAfter.visibility).toEqual(contractBefore.visibility);
    expect(contractAfter.resource_quota).toEqual(contractBefore.resource_quota);
    expect(contractAfter.privacy.default_level).toBe('L3');
  });

  it('rejects invalid policies with 400 and leaves the stored policy unchanged', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const invalidPatches: Array<Record<string, unknown>> = [
      { version: 2 },
      { default_level: 'L9' },
      { max_inbound_level: 'L0' },
      { outbound: { mode: 'shout' } },
      { outbound: { entities: ['NOT_A_TYPE'] } },
      {
        capability_levels: [{ name: 'not-a-shared-capability', max_level: 'L2', min_trust: 0.5 }],
      },
      { capability_levels: [{ name: 'code', max_level: 'L2', min_trust: 1.5 }] },
      { capability_levels: [{ name: 'code', max_level: 'L2', min_trust: -0.1 }] },
      { logging: { retention_days: 'thirty' } },
    ];

    for (const patch of invalidPatches) {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/groups/${group.id}/privacy`,
        payload: { privacy: patch },
      });
      expect(res.statusCode).toBe(400);
      expect(typeof JSON.parse(res.payload).error).toBe('string');
    }

    const readRes = await app.inject({ method: 'GET', url: `/api/groups/${group.id}/privacy` });
    expect(JSON.parse(readRes.payload).privacy).toEqual(DEFAULT_POLICY);
  });

  it('returns 404 for privacy reads and writes on unknown groups', async () => {
    const { app } = await buildApp();

    const getRes = await app.inject({ method: 'GET', url: '/api/groups/group-missing/privacy' });
    expect(getRes.statusCode).toBe(404);
    expect(JSON.parse(getRes.payload).error).toBe('Group not found');

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/groups/group-missing/privacy',
      payload: { privacy: { default_level: 'L2' } },
    });
    expect(putRes.statusCode).toBe(404);
    expect(JSON.parse(putRes.payload).error).toBe('Group not found');
  });

  it('rejects a PUT without a privacy object', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);

    const res = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload).error).toBe('privacy object is required');
  });
});

describe('POST /api/privacy/classify', () => {
  const cases: Array<{ text: string; level: string; taint?: string[]; counts?: Record<string, number> }> = [
    { text: '今天天气不错，会议改到下午三点', level: 'L1' },
    { text: '联系我 13800138000', level: 'L2', taint: ['PHONE'], counts: { PHONE: 1 } },
    { text: '邮箱 zhangsan@example.com', level: 'L2', taint: ['EMAIL'], counts: { EMAIL: 1 } },
    {
      text: '身份证 110101199003072316',
      level: 'L3',
      taint: ['ID_CARD'],
      counts: { ID_CARD: 1 },
    },
    {
      text: '卡号 6222021234567890123',
      level: 'L3',
      taint: ['BANK_CARD'],
      counts: { BANK_CARD: 1 },
    },
    {
      text: '密钥 sk_abcdefghijklmnopqrstuvwx',
      level: 'L3',
      taint: ['API_KEY'],
      counts: { API_KEY: 1 },
    },
  ];

  for (const testCase of cases) {
    it(`classifies "${testCase.text.slice(0, 12)}" as ${testCase.level}`, async () => {
      const { app } = await buildApp();
      const res = await app.inject({
        method: 'POST',
        url: '/api/privacy/classify',
        payload: { text: testCase.text },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body.level).toBe(testCase.level);
      if (testCase.taint) expect(body.taint).toEqual(testCase.taint);
      if (testCase.counts) expect(body.entity_counts).toEqual(testCase.counts);
      expect(res.payload).not.toContain(testCase.text);
    });
  }

  it('reports each entity once for mixed text without echoing raw values', async () => {
    const { app } = await buildApp();
    const text = '电话 13800138000 邮箱 zhangsan@example.com 身份证 110101199003072316';
    const res = await app.inject({
      method: 'POST',
      url: '/api/privacy/classify',
      payload: { text },
    });
    expect(res.statusCode).toBe(200);
    expect(res.payload).not.toContain('13800138000');
    expect(res.payload).not.toContain('zhangsan@example.com');
    expect(res.payload).not.toContain('110101199003072316');
    const body = JSON.parse(res.payload);
    expect(body.level).toBe('L3');
    expect(body.taint.sort()).toEqual(['EMAIL', 'ID_CARD', 'PHONE']);
    expect(body.entity_counts).toEqual({ PHONE: 1, EMAIL: 1, ID_CARD: 1 });
  });

  it('counts two phone numbers', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/privacy/classify',
      payload: { text: '13800138000 / 13900139000' },
    });
    expect(JSON.parse(res.payload).entity_counts).toEqual({ PHONE: 2 });
  });

  it('honours the entities filter', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/privacy/classify',
      payload: { text: '13800138000 zhangsan@example.com', entities: ['EMAIL'] },
    });
    const body = JSON.parse(res.payload);
    expect(body.taint).toEqual(['EMAIL']);
    expect(body.entity_counts).toEqual({ EMAIL: 1 });
  });

  it('rejects missing or non-string text', async () => {
    const { app } = await buildApp();
    const missing = await app.inject({ method: 'POST', url: '/api/privacy/classify', payload: {} });
    expect(missing.statusCode).toBe(400);
    const nonString = await app.inject({
      method: 'POST',
      url: '/api/privacy/classify',
      payload: { text: 12345 },
    });
    expect(nonString.statusCode).toBe(400);
  });
});

describe('Message privacy gateway (observe mode)', () => {
  it('sends a message with an ID card untouched, tagged L3, and audited', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);
    const channelId = group.channel_id as string;
    const content = '我的身份证号是 110101199003072316';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content, sender_id: 'user-1', sender_name: 'Alice' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.content).toBe(content);
    expect(body.message.privacy.level).toBe('L3');
    expect(body.message.privacy.taint).toContain('ID_CARD');
    expect(body.message.privacy.redacted).toBe(false);
    expect(body.message.privacy.policyId).toBe(group.id);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    expect(auditRes.statusCode).toBe(200);
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record.channel).toBe('chat');
    expect(record.level).toBe('L3');
    expect(record.decision).toBe('allow');
    expect(record.reason).toBe('observe');
    expect(record.entity_counts).toEqual({ ID_CARD: 1 });
    expect(record.payload_hash).toBe(sha256(content));
    expect(record.payload_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.policy_id).toBe(group.id);
    expect(record.group_id).toBe(group.id);
    expect(record.actor_id).toBe('user-1');
    expect(record).toHaveProperty('domain_id');
    expect(record).toHaveProperty('task_id');
    expect(record).toHaveProperty('actor_team_id');
    expect(record).toHaveProperty('receiver_team_id');
    expect(record).toHaveProperty('attestation_id');

    // Audit must never leak message content or the sensitive fragment
    expect(auditRes.payload).not.toContain(content);
    expect(auditRes.payload).not.toContain('110101199003072316');
  });

  it('tags non-group channel messages with the default policy id and null group', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'call me 13800138000', sender_id: 'user-9' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.privacy.policyId).toBe('default');
    expect(body.message.privacy.level).toBe('L2');
    expect(body.message.privacy.taint).toContain('PHONE');

    const auditRes = await app.inject({ method: 'GET', url: '/api/privacy/audit' });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].group_id).toBeNull();
    expect(records[0].policy_id).toBe('default');
    expect(records[0].actor_id).toBe('user-9');
    expect(records[0].entity_counts).toEqual({ PHONE: 1 });
  });

  it('uses the group default_level as a lower bound', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);
    await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy: { default_level: 'L2' } },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: '普通文本没有敏感实体' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.privacy.level).toBe('L2');
    expect(body.message.privacy.taint).toEqual([]);
  });

  it('persists the label and reads it back via GET /api/channels/:id/messages', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const group = await createGroup(app, 'Privacy Group', team.id);
    const channelId = group.channel_id as string;

    await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '邮箱 zhangsan@example.com' },
    });

    const res = await app.inject({ method: 'GET', url: `/api/channels/${channelId}/messages` });
    expect(res.statusCode).toBe(200);
    const { messages } = JSON.parse(res.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].privacy.level).toBe('L2');
    expect(messages[0].privacy.taint).toContain('EMAIL');
    expect(messages[0].privacy.redacted).toBe(false);
    expect(messages[0].privacy.policyId).toBe(group.id);
  });

  it('reads legacy untagged messages without a privacy field', async () => {
    const { app, db } = await buildApp();
    db.run(
      'INSERT INTO messages (id, channel_id, sender_id, sender_kind, content, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['legacy-1', 'channel-general', 'user-1', 'human', 'legacy message', Date.now()],
    );
    db.save();

    const res = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    expect(res.statusCode).toBe(200);
    const { messages } = JSON.parse(res.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('legacy message');
    expect(messages[0]).not.toHaveProperty('privacy');
  });

  it('rejects missing content with 400 and unknown channels with 404', async () => {
    const { app } = await buildApp();
    const missing = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: {},
    });
    expect(missing.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-does-not-exist/messages',
      payload: { content: 'hello' },
    });
    expect(unknown.statusCode).toBe(404);
    expect(JSON.parse(unknown.payload).error).toBe('Channel not found');
  });

  it('bypasses the gateway entirely when PRIVACY_MODE=off', async () => {
    process.env.PRIVACY_MODE = 'off';
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: '身份证 110101199003072316' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message).not.toHaveProperty('privacy');

    const auditRes = await app.inject({ method: 'GET', url: '/api/privacy/audit' });
    expect(JSON.parse(auditRes.payload).records).toHaveLength(0);
  });
});

describe('GET /api/privacy/audit', () => {
  it('filters by group_id, orders newest first and honours limit', async () => {
    const { app } = await buildApp();
    const team = await createTeam(app, 'Privacy Team', 'user-1');
    const groupA = await createGroup(app, 'Group A', team.id);
    const groupB = await createGroup(app, 'Group B', team.id);

    await app.inject({
      method: 'POST',
      url: `/api/channels/${groupA.channel_id}/messages`,
      payload: { content: 'A contains 13800138000' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/channels/${groupB.channel_id}/messages`,
      payload: { content: 'B contains zhangsan@example.com' },
    });

    const allRes = await app.inject({ method: 'GET', url: '/api/privacy/audit' });
    const all = JSON.parse(allRes.payload).records;
    expect(all).toHaveLength(2);
    expect(all[0].group_id).toBe(groupB.id);
    expect(all[1].group_id).toBe(groupA.id);

    const filteredRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${groupA.id}`,
    });
    const filtered = JSON.parse(filteredRes.payload).records;
    expect(filtered).toHaveLength(1);
    expect(filtered[0].group_id).toBe(groupA.id);
    expect(filtered[0].entity_counts).toEqual({ PHONE: 1 });

    const limitedRes = await app.inject({ method: 'GET', url: '/api/privacy/audit?limit=1' });
    const limited = JSON.parse(limitedRes.payload).records;
    expect(limited).toHaveLength(1);
    expect(limited[0].group_id).toBe(groupB.id);
  });

  it('filters by channel, decision and time range', async () => {
    const { app } = await buildApp();
    await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'hello 13800138000' },
    });

    const before = Math.floor(Date.now() / 1000) - 60;
    const after = Math.floor(Date.now() / 1000) + 60;

    const inRange = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?channel=chat&decision=allow&from=${before}&to=${after}`,
    });
    expect(JSON.parse(inRange.payload).records).toHaveLength(1);

    const wrongDecision = await app.inject({
      method: 'GET',
      url: '/api/privacy/audit?decision=deny',
    });
    expect(JSON.parse(wrongDecision.payload).records).toHaveLength(0);

    const wrongChannel = await app.inject({
      method: 'GET',
      url: '/api/privacy/audit?channel=federation',
    });
    expect(JSON.parse(wrongChannel.payload).records).toHaveLength(0);
  });
});
