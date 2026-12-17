---
{
  "checks": [
    { "name": "Settings 隐私区块：读模式 → 保存运行时覆盖 → 重置回 env", "web": "settings-privacy-mode.test.tsx" }
  ]
}
---
# 成功场景：SettingsPage 隐私模式区块

## 操作
1. 渲染 `SettingsPage`（mock `/api/privacy/mode` GET → `{mode:'observe', source:'env', env_mode:'observe'}`）。
2. 把 `privacy-mode-select` 改成 `enforce`，点 `Save Privacy Mode`；再点 `Reset to Env`。

## 期望
- 初值 select `observe`、source 文本 `env`。
- 保存发 `PUT /api/privacy/mode`、body `{mode:'enforce'}`；成功后状态含 `Privacy mode saved`、source 变 `runtime`、select 变 `enforce`。
- 重置发 `DELETE /api/privacy/mode`；状态含 `Privacy mode reset to env`、source 回 `env`、select 回 `observe`。
