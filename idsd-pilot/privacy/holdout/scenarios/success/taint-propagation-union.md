---
{
  "checks": [
    {
      "name": "创建群 TaintUnionGroup",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaintUnionGroup",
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
      "name": "发标题含身份证号的群任务",
      "method": "POST",
      "url": "/api/groups/{{groupId}}/tasks",
      "body": {
        "title": "证件 110101199003072316 任务",
        "description": "",
        "source_team_id": "team-default",
        "creator_id": "user-default"
      },
      "expect": {
        "status": 201
      },
      "capture": {
        "taskId": "id"
      }
    },
    {
      "name": "正文含手机号 + task_id → taint 合并（正文在前）",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "电话 13900139000",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "{{taskId}}"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "taskId": "{{taskId}}",
            "privacy": {
              "level": "L3",
              "taint": [
                "PHONE",
                "ID_CARD"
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
# 成功场景：taint 合并去重且正文在前

## 操作
1. 群任务标题含身份证号（L3 / ID_CARD）。
2. 正文含手机号并带 `task_id` 发消息。

## 期望
- `privacy.level='L3'`、`taint:['PHONE','ID_CARD']`。
