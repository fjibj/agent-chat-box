import { describe, it, expect, afterEach } from 'vitest';
import initSqlJs from 'sql.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { DatabaseWrapper, migrate, setDatabase, resetDatabase } from '../../db/index.js';

// IDSD Privacy Slice 1: schema v12 → v13 migration.

afterEach(() => {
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
    '..',
    'node_modules',
    'sql.js',
    'dist',
    'sql-wasm.wasm',
  );
  const SQL = await initSqlJs({ locateFile: () => wasmPath });
  return new DatabaseWrapper(new SQL.Database());
}

describe('Privacy schema migration v12 → v13', () => {
  it('adds privacy_audit, messages.privacy_json and bumps the version', async () => {
    const db = await createRawDb();
    setDatabase(db);

    // Minimal v12 database: messages without privacy_json, no privacy_audit table
    db.exec(`
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        sender_id TEXT NOT NULL,
        sender_kind TEXT NOT NULL,
        sender_name TEXT,
        content TEXT NOT NULL,
        mentions TEXT,
        reply_to TEXT,
        attachments TEXT,
        created_at INTEGER
      );
      CREATE TABLE reputation_records (
        id TEXT PRIMARY KEY,
        team_id TEXT,
        group_id TEXT,
        event_type TEXT NOT NULL,
        score_delta INTEGER NOT NULL,
        task_id TEXT,
        domain_id TEXT,
        created_at INTEGER DEFAULT (unixepoch())
      );
    `);
    db.run(
      "INSERT INTO messages (id, channel_id, sender_id, sender_kind, content, created_at) VALUES ('m1', 'channel-general', 'user-1', 'human', 'legacy', 1)",
    );
    db.run('PRAGMA user_version = 12');

    migrate(db);

    const versionResult = db.exec('PRAGMA user_version');
    expect(versionResult[0].values[0][0]).toBe(15);

    const messageColumns = db.exec('PRAGMA table_info(messages)')[0].values.map((v) => String(v[1]));
    expect(messageColumns).toContain('privacy_json');

    const auditColumns = db
      .exec('PRAGMA table_info(privacy_audit)')[0]
      .values.map((v) => String(v[1]));
    expect(auditColumns).toEqual(
      expect.arrayContaining([
        'id',
        'ts',
        'group_id',
        'domain_id',
        'task_id',
        'channel',
        'actor_id',
        'actor_team_id',
        'receiver_team_id',
        'level',
        'decision',
        'reason',
        'entity_counts',
        'payload_hash',
        'policy_id',
        'attestation_id',
      ]),
    );

    // Existing message survives the migration with a NULL privacy label
    const stmt = db.prepare('SELECT content, privacy_json FROM messages WHERE id = ?');
    stmt.bind(['m1']);
    expect(stmt.step()).toBe(true);
    const row = stmt.getAsObject() as { content: string; privacy_json: string | null };
    stmt.free();
    expect(row.content).toBe('legacy');
    expect(row.privacy_json).toBeNull();

    // Running the migration again is a harmless no-op
    expect(() => migrate(db)).not.toThrow();
  });
});
