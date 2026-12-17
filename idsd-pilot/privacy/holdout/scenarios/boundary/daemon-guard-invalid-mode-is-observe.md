---
{
  "env": { "PRIVACY_MODE": "bogus" },
  "checks": [
    { "name": "PRIVACY_MODE=bogus：按 observe 处理", "unit": "guard-invalid-mode.ts" }
  ]
}
---
# 边界场景：非法 PRIVACY_MODE 值按 observe

## 操作
1. `PRIVACY_MODE=bogus`，`prepareOutbound({ text:'电话 13800138000', policy: auto_redact=true, taskId:'t1' })`。

## 期望
- `getDaemonPrivacyMode()` 是 `observe`；文本不改写、不 blocked、标签 `redacted=false`、不写 vault。
