import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'enforce') {
    return fail(`PRIVACY_MODE=enforce 下应返回 enforce，实际 ${getDaemonPrivacyMode()}`);
  }

  const guard = new DaemonPrivacyGuard();
  const text = '电话 13800138000';

  const out = guard.prepareOutbound({ text, policy: null, taskId: 't1', policyId: 'g1' });
  if (out.blocked !== true) return fail(`policy=null 应 blocked，实际 ${JSON.stringify(out)}`);
  if (out.reason !== 'policy_unavailable') return fail(`reason 应为 policy_unavailable，实际 ${out.reason}`);
  if (out.privacy !== undefined) return fail('blocked 时不应带 privacy 标签');
  if (out.content !== text) return fail('blocked 时 content 应保持原样（供调用方丢弃，不发送）');
  if (guard.vault.has('t1')) return fail('blocked 时不应写 vault');

  return ok('enforce 拿不到策略 → blocked / policy_unavailable，不写 vault');
}
