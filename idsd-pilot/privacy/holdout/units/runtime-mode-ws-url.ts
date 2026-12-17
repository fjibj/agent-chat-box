import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

interface Ctx {
  vars: Record<string, any>;
  serverUrl: string;
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const { syncRuntimePrivacyMode, clearRuntimePrivacyModeCache } = await import(
    '../../../../packages/daemon/src/privacy/runtime-mode.js'
  );

  clearRuntimePrivacyModeCache();
  try {
    const put = await fetch(`${ctx.serverUrl}/api/privacy/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'off' }),
    });
    if (!put.ok) return fail(`PUT 失败：${put.status}`);

    const wsUrl = ctx.serverUrl.replace(/^http/, 'ws') + '/';
    const r = await syncRuntimePrivacyMode(wsUrl);
    if (!r.ok) return fail(`ws 地址同步应成功：${r.error}`);
    if (r.runtime_mode !== 'off' || r.source !== 'runtime') {
      return fail(`ws 地址同步结果不对：${JSON.stringify(r)}`);
    }

    return ok('ws:// 地址自动转 http 并同步成功');
  } finally {
    clearRuntimePrivacyModeCache();
  }
}
