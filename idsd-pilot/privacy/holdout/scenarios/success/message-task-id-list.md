---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdListGroup",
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
      "name": "发一条带 task_id 的消息",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "带任务号的消息",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "task-list-9"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "msgId": "message.id"
      }
    },
    {
      "name": "列历史消息带 taskId",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$any": {
              "id": "{{msgId}}",
              "taskId": "task-list-9"
            }
          }
        }
      }
    }
  ]
}
---
# 成功场景：历史消息带回 taskId

## 操作
1. 建群、发一条带 	ask_id 的消息并记下消息 id。
2. GET /api/channels/:id/messages。

## 期望
- 列表里该条带 	askId: 'task-list-9'。
