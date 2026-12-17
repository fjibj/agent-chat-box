---
{
  "checks": [
    {
      "name": "同步运行时覆盖并回落到 env",
      "unit": "runtime-mode-sync-override.ts"
    }
  ]
}
---
# 成功场景：daemon 同步 server 运行时模式覆盖

## 操作
1. server `PUT /api/privacy/mode {mode:'enforce'}`。
2. `syncRuntimePrivacyMode(serverUrl)` 校验返回、缓存与 `getDaemonPrivacyMode()`。
3. server `DELETE /api/privacy/mode` 再同步。

## 期望
- 覆盖生效：`{ok:true, runtime_mode:'enforce', mode:'enforce', source:'runtime'}`，`getDaemonPrivacyMode()==='enforce'`（daemon env 未设）。
- 清除后：`{ok:true, runtime_mode:null, mode:'observe', source:'env'}`，`getDaemonPrivacyMode()==='observe'`。
