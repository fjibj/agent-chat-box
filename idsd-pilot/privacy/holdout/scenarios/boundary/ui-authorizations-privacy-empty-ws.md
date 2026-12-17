---
{
  "checks": [
    { "name": "隐私审批空态 + 收到 privacy.approval WS 消息重拉 approvals", "web": "authorizations-privacy-empty-ws.test.tsx" }
  ]
}
---
# 边界场景：Authorizations 隐私 tab 空态与 WS 刷新

## 操作
1. approvals 返回空，切到 Privacy Approvals tab，断言空态。
2. 通过 `rerender` 推一条 `privacy.approval` WS 消息进组件。

## 期望
- `privacy-approvals-empty` 文本含 `No pending privacy approvals`。
- 收到 `privacy.approval` 后（debounce 内）重新请求 `/api/privacy/approvals`。
