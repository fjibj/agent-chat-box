import crypto from 'crypto';
import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { redactLocal } = await import('../../../../packages/daemon/src/privacy/local-redact.js');

  // 1. hash 模式：PHONE_<sha256 前 8 位小写 hex>
  const known = '13800138000';
  const h = crypto.createHash('sha256').update(known, 'utf8').digest('hex').slice(0, 8);
  const expectedPlaceholder = `PHONE_${h}`;
  const r1 = redactLocal(`电话 ${known}`, ['PHONE'], 'hash');
  if (r1.content !== `电话 ${expectedPlaceholder}`) {
    return fail(`hash 占位符不对：${r1.content}（应为 ${expectedPlaceholder}）`);
  }
  if (!same(r1.redactions, [{ placeholder: expectedPlaceholder, type: 'PHONE' }])) {
    return fail(`hash redactions 不对：${JSON.stringify(r1.redactions)}`);
  }
  if (!same(r1.mapping, { [expectedPlaceholder]: known })) {
    return fail(`hash mapping 不对：${JSON.stringify(r1.mapping)}`);
  }

  // 2. drop 模式：删掉片段、不留映射
  const r2 = redactLocal('联系人 13800138000 请回电', ['PHONE'], 'drop');
  if (!/^联系人\s+请回电$/.test(r2.content)) {
    return fail(`drop 结果不对：${JSON.stringify(r2.content)}`);
  }
  if (!same(r2.mapping, {})) {
    return fail(`drop 不应产生映射：${JSON.stringify(r2.mapping)}`);
  }
  if (!same(r2.redactions, [{ placeholder: '', type: 'PHONE' }])) {
    return fail(`drop redactions 不对：${JSON.stringify(r2.redactions)}`);
  }
  if (r2.level !== 'L2') return fail(`drop 后 level 仍应是原文本级别 L2，实际 ${r2.level}`);

  // 3. entities 只列 PHONE：不在列表里的实体不替换
  const r3 = redactLocal('邮箱 a@b.com 电话 13800138000', ['PHONE'], 'placeholder');
  if (r3.content !== '邮箱 a@b.com 电话 PHONE_1') {
    return fail(`entities 过滤不对：${r3.content}`);
  }
  if (r3.level !== 'L2') return fail(`level 应为 L2，实际 ${r3.level}`);

  return ok('hash / drop / entities 过滤 正常');
}
