---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "BadModeGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "outbound.mode 非法被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "outbound": { "mode": "encrypt" } } },
      "expect": { "status": 400 }
    },
    {
      "name": "outbound.entities 非法实体类型被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "outbound": { "entities": ["NOT_A_TYPE"] } } },
      "expect": { "status": 400 }
    },
    {
      "name": "策略没有被改动",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": { "status": 200, "json": { "privacy": { "outbound": { "mode": "placeholder", "entities": [] } } } }
    }
  ]
}
---
# 失败场景：outbound 枚举值非法

## 操作
1. 创建群。
2. PUT `outbound.mode: encrypt`（不在 placeholder|hash|drop 里）。
3. PUT `outbound.entities: ["NOT_A_TYPE"]`。

## 期望
- 两次都返回 400；读回仍是默认的 placeholder / 空 entities。
