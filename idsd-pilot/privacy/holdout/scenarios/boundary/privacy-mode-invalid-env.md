---
{
  "env": { "PRIVACY_MODE": "bogus" },
  "checks": [
    { "name": "非法 PRIVACY_MODE 值：生效模式与环境模式都算 observe、来源 env", "method": "GET", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "observe", "source": "env", "env_mode": "observe" } } }
  ]
}
---
# 边界场景：非法 PRIVACY_MODE 值按 observe

## 操作
1. `PRIVACY_MODE=bogus`，`GET /api/privacy/mode`。

## 期望
- `{ mode:'observe', source:'env', env_mode:'observe' }`。
