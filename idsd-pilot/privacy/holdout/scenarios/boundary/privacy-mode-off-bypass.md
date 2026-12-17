---
{
  "env": { "PRIVACY_MODE": "off" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "PrivacyOffGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "off 模式发带身份证号的消息：201 且不打标签",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "身份证 110101199003072316", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": { "message": { "content": "身份证 110101199003072316" } },
        "bodyNotContains": ["\"privacy\""]
      }
    },
    {
      "name": "off 模式不写审计",
      "method": "GET",
      "url": "/api/privacy/audit",
      "expect": { "status": 200, "json": { "records": { "$length": 0 } } }
    }
  ]
}
---
# 边界场景：PRIVACY_MODE=off 时网关完全旁路

## 操作
1. 创建群。
2. `PRIVACY_MODE=off` 下发一条带身份证号的消息。
3. 查审计。

## 期望
- 201 发出、内容原样；响应里连 `privacy` 字段都没有（网关没参与）。
- 审计表为空。
