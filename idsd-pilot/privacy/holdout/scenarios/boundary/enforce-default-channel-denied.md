---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    {
      "name": "默认频道发带手机号的消息 → enforce 下按默认策略拒绝",
      "method": "POST",
      "url": "/api/channels/channel-general/messages",
      "body": { "content": "我的手机号是 13900139000", "sender_id": "user-default", "sender_kind": "human" },
      "expect": {
        "status": 403,
        "json": { "code": "PRIVACY_DENIED" },
        "bodyNotContains": ["13900139000"]
      }
    },
    {
      "name": "审计里有一条 policy_id=default 的 deny",
      "method": "GET",
      "url": "/api/privacy/audit?channel=chat&decision=deny",
      "expect": {
        "status": 200,
        "json": {
          "records": [{ "policy_id": "default", "decision": "deny", "level": "L2" }]
        }
      }
    }
  ]
}
---
# 边界场景：非群频道在 enforce 下按默认策略判定

## 操作
1. `PRIVACY_MODE=enforce`，往默认频道 `channel-general` 发一条带手机号的消息。

## 期望
- 默认频道的默认策略是 max_inbound L1、不自动脱敏 → 403 `PRIVACY_DENIED`，响应里不出现手机号。
- 审计一条：policy_id=default、decision=deny、level=L2。
