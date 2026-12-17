---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "PrivacyRoundtripGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "写入完整隐私策略",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": {
        "privacy": {
          "version": 1,
          "default_level": "L2",
          "max_inbound_level": "L3",
          "outbound": { "auto_redact": true, "entities": ["PHONE", "ID_CARD"], "mode": "hash" },
          "logging": { "store_content": false, "store_metadata": true, "retention_days": 7 },
          "model_tier": "confidential",
          "require_attestation": true,
          "capability_levels": [{ "name": "review", "max_level": "L3", "min_trust": 0.8 }]
        }
      },
      "expect": {
        "status": 200,
        "json": {
          "success": true,
          "privacy": {
            "version": 1,
            "default_level": "L2",
            "max_inbound_level": "L3",
            "outbound": { "auto_redact": true, "entities": ["PHONE", "ID_CARD"], "mode": "hash" },
            "logging": { "store_content": false, "store_metadata": true, "retention_days": 7 },
            "model_tier": "confidential",
            "require_attestation": true,
            "capability_levels": [{ "name": "review", "max_level": "L3", "min_trust": 0.8 }]
          }
        }
      }
    },
    {
      "name": "读回来字段一致",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": {
        "status": 200,
        "json": {
          "privacy": {
            "version": 1,
            "default_level": "L2",
            "max_inbound_level": "L3",
            "outbound": { "auto_redact": true, "entities": ["PHONE", "ID_CARD"], "mode": "hash" },
            "logging": { "store_content": false, "store_metadata": true, "retention_days": 7 },
            "model_tier": "confidential",
            "require_attestation": true,
            "capability_levels": [{ "name": "review", "max_level": "L3", "min_trust": 0.8 }]
          }
        }
      }
    }
  ]
}
---
# 成功场景：写隐私策略再读回来

## 操作
1. 创建一个群。
2. 用 PUT 写入一份完整的隐私策略（`capability_levels` 用的是群契约里已有的 `review` 能力）。
3. 用 GET 读回。

## 期望
- PUT 返回 200 且 `success: true`，返回体里的 privacy 与提交的一致。
- GET 读回的每一个字段与写入的一致（包括嵌套的 outbound / logging / capability_levels）。
