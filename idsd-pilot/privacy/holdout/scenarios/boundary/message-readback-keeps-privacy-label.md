---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "ReadbackGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "发一条带手机号的消息",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 201 },
      "capture": { "messageId": "message.id" }
    },
    {
      "name": "读回频道消息，标签还在",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$any": {
              "id": "{{messageId}}",
              "content": "电话 13800138000",
              "privacy": { "level": "L2", "redacted": false }
            }
          }
        }
      }
    }
  ]
}
---
# 边界场景：消息读回时隐私标签还在

## 操作
1. 创建一个群。
2. 往群频道发一条带手机号的消息。
3. 用 `GET /api/channels/:id/messages` 把消息读回来。

## 期望
- 读回的那条消息带 `privacy.level=L2`、`redacted=false` —— 分级是随消息持久化的，不只是发送响应里的临时字段。
