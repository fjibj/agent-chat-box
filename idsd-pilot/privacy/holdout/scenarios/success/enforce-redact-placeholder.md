---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceRedactGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "配置：max_inbound L1 + 自动脱敏手机号（placeholder）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "max_inbound_level": "L1",
          "outbound": { "auto_redact": true, "entities": ["PHONE"], "mode": "placeholder" }
        }
      },
      "expect": { "status": 200 }
    },
    {
      "name": "发一条超限的手机号消息 → 脱敏后放行",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000 请回电", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": "电话 PHONE_1 请回电",
            "privacy": {
              "level": "L2",
              "taint": ["PHONE"],
              "redacted": true,
              "redactions": [{ "placeholder": "PHONE_1", "type": "PHONE" }]
            }
          }
        },
        "bodyNotContains": ["13800138000"]
      },
      "capture": { "messageId": "message.id" }
    },
    {
      "name": "审计记录 decision=redact",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            {
              "decision": "redact",
              "reason": "redacted_to_fit",
              "level": "L2",
              "entity_counts": { "$eq": { "PHONE": 1 } },
              "payload_hash": { "$matches": "^[0-9a-f]{64}$" }
            }
          ]
        }
      }
    }
  ]
}
---
# 成功场景：enforce 下超限 → 自动脱敏（placeholder）后放行

## 操作
1. 创建群。
2. 把群隐私策略设成：`max_inbound_level=L1`、`outbound.auto_redact=true`、`entities=["PHONE"]`、`mode=placeholder`。
3. 在 `PRIVACY_MODE=enforce` 下发一条带手机号的文本「电话 13800138000 请回电」。

## 期望
- 201 放行；`content` 变成「电话 PHONE_1 请回电」；响应里找不到手机号原文。
- `privacy.level=L2`（原级别）、`redacted=true`、`redactions=[{"placeholder":"PHONE_1","type":"PHONE"}]`。
- 审计一条：decision=redact、reason=redacted_to_fit、level=L2、entity_counts={"PHONE":1}、payload_hash 是 64 位十六进制。
