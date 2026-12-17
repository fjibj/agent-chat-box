import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { RedactionVault } = await import('../../../../packages/daemon/src/privacy/vault.js');
  const vault = new RedactionVault();

  vault.save('tA', { PHONE_1: '13800138000' });
  vault.save('tB', { PHONE_1: '13900139000' });

  if (vault.restore('tA', 'PHONE_1') !== '13800138000') return fail('tA 还原串台');
  if (vault.restore('tB', 'PHONE_1') !== '13900139000') return fail('tB 还原串台');
  if (vault.restore('tC', 'PHONE_1') !== 'PHONE_1') return fail('没存过的任务应原样返回');

  vault.drop('tA');
  if (vault.restore('tA', 'PHONE_1') !== 'PHONE_1') return fail('drop(tA) 之后 tA 应原样返回');
  if (vault.restore('tB', 'PHONE_1') !== '13900139000') return fail('drop(tA) 不应影响 tB');

  return ok('任务间完全隔离，drop 互不影响');
}
