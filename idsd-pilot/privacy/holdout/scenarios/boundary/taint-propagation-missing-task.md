---
{
  "checks": [
    {
      "name": "创建群 TaintMissingGroup",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaintMissingGroup",
        "owner_team_id": "team-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "channelId": "channel_id"
      }
    },
    {
      "name": "引用不存在的任务：不继承、按正文 L1",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "纯文本",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "no-such-task"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "taskId": "no-such-task",
            "privacy": {
              "level": "L1",
              "taint": [],
              "redacted": false
            }
          }
        }
      }
    }
  ]
}
---
# 边界场景：引用不存在的任务不继承

## 操作
1. 建群拿频道；发消息正文 `纯文本`、`task_id:'no-such-task'`（observe）。

## 期望
- 201：`taskId` 保留，`privacy.level='L1'`、`taint:[]`、`redacted:false`。
