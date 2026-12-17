---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdNoExistGroup",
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
      "name": "引用不存在的任务也照存",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "任务早已删除",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "no-such-task"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "taskId": "no-such-task"
          }
        }
      },
      "capture": {
        "msgId": "message.id"
      }
    },
    {
      "name": "历史里查得到",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$any": {
              "id": "{{msgId}}",
              "taskId": "no-such-task"
            }
          }
        }
      }
    }
  ]
}
---
# 边界场景：不校验任务存在性

## 操作
1. 发消息 	ask_id: 'no-such-task'。
2. 查历史。

## 期望
- 201 且 	askId 回显；历史里也查得到。
