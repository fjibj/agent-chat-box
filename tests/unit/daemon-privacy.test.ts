import http from 'http';
import crypto from 'crypto';
import type { AddressInfo } from 'net';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { classifyText } from '@agent-chat-box/shared';
import type { EntityType, PrivacyPolicy, Task } from '@agent-chat-box/shared';
import {
  RedactionVault,
  classifyLocal,
  redactLocal,
  syncGroupPolicy,
  getCachedGroupPolicy,
  clearPolicyCache,
  DaemonPrivacyGuard,
  getDaemonPrivacyMode,
} from '../../packages/daemon/src/privacy/index.js';
import { ProcessManager } from '../../packages/daemon/src/process-manager.js';
import type {
  BaseAgentDriver,
  AgentProcess,
  TaskResult,
} from '../../packages/daemon/src/agent-driver/base.js';
import type { DaemonConnection } from '../../packages/daemon/src/connection.js';

const PHONE_A = '13800138000';
const PHONE_B = '13900139000';
const ID_CARD = '110105199001011234';

function makePolicy(overrides: Partial<PrivacyPolicy> = {}): PrivacyPolicy {
  return {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L1',
    outbound: { auto_redact: false, entities: [], mode: 'placeholder' },
    logging: { store_content: true, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
    ...overrides,
  };
}

const originalPrivacyMode = process.env.PRIVACY_MODE;

afterEach(() => {
  if (originalPrivacyMode === undefined) delete process.env.PRIVACY_MODE;
  else process.env.PRIVACY_MODE = originalPrivacyMode;
});

describe('RedactionVault', () => {
  it('saves and restores per task without leaking placeholders across tasks', () => {
    const vault = new RedactionVault();
    vault.save('t1', { PHONE_1: PHONE_A, ID_CARD_1: ID_CARD });

    expect(vault.has('t1')).toBe(true);
    expect(vault.has('t2')).toBe(false);
    expect(vault.restore('t1', `联系 PHONE_1，证件 ID_CARD_1`)).toBe(
      `联系 ${PHONE_A}，证件 ${ID_CARD}`,
    );
    expect(vault.restore('t1', '未知 PERSON_1 与 PHONE_1')).toBe(`未知 PERSON_1 与 ${PHONE_A}`);
    expect(vault.restore('t2', '联系 PHONE_1')).toBe('联系 PHONE_1');
  });

  it('replaces every occurrence of a placeholder', () => {
    const vault = new RedactionVault();
    vault.save('t1', { PHONE_1: PHONE_A });
    expect(vault.restore('t1', 'PHONE_1 和 PHONE_1')).toBe(`${PHONE_A} 和 ${PHONE_A}`);
  });

  it('merges mappings and keeps the first raw value for duplicate placeholders', () => {
    const vault = new RedactionVault();
    vault.save('t1', { PHONE_1: PHONE_A });
    vault.save('t1', { PHONE_1: PHONE_B, PHONE_2: PHONE_B });
    expect(vault.restore('t1', 'PHONE_1 PHONE_2')).toBe(`${PHONE_A} ${PHONE_B}`);
  });

  it('drops a task mapping and allows saving again', () => {
    const vault = new RedactionVault();
    vault.save('t1', { PHONE_1: PHONE_A });
    vault.save('t2', { PHONE_1: PHONE_B });

    vault.drop('t1');
    expect(vault.has('t1')).toBe(false);
    expect(vault.restore('t1', 'PHONE_1')).toBe('PHONE_1');
    expect(vault.restore('t2', 'PHONE_1')).toBe(PHONE_B);

    vault.save('t1', { PHONE_1: PHONE_B });
    expect(vault.restore('t1', 'PHONE_1')).toBe(PHONE_B);
  });

  it('restores longer placeholders first (PHONE_10 is not cut by PHONE_1)', () => {
    const vault = new RedactionVault();
    vault.save('t1', { PHONE_1: PHONE_A, PHONE_10: PHONE_B });
    expect(vault.restore('t1', 'PHONE_1 PHONE_10 PHONE_10')).toBe(
      `${PHONE_A} ${PHONE_B} ${PHONE_B}`,
    );
  });

  it('isolates identical placeholders in different tasks', () => {
    const vault = new RedactionVault();
    vault.save('tA', { PHONE_1: PHONE_A });
    vault.save('tB', { PHONE_1: PHONE_B });
    expect(vault.restore('tA', 'PHONE_1')).toBe(PHONE_A);
    expect(vault.restore('tB', 'PHONE_1')).toBe(PHONE_B);
    vault.drop('tA');
    expect(vault.restore('tB', 'PHONE_1')).toBe(PHONE_B);
  });
});

describe('classifyLocal', () => {
  it('matches shared classifyText', () => {
    const text = `电话 ${PHONE_A} 邮箱 user@example.com`;
    const local = classifyLocal(text);
    expect(local).toEqual(classifyText(text));
    expect(local.level).toBe('L2');
    expect(local.taint).toEqual(expect.arrayContaining(['PHONE', 'EMAIL']));
    expect(local.entity_counts.PHONE).toBe(1);
    expect(local.entity_counts.EMAIL).toBe(1);
  });
});

describe('redactLocal', () => {
  it('redacts placeholders in order of appearance and records mapping', () => {
    const result = redactLocal(`电话 ${PHONE_A} 和 ${PHONE_B}`, ['PHONE'], 'placeholder');
    expect(result.content).toBe('电话 PHONE_1 和 PHONE_2');
    expect(result.redactions).toEqual([
      { placeholder: 'PHONE_1', type: 'PHONE' },
      { placeholder: 'PHONE_2', type: 'PHONE' },
    ]);
    expect(result.mapping).toEqual({ PHONE_1: PHONE_A, PHONE_2: PHONE_B });
    expect(result.level).toBe('L2');
    expect(result.taint).toEqual(['PHONE']);
  });

  it('classifies the full text even when only a subset of entities is redacted', () => {
    const text = `电话 ${PHONE_A} 证件 ${ID_CARD}`;
    const entities: EntityType[] = ['PHONE'];
    const result = redactLocal(text, entities, 'placeholder');
    expect(result.content).toBe(`电话 PHONE_1 证件 ${ID_CARD}`);
    expect(result.mapping).toEqual({ PHONE_1: PHONE_A });
    expect(result.level).toBe('L3');
    expect(result.taint).toEqual(expect.arrayContaining(['PHONE', 'ID_CARD']));
  });

  it('redacts with hash placeholders based on sha256 prefix', () => {
    const expected = crypto.createHash('sha256').update(PHONE_A, 'utf8').digest('hex').slice(0, 8);
    const result = redactLocal(`电话 ${PHONE_A}`, ['PHONE'], 'hash');
    expect(result.content).toBe(`电话 PHONE_${expected}`);
    expect(result.mapping).toEqual({ [`PHONE_${expected}`]: PHONE_A });
  });

  it('drops hits without adding vault mappings', () => {
    const result = redactLocal(`电话 ${PHONE_A} 请回电`, ['PHONE'], 'drop');
    expect(result.content).toBe('电话  请回电');
    expect(result.redactions).toEqual([{ placeholder: '', type: 'PHONE' }]);
    expect(result.mapping).toEqual({});
    expect(result.level).toBe('L2');
  });

  it('returns original text when nothing matches but still reports classification', () => {
    const text = `证件 ${ID_CARD}`;
    const result = redactLocal(text, ['PHONE'], 'placeholder');
    expect(result.content).toBe(text);
    expect(result.redactions).toEqual([]);
    expect(result.mapping).toEqual({});
    expect(result.level).toBe('L3');
    expect(result.taint).toContain('ID_CARD');
  });
});

describe('DaemonPrivacyGuard', () => {
  it('reads PRIVACY_MODE at call time and defaults to observe', () => {
    delete process.env.PRIVACY_MODE;
    expect(getDaemonPrivacyMode()).toBe('observe');
    process.env.PRIVACY_MODE = 'off';
    expect(getDaemonPrivacyMode()).toBe('off');
    process.env.PRIVACY_MODE = 'enforce';
    expect(getDaemonPrivacyMode()).toBe('enforce');
    process.env.PRIVACY_MODE = 'bogus';
    expect(getDaemonPrivacyMode()).toBe('observe');
  });

  it('off mode bypasses completely even without a policy', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'off' });
    const prepared = guard.prepareOutbound({ text: `电话 ${PHONE_A}`, policy: null, taskId: 't1' });
    expect(prepared).toEqual({ content: `电话 ${PHONE_A}` });
    expect(guard.vault.has('t1')).toBe(false);
  });

  it('observe mode tags without rewriting or writing the vault', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'observe' });
    const prepared = guard.prepareOutbound({
      text: `电话 ${PHONE_A}`,
      policy: null,
      taskId: 't1',
    });
    expect(prepared).toEqual({
      content: `电话 ${PHONE_A}`,
      privacy: { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'default' },
    });
    expect(guard.vault.has('t1')).toBe(false);
  });

  it('observe mode uses policy default_level when available', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'observe' });
    const prepared = guard.prepareOutbound({
      text: '普通文本',
      policy: makePolicy({ default_level: 'L2' }),
      policyId: 'group-1',
    });
    expect(prepared.privacy).toEqual({
      level: 'L2',
      taint: [],
      redacted: false,
      policyId: 'group-1',
    });
  });

  it('enforce mode blocks when policy is unavailable', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'enforce' });
    const prepared = guard.prepareOutbound({
      text: `电话 ${PHONE_A}`,
      policy: null,
      taskId: 't1',
    });
    expect(prepared).toEqual({
      content: `电话 ${PHONE_A}`,
      blocked: true,
      reason: 'policy_unavailable',
    });
    expect(prepared.privacy).toBeUndefined();
    expect(guard.vault.has('t1')).toBe(false);
  });

  it('enforce mode with auto_redact=false tags without redacting', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'enforce' });
    const prepared = guard.prepareOutbound({
      text: `电话 ${PHONE_A}`,
      policy: makePolicy({
        outbound: { auto_redact: false, entities: ['PHONE'], mode: 'placeholder' },
      }),
      taskId: 't1',
    });
    expect(prepared.blocked).toBeUndefined();
    expect(prepared.content).toBe(`电话 ${PHONE_A}`);
    expect(prepared.privacy).toEqual({
      level: 'L2',
      taint: ['PHONE'],
      redacted: false,
      policyId: 'default',
    });
    expect(guard.vault.has('t1')).toBe(false);
  });

  it('enforce mode redacts, stores the mapping per task and restores inbound text', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'enforce' });
    const policy = makePolicy({
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });

    const prepared = guard.prepareOutbound({
      text: `电话 ${PHONE_A} 请回电`,
      policy,
      policyId: 'group-1',
      taskId: 't1',
    });
    expect(prepared.content).toBe('电话 PHONE_1 请回电');
    expect(prepared.privacy).toEqual({
      level: 'L2',
      taint: ['PHONE'],
      redacted: true,
      redactions: [{ placeholder: 'PHONE_1', type: 'PHONE' }],
      policyId: 'group-1',
    });
    expect(guard.vault.has('t1')).toBe(true);
    expect(guard.restoreInbound('t1', '请回电 PHONE_1')).toBe(`请回电 ${PHONE_A}`);

    guard.finishTask('t1');
    expect(guard.vault.has('t1')).toBe(false);
    expect(guard.restoreInbound('t1', '请回电 PHONE_1')).toBe('请回电 PHONE_1');
  });

  it('does not create a vault mapping without a taskId', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'enforce' });
    const policy = makePolicy({
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const prepared = guard.prepareOutbound({ text: `电话 ${PHONE_A}`, policy });
    expect(prepared.content).toBe('电话 PHONE_1');
    expect(prepared.privacy?.policyId).toBe('default');
    expect(guard.vault.has('t1')).toBe(false);
  });

  it('uses max(default_level, classified level) for the privacy label', () => {
    const guard = new DaemonPrivacyGuard({ getMode: () => 'enforce' });
    const policy = makePolicy({
      default_level: 'L3',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    });
    const prepared = guard.prepareOutbound({ text: `电话 ${PHONE_A}`, policy, taskId: 't1' });
    expect(prepared.privacy?.level).toBe('L3');
    expect(guard.restoreInbound('t1', '电话 PHONE_1')).toBe(`电话 ${PHONE_A}`);
  });
});

describe('policy-sync', () => {
  let server: http.Server;
  let baseUrl: string;
  let wsUrl: string;
  let currentPolicy: Record<string, unknown>;

  beforeAll(async () => {
    currentPolicy = {
      ...makePolicy(),
      default_level: 'L2',
      outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    };

    server = http.createServer((req, res) => {
      const url = req.url || '';
      if (req.method === 'GET' && url === '/api/groups/group-a/privacy') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ privacy: currentPolicy }));
        return;
      }
      if (req.method === 'GET' && url === '/api/groups/group-partial/privacy') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ privacy: { default_level: 'L2' } }));
        return;
      }
      if (req.method === 'GET' && url === '/api/groups/group-bad/privacy') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ privacy: 'not-an-object' }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Group not found' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    clearPolicyCache();
  });

  it('fetches and caches a group policy over http', async () => {
    expect(getCachedGroupPolicy('group-a')).toBeUndefined();
    const result = await syncGroupPolicy(`${baseUrl}/`, 'group-a');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.policy).toEqual(currentPolicy);
    expect(getCachedGroupPolicy('group-a')).toEqual(result.policy);
  });

  it('returns the cached policy until force is requested', async () => {
    const first = await syncGroupPolicy(baseUrl, 'group-a');
    expect(first.ok).toBe(true);

    const updated = {
      ...currentPolicy,
      default_level: 'L3',
    };
    currentPolicy = updated;

    const cached = await syncGroupPolicy(baseUrl, 'group-a');
    expect(cached.ok && cached.policy.default_level).toBe('L2');

    const forced = await syncGroupPolicy(baseUrl, 'group-a', { force: true });
    expect(forced.ok && forced.policy.default_level).toBe('L3');
    expect(getCachedGroupPolicy('group-a')?.default_level).toBe('L3');
  });

  it('accepts ws:// server URLs', async () => {
    const result = await syncGroupPolicy(wsUrl, 'group-a');
    expect(result.ok).toBe(true);
  });

  it('fills missing policy fields with defaults', async () => {
    const result = await syncGroupPolicy(baseUrl, 'group-partial');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.policy.default_level).toBe('L2');
    expect(result.policy.outbound).toEqual({
      auto_redact: false,
      entities: [],
      mode: 'placeholder',
    });
    expect(result.policy.logging).toEqual({
      store_content: true,
      store_metadata: true,
      retention_days: 30,
    });
  });

  it('returns ok:false without throwing or caching for unknown groups and invalid bodies', async () => {
    const missing = await syncGroupPolicy(baseUrl, 'group-missing');
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(typeof missing.error).toBe('string');
    expect(getCachedGroupPolicy('group-missing')).toBeUndefined();

    const bad = await syncGroupPolicy(baseUrl, 'group-bad');
    expect(bad.ok).toBe(false);
    expect(getCachedGroupPolicy('group-bad')).toBeUndefined();
  });

  it('returns ok:false for an unreachable server', async () => {
    const result = await syncGroupPolicy('http://127.0.0.1:1', 'group-a');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
  });

  it('keeps the previous cache when a forced sync fails', async () => {
    const first = await syncGroupPolicy(baseUrl, 'group-a');
    expect(first.ok).toBe(true);
    const before = getCachedGroupPolicy('group-a');

    const failed = await syncGroupPolicy(baseUrl, 'group-missing', { force: true });
    expect(failed.ok).toBe(false);
    expect(getCachedGroupPolicy('group-a')).toEqual(before);
  });

  it('clearPolicyCache removes every entry', async () => {
    await syncGroupPolicy(baseUrl, 'group-a');
    clearPolicyCache();
    expect(getCachedGroupPolicy('group-a')).toBeUndefined();
  });
});

describe('ProcessManager privacy integration', () => {
  it('redacts task output before sending when enforce mode has a cached policy', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/api/groups/group-a/privacy') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            privacy: makePolicy({
              outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
            }),
          }),
        );
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Group not found' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    clearPolicyCache();
    await syncGroupPolicy(`http://127.0.0.1:${port}`, 'group-a');

    process.env.PRIVACY_MODE = 'enforce';
    const sent: Array<{ type: string; data: unknown }> = [];
    const connection = {
      send: (type: string, data: unknown) => {
        sent.push({ type, data });
      },
    } as unknown as DaemonConnection;

    let completeCallback: ((result: TaskResult) => void) | null = null;
    const agentProcess: AgentProcess = {
      id: 'proc-1',
      status: 'running',
      onOutput: () => {},
      onComplete: (cb) => {
        completeCallback = cb;
      },
      onError: () => {},
      kill: () => {},
    };
    const driver = {
      name: 'fake',
      start: async () => agentProcess,
    } as unknown as BaseAgentDriver;

    const task = {
      id: 'task-1',
      channelId: 'ch-1',
      title: 'call back',
      priority: 'normal',
      mode: 'assign',
      status: 'claimed',
      creatorId: 'u-1',
      groupId: 'group-a',
      timeoutSeconds: 60,
      maxRetries: 0,
      retryCount: 0,
      createdAt: Date.now(),
    } as Task;

    const manager = new ProcessManager(connection);
    await manager.start('agent-1', driver, task, 'context');
    expect(completeCallback).not.toBeNull();
    completeCallback!({ output: `电话 ${PHONE_A}`, exitCode: 0 });

    const update = sent.find(
      (item) =>
        item.type === 'task.update' && (item.data as { status?: string }).status === 'completed',
    );
    expect(update).toBeDefined();
    const payload = update!.data as Record<string, unknown>;
    expect(payload.output).toBe('电话 PHONE_1');
    expect((payload.privacy as { redacted?: boolean }).redacted).toBe(true);

    await new Promise<void>((resolve) => server.close(() => resolve()));
    clearPolicyCache();
  });
});
