import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

export default async function run(): Promise<UnitResult> {
  const { RedactionVault } = await import('../../../../packages/daemon/src/privacy/vault.js');
  const vault = new RedactionVault();

  vault.save('task-1', { PHONE_1: '13800138000', ID_CARD_1: '320102199001011234' });
  if (!vault.has('task-1')) return fail('has(task-1) 应为 true');
  if (vault.has('task-2')) return fail('has(task-2) 应为 false');

  const out = vault.restore('task-1', '联系 PHONE_1，证件 ID_CARD_1 请核对');
  const want = '联系 13800138000，证件 320102199001011234 请核对';
  if (out !== want) return fail(`restore 结果不对：${out}`);

  const partial = vault.restore('task-1', '联系人 PERSON_1 电话 PHONE_1 备用 PHONE_1');
  const wantPartial = '联系人 PERSON_1 电话 13800138000 备用 13800138000';
  if (partial !== wantPartial) return fail(`未知占位符 / 多次出现处理不对：${partial}`);

  const untouched = vault.restore('task-2', '电话 PHONE_1');
  if (untouched !== '电话 PHONE_1') return fail('没有映射的任务应原样返回');

  return ok('save / restore / has 正常');
}
