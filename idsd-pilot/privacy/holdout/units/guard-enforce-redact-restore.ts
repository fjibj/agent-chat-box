import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { DaemonPrivacyGuard, getDaemonPrivacyMode } = await import(
    '../../../../packages/daemon/src/privacy/guard.js'
  );

  if (getDaemonPrivacyMode() !== 'enforce') {
    return fail(`PRIVACY_MODE=enforce 下 getDaemonPrivacyMode 应返回 enforce，实际 ${getDaemonPrivacyMode()}`);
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

  // 1. enforce + auto_redact → 本地脱敏 + 标签 + 映射入 vault
  const out1 = guard.prepareOutbound({
    text: '电话 13800138000 请回电',
    policy,
    taskId: 'task-A',
    policyId: 'group-1',
  });
  if (out1.blocked) return fail('正常策略下不应 blocked');
  if (out1.content !== '电话 PHONE_1 请回电') return fail(`脱敏后文本不对：${out1.content}`);
  const wantPrivacy = {
    level: 'L2',
    taint: ['PHONE'],
    redacted: true,
    redactions: [{ placeholder: 'PHONE_1', type: 'PHONE' }],
    policyId: 'group-1',
  };
  if (!same(out1.privacy, wantPrivacy)) {
    return fail(`privacy 标签不对：${JSON.stringify(out1.privacy)}`);
  }
  if (out1.content.includes('13800138000')) return fail('上送内容里出现了原文');

  // 2. 入站还原
  const back = guard.restoreInbound('task-A', '请回电 PHONE_1');
  if (back !== '请回电 13800138000') return fail(`restoreInbound 不对：${back}`);

  // 3. 没有 taskId 的调用不建映射
  const out2 = guard.prepareOutbound({ text: '电话 13900139000', policy });
  if (out2.content !== '电话 PHONE_1') return fail(`无 taskId 脱敏不对：${out2.content}`);
  if (out2.privacy?.policyId !== 'default') {
    return fail(`缺省 policyId 应为 default：${JSON.stringify(out2.privacy)}`);
  }
  if (guard.restoreInbound('task-B', 'PHONE_1') !== 'PHONE_1') {
    return fail('无 taskId 的脱敏不应写到别的任务上');
  }

  // 4. 任务结束清掉 vault
  guard.finishTask('task-A');
  if (guard.vault.has('task-A')) return fail('finishTask 之后 vault 不应还有该任务');
  if (guard.restoreInbound('task-A', 'PHONE_1') !== 'PHONE_1') {
    return fail('finishTask 之后 restoreInbound 应原样返回');
  }

  return ok('enforce 脱敏 → vault → 还原 → 清理 正常');
}
