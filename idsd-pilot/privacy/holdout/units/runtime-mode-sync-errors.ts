import http from 'node:http';
import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

interface Ctx {
  vars: Record<string, any>;
  serverUrl: string;
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : 0);
    });
  });
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const { syncRuntimePrivacyMode, getRuntimePrivacyModeOverride, clearRuntimePrivacyModeCache } =
    await import('../../../../packages/daemon/src/privacy/runtime-mode.js');

  clearRuntimePrivacyModeCache();
  const servers: http.Server[] = [];
  try {
    // 0. 先在真 server 上建立 enforce 覆盖
    const put = await fetch(`${ctx.serverUrl}/api/privacy/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'enforce' }),
    });
    if (!put.ok) return fail(`PUT 失败：${put.status}`);
    const okSync = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!okSync.ok || getRuntimePrivacyModeOverride() !== 'enforce') {
      return fail('前置：应已缓存 enforce 覆盖');
    }

    // 1. 不可达地址：不抛，返回 ok:false
    let unreachableResult: any;
    try {
      unreachableResult = await syncRuntimePrivacyMode('http://127.0.0.1:1');
    } catch (err) {
      return fail(`同步不可达地址不应抛异常：${(err as Error).message}`);
    }
    if (unreachableResult.ok !== false || typeof unreachableResult.error !== 'string') {
      return fail(`不可达地址应返回 {ok:false, error}，实际 ${JSON.stringify(unreachableResult)}`);
    }
    if (getRuntimePrivacyModeOverride() !== 'enforce') {
      return fail(`失败同步不应清掉已有覆盖，实际 ${getRuntimePrivacyModeOverride()}`);
    }

    // 2. 非 2xx：error 含状态码文案，缓存不变
    const errServer = http.createServer((_req, res) => {
      res.statusCode = 500;
      res.end('boom');
    });
    servers.push(errServer);
    const errPort = await listen(errServer);
    const r500 = await syncRuntimePrivacyMode(`http://127.0.0.1:${errPort}`);
    if (r500.ok !== false) return fail(`500 应返回 ok:false，实际 ${JSON.stringify(r500)}`);
    if (!r500.error.includes('Failed to fetch privacy mode: 500')) {
      return fail(`500 的 error 文案不对：${r500.error}`);
    }
    if (getRuntimePrivacyModeOverride() !== 'enforce') {
      return fail('500 后已有覆盖应保留');
    }

    return ok('同步失败不抛、不污染缓存；500 文案正确');
  } finally {
    clearRuntimePrivacyModeCache();
    for (const s of servers) {
      try {
        s.close();
      } catch {
        // ignore
      }
    }
  }
}
