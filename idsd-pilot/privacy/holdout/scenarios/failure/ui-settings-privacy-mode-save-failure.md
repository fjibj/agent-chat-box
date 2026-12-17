---
{
  "checks": [
    { "name": "Settings 保存模式收到 400 → 状态行报失败，select 保留用户选的值", "web": "settings-privacy-mode-failure.test.tsx" }
  ]
}
---
# 失败场景：Settings 保存失败有提示

## 操作
1. `PUT /api/privacy/mode` 返回 400；把 select 改成 `enforce` 后点 `Save Privacy Mode`。

## 期望
- `privacy-mode-status` 含 `Failed to save privacy mode`；select 仍是 `enforce`。
