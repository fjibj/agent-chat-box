---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "ObserveNoRewriteGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "群契约把 max_inbound_level 设成 L1（比消息级别低）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "max_inbound_level": "L1", "outbound": { "auto_redact": true } } },
      "expect": { "status": 200 }
    },
    {
      "name": "observe 模式下超级别的消息也不拦不改",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "身份证 110101199003072316",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": "身份证 110101199003072316",
            "privacy": { "level": "L3", "redacted": false }
          }
        }
      }
    },
    {
      "name": "审计里仍然只是一条 allow 的观测记录",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            { "level": "L3", "decision": "allow", "reason": "observe" }
          ]
        }
      }
    }
  ]
}
---
# 边界场景：observe 模式下级别超限也不拦、不改写

## 操作
1. 创建一个群，把 `max_inbound_level` 设成 L1，并把 `outbound.auto_redact` 打开。
2. 往群频道发一条 L3 的消息（带身份证号）。

## 期望
- 消息照样 201 发出，content 一个字都没变（不拦截、不脱敏、不改写）。
- 消息带 `privacy.level=L3`、`redacted=false`。
- 审计一条：decision=allow、reason=observe —— observe 的语义就是只记不拦。
