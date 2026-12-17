---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "enforce 且 auto_redact=false：不 blocked，文本原样，标签 redacted=false", "unit": "guard-enforce-no-autoredact.ts" }
  ]
}
---
# 边界场景：enforce 下策略不允许自动脱敏时 daemon 不改写

## 操作
1. `PRIVACY_MODE=enforce`，策略 `auto_redact=false`、`entities=['PHONE']`。
2. `prepareOutbound({ text:'电话 13800138000', policy, taskId:'t1', policyId:'g1' })`。

## 期望
- 不 blocked、文本原样，`privacy={level:'L2', taint:['PHONE'], redacted:false, policyId:'g1'}`，vault 没写（留给 server 侧判定）。
