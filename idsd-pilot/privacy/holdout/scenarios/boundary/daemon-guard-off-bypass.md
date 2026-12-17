---
{
  "env": { "PRIVACY_MODE": "off" },
  "checks": [
    { "name": "off：完全旁路，返回 {content: 原文}，无 privacy、不 blocked、不写 vault", "unit": "guard-off.ts" }
  ]
}
---
# 边界场景：PRIVACY_MODE=off 时 daemon 完全旁路

## 操作
1. `PRIVACY_MODE=off`，`prepareOutbound` 带策略调一次、带 `policy:null` 再调一次。

## 期望
- `getDaemonPrivacyMode()` 是 `off`；两次都只返回原文，没有 `privacy`、不 blocked、不写 vault。
