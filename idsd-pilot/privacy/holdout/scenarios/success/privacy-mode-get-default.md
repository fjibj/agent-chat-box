---
{
  "checks": [
    { "name": "不设 PRIVACY_MODE：模式 observe、来源 env、环境值 observe", "method": "GET", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "observe", "source": "env", "env_mode": "observe" } } }
  ]
}
---
# 成功场景：读当前隐私模式

## 操作
1. 不设 `PRIVACY_MODE`，`GET /api/privacy/mode`。

## 期望
- `{ mode: 'observe', source: 'env', env_mode: 'observe' }`。
