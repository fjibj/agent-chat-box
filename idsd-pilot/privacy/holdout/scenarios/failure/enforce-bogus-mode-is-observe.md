---
{
  "env": { "PRIVACY_MODE": "bogus" },
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "EnforceBogusModeGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "契约 max_inbound=L1，不自动脱敏",
      "method": "PUT",
      "url": "/api/groups/{{groupId}}/privacy",
      "body": { "privacy": { "max_inbound_level": "L1" } },
      "expect": { "status": 200 }
    },
    {
      "name": "非法 PRIVACY_MODE 按 observe：不拦不改",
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
      "name": "审计是一条 observe 的 allow",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [{ "decision": "allow", "reason": "observe", "level": "L2" }]
        }
      }
    }
  ]
}
---
# 失败场景：非法的 PRIVACY_MODE 值按 observe 处理

## 操作
1. 创建群，契约 max_inbound=L1、不自动脱敏。
2. 把环境变量设成 `PRIVACY_MODE=bogus`（拼错）。
3. 发一条带手机号的消息。

## 期望
- 不拦不改：201、内容原样、`redacted=false`。
- 审计一条 observe 的 allow —— 非法值回退到 observe，不是 enforce。
