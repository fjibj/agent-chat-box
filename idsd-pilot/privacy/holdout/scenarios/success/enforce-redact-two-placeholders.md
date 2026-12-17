---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceTwoRedactGroup", "owner_team_id": "team-default" },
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
      "name": "两个手机号 → PHONE_1 / PHONE_2",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "备用 13800138000 紧急 13900139000",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": "备用 PHONE_1 紧急 PHONE_2",
            "privacy": {
              "level": "L2",
              "redacted": true,
              "redactions": [
                { "placeholder": "PHONE_1", "type": "PHONE" },
                { "placeholder": "PHONE_2", "type": "PHONE" }
              ]
            }
          }
        },
        "bodyNotContains": ["13800138000", "13900139000"]
      }
    },
    {
      "name": "审计记了 2 个 PHONE",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            { "decision": "redact", "entity_counts": { "$eq": { "PHONE": 2 } } }
          ]
        }
      }
    }
  ]
}
---
# 成功场景：同类实体多次命中 → 编号递增

## 操作
1. 创建群，配置 max_inbound L1 + 自动脱敏手机号（placeholder）。
2. 发一条含两个手机号的文本：「备用 13800138000 紧急 13900139000」。

## 期望
- `content` 变成「备用 PHONE_1 紧急 PHONE_2」。
- `redactions` 依次是 PHONE_1、PHONE_2。
- 审计 entity_counts 是 `{"PHONE": 2}`。
