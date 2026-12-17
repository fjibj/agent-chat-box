---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "MissingPrivacyGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "body 里没有 privacy 对象",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {},
      "expect": { "status": 400 }
    },
    {
      "name": "privacy 不是对象",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": "L3" },
      "expect": { "status": 400 }
    }
  ]
}
---
# 失败场景：写策略时没有 privacy 对象

## 操作
1. 创建群。
2. PUT 空 body；再 PUT `privacy: "L3"`（不是对象）。

## 期望
- 两次都返回 400。
