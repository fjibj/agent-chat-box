import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { RedactionVault } = await import('../../../../packages/daemon/src/privacy/vault.js');
  const vault = new RedactionVault();

  vault.save('t1', { PHONE_1: '13800138000' });
  vault.save('t1', { PHONE_1: '13900139000', PHONE_2: '13700137000' });

  const merged = vault.restore('t1', 'PHONE_1 | PHONE_2');
  if (merged !== '13800138000 | 13700137000') {
    return fail(`合并 / 先写入者生效不对：${merged}`);
  }

  vault.drop('t1');
  if (vault.has('t1')) return fail('drop 之后 has 应为 false');
  if (vault.restore('t1', 'PHONE_1') !== 'PHONE_1') return fail('drop 之后 restore 应原样返回');

  vault.save('t1', { PHONE_5: '13600136000' });
  if (vault.restore('t1', 'PHONE_5') !== '13600136000') return fail('drop 之后应能重新 save');

  return ok('合并 / 先写入者生效 / drop 后重建 正常');
}
