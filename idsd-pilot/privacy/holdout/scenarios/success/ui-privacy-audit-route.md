---
{
  "checks": [
    { "name": "导航有 Privacy 链接，点进去渲染 Privacy Audit 页", "web": "audit-route-nav.test.tsx" }
  ]
}
---
# 成功场景：审计页路由与导航

## 操作
1. 以 stub 的 WebSocket 与 fetch 渲染 `App`。
2. 找导航里的 `Privacy` 链接（href 应为 `/privacy`），点击。

## 期望
- 进入 `/privacy` 后页面出现 `Privacy Audit` 标题，审计页正常挂载（空数据时显示空态）。
