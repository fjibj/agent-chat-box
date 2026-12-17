import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'off') {
    return fail(`PRIVACY_MODE=off 下应返回 off，实际 ${getDaemonPrivacyMode()}`);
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
  if (out.content !== text) return fail(`off 不应改写文本：${out.content}`);
  if (out.privacy !== undefined) return fail(`off 不应带 privacy：${JSON.stringify(out.privacy)}`);
  if (out.blocked) return fail('off 不应 blocked');
  if (guard.vault.has('t1')) return fail('off 不应写 vault');

  const out2 = guard.prepareOutbound({ text, policy: null });
  if (out2.content !== text || out2.privacy !== undefined || out2.blocked) {
    return fail(`off + 无策略也应原样放行：${JSON.stringify(out2)}`);
  }

  return ok('off 完全旁路');
}
