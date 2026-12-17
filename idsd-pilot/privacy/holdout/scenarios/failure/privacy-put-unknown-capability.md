---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "UnknownCapGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "能力名不在 shared_capabilities 里被拒",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "capability_levels": [{ "name": "nonexistent-cap", "max_level": "L3", "min_trust": 0.5 }]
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
# 失败场景：能力名不在群契约的 shared_capabilities 里

## 操作
1. 创建群（默认契约的共享能力是 code / review / test）。
2. PUT 一条 `capability_levels`，`name` 写成不存在的 `nonexistent-cap`。
3. 读回策略。

## 期望
- PUT 返回 400，非法配置不落库，`capability_levels` 仍为空。
