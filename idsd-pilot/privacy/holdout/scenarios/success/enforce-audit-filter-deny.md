---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群（默认策略：max_inbound L1，不自动脱敏）",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceDenyAuditGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "发一条带手机号的消息 → 403",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": { "status": 403, "json": { "code": "PRIVACY_DENIED" } }
    },
    {
      "name": "按 decision=deny 能查到这条",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}&decision=deny",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            {
              "decision": "deny",
              "reason": "level_exceeds_max_inbound",
              "level": "L2",
              "entity_counts": { "$eq": { "PHONE": 1 } }
            }
          ]
        }
      }
    },
    {
      "name": "按 decision=allow 查不到",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}&decision=allow",
      "expect": { "status": 200, "json": { "records": { "$length": 0 } } }
    }
  ]
}
---
# 成功场景：被拒消息的审计 + decision 过滤

## 操作
1. 创建群（默认策略 max_inbound L1、不自动脱敏）。
2. 在 `PRIVACY_MODE=enforce` 下发带手机号的消息 → 期望 403。
3. `GET /api/privacy/audit?decision=deny` 与 `decision=allow` 各查一次。

## 期望
- deny 过滤正好查到一条：decision=deny、reason=level_exceeds_max_inbound、level=L2、entity_counts={"PHONE":1}。
- allow 过滤查不到任何记录。
