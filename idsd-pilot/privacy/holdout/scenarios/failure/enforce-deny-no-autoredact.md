---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群（默认策略：max_inbound L1，auto_redact=false）",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceDenyGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "超限且不允许脱敏 → 403 PRIVACY_DENIED",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 403,
        "json": {
          "code": "PRIVACY_DENIED",
          "error": "Message blocked by privacy policy",
          "audit_id": { "$exists": true }
        },
        "bodyNotContains": ["13800138000"]
      },
      "capture": { "auditId": "audit_id" }
    },
    {
      "name": "被拒的消息没有落库",
      "method": "GET",
      "url": "/api/channels/{{channelId}}/messages",
      "expect": { "status": 200, "json": { "messages": { "$length": 0 } } }
    },
    {
      "name": "审计里有一条 deny，id 与 403 返回的 audit_id 一致",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            { "id": "{{auditId}}", "decision": "deny", "reason": "level_exceeds_max_inbound" }
          ]
        }
      }
    }
  ]
}
---
# 失败场景：enforce 下超限且不允许自动脱敏 → 拒绝

## 操作
1. 创建群（默认策略 max_inbound L1、auto_redact=false）。
2. 在 `PRIVACY_MODE=enforce` 下发一条带手机号的消息。
3. 读频道消息、查审计。

## 期望
- 403，body 有 `code=PRIVACY_DENIED`、`error="Message blocked by privacy policy"`、`audit_id`；error 里不带手机号原文。
- 消息没有落库：频道消息列表为空。
- 审计一条 deny（reason=level_exceeds_max_inbound），其 id 等于 403 里的 audit_id。
