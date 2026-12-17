---
{
  "env": { "PRIVACY_MODE": "enforce" },
  "checks": [
    { "name": "enforce：prepareOutbound 脱敏 → vault → restoreInbound → finishTask 清理", "unit": "guard-enforce-redact-restore.ts" }
  ]
}
---
# 成功场景：enforce 下本地脱敏、入 vault、还原、任务结束清理

## 操作
1. `PRIVACY_MODE=enforce`，`new DaemonPrivacyGuard()`。
2. 策略 `auto_redact=true, entities=['PHONE'], mode='placeholder'`，`prepareOutbound({ text:'电话 13800138000 请回电', policy, taskId:'task-A', policyId:'group-1' })`。
3. `restoreInbound('task-A', '请回电 PHONE_1')`。
4. 不带 taskId 再调一次（不传 policyId）。
5. `finishTask('task-A')` 后再还原。

## 期望
- 上送内容「电话 PHONE_1 请回电」，不含原文；`privacy={level:'L2', taint:['PHONE'], redacted:true, redactions:[{placeholder:'PHONE_1',type:'PHONE'}], policyId:'group-1'}`。
- `restoreInbound` 换回手机号；不带 taskId 的调用不建映射，缺省 `policyId='default'`。
- `finishTask` 之后 vault 没有这个任务，还原原样返回。
