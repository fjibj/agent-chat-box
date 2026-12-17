---
{
  "checks": [
    {
      "name": "无运行时覆盖时回落 daemon env",
      "unit": "runtime-mode-env-fallback.ts"
    }
  ]
}
---
# 成功场景：无运行时覆盖回落 daemon 自己的 env

## 操作
1. server `DELETE /api/privacy/mode`。
2. 同步后依次设 `PRIVACY_MODE` 为未设 / 空串 / bogus / off / enforce 并读 `getDaemonPrivacyMode()`。

## 期望
- 同步返回 `{ok:true, runtime_mode:null, source:'env'}`，缓存为 null。
- env 规则不变：未设/空串/bogus → observe，off → off，enforce → enforce。
