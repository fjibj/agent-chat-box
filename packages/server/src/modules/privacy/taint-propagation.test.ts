import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'crypto';
import { WebSocket } from 'ws';
import { buildApp, createTeam, createGroup } from '../../test-helpers.js';
import { getClients, handleConnection } from '../../ws/handler.js';
import { resetDatabase } from '../../db/index.js';

// IDSD Slice 10: task → message level and taint propagation through the gateway.

const ID_CARD = '110101199003072316';
const PHONE = '13800138000';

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

afterEach(() => {
  delete process.env.PRIVACY_MODE;
  getClients().clear();
  resetDatabase();
});

async function setupGroup(privacy?: Record<string, unknown>) {
  const { app, db } = await buildApp();
  const team = await createTeam(app, 'Task Team', 'user-1');
  const group = await createGroup(app, 'Task Group', team.id);
  if (privacy) {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/groups/${group.id}/privacy`,
      payload: { privacy },
    });
    expect(res.statusCode).toBe(200);
  }
  return { app, db, team, group, channelId: group.channel_id as string };
}

async function createGroupTask(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  groupId: string,
  teamId: string,
  title: string,
  description = '',
) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/groups/${groupId}/tasks`,
    payload: { title, description, source_team_id: teamId, creator_id: 'user-1' },
  });
  expect(res.statusCode).toBe(201);
  return JSON.parse(res.payload) as { id: string; required_level: string };
}

describe('IDSD-S10: taint propagation from task to message', () => {
  it('inherits level and taint from the task in observe mode', async () => {
    const { app, team, group, channelId } = await setupGroup();
    const task = await createGroupTask(app, group.id, team.id, `身份证 ${ID_CARD} 材料`);
    expect(task.required_level).toBe('L3');

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '请查收材料', task_id: task.id },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.taskId).toBe(task.id);
    expect(message.privacy.level).toBe('L3');
    expect(message.privacy.taint).toEqual(['ID_CARD']);
    expect(message.privacy.redacted).toBe(false);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}&channel=chat&decision=allow`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].level).toBe('L3');
    // entity_counts and payload_hash only cover the message body
    expect(records[0].entity_counts).toEqual({});
    const expectedHash = crypto.createHash('sha256').update('请查收材料', 'utf8').digest('hex');
    expect(records[0].payload_hash).toBe(expectedHash);
  });

  it('merges taints with body types first and de-duplicates', async () => {
    const { app, team, group, channelId } = await setupGroup();
    const task = await createGroupTask(app, group.id, team.id, `身份证 ${ID_CARD} 材料`);

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: `联系电话 ${PHONE}`, task_id: task.id },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.privacy.level).toBe('L3');
    expect(message.privacy.taint).toEqual(['PHONE', 'ID_CARD']);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}&channel=chat&decision=allow`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records[0].entity_counts).toEqual({ PHONE: 1 });
  });

  it('does not inherit when the referenced task does not exist', async () => {
    const { app, channelId } = await setupGroup();
    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '纯文本', task_id: 'no-such-task' },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.taskId).toBe('no-such-task');
    expect(message.privacy.level).toBe('L1');
    expect(message.privacy.taint).toEqual([]);
  });

  it('classifies task description together with the title', async () => {
    const { app, team, group, channelId } = await setupGroup();
    const task = await createGroupTask(
      app,
      group.id,
      team.id,
      '普通标题',
      `补充联系方式 ${PHONE}`,
    );
    expect(task.required_level).toBe('L2');

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '普通文本', task_id: task.id },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.privacy.level).toBe('L2');
    expect(message.privacy.taint).toEqual(['PHONE']);
  });

  it('denies a message whose inherited task level exceeds max_inbound_level', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, team, group, channelId } = await setupGroup({
      max_inbound_level: 'L2',
      outbound: { auto_redact: false, entities: [], mode: 'placeholder' },
    });
    const task = await createGroupTask(app, group.id, team.id, `身份证 ${ID_CARD} 材料`);

    const denied = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '普通文本', task_id: task.id },
    });
    expect(denied.statusCode).toBe(403);
    expect(JSON.parse(denied.payload).code).toBe('PRIVACY_DENIED');

    // Control: the same body without a task is allowed.
    const allowed = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: '普通文本' },
    });
    expect(allowed.statusCode).toBe(201);

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}&channel=chat&decision=deny`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].level).toBe('L3');
    expect(records[0].reason).toBe('level_exceeds_max_inbound');
  });

  it('still denies after redaction when the inherited task level exceeds the limit', async () => {
    process.env.PRIVACY_MODE = 'enforce';
    const { app, team, group, channelId } = await setupGroup({
      max_inbound_level: 'L2',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const task = await createGroupTask(app, group.id, team.id, `身份证 ${ID_CARD} 材料`);

    const res = await app.inject({
      method: 'POST',
      url: `/api/channels/${channelId}/messages`,
      payload: { content: `电话 ${PHONE}`, task_id: task.id },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.payload).code).toBe('PRIVACY_DENIED');

    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/privacy/audit?group_id=${group.id}&channel=chat&decision=deny`,
    });
    const { records } = JSON.parse(auditRes.payload);
    expect(records).toHaveLength(1);
    expect(records[0].level).toBe('L3');
  });

  it('inherits task level and taint on the WebSocket message.send path', async () => {
    const { app, team, group } = await setupGroup();
    const task = await createGroupTask(app, group.id, team.id, `身份证 ${ID_CARD} 材料`);

    const socket = new MockWebSocket();
    handleConnection(socket as unknown as WebSocket, 'human');
    socket.sent = [];
    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          v: 1,
          id: 'ws-taint-1',
          type: 'message.send',
          ts: Date.now(),
          data: { channel_id: 'channel-general', content: '普通文本', task_id: task.id },
        }),
      ),
    );

    const newFrame = socket.frames().find((frame) => frame.type === 'message.new');
    expect(newFrame).toBeDefined();
    const saved = (newFrame?.data.message as {
      privacy?: { level?: string; taint?: string[] };
      taskId?: string;
    });
    expect(saved.taskId).toBe(task.id);
    expect(saved.privacy?.level).toBe('L3');
    expect(saved.privacy?.taint).toEqual(['ID_CARD']);
  });
});
