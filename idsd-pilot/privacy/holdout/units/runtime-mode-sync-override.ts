import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

interface Ctx {
  vars: Record<string, any>;
  serverUrl: string;
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const { syncRuntimePrivacyMode, getRuntimePrivacyModeOverride, clearRuntimePrivacyModeCache } =
    await import('../../../../packages/daemon/src/privacy/runtime-mode.js');
  const { getDaemonPrivacyMode } = await import('../../../../packages/daemon/src/privacy/guard.js');

  const savedEnv = process.env.PRIVACY_MODE;
  delete process.env.PRIVACY_MODE;
  clearRuntimePrivacyModeCache();

  try {
    // 1. server 设运行时 enforce 覆盖
    const put = await fetch(`${ctx.serverUrl}/api/privacy/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'enforce' }),
    });
    if (!put.ok) return fail(`PUT /api/privacy/mode 失败：${put.status}`);

    const r1 = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!r1.ok) return fail(`同步应成功：${r1.error}`);
    if (r1.runtime_mode !== 'enforce' || r1.mode !== 'enforce' || r1.source !== 'runtime') {
      return fail(`同步结果不对：${JSON.stringify(r1)}`);
    }
    if (getRuntimePrivacyModeOverride() !== 'enforce') {
      return fail(`缓存覆盖应为 enforce，实际 ${getRuntimePrivacyModeOverride()}`);
    }
    if (getDaemonPrivacyMode() !== 'enforce') {
      return fail(`daemon env 未设时应跟随运行时覆盖 enforce，实际 ${getDaemonPrivacyMode()}`);
    }

    // 2. server 清掉覆盖 → 同步后回落到 daemon 自己的 env（observe）
    const del = await fetch(`${ctx.serverUrl}/api/privacy/mode`, { method: 'DELETE' });
    if (!del.ok) return fail(`DELETE /api/privacy/mode 失败：${del.status}`);

    const r2 = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!r2.ok) return fail(`第二次同步应成功：${r2.error}`);
    if (r2.runtime_mode !== null || r2.source !== 'env' || r2.mode !== 'observe') {
      return fail(`清除后同步结果不对：${JSON.stringify(r2)}`);
    }
    if (getRuntimePrivacyModeOverride() !== null) {
      return fail(`缓存覆盖应清为 null，实际 ${getRuntimePrivacyModeOverride()}`);
    }
    if (getDaemonPrivacyMode() !== 'observe') return fail('清除后应回落到 observe');

    return ok('运行时覆盖同步、跟随与回落到 env 全部正确');
  } finally {
    clearRuntimePrivacyModeCache();
    if (savedEnv === undefined) delete process.env.PRIVACY_MODE;
    else process.env.PRIVACY_MODE = savedEnv;
  }
}
