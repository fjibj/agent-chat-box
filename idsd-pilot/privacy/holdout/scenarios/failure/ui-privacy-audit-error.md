---
{
  "checks": [
    { "name": "审计请求失败或非 2xx → 显示错误态，不渲染行、不崩溃", "web": "audit-error-state.test.tsx" }
  ]
}
---
# 失败场景：审计接口失败有提示

## 操作
1. `/api/privacy/audit` 的 fetch reject（网络错）。
2. 另一例返回 `ok: false, status: 500`。

## 期望
- 两种都显示 `audit-error`（文本含 `Failed to load privacy audit`），没有任何 `audit-row`，组件不抛错。
