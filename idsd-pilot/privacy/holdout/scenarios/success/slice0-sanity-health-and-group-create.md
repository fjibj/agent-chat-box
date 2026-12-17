---
{
  "checks": [
    {
      "name": "健康检查",
      "method": "GET",
      "url": "/api/health",
      "expect": { "status": 200, "json": { "status": "ok" } }
    },
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "SanityGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201, "json": { "name": "SanityGroup" } },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "群列表能看到新群",
      "method": "GET",
      "url": "/api/groups?team_id=team-default",
      "expect": { "status": 200, "json": { "$any": { "id": "{{groupId}}" } } }
    },
    {
      "name": "群详情返回频道",
      "method": "GET",
      "url": "/api/groups/{{groupId}}",
      "expect": { "status": 200, "json": { "id": "{{groupId}}", "name": "SanityGroup" } }
    }
  ]
}
---
# 成功场景：评估器自检（切片 0 回归）

## 操作
1. 调用健康检查。
2. 用默认团队创建一个群。
3. 列出群，确认能看到它。
4. 读群详情。

## 期望
- 四个请求状态码依次为 200 / 201 / 200 / 200。
- 群能被创建、列出、读到 —— 说明评估器的 app 构建、路由自动发现、每场景独立数据库都正常工作。
