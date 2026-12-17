import { describe, it, expect, afterEach } from 'vitest';
import initSqlJs from 'sql.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket } from 'ws';
import { buildApp } from '../test-helpers.js';
import { DatabaseWrapper, migrate, setDatabase, resetDatabase } from '../db/index.js';
import { getClients, handleConnection } from '../ws/handler.js';
import { saveMessage, getRecentMessages } from './messages.js';

// IDSD Slice 7: message task_id pass-through (schema v15).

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

async function createRawDb(): Promise<DatabaseWrapper> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const wasmPath = path.resolve(
    __dirname,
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
  return new DatabaseWrapper(new SQL.Database());
}

async function buildDbAtVersion(version: number): Promise<DatabaseWrapper> {
  const db = await createRawDb();
  const privacyColumn = version >= 13 ? 'privacy_json TEXT,' : '';
  const domainColumn = version >= 12 ? 'domain_id TEXT,' : '';
  db.exec(`
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT,
      sender_id TEXT NOT NULL,
      sender_kind TEXT NOT NULL,
      content TEXT NOT NULL,
      ${privacyColumn}
      created_at INTEGER
    );
    CREATE TABLE reputation_records (
      id TEXT PRIMARY KEY,
      team_id TEXT,
      group_id TEXT,
      ${domainColumn}
      event_type TEXT NOT NULL,
      score_delta INTEGER NOT NULL,
      task_id TEXT,
      created_at INTEGER DEFAULT (unixepoch())
    );
  `);
  db.run(
    "INSERT INTO messages (id, channel_id, sender_id, sender_kind, content, created_at) VALUES ('m1', 'channel-general', 'user-1', 'human', 'legacy', 1)",
  );
  db.run(`PRAGMA user_version = ${version}`);
  return db;
}

describe('Message task_id — REST', () => {
  it('echoes taskId on POST and returns it in channel history', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'work item', task_id: 'task-abc-1' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.taskId).toBe('task-abc-1');

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    const { messages } = JSON.parse(history.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].taskId).toBe('task-abc-1');
  });

  it('omits the taskId key when task_id is absent, empty, blank or null', async () => {
    const { app } = await buildApp();
    const payloads: Array<Record<string, unknown>> = [
      { content: 'no task' },
      { content: 'empty task', task_id: '' },
      { content: 'blank task', task_id: '   ' },
      { content: 'null task', task_id: null },
    ];

    for (const payload of payloads) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/channels/channel-general/messages',
        payload,
      });
      expect(res.statusCode).toBe(201);
      expect(res.payload).not.toContain('taskId');
      expect(JSON.parse(res.payload).message).not.toHaveProperty('taskId');
    }

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    const { messages } = JSON.parse(history.payload);
    expect(messages).toHaveLength(4);
    for (const message of messages) {
      expect(message).not.toHaveProperty('taskId');
    }
  });

  it('rejects a non-string task_id with 400 and does not persist, audit or broadcast', async () => {
    const { app } = await buildApp();
    const socket = new MockWebSocket();
    handleConnection(socket as unknown as WebSocket, 'human');
    socket.sent = [];

    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'rejected content', task_id: 123 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload)).toEqual({ error: 'task_id must be a string' });

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    expect(JSON.parse(history.payload).messages).toHaveLength(0);
    expect(history.payload).not.toContain('rejected content');

    const audit = await app.inject({ method: 'GET', url: '/api/privacy/audit' });
    expect(JSON.parse(audit.payload).records).toHaveLength(0);

    const newFrames = socket.frames().filter((frame) => frame.type === 'message.new');
    expect(newFrames).toHaveLength(0);
  });

  it('does not require the referenced task to exist', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'orphan ref', task_id: 'no-such-task' },
    });
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.payload).message.taskId).toBe('no-such-task');

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    expect(JSON.parse(history.payload).messages[0].taskId).toBe('no-such-task');
  });

  it('keeps privacy and taskId together under observe mode', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/channels/channel-general/messages',
      payload: { content: 'call me 13800138000', task_id: 'task-priv-1' },
    });
    expect(res.statusCode).toBe(201);
    const { message } = JSON.parse(res.payload);
    expect(message.taskId).toBe('task-priv-1');
    expect(message.privacy.level).toBe('L2');
    expect(message.privacy.taint).toContain('PHONE');
    expect(message.privacy.redacted).toBe(false);
  });

  it('omits taskId for legacy rows stored without task_id', async () => {
    const { app, db } = await buildApp();
    db.run(
      'INSERT INTO messages (id, channel_id, sender_id, sender_kind, content, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['legacy-1', 'channel-general', 'user-1', 'human', 'legacy message', Date.now()],
    );
    db.save();

    const res = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    const { messages } = JSON.parse(res.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('legacy message');
    expect(messages[0]).not.toHaveProperty('taskId');
  });

  it('saveMessage treats blank taskId as absent', async () => {
    await buildApp();
    const msg = saveMessage({
      channelId: 'ch-task',
      senderId: 'user-1',
      senderKind: 'human',
      content: 'blank',
      taskId: '   ',
    });
    expect(msg).not.toHaveProperty('taskId');
    const recent = getRecentMessages('ch-task', 10);
    expect(recent[0]).not.toHaveProperty('taskId');
  });
});

describe('Message task_id — WebSocket message.send', () => {
  it('persists and broadcasts taskId', async () => {
    const { app } = await buildApp();
    const socket = new MockWebSocket();
    handleConnection(socket as unknown as WebSocket, 'human');
    socket.sent = [];

    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          v: 1,
          id: 'ws-task-1',
          type: 'message.send',
          ts: Date.now(),
          data: { channel_id: 'channel-general', content: 'ws work', task_id: 'task-ws-1' },
        }),
      ),
    );

    const frames = socket.frames();
    const newFrame = frames.find((frame) => frame.type === 'message.new');
    expect(newFrame).toBeDefined();
    expect((newFrame?.data.message as { taskId?: string }).taskId).toBe('task-ws-1');

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    const { messages } = JSON.parse(history.payload);
    expect(messages).toHaveLength(1);
    expect(messages[0].taskId).toBe('task-ws-1');
  });

  it('rejects a non-string task_id without storing or broadcasting', async () => {
    const { app } = await buildApp();
    const socket = new MockWebSocket();
    handleConnection(socket as unknown as WebSocket, 'human');
    socket.sent = [];

    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          v: 1,
          id: 'ws-task-2',
          type: 'message.send',
          ts: Date.now(),
          data: { channel_id: 'channel-general', content: 'bad ws', task_id: 42 },
        }),
      ),
    );

    const frames = socket.frames();
    const errorFrame = frames.find((frame) => frame.type === 'error');
    expect(errorFrame).toBeDefined();
    expect(errorFrame?.data.code).toBe('INVALID_PAYLOAD');
    expect(errorFrame?.data.message).toBe('task_id must be a string');
    expect(frames.some((frame) => frame.type === 'message.new')).toBe(false);

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    expect(JSON.parse(history.payload).messages).toHaveLength(0);
  });

  it('treats empty and blank task_id as absent on the WS path', async () => {
    const { app } = await buildApp();
    const socket = new MockWebSocket();
    handleConnection(socket as unknown as WebSocket, 'human');
    socket.sent = [];

    for (const taskId of ['', '  ', null]) {
      socket.emit(
        'message',
        Buffer.from(
          JSON.stringify({
            v: 1,
            id: `ws-blank-${String(taskId)}`,
            type: 'message.send',
            ts: Date.now(),
            data: { channel_id: 'channel-general', content: 'blank ws', task_id: taskId },
          }),
        ),
      );
    }

    const newFrames = socket.frames().filter((frame) => frame.type === 'message.new');
    expect(newFrames).toHaveLength(3);
    for (const frame of newFrames) {
      expect(frame.data.message).not.toHaveProperty('taskId');
    }
    expect(JSON.stringify(newFrames)).not.toContain('taskId');

    const history = await app.inject({ method: 'GET', url: '/api/channels/channel-general/messages' });
    expect(JSON.parse(history.payload).messages).toHaveLength(3);
  });
});

describe('Message task_id — schema migration to v15', () => {
  it('migrates v11, v12, v13 and v14 databases all the way to v15', async () => {
    for (const startVersion of [11, 12, 13, 14]) {
      const db = await buildDbAtVersion(startVersion);
      setDatabase(db);

      migrate(db);

      const versionResult = db.exec('PRAGMA user_version');
      expect(versionResult[0].values[0][0]).toBe(16);

      const columns = db.exec('PRAGMA table_info(messages)')[0].values.map((v) => String(v[1]));
      expect(columns).toContain('task_id');
      expect(columns).toContain('privacy_json');

      const stmt = db.prepare('SELECT content, task_id FROM messages WHERE id = ?');
      stmt.bind(['m1']);
      expect(stmt.step()).toBe(true);
      const row = stmt.getAsObject() as { content: string; task_id: string | null };
      stmt.free();
      expect(row.content).toBe('legacy');
      expect(row.task_id).toBeNull();

      // Re-running the migration is a harmless no-op
      expect(() => migrate(db)).not.toThrow();
      expect(db.exec('PRAGMA user_version')[0].values[0][0]).toBe(16);

      resetDatabase();
    }
  });

  it('does not fail when a v14 database already has the task_id column', async () => {
    const db = await createRawDb();
    db.exec(`
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        sender_id TEXT NOT NULL,
        sender_kind TEXT NOT NULL,
        content TEXT NOT NULL,
        privacy_json TEXT,
        task_id TEXT,
        created_at INTEGER
      );
      CREATE TABLE privacy_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    db.run('PRAGMA user_version = 14');
    setDatabase(db);

    expect(() => migrate(db)).not.toThrow();

    const versionResult = db.exec('PRAGMA user_version');
    expect(versionResult[0].values[0][0]).toBe(16);
    const columns = db.exec('PRAGMA table_info(messages)')[0].values.map((v) => String(v[1]));
    expect(columns.filter((c) => c === 'task_id')).toHaveLength(1);
  });
});
