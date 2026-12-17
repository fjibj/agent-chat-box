---
{
  "checks": [
    { "name": "MSG.PRIVACY_APPROVAL === 'privacy.approval'", "unit": "privacy-approval-event.ts" }
  ]
}
---
# 成功场景：privacy.approval WS 事件常量

## 操作
1. 读取 `packages/shared/src/constants.ts` 的 `MSG`。

## 期望
- `MSG.PRIVACY_APPROVAL === 'privacy.approval'`（与设计文档的事件名一致）。
