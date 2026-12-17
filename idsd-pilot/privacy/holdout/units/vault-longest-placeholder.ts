import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { RedactionVault } = await import('../../../../packages/daemon/src/privacy/vault.js');
  const vault = new RedactionVault();

  vault.save('t1', { PHONE_1: '13800138000', PHONE_10: '13100131000' });

  const out = vault.restore('t1', 'PHONE_10 和 PHONE_1 和 PHONE_10');
  const want = '13100131000 和 13800138000 和 13100131000';
  if (out !== want) return fail(`长占位符优先不对：${out}`);

  return ok('PHONE_10 不被 PHONE_1 截胡，重复出现都换对');
}
