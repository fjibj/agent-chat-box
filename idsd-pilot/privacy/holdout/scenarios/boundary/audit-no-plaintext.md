---
{
  "checks": [
    {
      "name": "创建群",
      "method": "POST",
      "url": "/api/groups",
      "body": { "name": "AuditNoPlaintextGroup", "owner_team_id": "team-default" },
      "expect": { "status": 201 },
      "capture": { "groupId": "id", "channelId": "channel_id" }
    },
    {
      "name": "发一条带身份证号与手机号的消息",
      "method": "POST",
      "url": "/api/channels/{{channelId}}/messages",
      "body": {
        "content": "订单备注：身份证 110101199003072316，电话 13800138000，请勿外传",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": { "status": 201 }
    },
    {
      "name": "审计里只有哈希与计数，没有原文",
      "method": "GET",
      "url": "/api/privacy/audit?group_id={{groupId}}",
      "expect": {
        "status": 200,
        "json": {
          "records": [
            {
              "entity_counts": { "$eq": { "ID_CARD": 1, "PHONE": 1 } },
              "payload_hash": { "$matches": "^[0-9a-f]{64}$" }
            }
          ]
        },
        "bodyNotContains": ["110101199003072316", "13800138000", "订单备注", "请勿外传"]
      }
    }
  ]
}
---
# 边界场景：审计只存元数据与哈希，绝不存原文

## 操作
1. 创建一个群。
2. 往群频道发一条消息，内容同时含身份证号、手机号、以及"订单备注 / 请勿外传"这样的原文。
3. 查这个群的隐私审计。

## 期望
- 审计一条：entity_counts 精确为 `{"ID_CARD": 1, "PHONE": 1}`，payload_hash 是 64 位小写十六进制。
- 整个审计响应里找不到身份证号、手机号，也找不到消息里的任何原文片段。
