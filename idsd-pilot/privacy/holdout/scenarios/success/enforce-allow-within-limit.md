---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceAllowGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "把 max_inbound_level 设为 L3",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "max_inbound_level": "L3" } },
      "expect": { "status": 200 }
    },
    {
      "name": "enforce 下没超限的消息原样放行",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": { "content": "电话 13800138000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "content": "电话 13800138000",
            "privacy": { "level": "L2", "redacted": false }
          }
        }
      }
    },
    {
      "name": "审计记录 decision=allow",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": { "records": [{ "decision": "allow", "level": "L2" }] }
      }
    }
  ]
}
---
# 成功场景：enforce 下消息级别没超限 → 原样放行

## 操作
1. 创建群，把 `max_inbound_level` 设成 L3。
2. 在 `PRIVACY_MODE=enforce` 下发一条带手机号的消息（L2）。

## 期望
- 201 发出，内容原样，`privacy.level=L2`、`redacted=false`。
- 审计一条：decision=allow、level=L2。
