---
{
  "env": {
    "PRIVACY_MODE": "enforce"
  },
  "checks": [
    {
      "name": "创建群 TaintDenyGroup",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaintDenyGroup",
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
      "name": "群策略：max_inbound L2，不自动脱敏",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "default_level": "L1",
          "max_inbound_level": "L2",
          "outbound": {
            "auto_redact": false,
            "entities": [
              "PHONE"
            ],
            "mode": "placeholder"
          },
          "capability_levels": []
        }
      },
      "expect": {
        "status": 200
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
      "name": "普通正文 + task_id → 继承 L3 超限被拒",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "普通文本",
        "sender_id": "user-default",
        "sender_kind": "human",
        "task_id": "{{taskId}}"
      },
      "expect": {
        "status": 403,
        "json": {
          "code": "PRIVACY_DENIED"
        }
      }
    },
    {
      "name": "对照：同样正文不带 task_id → 201",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "普通文本",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 201
      }
    },
    {
      "name": "审计一条 deny / L3 / level_exceeds_max_inbound",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}&channel=chat&decision=deny",
      "expect": {
        "status": 200,
        "json": {
          "records": {
            "$any": {
              "decision": "deny",
              "level": "L3",
              "reason": "level_exceeds_max_inbound"
            }
          }
        }
      }
    }
  ]
}
---
# 失败场景：继承级别导致 enforce 拒绝

## 操作
1. enforce 下建群，群策略 `max_inbound_level:'L2'`、`auto_redact:false`。
2. 发标题含身份证号的群任务（L3）。
3. 发正文 `普通文本` + `task_id`；再发不带 task_id 的同正文作对照。

## 期望
- 带 task_id：403 `PRIVACY_DENIED`（继承 L3 超过 L2）；不带 task_id：201。
- 审计里有 `decision:'deny', level:'L3', reason:'level_exceeds_max_inbound'`。
