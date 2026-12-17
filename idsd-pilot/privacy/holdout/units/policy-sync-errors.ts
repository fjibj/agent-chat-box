import { ok, fail, same } from './_lib.js';
import type { UnitResult } from './_lib.js';

interface Ctx {
  vars: Record<string, any>;
  serverUrl: string;
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const { syncGroupPolicy, getCachedGroupPolicy, clearPolicyCache } = await import(
    '../../../../packages/daemon/src/privacy/policy-sync.js'
  );

  clearPolicyCache();

  // 1. 未知群 → 404 → ok:false，不缓存
  const unknownId = 'group-does-not-exist-xyz';
  const bad = await syncGroupPolicy(ctx.serverUrl, unknownId);
  if (bad.ok !== false) return fail('未知群应返回 ok:false');
  if (typeof bad.error !== 'string' || bad.error.length === 0) return fail('失败结果应带 error 说明');
  if (getCachedGroupPolicy(unknownId) !== undefined) return fail('失败的结果不应进缓存');

  // 2. 不可达地址 → ok:false（不抛）
  const dead = await syncGroupPolicy('http://127.0.0.1:1', 'any-group');
  if (dead.ok !== false) return fail('不可达地址应返回 ok:false');
  if (typeof dead.error !== 'string' || dead.error.length === 0) return fail('网络失败也应带 error 说明');

  // 3. 已有缓存不被失败的 force 同步覆盖
  const groupId = String(ctx.vars.groupId);
  const good = await syncGroupPolicy(ctx.serverUrl, groupId);
  if (!good.ok) return fail(`正常同步应成功：${good.error}`);
  const before = getCachedGroupPolicy(groupId);
  const failedForce = await syncGroupPolicy('http://127.0.0.1:1', groupId, { force: true });
  if (failedForce.ok !== false) return fail('force 同步到不可达地址应返回 ok:false');
  if (!same(getCachedGroupPolicy(groupId), before)) return fail('失败的 force 不应覆盖已有缓存');

  return ok('404 / 网络错误都不抛不缓存，也不覆盖已有缓存');
}
