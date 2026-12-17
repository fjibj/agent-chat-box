# 期望：切片 11 —— Playwright 隐私 E2E

> 观察面：`holdout/e2e/*.spec.ts` 由评估器拷进 `e2e/__holdout__/` 后跑 `npx playwright test e2e/__holdout__/<file> --reporter=line`（评估器首次用到时会先 `npm run build:web`）。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| UI 切 enforce → 限级 → 拒 L3 → 审计页看到 deny | `/settings` 用 UI 把运行时模式切到 enforce 并看到 `Privacy mode saved`；`/groups` 选中新建的群、展开 Privacy 面板把 `max_inbound_level` 设为 L2、关掉 auto_redact 并保存看到 `Privacy saved`；API 向 `group-channel-<gid>` 发含身份证号的消息 → 403 `PRIVACY_DENIED`；`/privacy` 审计页出现 `data-decision="deny"` 行，`audit-level` 为 `L3`；收尾 `DELETE /api/privacy/mode` |
| 隐私审批 tab 端到端批准 | API 造出 require_approval 的跨团队领单；`/authorizations` 把 Team 切到 A 队并点 `Privacy Approvals` tab → 卡片显示任务标题、`privacy-approval-level` L1、`privacy-approval-reason` `trust_below_min_trust`；点卡内 `Approve` → 卡片消失；`GET /api/tasks/:id` 变 `claimed`；收尾 `DELETE /api/privacy/mode` |

## 失败场景

（无）

## 边界场景

（无）—— 浏览器 E2E 只覆盖两条主链；失败/边界行为由切片 1~10 的 HTTP/unit/web 场景覆盖。
