---
{
  "checks": [
    {
      "name": "建群拿默认频道",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaskIdAbsentGroup",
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
      "name": "不带 task_id 发消息 → 响应无 taskId 键",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "普通的聊天消息",
        "sender_id": "user-default",
        "sender_kind": "human"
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
# 边界场景：不带 task_id 的老行为

## 操作
1. 建群拿频道。
2. 不带 	ask_id 发一条普通消息。

## 期望
- 201，响应体里不出现 	askId。
