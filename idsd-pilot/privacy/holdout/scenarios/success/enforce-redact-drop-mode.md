---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceDropGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "配置：max_inbound L1 + 自动脱敏手机号（drop）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "max_inbound_level": "L1",
          "outbound": { "auto_redact": true, "entities": ["PHONE"], "mode": "drop" }
        }
      },
      "expect": { "status": 200 }
    },
    {
      "name": "drop 模式把手机号删掉，其余文本原样",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "联系人 13800138000 请回电", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": { "$matches": "^联系人\\s+请回电$" },
            "privacy": { "level": "L2", "redacted": true }
          }
        },
        "bodyNotContains": ["13800138000"]
      }
    }
  ]
}
---
# 成功场景：drop 模式脱敏

## 操作
1. 创建群，配置 max_inbound L1 + 自动脱敏手机号，`outbound.mode=drop`。
2. 发文本「联系人 13800138000 请回电」。

## 期望
- 201 放行；手机号被删掉，前后文本还在（「联系人」和「请回电」）。
- `privacy.redacted=true`，响应里不出现手机号原文。
