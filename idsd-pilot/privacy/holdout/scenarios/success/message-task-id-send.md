---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdSendGroup",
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
      "name": "带 task_id 发消息",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "任务进度汇报",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "task-abc-1"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "taskId": "task-abc-1",
            "content": "任务进度汇报"
          }
        }
      },
      "capture": {
        "msgId": "message.id"
      }
    }
  ]
}
---
# 成功场景：带 task_id 发消息

## 操作
1. 建群拿默认频道 channel_id。
2. POST /api/channels/:id/messages body 带 	ask_id: 'task-abc-1'。

## 期望
- 201，响应 message.taskId === 'task-abc-1'，内容原样。
