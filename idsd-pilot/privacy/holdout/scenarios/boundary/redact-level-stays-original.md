---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "RedactLevelGroup", "owner_team_id": "team-default" },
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
      "name": "脱敏放行后 privacy.level 仍是原级别 L2",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": "电话 PHONE_1",
            "privacy": {
              "level": "L2",
              "redacted": true,
              "redactions": [{ "placeholder": "PHONE_1", "type": "PHONE" }]
            }
          }
        }
      },
      "capture": { "messageId": "message.id" }
    },
    {
      "name": "读回频道消息：内容是脱敏后的，标签还在",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": {
        "status": 200,
        "json": {
          "messages": {
            "$any": {
              "id": "{{messageId}}",
              "content": "电话 PHONE_1",
              "privacy": { "level": "L2", "redacted": true }
            }
          }
        }
      }
    }
  ]
}
---
# 边界场景：脱敏后重新分类降级了，但记录的是原始级别

## 操作
1. 创建群，配置 max_inbound L1 + 自动脱敏手机号（placeholder）。
2. 发文本「电话 13800138000」。

## 期望
- 201，`content` 为「电话 PHONE_1」；`privacy.level` 仍是原始级别 L2、`redacted=true`。
- 读回频道消息，是脱敏后的内容 + 带 redacted 标签。
