---
{
  "checks": [
    {
      "name": "读不存在群的隐私策略",
      "method": "GET",
      "url": "/api/groups/group-does-not-exist/privacy",
      "expect": { "status": 404, "json": { "error": "Group not found" } }
    },
    {
      "name": "写不存在群的隐私策略",
      "method": "PUT",
      "url": "/api/groups/group-does-not-exist/privacy",
      "body": { "privacy": { "default_level": "L2" } },
      "expect": { "status": 404, "json": { "error": "Group not found" } }
    }
  ]
}
---
# 失败场景：不存在的群读写隐私策略

## 操作
1. GET 一个不存在群的隐私策略。
2. PUT 一个不存在群的隐私策略。

## 期望
- 两个都返回 404，`error` 是 `Group not found`（与现有群接口文案一致）。
