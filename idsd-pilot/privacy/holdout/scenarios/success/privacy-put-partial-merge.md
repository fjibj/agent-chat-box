---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "PrivacyPartialGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "只写部分字段",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "default_level": "L2", "max_inbound_level": "L2" } },
      "expect": {
        "status": 200,
        "json": {
          "success": true,
          "privacy": {
            "version": 1,
            "default_level": "L2",
            "max_inbound_level": "L2",
            "outbound": { "auto_redact": false, "mode": "placeholder" },
            "logging": { "store_content": true, "store_metadata": true, "retention_days": 30 },
            "model_tier": "normal",
            "require_attestation": false,
            "capability_levels": []
          }
        }
      }
    },
    {
      "name": "读回是合并后的完整策略",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": {
        "status": 200,
        "json": {
          "privacy": {
            "version": 1,
            "default_level": "L2",
            "max_inbound_level": "L2",
            "logging": { "store_content": true, "store_metadata": true, "retention_days": 30 },
            "model_tier": "normal"
          }
        }
      }
    }
  ]
}
---
# 成功场景：只写部分策略字段

## 操作
1. 创建一个群。
2. 只 PUT 两个字段：`default_level: L2`、`max_inbound_level: L2`。
3. GET 读回。

## 期望
- 写入成功；未提交的字段取默认值（logging.retention_days=30、model_tier=normal、outbound.mode=placeholder 等）。
- 读回的是合并后的完整策略，不是只有两个字段的半成品。
