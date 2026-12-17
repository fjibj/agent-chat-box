---
{
  "checks": [
    {
      "name": "guard 的默认模式跟随运行时覆盖",
      "unit": "runtime-mode-guard-follows.ts"
    }
  ]
}
---
# 成功场景：DaemonPrivacyGuard 跟随 server 运行时覆盖

## 操作
1. server 设 enforce 并同步 → 用默认 `DaemonPrivacyGuard` 走 `prepareOutbound`（auto_redact + PHONE）。
2. server 删覆盖并同步 → 再走一次。

## 期望
- enforce 下文本脱敏成 `电话 PHONE_1 请回电`、`privacy.redacted===true`。
- 回 observe 后原文保留、`privacy.redacted===false`。
