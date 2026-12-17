---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "enforce 拿不到策略 → blocked / policy_unavailable，不写 vault", "unit": "guard-enforce-policy-missing.ts" }
  ]
}
---
# 失败场景：enforce 下拿不到策略 → 闭门不出网

## 操作
1. `PRIVACY_MODE=enforce`，`prepareOutbound({ text:'电话 13800138000', policy: null, taskId:'t1', policyId:'g1' })`。

## 期望
- `blocked=true`、`reason='policy_unavailable'`，不带 `privacy`，不写 vault；`content` 原样留给调用方丢弃（不发出去）。
