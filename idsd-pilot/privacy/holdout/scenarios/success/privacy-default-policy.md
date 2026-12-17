---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "PrivacyDefaultGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id" }
    },
    {
      "name": "读取未配置的隐私策略得到默认值",
      "method": "GET",
      "url": "/api/groups/{{groupId}}/privacy",
      "expect": {
        "status": 200,
        "json": {
          "privacy": {
            "version": 1,
            "default_level": "L1",
            "max_inbound_level": "L1",
            "outbound": { "auto_redact": false, "entities": [], "mode": "placeholder" },
            "logging": { "store_content": true, "store_metadata": true, "retention_days": 30 },
            "model_tier": "normal",
            "require_attestation": false,
            "capability_levels": []
          }
        }
      }
    }
  ]
}
---
# 成功场景：读一个没配过隐私策略的群

## 操作
1. 用默认团队创建一个群。
2. 读这个群的隐私策略。

## 期望
- 返回 200，策略填满默认值：version=1、default_level=L1、max_inbound_level=L1、
  outbound.auto_redact=false、outbound.mode=placeholder、outbound.entities=[]、
  logging.store_content=true、logging.store_metadata=true、logging.retention_days=30、
  model_tier=normal、require_attestation=false、capability_levels=[]。
- 「没配过」不是错误——按默认策略处理。
