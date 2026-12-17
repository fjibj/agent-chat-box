---
{
  "checks": [
    { "name": "PUT enforce → 200，来源 runtime，环境值仍是 observe", "method": "PUT", "url": "/api/privacy/mode", "body": { "mode": "enforce" }, "expect": { "status": 200, "json": { "mode": "enforce", "source": "runtime", "env_mode": "observe" } } },
    { "name": "GET 确认运行时覆盖生效", "method": "GET", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "enforce", "source": "runtime", "env_mode": "observe" } } },
    { "name": "运行时 enforce 下默认频道发含手机号消息 → 403 拒绝", "method": "POST", "url": "/api/channels/channel-general/messages", "body": { "content": "我的手机号是 13900139000", "sender_id": "user-default", "sender_kind": "human" }, "expect": { "status": 403, "json": { "code": "PRIVACY_DENIED" }, "bodyNotContains": ["13900139000"] } },
    { "name": "审计一条 deny", "method": "GET", "url": "/api/privacy/audit?channel=chat&decision=deny", "expect": { "status": 200, "json": { "records": [{ "policy_id": "default", "decision": "deny", "level": "L2" }] } } },
    { "name": "DELETE 清除覆盖 → 回到 env 的 observe", "method": "DELETE", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "observe", "source": "env", "env_mode": "observe" } } },
    { "name": "GET 确认回到 env", "method": "GET", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "observe", "source": "env", "env_mode": "observe" } } },
    { "name": "同一条消息在 observe 下放行且带 observe 标签", "method": "POST", "url": "/api/channels/channel-general/messages", "body": { "content": "我的手机号是 13900139000", "sender_id": "user-default", "sender_kind": "human" }, "expect": { "status": 201, "json": { "message": { "content": "我的手机号是 13900139000", "privacy": { "level": "L2", "redacted": false } } } } },
    { "name": "审计里多了一条 observe 的 allow", "method": "GET", "url": "/api/privacy/audit?channel=chat&decision=allow", "expect": { "status": 200, "json": { "records": [{ "decision": "allow", "reason": "observe", "level": "L2" }] } } }
  ]
}
---
# 成功场景：运行时切换模式立刻生效、清除后回落环境变量

## 操作
1. 不设 `PRIVACY_MODE`（环境上是 observe）。`PUT /api/privacy/mode {mode:'enforce'}`，GET 确认。
2. 往默认频道 `channel-general` 发一条带手机号的消息。
3. `DELETE /api/privacy/mode`，GET 确认；再发同一条消息。

## 期望
- PUT 返回 `{mode:'enforce', source:'runtime', env_mode:'observe'}`；enforce 生效后消息 403 `PRIVACY_DENIED`、响应不含手机号、审计一条 deny。
- DELETE 返回 `{mode:'observe', source:'env', env_mode:'observe'}`；同一条消息 201、内容原样、`privacy.redacted=false`，审计一条 observe 的 allow。
