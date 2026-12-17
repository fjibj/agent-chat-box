---
{
  "checks": [
    {
      "name": "创建群 A",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "AuditGroupA", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupA": "id", "channelA": "channel_id" }
    },
    {
      "name": "创建群 B",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "AuditGroupB", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupB": "id", "channelB": "channel_id" }
    },
    {
      "name": "群 A 发一条带手机号的消息",
      "method": "POST",
      "url": "/api/channels/{{channelA}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 201 }
    },
    {
      "name": "群 A 再发一条带身份证号的消息",
      "method": "POST",
      "url": "/api/channels/{{channelA}}/messages",
      "body": { "content": "身份证 110101199003072316", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 201 },
      "delayMs": 1100
    },
    {
      "name": "群 B 发一条带邮箱的消息",
      "method": "POST",
      "url": "/api/channels/{{channelB}}/messages",
      "body": { "content": "邮箱 zhangsan@example.com", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 201 }
    },
    {
      "name": "按群 A 过滤：正好两条，新的在前",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupA}}",
      "expect": {
        "status": 200,
        "json": { "records": [{ "level": "L3", "entity_counts": { "$eq": { "ID_CARD": 1 } } }, { "level": "L2", "entity_counts": { "$eq": { "PHONE": 1 } } }] }
      }
    },
    {
      "name": "limit=1 只取最新一条",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupA}}&limit=1",
      "expect": {
        "status": 200,
        "json": { "records": [{ "level": "L3" }] }
      }
    },
    {
      "name": "按群 B 过滤：只有自己那一条",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupB}}",
      "expect": {
        "status": 200,
        "json": { "records": [{ "level": "L2", "entity_counts": { "$eq": { "EMAIL": 1 } } }] }
      }
    }
  ]
}
---
# 成功场景：审计查询 —— 按群过滤、倒序、limit

## 操作
1. 创建群 A、群 B。
2. 群 A 发一条手机号消息（L2），隔 1 秒多再发一条身份证消息（L3）。
3. 群 B 发一条邮箱消息（L2）。
4. 按群 A 过滤查审计、再加 `limit=1` 查；按群 B 过滤查审计。

## 期望
- 按群 A 过滤正好两条，最新的（L3 身份证）在前、旧的（L2 手机）在后。
- limit=1 只返回最新那条。
- 按群 B 过滤只有群 B 那一条 —— 审计记录按群隔离。
