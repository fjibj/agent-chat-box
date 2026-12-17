---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforcePartialRedactGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "配置：max_inbound L1 + 只脱敏手机号",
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
      "name": "手机号能脱、身份证脱不掉 → 仍是 403",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "电话 13800138000 身份证 110101199003072316",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 403,
        "json": { "code": "PRIVACY_DENIED" },
        "bodyNotContains": ["13800138000", "110101199003072316"]
      }
    },
    {
      "name": "消息没有落库",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": { "status": 200, "json": { "messages": { "$length": 0 } } }
    },
    {
      "name": "审计是 deny，level=L3",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [{ "decision": "deny", "level": "L3", "reason": "level_exceeds_max_inbound" }]
        }
      }
    }
  ]
}
---
# 失败场景：脱敏后级别仍超限 → 拒绝

## 操作
1. 创建群，配置 max_inbound L1 + 只脱敏手机号（auto_redact=true、entities=["PHONE"]）。
2. 发一条同时含手机号和身份证的消息（L3）。

## 期望
- 手机号能脱、身份证脱不掉 → 脱敏后仍超限 → 403 `PRIVACY_DENIED`，响应里不出现任一原文。
- 消息不落库。
- 审计：decision=deny、level=L3、reason=level_exceeds_max_inbound。
