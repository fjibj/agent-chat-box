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
  const groupId = String(ctx.vars.groupId);

  clearPolicyCache();
  if (getCachedGroupPolicy(groupId) !== undefined) return fail('clearPolicyCache 之后应为 undefined');

  // 1. 首次同步命中 server 上的策略
  const r1 = await syncGroupPolicy(ctx.serverUrl, groupId);
  if (!r1.ok) return fail(`首次同步应成功：${r1.error}`);
  const p = r1.policy;
  if (
    p.default_level !== 'L2' ||
    p.max_inbound_level !== 'L3' ||
    p.outbound.auto_redact !== true ||
    !same(p.outbound.entities, ['PHONE', 'EMAIL']) ||
    p.outbound.mode !== 'hash' ||
    p.capability_levels.length !== 1 ||
    p.capability_levels[0].name !== 'code'
  ) {
    return fail(`同步回来的策略与设置不符：${JSON.stringify(p)}`);
  }
  if (!same(getCachedGroupPolicy(groupId), p)) return fail('getCachedGroupPolicy 与返回的策略不一致');

  // 2. server 端改策略：非 force 命中缓存（旧值）
  const put = await fetch(`${ctx.serverUrl}/api/groups/${groupId}/privacy`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ privacy: { outbound: { mode: 'drop' } } }),
  });
  if (!put.ok) return fail(`测试准备失败：PUT privacy → ${put.status}`);

  const r2 = await syncGroupPolicy(ctx.serverUrl, groupId);
  if (!r2.ok) return fail(`二次同步失败：${r2.error}`);
  if (r2.policy.outbound.mode !== 'hash') {
    return fail(`非 force 调用应命中缓存（hash），实际 ${r2.policy.outbound.mode}`);
  }

  // 3. force 刷新到新值
  const r3 = await syncGroupPolicy(ctx.serverUrl, groupId, { force: true });
  if (!r3.ok) return fail(`force 同步失败：${r3.error}`);
  if (r3.policy.outbound.mode !== 'drop') {
    return fail(`force 之后应为新值 drop，实际 ${r3.policy.outbound.mode}`);
  }

  // 4. ws:// 形式地址也能转换并同步（带末尾斜杠）
  const wsUrl = ctx.serverUrl.replace(/^http/, 'ws') + '/';
  const r4 = await syncGroupPolicy(wsUrl, groupId, { force: true });
  if (!r4.ok) return fail(`ws:// 地址同步失败：${r4.error}`);
  if (r4.policy.outbound.mode !== 'drop') return fail('ws:// 地址拿到的策略不对');

  return ok('策略同步 / 缓存 / force 刷新 / ws 地址转换 正常');
}
