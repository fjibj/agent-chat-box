---
{
  "env": {
    "PRIVACY_MODE": "enforce"
  },
  "checks": [
    {
      "name": "创建群 TaintRedactDenyGroup",
      "method": "POST",
      "url": "/api/groups",
      "body": {
        "name": "TaintRedactDenyGroup",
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
      "name": "群策略：max_inbound L2，auto_redact PHONE/placeholder",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "default_level": "L1",
          "max_inbound_level": "L2",
          "outbound": {
            "auto_redact": true,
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
      "name": "正文含手机号 + task_id：脱敏后仍继承 L3 → 403",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "电话 13900139000",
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
      "name": "审计 deny / L3",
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
# 边界场景：脱敏后仍因继承级别被拒

## 操作
1. enforce、`max_inbound_level:'L2'`、`auto_redact:true`（PHONE / placeholder）、任务标题含身份证号。
2. 发正文含手机号 + `task_id`。

## 期望
- 403 `PRIVACY_DENIED`（脱敏去掉手机号后正文回 L1，但继承的任务级别 L3 仍超限），审计 `decision:'deny', level:'L3'`。
