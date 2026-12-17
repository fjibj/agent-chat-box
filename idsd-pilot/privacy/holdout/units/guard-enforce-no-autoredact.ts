import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'enforce') {
    return fail(`PRIVACY_MODE=enforce 下应返回 enforce，实际 ${getDaemonPrivacyMode()}`);
  }

  const guard = new DaemonPrivacyGuard();
  const policy: any = {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L2',
    outbound: { auto_redact: false, entities: ['PHONE'], mode: 'placeholder' },
    logging: { store_content: false, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
  };
  const text = '电话 13800138000';

  const out = guard.prepareOutbound({ text, policy, taskId: 't1', policyId: 'g1' });
  if (out.blocked) return fail('auto_redact=false 且策略在场不应 blocked');
  if (out.content !== text) return fail(`auto_redact=false 不应改写文本：${out.content}`);
  if (!same(out.privacy, { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' })) {
    return fail(`标签不对：${JSON.stringify(out.privacy)}`);
  }
  if (guard.vault.has('t1')) return fail('auto_redact=false 不应写 vault');

  return ok('enforce + auto_redact=false：原样放行并带标签');
}
