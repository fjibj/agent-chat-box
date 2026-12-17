---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdPrivacyGroup",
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
      "name": "带手机号和 task_id 发消息（observe）",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "电话 13900139000 请联系",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "task-abc-2"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "taskId": "task-abc-2",
            "privacy": {
              "level": "L2",
              "taint": [
                "PHONE"
              ],
              "redacted": false
            }
          }
        }
      }
    }
  ]
}
---
# 成功场景：taskId 与隐私标签并存

## 操作
1. 建群拿频道。
2. observe 下发带手机号且带 	ask_id: 'task-abc-2' 的消息。

## 期望
- 201：message.taskId === 'task-abc-2'，同时 message.privacy = { level: 'L2', taint: ['PHONE'], redacted: false }。
