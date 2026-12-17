import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'observe') {
    return fail(`PRIVACY_MODE=bogus 应按 observe，实际 ${getDaemonPrivacyMode()}`);
  }

  const guard = new DaemonPrivacyGuard();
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
  const text = '电话 13800138000';
  const out = guard.prepareOutbound({ text, policy, taskId: 't1', policyId: 'g1' });
  if (out.content !== text) return fail(`非法模式值不应改写文本：${out.content}`);
  if (out.blocked) return fail('非法模式值不应 blocked');
  if (!same(out.privacy, { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' })) {
    return fail(`非法模式值的标签不对：${JSON.stringify(out.privacy)}`);
  }
  if (guard.vault.has('t1')) return fail('非法模式值不应写 vault');

  return ok('PRIVACY_MODE=bogus 按 observe 处理');
}
