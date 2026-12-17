---
{
  "checks": [
    { "name": "审计页按 decision 过滤重新请求，Refresh 按当前过滤再拉", "web": "audit-page-filter.test.tsx" }
  ]
}
---
# 成功场景：审计页过滤与刷新

## 操作
1. 渲染 `PrivacyAuditPage`，初始拿到 allow + deny 两条。
2. 过滤下拉改成 `deny` → 重新请求 `/api/privacy/audit?decision=deny`，只剩 deny 一条。
3. 改回 `all` → 请求不带 decision 参数、两条回来。
4. 再选 `deny` 后点 `Refresh` → 再发一次带 `decision=deny` 的请求。

## 期望
- 过滤值变化与 Refresh 都触发重新请求，URL 与过滤值一致，列表随响应更新。
