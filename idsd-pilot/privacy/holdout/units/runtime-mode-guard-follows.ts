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
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  const savedEnv = process.env.PRIVACY_MODE;
  delete process.env.PRIVACY_MODE;
  clearRuntimePrivacyModeCache();

  const policy: any = {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L1',
    outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
    logging: { store_content: false, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
  };

  try {
    // 1. server 运行时 enforce → 同步后 guard 默认就按 enforce 走（脱敏）
    const put = await fetch(`${ctx.serverUrl}/api/privacy/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'enforce' }),
    });
    if (!put.ok) return fail(`PUT 失败：${put.status}`);
    const s1 = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!s1.ok) return fail(`同步失败：${s1.error}`);
    if (getDaemonPrivacyMode() !== 'enforce') return fail('同步后默认模式应为 enforce');

    const guard = new DaemonPrivacyGuard();
    const out1 = guard.prepareOutbound({ text: '电话 13800138000 请回电', policy, policyId: 'g1' });
    if (out1.blocked) return fail('enforce + auto_redact 不应 blocked');
    if (out1.content !== '电话 PHONE_1 请回电') return fail(`应走 enforce 脱敏，实际 ${out1.content}`);
    if (!out1.privacy || out1.privacy.redacted !== true) return fail('privacy.redacted 应为 true');

    // 2. server 删掉覆盖 → 同步后 guard 回 observe（原文保留、redacted=false）
    const del = await fetch(`${ctx.serverUrl}/api/privacy/mode`, { method: 'DELETE' });
    if (!del.ok) return fail(`DELETE 失败：${del.status}`);
    const s2 = await syncRuntimePrivacyMode(ctx.serverUrl);
    if (!s2.ok) return fail(`第二次同步失败：${s2.error}`);

    const guard2 = new DaemonPrivacyGuard();
    const out2 = guard2.prepareOutbound({ text: '电话 13800138000 请回电', policy, policyId: 'g1' });
    if (out2.blocked) return fail('observe 不应 blocked');
    if (out2.content !== '电话 13800138000 请回电') return fail(`observe 应保留原文，实际 ${out2.content}`);
    if (!out2.privacy || out2.privacy.redacted !== false) return fail('observe 下 redacted 应为 false');

    return ok('guard 的默认模式跟随 server 运行时覆盖切换');
  } finally {
    clearRuntimePrivacyModeCache();
    if (savedEnv === undefined) delete process.env.PRIVACY_MODE;
    else process.env.PRIVACY_MODE = savedEnv;
  }
}
