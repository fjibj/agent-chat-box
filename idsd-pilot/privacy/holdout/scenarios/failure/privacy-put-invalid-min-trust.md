---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "BadTrustGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "min_trust=1.5 被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "capability_levels": [{ "name": "review", "max_level": "L3", "min_trust": 1.5 }]
        }
      },
      "expect": { "status": 400 }
    },
    {
      "name": "min_trust=-0.1 被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "capability_levels": [{ "name": "review", "max_level": "L3", "min_trust": -0.1 }]
        }
      },
      "expect": { "status": 400 }
    },
    {
      "name": "策略没有被改动",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": { "status": 200, "json": { "privacy": { "capability_levels": [] } } }
    }
  ]
}
---
# 失败场景：min_trust 超出 0–1

## 操作
1. 创建群。
2. PUT 两条 `capability_levels`（能力名用已有的 review），`min_trust` 分别为 1.5 和 -0.1。

## 期望
- 两次都返回 400，策略没有被改动。
