---
{
  "checks": [
    {
      "name": "ws:// 地址也能同步运行时模式",
      "unit": "runtime-mode-ws-url.ts"
    }
  ]
}
---
# 成功场景：ws:// 地址同步模式

## 操作
1. server `PUT {mode:'off'}`。
2. 用 `ws://127.0.0.1:<port>/` 地址同步。

## 期望
- 同步成功：`runtime_mode:'off'`、`source:'runtime'`。
