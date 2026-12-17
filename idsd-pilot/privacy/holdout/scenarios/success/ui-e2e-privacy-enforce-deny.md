---
{
  "checks": [
    {
      "name": "浏览器 E2E：Settings 切 enforce → Groups 面板限 L2 → L3 消息被拒 → 审计页 deny 行",
      "e2e": "privacy-enforce-deny.spec.ts"
    }
  ]
}
---
# 成功场景：Playwright 端到端（enforce 开关 → 限级 → 拒绝 → 审计）

## 操作
评估器把 spec 拷进 `e2e/__holdout__/`，用仓库既有 Playwright 配置（webServer :3000 + packages/web/dist + 本机 msedge）跑 `privacy-enforce-deny.spec.ts`。

1. `/settings`：UI 把隐私模式选成 `enforce` 并保存。
2. API 建群；`/groups` 选中该群，展开 Privacy 面板，`max_inbound_level` 选 L2、关掉 auto_redact、保存。
3. API 向 `group-channel-<id>` 发含身份证号的消息。
4. `/privacy` 看审计页。

## 期望
- Settings 保存后 `privacy-mode-source` 变 `runtime`；Groups 保存后状态 `Privacy saved`。
- 消息请求返回 403 `PRIVACY_DENIED`。
- 审计页有 `data-decision="deny"` 行，`audit-level` 为 `L3`、`audit-decision` 为 `deny`。
- 收尾 `DELETE /api/privacy/mode` 还原。
