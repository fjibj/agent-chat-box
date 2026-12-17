import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'observe') {
    return fail(`不设 PRIVACY_MODE 应默认 observe，实际 ${getDaemonPrivacyMode()}`);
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
  if (out.content !== text) return fail(`observe 不应改写文本：${out.content}`);
  if (out.blocked) return fail('observe 不应 blocked');
  if (!same(out.privacy, { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' })) {
    return fail(`observe 标签不对：${JSON.stringify(out.privacy)}`);
  }
  if (guard.vault.has('t1')) return fail('observe 不应写 vault');

  // policy 为 null 时按默认策略（default_level L1）
  const out2 = guard.prepareOutbound({ text: '普通文本', policy: null });
  if (out2.content !== '普通文本') return fail('observe + 无策略不应改写文本');
  if (!same(out2.privacy, { level: 'L1', taint: [], redacted: false, policyId: 'default' })) {
    return fail(`observe + 无策略标签不对：${JSON.stringify(out2.privacy)}`);
  }

  return ok('observe 只打标签、不改写、不写 vault');
}
