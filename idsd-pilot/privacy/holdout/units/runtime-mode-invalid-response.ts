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

function responder(body: string): http.Server {
  return http.createServer((_req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(body);
  });
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const { syncRuntimePrivacyMode, getRuntimePrivacyModeOverride, clearRuntimePrivacyModeCache } =
    await import('../../../../packages/daemon/src/privacy/runtime-mode.js');

  clearRuntimePrivacyModeCache();
  const servers: http.Server[] = [];
  try {
    // 前置：先在真 server 上缓存 enforce 覆盖
    const put = await fetch(`${ctx.serverUrl}/api/privacy/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'enforce' }),
    });
    if (!put.ok) return fail(`PUT 失败：${put.status}`);
    const base = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!base.ok || getRuntimePrivacyModeOverride() !== 'enforce') return fail('前置：应已缓存 enforce');

    // 1. 非法 mode
    const badMode = responder(JSON.stringify({ mode: 'bogus', source: 'runtime' }));
    servers.push(badMode);
    const r1 = await syncRuntimePrivacyMode(`http://127.0.0.1:${await listen(badMode)}`);
    if (r1.ok !== false || r1.error !== 'Invalid privacy mode response') {
      return fail(`非法 mode 应回 Invalid privacy mode response，实际 ${JSON.stringify(r1)}`);
    }
    if (getRuntimePrivacyModeOverride() !== 'enforce') return fail('非法响应后缓存不应变');

    // 2. 非对象响应
    const notObject = responder(JSON.stringify(['enforce']));
    servers.push(notObject);
    const r2 = await syncRuntimePrivacyMode(`http://127.0.0.1:${await listen(notObject)}`);
    if (r2.ok !== false || r2.error !== 'Invalid privacy mode response') {
      return fail(`非对象响应应回 Invalid privacy mode response，实际 ${JSON.stringify(r2)}`);
    }

    // 3. source: 'env' 时即使 mode: 'enforce' 也按「没有运行时覆盖」处理
    const envSourced = responder(JSON.stringify({ mode: 'enforce', source: 'env' }));
    servers.push(envSourced);
    const r3 = await syncRuntimePrivacyMode(`http://127.0.0.1:${await listen(envSourced)}`);
    if (!r3.ok) return fail(`source=env 应同步成功：${r3.error}`);
    if (r3.runtime_mode !== null || r3.mode !== 'enforce' || r3.source !== 'env') {
      return fail(`source=env 应视为无覆盖，实际 ${JSON.stringify(r3)}`);
    }
    if (getRuntimePrivacyModeOverride() !== null) return fail('source=env 后缓存应清为 null');

    return ok('非法响应被拒且不污染缓存；source=env 视作无运行时覆盖');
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
