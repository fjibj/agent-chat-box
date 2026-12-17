---
{
  "checks": [
    { "name": "Authorizations 隐私审批 tab：默认只拉 pending，切 tab 拉 approvals，Approve/Reject 走既有接口", "web": "authorizations-privacy-tab.test.tsx" }
  ]
}
---
# 成功场景：AuthorizationsPage 隐私审批 tab

## 操作
1. 渲染 `AuthorizationsPage`（mock pending 一条、approvals 一条 L3 / trust_below_min_trust）。
2. 默认 tab 断言；切到 `Privacy Approvals`；卡片内点 `Approve`；另一例点 `Reject`。

## 期望
- 默认 tab 不请求 `/api/privacy/approvals`；两个 tab 按钮都在。
- 切 tab 后 `GET /api/privacy/approvals?team_id=team-default`，卡片显示任务标题、`privacy-approval-level` L3、`privacy-approval-reason` trust_below_min_trust。
- 卡片里的 `Approve` / `Reject` 分别 POST `/api/authorizations/ar-1/approve` / `reject`；Approve 后重拉 approvals。
