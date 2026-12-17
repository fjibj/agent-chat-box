---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "BadLevelGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "非法 default_level 被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "default_level": "L9" } },
      "expect": { "status": 400 }
    },
    {
      "name": "非法 max_inbound_level 被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "max_inbound_level": "secret" } },
      "expect": { "status": 400 }
    },
    {
      "name": "策略没有被改动",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": { "status": 200, "json": { "privacy": { "default_level": "L1", "max_inbound_level": "L1" } } }
    }
  ]
}
---
# 失败场景：非法级别值

## 操作
1. 创建群。
2. 分别 PUT `default_level: L9` 和 `max_inbound_level: secret`。
3. 读回策略。

## 期望
- 两次 PUT 都返回 400。
- 读回仍是默认值。
