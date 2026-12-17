---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "PrivacyMsgGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "群里发一条带身份证号的消息",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "客户身份证 110101199003072316 请核对",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "channelId": "{{channelId}}",
            "content": "客户身份证 110101199003072316 请核对",
            "privacy": {
              "level": "L3",
              "taint": { "$any": { "$eq": "ID_CARD" } },
              "redacted": false
            }
          }
        }
      },
      "capture": { "messageId": "message.id" }
    },
    {
      "name": "审计里多了一条不含原文的记录",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            {
              "group_id": "{{groupId}}",
              "channel": "chat",
              "actor_id": "user-default",
              "level": "L3",
              "decision": "allow",
              "reason": "observe",
              "entity_counts": { "$eq": { "ID_CARD": 1 } },
              "payload_hash": { "$matches": "^[0-9a-f]{64}$" },
              "policy_id": "{{groupId}}"
            }
          ]
        },
        "bodyNotContains": ["110101199003072316", "客户身份证"]
      }
    }
  ]
}
---
# 成功场景：群里发一条带身份证号的消息（observe）

## 操作
1. 创建一个群（自带群频道）。
2. 往群频道发一条带身份证号的消息，发送方 `user-default`。
3. 查这个群的隐私审计。

## 期望
- 消息 201 发出，内容原样保留（不拦截、不改写），消息带 `privacy.level=L3`、taint 含 `ID_CARD`、`redacted=false`。
- 审计里正好一条记录：channel=chat、level=L3、decision=allow、reason=observe、
  entity_counts={"ID_CARD":1}、payload_hash 是 64 位十六进制 sha256、policy_id 与 group_id 都是该群。
- 审计响应里不出现身份证号和消息原文。
