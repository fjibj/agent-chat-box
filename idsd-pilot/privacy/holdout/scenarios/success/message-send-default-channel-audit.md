---
{
  "checks": [
    {
      "name": "向默认频道发一条带手机号的消息",
      "method": "POST",
      "url": "/api/channels/channel-general/messages",
      "body": {
        "content": "我的手机号是 13900139000，有事打我电话",
        "sender_id": "user-default",
        "sender_kind": "human"
      },
      "expect": {
        "status": 201,
        "json": {
          "message": {
            "channelId": "channel-general",
            "privacy": { "level": "L2", "taint": ["PHONE"], "redacted": false }
          }
        }
      }
    },
    {
      "name": "审计只有这一条",
      "method": "GET",
      "url": "/api/privacy/audit?channel=chat",
      "expect": { "status": 200, "json": { "records": { "$length": 1 } } }
    },
    {
      "name": "非群频道策略为 default",
      "method": "GET",
      "url": "/api/privacy/audit?channel=chat",
      "expect": {
        "status": 200,
        "json": {
          "records": {
            "$any": {
              "channel": "chat",
              "level": "L2",
              "decision": "allow",
              "reason": "observe",
              "policy_id": "default",
              "entity_counts": { "$eq": { "PHONE": 1 } }
            }
          }
        }
      }
    }
  ]
}
---
# 成功场景：非群频道（默认 #general）发消息也走分级与审计

## 操作
1. 往默认频道 `channel-general` 发一条带手机号的消息。
2. 查隐私审计。

## 期望
- 消息 201 发出，带 `privacy.level=L2`、taint=["PHONE"]。
- 审计一条：level=L2、decision=allow、reason=observe、policy_id=`default`、entity_counts={"PHONE":1}。
  （默认频道不属于任何群，所以策略用 `default`。）
