import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'crypto';
import { WebSocket } from 'ws';
import { buildApp, createTeam, createGroup } from '../../test-helpers.js';
import { redactText } from './redact.js';
import { getClients, handleConnection } from '../../ws/handler.js';

// IDSD Privacy Slice 2: enforce mode — redaction, blocking and audit.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Minimal WebSocket stand-in for exercising the WS message.send path. */
class MockWebSocket {
  readyState: number = WebSocket.OPEN;
  sent: string[] = [];
  close = () => {
    this.readyState = WebSocket.CLOSED;
    for (const handler of this._handlers.close ?? []) handler();
  };
  send = (data: string) => {
    this.sent.push(data);
  };
  on = (event: string, handler: (...args: unknown[]) => void) => {
    if (!this._handlers[event]) this._handlers[event] = [];
    this._handlers[event].push(handler);
  };
  ping = () => undefined;
  private _handlers: Record<string, Array<(...args: unknown[]) => void>> = {};

  emit(event: string, ...args: unknown[]): void {
    this._handlers[event]?.forEach((handler) => handler(...args));
  }

  frames(): Array<{ type: string; data: Record<string, unknown> }> {
    return this.sent.map((raw) => JSON.parse(raw));
  }
}

async function createPrivacyGroup(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  privacy: Record<string, unknown>,
) {
  const team = await createTeam(app, 'Privacy Team', 'user-1');
  const group = await createGroup(app, 'Privacy Group', team.id);
  const res = await app.inject({
    method: 'PUT',
    url: `/api/groups/${group.id}/privacy`,
    payload: { privacy },
  });
  expect(res.statusCode).toBe(200);
  return group;
}

afterEach(() => {
  delete process.env.PRIVACY_MODE;
  getClients().clear();
});

describe('redactText', () => {
  it('numbers placeholders per type in order of appearance', () => {
    const result = redactText('a 13800138000 b 13900139000 c', ['PHONE'], 'placeholder');
    expect(result.content).toBe('a PHONE_1 b PHONE_2 c');
    expect(result.redactions).toEqual([
      { placeholder: 'PHONE_1', type: 'PHONE' },
      { placeholder: 'PHONE_2', type: 'PHONE' },
    ]);
  });

  it('hashes hits as TYPE_<8 hex chars of sha256(raw)>', () => {
    const phone = '13800138000';
    const result = redactText(`call ${phone}`, ['PHONE'], 'hash');
    const expected = `call PHONE_${sha256(phone).slice(0, 8)}`;
    expect(result.content).toBe(expected);
    expect(result.content).not.toContain(phone);
    expect(result.redactions).toEqual([
      { placeholder: `PHONE_${sha256(phone).slice(0, 8)}`, type: 'PHONE' },
    ]);
  });

  it('drops hits without touching surrounding text', () => {
    const result = redactText('call 13800138000 now', ['PHONE'], 'drop');
    expect(result.content).toBe('call  now');
    expect(result.redactions).toEqual([{ placeholder: '', type: 'PHONE' }]);
  });

  it('only removes the listed entity types', () => {
    const text = 'tel 13800138000 id 110101199003072316';
    const result = redactText(text, ['PHONE'], 'placeholder');
    expect(result.content).toBe('tel PHONE_1 id 110101199003072316');
    expect(result.redactions).toHaveLength(1);
  });

  it('returns text untouched when nothing is detected', () => {
    const result = redactText('ordinary text', ['PHONE'], 'placeholder');
    expect(result.content).toBe('ordinary text');
    expect(result.redactions).toEqual([]);
  });
});

describe('Enforce mode: redaction (HTTP)', () => {
  it('redacts a phone number into PHONE_1 and audits the redact decision', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const channelId = group.channel_id as string;
    const original = '请打给我 13800138000 谢谢';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: original, sender_id: 'user-1' },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe('请打给我 PHONE_1 谢谢');
    expect(message.content).not.toContain('13800138000');
    expect(message.privacy.level).toBe('L2');
    expect(message.privacy.taint).toContain('PHONE');
    expect(message.privacy.redacted).toBe(true);
    expect(message.privacy.redactions).toEqual([{ placeholder: 'PHONE_1', type: 'PHONE' }]);
    expect(message.privacy.policyId).toBe(group.id);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('redact');
    expect(records[0].reason).toBe('redacted_to_fit');
    expect(records[0].level).toBe('L2');
    expect(records[0].entity_counts).toEqual({ PHONE: 1 });
    expect(records[0].payload_hash).toBe(sha256(original));
    expect(auditRes.payload).not.toContain('13800138000');
  });

  it('numbers two phone numbers PHONE_1 and PHONE_2', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: '13800138000 和 13900139000' },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe('PHONE_1 和 PHONE_2');
    expect(message.privacy.redactions).toEqual([
      { placeholder: 'PHONE_1', type: 'PHONE' },
      { placeholder: 'PHONE_2', type: 'PHONE' },
    ]);
  });

  it('hash mode replaces hits with TYPE_<hex8>', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'hash' },
    });
    const phone = '13800138000';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: `call ${phone}` },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).not.toContain(phone);
    expect(message.content).toMatch(/call PHONE_[0-9a-f]{8}$/);
    expect(message.privacy.redacted).toBe(true);
    expect(message.privacy.redactions).toHaveLength(1);
    expect(message.content).toContain(message.privacy.redactions[0].placeholder);
  });

  it('drop mode removes the hit and keeps other text', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'drop' },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: 'call 13800138000 now' },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe('call  now');
    expect(message.content).not.toContain('13800138000');
    expect(message.privacy.redacted).toBe(true);
  });

  it('reads the redacted content back via GET /api/channels/:id/messages', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });

    await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: 'tel 13800138000' },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/channels/${group.channel_id}/messages`,
    });
    expect(res.statusCode).toBe(200);
    const { messages } = JSON.parse(res.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('tel PHONE_1');
    expect(messages[0].privacy.redacted).toBe(true);
    expect(messages[0].privacy.redactions).toEqual([{ placeholder: 'PHONE_1', type: 'PHONE' }]);
  });

  it('does not redact or block when the message is within max_inbound_level', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, { max_inbound_level: 'L3' });
    const content = 'tel 13800138000';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe(content);
    expect(message.privacy.redacted).toBe(false);
    expect(message.privacy).not.toHaveProperty('redactions');

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('allow');
  });
});

describe('Enforce mode: deny (HTTP)', () => {
  it('blocks with 403 when auto_redact is false', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: false, entities: ['PHONE'], mode: 'placeholder' },
    });
    const channelId = group.channel_id as string;

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: 'tel 13800138000', sender_id: 'user-1' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.payload).not.toContain('13800138000');
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Message blocked by privacy policy');
    expect(body.code).toBe('PRIVACY_DENIED');
    expect(typeof body.audit_id).toBe('string');

    // Message is neither stored nor broadcast
    const messagesRes = await app.inject({
      method: 'GET',
      url: `/api/channels/${channelId}/messages`,
    });
    expect(JSON.parse(messagesRes.payload).messages).toHaveLength(0);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(body.audit_id);
    expect(records[0].decision).toBe('deny');
    expect(records[0].reason).toBe('level_exceeds_max_inbound');
    expect(records[0].level).toBe('L2');
    expect(records[0].entity_counts).toEqual({ PHONE: 1 });
  });

  it('denies when redaction cannot remove every listed entity', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const channelId = group.channel_id as string;

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: 'tel 13800138000 id 110101199003072316' },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.payload).code).toBe('PRIVACY_DENIED');

    const messagesRes = await app.inject({
      method: 'GET',
      url: `/api/channels/${channelId}/messages`,
    });
    expect(JSON.parse(messagesRes.payload).messages).toHaveLength(0);
  });

  it('denies L3 text even when the phone number is redactable', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: 'tel 13800138000 id 110101199003072316' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('lists denied decisions through the audit decision filter', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, { max_inbound_level: 'L1' });

    await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content: 'tel 13800138000' },
    });

    const denyRes = await app.inject({ method: 'GET', url: '/api/privacy/audit?decision=deny' });
    const denied = JSON.parse(denyRes.payload).records;
    expect(denied).toHaveLength(1);
    expect(denied[0].reason).toBe('level_exceeds_max_inbound');

    const allowRes = await app.inject({ method: 'GET', url: '/api/privacy/audit?decision=allow' });
    expect(JSON.parse(allowRes.payload).records).toHaveLength(0);
  });

  it('applies the default policy on non-group channels in enforce mode', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app } = await buildApp();

    const plain = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'ordinary message' },
    });
    expect(plain.statusCode).toBe(201);
    const plainBody = JSON.parse(plain.payload);
    expect(plainBody.message.privacy.redacted).toBe(false);

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'tel 13800138000' },
    });
    expect(blocked.statusCode).toBe(403);
    expect(JSON.parse(blocked.payload).code).toBe('PRIVACY_DENIED');
  });
});

describe('Mode handling', () => {
  it('treats an invalid PRIVACY_MODE as observe', async () => {
    process.env.PRIVACY_MODE = 'bogus';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, { max_inbound_level: 'L1' });
    const content = 'tel 13800138000';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe(content);
    expect(message.privacy.redacted).toBe(false);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records[0].decision).toBe('allow');
    expect(records[0].reason).toBe('observe');
  });

  it('keeps observe behavior unchanged when PRIVACY_MODE is unset', async () => {
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const content = 'tel 13800138000';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe(content);
    expect(message.privacy.redacted).toBe(false);
    expect(message.privacy.level).toBe('L2');

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records[0].decision).toBe('allow');
    expect(records[0].reason).toBe('observe');
  });

  it('bypasses everything when PRIVACY_MODE=off', async () => {
    process.env.PRIVACY_MODE = 'off';
    const { app } = await buildApp();
    const group = await createPrivacyGroup(app, { max_inbound_level: 'L1' });
    const content = 'tel 13800138000 id 110101199003072316';

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${group.channel_id}/messages`,
      payload: { content },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.content).toBe(content);
    expect(message).not.toHaveProperty('privacy');

    const auditRes = await app.inject({ method: 'GET', url: '/api/privacy/audit' });
    expect(JSON.parse(auditRes.payload).records).toHaveLength(0);
  });
});

describe('Enforce mode: WebSocket message.send', () => {
  function channelMemberInsert(
    db: Awaited<ReturnType<typeof buildApp>>['db'],
    channelId: string,
    memberId: string,
  ): void {
    db.run('INSERT INTO channel_members (channel_id, member_id, member_kind) VALUES (?, ?, ?)', [
      channelId,
      memberId,
      'human',
    ]);
    db.save();
  }

  it('broadcasts the redacted message plus a privacy.decision event', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, db } = await buildApp();
    const group = await createPrivacyGroup(app, {
      max_inbound_level: 'L1',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const channelId = group.channel_id as string;

    const socket = new MockWebSocket();
    const client = handleConnection(socket as unknown as WebSocket, 'human');
    channelMemberInsert(db, channelId, client.id);
    socket.sent = [];

    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          v: 1,
          id: 'ws-msg-1',
          type: 'message.send',
          ts: Date.now(),
          data: { channel_id: channelId, content: 'tel 13800138000' },
        }),
      ),
    );

    const frames = socket.frames();
    const newFrame = frames.find((frame) => frame.type === 'message.new');
    expect(newFrame).toBeDefined();
    const broadcastMessage = newFrame?.data.message as {
      content: string;
      privacy: { redacted: boolean; redactions: Array<{ placeholder: string; type: string }> };
    };
    expect(broadcastMessage.content).toBe('tel PHONE_1');
    expect(broadcastMessage.privacy.redacted).toBe(true);
    expect(broadcastMessage.privacy.redactions).toEqual([
      { placeholder: 'PHONE_1', type: 'PHONE' },
    ]);

    const decisionFrame = frames.find((frame) => frame.type === 'privacy.decision');
    expect(decisionFrame).toBeDefined();
    expect(decisionFrame?.data.decision).toBe('redact');
    expect(decisionFrame?.data.level).toBe('L2');
    expect(decisionFrame?.data.channel).toBe('chat');
    expect(typeof decisionFrame?.data.auditId).toBe('string');
  });

  it('returns an error and does not broadcast or store when denied', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, db } = await buildApp();
    const group = await createPrivacyGroup(app, { max_inbound_level: 'L1' });
    const channelId = group.channel_id as string;

    const socket = new MockWebSocket();
    const client = handleConnection(socket as unknown as WebSocket, 'human');
    channelMemberInsert(db, channelId, client.id);
    socket.sent = [];

    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          v: 1,
          id: 'ws-msg-2',
          type: 'message.send',
          ts: Date.now(),
          data: { channel_id: channelId, content: 'tel 13800138000' },
        }),
      ),
    );

    const frames = socket.frames();
    const errorFrame = frames.find((frame) => frame.type === 'error');
    expect(errorFrame).toBeDefined();
    expect(errorFrame?.data.code).toBe('PRIVACY_DENIED');
    expect(errorFrame?.data.message).toBe('Message blocked by privacy policy');
    expect(JSON.stringify(frames)).not.toContain('13800138000');
    expect(frames.some((frame) => frame.type === 'message.new')).toBe(false);

    const messagesRes = await app.inject({
      method: 'GET',
      url: `/api/channels/${channelId}/messages`,
    });
    expect(JSON.parse(messagesRes.payload).messages).toHaveLength(0);
  });
});
