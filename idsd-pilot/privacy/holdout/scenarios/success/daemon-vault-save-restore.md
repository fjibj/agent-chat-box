---
{
  "checks": [
    { "name": "vault：save 后 has/restore 正常，未知占位符与无映射任务原样", "unit": "vault-save-restore.ts" },
    { "name": "vault：二次 save 合并、重复占位符先写入者生效、drop 后可重建", "unit": "vault-merge-drop.ts" }
  ]
}
---
# 成功场景：RedactionVault 存取与还原

## 操作
1. `new RedactionVault()`，对一个 taskId `save` 两个占位符 → 原文的映射。
2. `restore` 一段带占位符的文本；再试未知占位符、同一占位符出现两次、没存过的任务。
3. 对同一任务第二次 `save`（含同名占位符）→ 检查合并与先写入者生效；`drop` 后检查 has/restore，并重新 save。

## 期望
- 映射只记在内存里、按 task 隔离；还原按字面替换所有出现处；未知占位符不动。
- 二次 save 合并新键，重复的占位符保留先写入的原文。
- `drop` 清空该任务，之后可重新 save。
