# 期望：切片 8 —— daemon 感知 server 运行时隐私模式覆盖

> 观察面：holdout unit 脚本（import daemon `packages/daemon/src/privacy/*`，并用 `serverUrl` 对真 server 调 `PUT/DELETE /api/privacy/mode`；错误路径用脚本内临时 http server 造 500 / 非法响应）。

## 成功场景

| 场景 | 期望行为 |
|---|---|
| 同步运行时覆盖 | server 上 `PUT /api/privacy/mode {mode:'enforce'}`（`PRIVACY_MODE` 未设）→ `syncRuntimePrivacyMode(serverUrl)` → `{ok:true, runtime_mode:'enforce', mode:'enforce', source:'runtime'}`；`getRuntimePrivacyModeOverride()==='enforce'`；`getDaemonPrivacyMode()==='enforce'`（daemon env 是 observe）。随后 server `DELETE /api/privacy/mode` 再同步 → `{ok:true, runtime_mode:null, source:'env'}`，`getDaemonPrivacyMode()` 回落到 daemon env（observe） |
| 无覆盖时回落 daemon env | server 无运行时覆盖：同步 → `runtime_mode:null, source:'env'`；`process.env.PRIVACY_MODE='off'` 时 `getDaemonPrivacyMode()==='off'`，`'enforce'` 时为 `'enforce'`，未设/非法值为 `'observe'` |
| guard 跟随运行时覆盖 | server `PUT enforce` 并同步后：`new DaemonPrivacyGuard().prepareOutbound({text:'电话 13800138000', policy: {auto_redact:true, mode:'placeholder', entities:['PHONE'], ...}})` 走 enforce 分支（`privacy.redacted===true`、内容变占位符）；server `DELETE` 再同步后同一调用不再走 enforce（observe：`redacted===false`、原文保留） |
| ws:// 地址也能同步 | `syncRuntimePrivacyMode('ws://127.0.0.1:<port>/')` 与 http 地址等价 |

## 失败场景

| 场景 | 期望行为 |
|---|---|
| 同步出错不抛不污染 | 不可达地址（`http://127.0.0.1:1`）→ `{ok:false, error}` 不抛；临时 http server 回 500 → `{ok:false, error}` 且 `error` 含 `Failed to fetch privacy mode: 500`；已有 `enforce` 覆盖时一次失败同步之后覆盖仍是 `enforce` |

## 边界场景

| 场景 | 期望行为 |
|---|---|
| 非法响应不覆盖缓存 | 临时 http server 回 200 `{mode:'bogus', source:'runtime'}` 或非对象 → `{ok:false, error:'Invalid privacy mode response'}`，缓存不变；`source:'env'` 时即使 `mode:'enforce'` 也按「无运行时覆盖」处理（`runtime_mode:null`） |
