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
  clearRuntimePrivacyModeCache();

  try {
    // server 无运行时覆盖（评估器在场景间会 DELETE）
    const del = await fetch(`${ctx.serverUrl}/api/privacy/mode`, { method: 'DELETE' });
    if (!del.ok) return fail(`DELETE /api/privacy/mode 失败：${del.status}`);

    const r = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!r.ok) return fail(`同步应成功：${r.error}`);
    if (r.runtime_mode !== null || r.source !== 'env') {
      return fail(`server 无覆盖时应是 runtime_mode:null / source:env，实际 ${JSON.stringify(r)}`);
    }
    if (getRuntimePrivacyModeOverride() !== null) return fail('无覆盖时缓存应为 null');

    // 没有运行时覆盖 → getDaemonPrivacyMode 读自己的 env
    const cases: Array<[string | undefined, string]> = [
      [undefined, 'observe'],
      ['', 'observe'],
      ['bogus', 'observe'],
      ['off', 'off'],
      ['enforce', 'enforce'],
    ];
    for (const [envValue, want] of cases) {
      if (envValue === undefined) delete process.env.PRIVACY_MODE;
      else process.env.PRIVACY_MODE = envValue;
      if (getDaemonPrivacyMode() !== want) {
        return fail(`PRIVACY_MODE=${String(envValue)} 时应为 ${want}，实际 ${getDaemonPrivacyMode()}`);
      }
    }

    return ok('无运行时覆盖时回落 daemon env，env 规则不变');
  } finally {
    clearRuntimePrivacyModeCache();
    if (savedEnv === undefined) delete process.env.PRIVACY_MODE;
    else process.env.PRIVACY_MODE = savedEnv;
  }
}
