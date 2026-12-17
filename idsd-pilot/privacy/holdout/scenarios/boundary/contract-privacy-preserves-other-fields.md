---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "ContractPreserveGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "没配隐私前：旧契约字段可读",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/contract",
      "expect": {
        "status": 200,
        "json": {
          "contract": {
            "shared_capabilities": { "$any": { "$eq": "review" } },
            "authorization": "manual",
            "trust_threshold": 0.5,
            "visibility": { "task_input": true, "task_output": true, "internal_log": false }
          }
        }
      }
    },
    {
      "name": "写隐私策略（只写 default_level）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "default_level": "L2" } },
      "expect": { "status": 200 }
    },
    {
      "name": "原契约字段一个不少，且能看到 privacy 段",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/contract",
      "expect": {
        "status": 200,
        "json": {
          "contract": {
            "shared_capabilities": { "$any": { "$eq": "review" } },
            "authorization": "manual",
            "trust_threshold": 0.5,
            "visibility": { "task_input": true, "task_output": true, "internal_log": false },
            "privacy": { "version": 1, "default_level": "L2" }
          }
        }
      }
    },
    {
      "name": "群详情仍然正常",
      "method": "GET",
      "url": "/api/groups/{{groupId}}",
      "expect": { "status": 200, "json": { "id": "{{groupId}}", "name": "ContractPreserveGroup" } }
    }
  ]
}
---
# 边界场景：写隐私策略不能破坏群契约里的其它字段

## 操作
1. 创建群，读原有契约（shared_capabilities / authorization / trust_threshold / visibility）。
2. 只写一条 `privacy.default_level = L2`。
3. 再次读契约和群详情。

## 期望
- 写入隐私之前之后，原契约的字段与值完全不变。
- `GET /api/groups/:id/contract` 返回的 contract 里能看到 `privacy` 段 —— 隐私策略是契约的一部分，不是另一份孤立的配置。
