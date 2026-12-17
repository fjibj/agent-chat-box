---
{
  "checks": [
    {
      "name": "创建群 TaintL3Group",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaintL3Group",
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
        "title": "身份证 110101199003072316 的处理任务",
        "description": "",
        "source_team_id": "team-default",
        "creator_id": "user-default"
      },
      "expect": {
        "status": 201,
        "json": {
          "required_level": "L3"
        }
      },
      "capture": {
        "taskId": "id"
      }
    },
    {
      "name": "带 task_id 的普通正文消息继承 L3 与 ID_CARD",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "请查收材料",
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
                "ID_CARD"
              ],
              "redacted": false
            }
          }
        }
      }
    },
    {
      "name": "审计里该条是 L3 allow",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}&channel=chat&decision=allow",
      "expect": {
        "status": 200,
        "json": {
          "records": {
            "$any": {
              "level": "L3",
              "decision": "allow",
              "channel": "chat"
            }
          }
        }
      }
    },
    {
      "name": "历史消息里也带继承后的级别",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$any": {
              "taskId": "{{taskId}}",
              "privacy": {
                "level": "L3",
                "taint": [
                  "ID_CARD"
                ]
              }
            }
          }
        }
      }
    }
  ]
}
---
# 成功场景：消息继承任务级别与 taint

## 操作
1. 建群拿频道；发标题含身份证号的群任务（期望 `required_level:'L3'`）。
2. 往群频道发 `content:'请查收材料', task_id:<taskId>`（observe）。
3. 查审计与历史。

## 期望
- 消息 `privacy.level='L3'`、`taint:['ID_CARD']`、`redacted:false`；审计与历史消息里都是 L3。
