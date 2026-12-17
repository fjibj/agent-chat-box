---
{
  "checks": [
    { "name": "PUT 非法 mode → 400 Invalid privacy mode", "method": "PUT", "url": "/api/privacy/mode", "body": { "mode": "bogus" }, "expect": { "status": 400, "json": { "error": "Invalid privacy mode" } } },
    { "name": "PUT 缺 mode → 400", "method": "PUT", "url": "/api/privacy/mode", "body": {}, "expect": { "status": 400, "json": { "error": "Invalid privacy mode" } } },
    { "name": "状态没被改坏：仍是 env 的 observe", "method": "GET", "url": "/api/privacy/mode", "expect": { "status": 200, "json": { "mode": "observe", "source": "env", "env_mode": "observe" } } }
  ]
}
---
# 失败场景：非法模式值被拒

## 操作
1. `PUT /api/privacy/mode {mode:'bogus'}`；再 `PUT {}`；最后 `GET /api/privacy/mode`。

## 期望
- 两次 PUT 都 400 `{error:'Invalid privacy mode'}`。
- GET 仍是 `{mode:'observe', source:'env'}`（没有被写坏）。
