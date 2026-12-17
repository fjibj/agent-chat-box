---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceHashGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "配置：max_inbound L1 + 自动脱敏手机号（hash）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "max_inbound_level": "L1",
          "outbound": { "auto_redact": true, "entities": ["PHONE"], "mode": "hash" }
        }
      },
      "expect": { "status": 200 }
    },
    {
      "name": "hash 模式的占位符是 PHONE_<8 位十六进制>",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": { "$matches": "^电话 PHONE_[0-9a-f]{8}$" },
            "privacy": {
              "level": "L2",
              "redacted": true,
              "redactions": {
                "$any": { "placeholder": { "$matches": "^PHONE_[0-9a-f]{8}$" }, "type": "PHONE" }
              }
            }
          }
        },
        "bodyNotContains": ["13800138000"]
      }
    }
  ]
}
---
# 成功场景：hash 模式脱敏

## 操作
1. 创建群，配置 max_inbound L1 + 自动脱敏手机号，`outbound.mode=hash`。
2. 发文本「电话 13800138000」。

## 期望
- 201 放行，`content` 形如「电话 PHONE_<8 位小写十六进制>」。
- `redactions` 里的 placeholder 也符合 `PHONE_[0-9a-f]{8}`；响应里不出现手机号原文。
