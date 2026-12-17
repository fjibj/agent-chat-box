---
{
  "checks": [
    {
      "name": "浏览器 E2E：隐私审批 tab 列出卡片 → 点 Approve → 任务变 claimed",
      "e2e": "privacy-approval-tab.spec.ts"
    }
  ]
}
---
# 成功场景：Playwright 端到端（隐私审批 tab 批准）

## 操作
评估器把 spec 拷进 `e2e/__holdout__/` 后跑 `privacy-approval-tab.spec.ts`。

1. API 造两队、机器、agent、群、契约 auto+阈值 0、运行时 enforce、隐私门槛 `code L3/min_trust 0.5`、任务要 `code`、B 队 claim 得 `require_approval`。
2. `/authorizations` 把 Team 切换到 A 队，点 Privacy Approvals tab。
3. 卡内点 `Approve`。

## 期望
- 卡片可见，带任务标题、`privacy-approval-level` 为 `L1`、`privacy-approval-reason` 为 `trust_below_min_trust`。
- 批准后卡片消失，`GET /api/tasks/:id` 状态为 `claimed`。
- 收尾 `DELETE /api/privacy/mode` 还原。
