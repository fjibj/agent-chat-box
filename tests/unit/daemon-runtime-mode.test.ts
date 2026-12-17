import http from 'http';
import type { AddressInfo } from 'net';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type { PrivacyPolicy } from '@agent-chat-box/shared';
import {
  DaemonPrivacyGuard,
  getDaemonPrivacyMode,
  getRuntimePrivacyModeOverride,
  clearRuntimePrivacyModeCache,
  syncRuntimePrivacyMode,
} from '../../packages/daemon/src/privacy/index.js';

const PHONE = '13800138000';

function makePolicy(overrides: Partial<PrivacyPolicy> = {}): PrivacyPolicy {
  return {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L1',
    outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    logging: { store_content: true, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
    ...overrides,
  };
}

let server: http.Server;
let baseUrl: string;
let wsUrl: string;
let runtimeState: { mode: string; source: string; env_mode: string };

beforeAll(async () => {
  runtimeState = { mode: 'off', source: 'env', env_mode: 'off' };

  server = http.createServer((req, res) => {
    const url = req.url || '';
    const suffix = '/api/privacy/mode';
    if (req.method === 'GET' && url.endsWith(suffix)) {
      const prefix = url.slice(0, -suffix.length);
      if (prefix === '') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(runtimeState));
        return;
      }
      if (prefix === '/bad-mode') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ mode: 'bogus', source: 'runtime', env_mode: 'observe' }));
        return;
      }
      if (prefix === '/bad-source') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ mode: 'enforce', source: 'other', env_mode: 'observe' }));
        return;
      }
      if (prefix === '/non-object') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(['enforce']));
        return;
      }
      if (prefix === '/bad-json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('not-json');
        return;
      }
      if (prefix === '/error') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'boom' }));
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const originalPrivacyMode = process.env.PRIVACY_MODE;

beforeEach(() => {
  clearRuntimePrivacyModeCache();
  delete process.env.PRIVACY_MODE;
  runtimeState = { mode: 'off', source: 'env', env_mode: 'off' };
});

afterEach(() => {
  clearRuntimePrivacyModeCache();
  if (originalPrivacyMode === undefined) delete process.env.PRIVACY_MODE;
  else process.env.PRIVACY_MODE = originalPrivacyMode;
});

describe('runtime privacy mode sync', () => {
  it('caches a runtime override and falls back to env when cleared on the server', async () => {
    runtimeState = { mode: 'enforce', source: 'runtime', env_mode: 'observe' };

    const result = await syncRuntimePrivacyMode(baseUrl);
    expect(result).toEqual({
      ok: true,
      runtime_mode: 'enforce',
      mode: 'enforce',
      source: 'runtime',
    });
    expect(getRuntimePrivacyModeOverride()).toBe('enforce');
    expect(getDaemonPrivacyMode()).toBe('enforce');

    runtimeState = { mode: 'observe', source: 'env', env_mode: 'observe' };
    const cleared = await syncRuntimePrivacyMode(baseUrl);
    expect(cleared).toEqual({
      ok: true,
      runtime_mode: null,
      mode: 'observe',
      source: 'env',
    });
    expect(getRuntimePrivacyModeOverride()).toBeNull();
    expect(getDaemonPrivacyMode()).toBe('observe');
  });

  it('treats source env as no runtime override even when mode is enforce', async () => {
    runtimeState = { mode: 'enforce', source: 'env', env_mode: 'enforce' };

    const result = await syncRuntimePrivacyMode(baseUrl);
    expect(result).toEqual({
      ok: true,
      runtime_mode: null,
      mode: 'enforce',
      source: 'env',
    });
    expect(getRuntimePrivacyModeOverride()).toBeNull();
    process.env.PRIVACY_MODE = 'off';
    expect(getDaemonPrivacyMode()).toBe('off');
  });

  it('falls back to the daemon PRIVACY_MODE env rules when there is no override', async () => {
    runtimeState = { mode: 'observe', source: 'env', env_mode: 'observe' };
    const result = await syncRuntimePrivacyMode(baseUrl);
    expect(result.ok).toBe(true);

    delete process.env.PRIVACY_MODE;
    expect(getDaemonPrivacyMode()).toBe('observe');
    process.env.PRIVACY_MODE = 'off';
    expect(getDaemonPrivacyMode()).toBe('off');
    process.env.PRIVACY_MODE = 'enforce';
    expect(getDaemonPrivacyMode()).toBe('enforce');
    process.env.PRIVACY_MODE = 'bogus';
    expect(getDaemonPrivacyMode()).toBe('observe');
  });

  it('syncs over ws:// URLs and trailing slashes', async () => {
    runtimeState = { mode: 'off', source: 'runtime', env_mode: 'observe' };

    const wsResult = await syncRuntimePrivacyMode(`${wsUrl}/`);
    expect(wsResult).toEqual({ ok: true, runtime_mode: 'off', mode: 'off', source: 'runtime' });
    expect(getRuntimePrivacyModeOverride()).toBe('off');

    clearRuntimePrivacyModeCache();
    const httpResult = await syncRuntimePrivacyMode(`${baseUrl}/`);
    expect(httpResult.ok).toBe(true);
    expect(getRuntimePrivacyModeOverride()).toBe('off');
  });

  it('makes the guard follow the runtime override and fall back afterwards', async () => {
    runtimeState = { mode: 'enforce', source: 'runtime', env_mode: 'observe' };
    await syncRuntimePrivacyMode(baseUrl);

    const guard = new DaemonPrivacyGuard();
    const enforced = guard.prepareOutbound({
      text: `电话 ${PHONE}`,
      policy: makePolicy(),
    });
    expect(enforced.content).toBe('电话 PHONE_1');
    expect(enforced.privacy?.redacted).toBe(true);

    runtimeState = { mode: 'observe', source: 'env', env_mode: 'observe' };
    await syncRuntimePrivacyMode(baseUrl);

    const observed = guard.prepareOutbound({
      text: `电话 ${PHONE}`,
      policy: makePolicy(),
    });
    expect(observed.content).toBe(`电话 ${PHONE}`);
    expect(observed.privacy?.redacted).toBe(false);
  });

  it('clearRuntimePrivacyModeCache removes the override', async () => {
    runtimeState = { mode: 'enforce', source: 'runtime', env_mode: 'observe' };
    await syncRuntimePrivacyMode(baseUrl);
    expect(getRuntimePrivacyModeOverride()).toBe('enforce');

    clearRuntimePrivacyModeCache();
    expect(getRuntimePrivacyModeOverride()).toBeNull();
    expect(getDaemonPrivacyMode()).toBe('observe');
  });

  it('returns an error without throwing for an unreachable server', async () => {
    const result = await syncRuntimePrivacyMode('http://127.0.0.1:1');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.length).toBeGreaterThan(0);
  });

  it('reports non-2xx statuses and keeps the existing override', async () => {
    runtimeState = { mode: 'enforce', source: 'runtime', env_mode: 'observe' };
    await syncRuntimePrivacyMode(baseUrl);
    expect(getRuntimePrivacyModeOverride()).toBe('enforce');

    const result = await syncRuntimePrivacyMode(`${baseUrl}/error`);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Failed to fetch privacy mode: 500');
    expect(getRuntimePrivacyModeOverride()).toBe('enforce');
  });

  it('rejects invalid responses and keeps the existing override', async () => {
    runtimeState = { mode: 'enforce', source: 'runtime', env_mode: 'observe' };
    await syncRuntimePrivacyMode(baseUrl);

    for (const suffix of ['/bad-mode', '/bad-source', '/non-object', '/bad-json']) {
      const result = await syncRuntimePrivacyMode(`${baseUrl}${suffix}`);
      expect(result).toEqual({ ok: false, error: 'Invalid privacy mode response' });
      expect(getRuntimePrivacyModeOverride()).toBe('enforce');
    }
  });
});
