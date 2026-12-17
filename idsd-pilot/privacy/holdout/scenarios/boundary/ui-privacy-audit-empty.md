---
{
  "checks": [
    { "name": "审计记录为空 → 显示空态、不渲染行", "web": "audit-empty-state.test.tsx" }
  ]
}
---
# 边界场景：审计页空态

## 操作
1. `/api/privacy/audit` 返回 `{ records: [] }`，渲染 `PrivacyAuditPage`。

## 期望
- 出现 `audit-empty`（文本含 `No privacy audit records`），没有 `audit-row`，也没有错误态。
