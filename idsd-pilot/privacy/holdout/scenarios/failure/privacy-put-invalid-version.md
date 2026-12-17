---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "BadVersionGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "version=2 被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "version": 2, "default_level": "L3" } },
      "expect": { "status": 400, "json": { "error": { "$exists": true } } }
    },
    {
      "name": "策略没有被改动",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": { "status": 200, "json": { "privacy": { "version": 1, "default_level": "L1" } } }
    }
  ]
}
---
# 失败场景：策略 version 不是 1

## 操作
1. 创建群。
2. PUT 一份 `version: 2`、`default_level: L3` 的隐私策略。
3. 读回策略。

## 期望
- PUT 返回 400 且带 `error`。
- 读回仍是默认策略（version=1、default_level=L1）——非法策略没有落库。
