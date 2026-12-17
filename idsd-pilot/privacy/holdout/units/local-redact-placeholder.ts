import { classifyText } from '@agent-chat-box/shared';
import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { classifyLocal } = await import('../../../../packages/daemon/src/privacy/local-classify.js');
  const { redactLocal } = await import('../../../../packages/daemon/src/privacy/local-redact.js');

  // 1. classifyLocal 与 shared classifyText 一致
  const sample = '电话 13800138000 邮箱 a@b.com';
  const mine = classifyLocal(sample);
  const theirs = classifyText(sample);
  if (!same(mine, theirs)) {
    return fail(`classifyLocal 与 classifyText 不一致：${JSON.stringify(mine)} vs ${JSON.stringify(theirs)}`);
  }

  // 2. placeholder 脱敏：两个手机号按出现顺序编号
  const r1 = redactLocal('电话 13800138000 请回电，备用 13900139000', ['PHONE'], 'placeholder');
  if (r1.content !== '电话 PHONE_1 请回电，备用 PHONE_2') {
    return fail(`placeholder 文本不对：${r1.content}`);
  }
  if (
    !same(r1.redactions, [
      { placeholder: 'PHONE_1', type: 'PHONE' },
      { placeholder: 'PHONE_2', type: 'PHONE' },
    ])
  ) {
    return fail(`redactions 不对：${JSON.stringify(r1.redactions)}`);
  }
  if (!same(r1.mapping, { PHONE_1: '13800138000', PHONE_2: '13900139000' })) {
    return fail(`mapping 不对：${JSON.stringify(r1.mapping)}`);
  }
  if (r1.level !== 'L2' || !same(r1.taint, ['PHONE'])) {
    return fail(`level/taint 不对：${r1.level} ${JSON.stringify(r1.taint)}`);
  }

  // 3. 只列 PHONE 时身份证不替换，但 level/taint 仍按原文本
  const r2 = redactLocal('电话 13800138000 证件 320102199001011234', ['PHONE'], 'placeholder');
  if (!r2.content.includes('PHONE_1')) return fail(`手机号应被替换：${r2.content}`);
  if (!r2.content.includes('320102199001011234')) return fail(`身份证不应被替换：${r2.content}`);
  if (r2.level !== 'L3') return fail(`level 应按原文本算成 L3，实际 ${r2.level}`);
  if (!r2.taint.includes('PHONE') || !r2.taint.includes('ID_CARD')) {
    return fail(`taint 应含 PHONE 与 ID_CARD：${JSON.stringify(r2.taint)}`);
  }
  if (!same(r2.mapping, { PHONE_1: '13800138000' })) {
    return fail(`mapping 只应记被替换的实体：${JSON.stringify(r2.mapping)}`);
  }

  // 4. 无命中原样
  const r3 = redactLocal('普通文本', ['PHONE'], 'placeholder');
  if (r3.content !== '普通文本' || !same(r3.redactions, []) || !same(r3.mapping, {}) || r3.level !== 'L1' || !same(r3.taint, [])) {
    return fail(`无命中结果不对：${JSON.stringify(r3)}`);
  }

  return ok('classifyLocal / redactLocal(placeholder) 正常');
}
