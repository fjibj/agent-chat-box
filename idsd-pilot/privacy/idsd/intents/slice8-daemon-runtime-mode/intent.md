# 意图：切片 8 —— daemon 感知 server 运行时隐私模式覆盖

## 目标

切片 6 给 server 加了运行时模式开关（`PUT /api/privacy/mode`，落 `privacy_settings`，`source: 'runtime'`），但 daemon 的 `getDaemonPrivacyMode()` 只读自己进程的 `PRIVACY_MODE`，看不到运行时覆盖。本切片让 daemon 从 server 的 `GET /api/privacy/mode` 同步**运行时覆盖**（只有 `source === 'runtime'` 才采用；`source === 'env'` 表示 server 没有运行时覆盖，daemon 用自己的 env）；同步失败不抛、不污染已有覆盖；guard 的模式判定变为 `运行时覆盖 ?? 自己的 env`。

## 契约

### A. 新模块 `packages/daemon/src/privacy/runtime-mode.ts`

```ts
export type RuntimePrivacyMode = 'off' | 'observe' | 'enforce';

export type RuntimeModeSyncResult =
  | { ok: true; runtime_mode: RuntimePrivacyMode | null; mode: RuntimePrivacyMode; source: 'runtime' | 'env' }
  | { ok: false; error: string };

export async function syncRuntimePrivacyMode(serverUrl: string): Promise<RuntimeModeSyncResult>;
export function getRuntimePrivacyModeOverride(): RuntimePrivacyMode | null;
export function clearRuntimePrivacyModeCache(): void;
```

- 请求 `GET ${httpBase}/api/privacy/mode`；`serverUrl` 兼容 `http(s)://`、`ws(s)://` 和末尾斜杠（与 `policy-sync.ts` 的 `normalizeServerUrl` 同规则）。
- 响应 2xx 且是对象、`mode` ∈ off/observe/enforce、`source` ∈ runtime/env：
  - `source === 'runtime'` → 缓存 `runtime_mode = mode`；`source === 'env'` → 缓存清为 `null`（server 上没有运行时覆盖）。
  - 返回 `{ ok: true, runtime_mode, mode, source }`。
- 响应非 2xx → `{ ok: false, error: 'Failed to fetch privacy mode: <status>' }`；fetch 抛错 → `{ ok: false, error: <err.message> }`；2xx 但 JSON 解析失败/结构不对 → `{ ok: false, error: 'Invalid privacy mode response' }`。**失败一律不动缓存、不抛异常。**
- `clearRuntimePrivacyModeCache()` 把缓存清为 `null`。

### B. `packages/daemon/src/privacy/guard.ts`

- `getDaemonPrivacyMode()` = `getRuntimePrivacyModeOverride() ?? env`（env 规则不变：`PRIVACY_MODE` 为 off / enforce，其余含未设与非法值 → observe）。
- `DaemonPrivacyGuard` 的默认模式来源仍是 `getDaemonPrivacyMode`（构造参数 `getMode` 可注入的既有能力不变）。

### C. barrel 与接入

- `packages/daemon/src/privacy/index.ts` 导出 `runtime-mode.ts`。
- `packages/daemon/src/index.ts`：daemon 启动后（连接建立前/时）调一次 `syncRuntimePrivacyMode(config.server)`，并用 `setInterval` 每 30 秒再同步一次（`unref()` 或不阻塞退出即可）；同步失败只打日志。不要改动其它收发逻辑。

## 非目标

- server 侧不改（`GET /api/privacy/mode` 切片 6 已有）。
- 不做推送（server 主动通知 daemon），daemon 用轮询。
- 不改 `policy-sync.ts`（组策略同步保持原样）；不改 vault / local-redact。
