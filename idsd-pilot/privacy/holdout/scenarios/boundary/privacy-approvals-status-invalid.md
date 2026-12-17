---
{
  "checks": [
    { "name": "status=bogus → 400", "method": "GET", "url": "/api/privacy/approvals?status=bogus", "expect": { "status": 400, "json": { "error": "status must be pending or all" } } },
    { "name": "没有记录时 approvals 是空数组", "method": "GET", "url": "/api/privacy/approvals", "expect": { "status": 200, "json": { "approvals": [] } } },
    { "name": "status=all 同样返回空数组", "method": "GET", "url": "/api/privacy/approvals?status=all", "expect": { "status": 200, "json": { "approvals": [] } } },
    { "name": "status=pending 显式传入也可", "method": "GET", "url": "/api/privacy/approvals?status=pending", "expect": { "status": 200, "json": { "approvals": [] } } }
  ]
}
---
# 边界场景：审批列表的 status 参数校验与空列表

## 操作
1. `GET /api/privacy/approvals?status=bogus`。
2. 无任何记录时 `GET /api/privacy/approvals`、`?status=all`、`?status=pending`。

## 期望
- bogus → 400 `{error:'status must be pending or all'}`。
- 其余三种都是 200 且 `{approvals: []}`。
