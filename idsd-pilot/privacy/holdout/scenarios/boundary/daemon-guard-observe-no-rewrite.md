---
{
  "checks": [
    { "name": "observe（不设 PRIVACY_MODE）：只打标签、不改写、不写 vault", "unit": "guard-observe.ts" }
  ]
}
---
# 边界场景：observe 模式下 daemon 只打标签

## 操作
1. 不设 `PRIVACY_MODE`（默认 observe），`new DaemonPrivacyGuard()`。
2. `prepareOutbound({ text:'电话 13800138000', policy: auto_redact=true, taskId:'t1', policyId:'g1' })`。
3. `prepareOutbound({ text:'普通文本', policy: null })`。

## 期望
- `getDaemonPrivacyMode()` 是 `observe`；文本原样、`privacy.redacted=false` 且带 level/taint/policyId；vault 没写。
- `policy=null` 时按默认策略算：普通文本 L1、`policyId='default'`。
