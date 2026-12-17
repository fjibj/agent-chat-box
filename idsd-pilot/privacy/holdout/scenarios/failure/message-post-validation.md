---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "MsgValidationGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "channelId": "channel_id" }
    },
    {
      "name": "带电话的消息发成功（先证明频道是好的）",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "hello", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 201 }
    },
    {
      "name": "缺 content 返回 400",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 400 }
    },
    {
      "name": "往不存在的频道发消息返回 404",
      "method": "POST",
      "url": "/api/channels/channel-does-not-exist/messages",
      "body": { "content": "hello", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 404 }
    }
  ]
}
---
# 失败场景：发消息接口的参数校验

## 操作
1. 创建群拿到群频道，先正常发一条确认频道可用。
2. 不发 content 再发一次。
3. 往不存在的频道发一次。

## 期望
- 正常那条 201；缺 content → 400；频道不存在 → 404。
