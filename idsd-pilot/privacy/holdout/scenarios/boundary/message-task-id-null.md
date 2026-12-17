---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdNullGroup",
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
      "name": "task_id null 视作未提供",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "null 任务号",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": null
      },
      "expect": {
        "status": 201,
        "bodyNotContains": [
          "taskId"
        ]
      }
    }
  ]
}
---
# 边界场景：null task_id

## 操作
1. 发消息 	ask_id: null。

## 期望
- 201，响应体里不出现 	askId。
