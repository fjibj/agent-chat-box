---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "ObserveUnchangedGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "契约 max_inbound=L1（比消息级别低）",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "max_inbound_level": "L1" } },
      "expect": { "status": 200 }
    },
    {
      "name": "默认（不设 PRIVACY_MODE）仍是 observe：只记不拦",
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
      "name": "审计仍是 observe 的 allow",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [{ "decision": "allow", "reason": "observe" }]
        }
      }
    }
  ]
}
---
# 边界场景：不设 PRIVACY_MODE 时默认 observe，行为与切片 1 一致

## 操作
1. 创建群，契约 max_inbound=L1。
2. 不设 `PRIVACY_MODE`，发一条带手机号的消息。

## 期望
- 201、内容原样、`redacted=false`；审计一条 decision=allow、reason=observe。
- 切片 2 的 enforce 逻辑不会影响默认行为。
