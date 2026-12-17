---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdInvalidGroup",
        "owner_team_id": "team-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "groupId": "id",
        "channelId": "channel_id"
      }
    },
    {
      "name": "task_id 给数字 → 400",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "非法 task_id 的消息",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": 123
      },
      "expect": {
        "status": 400,
        "json": {
          "error": "task_id must be a string"
        }
      }
    }
  ]
}
---
# 失败场景：task_id 类型非法

## 操作
1. 建群拿频道。
2. 发消息 body 	ask_id: 123。

## 期望
- 400 { error: 'task_id must be a string' }。
