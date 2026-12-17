# 意图：切片 4 —— Daemon 本地脱敏 + vault

## 目标

把隐私边界前移到机器端：数据从没离开机器之前就先在本机做分类、脱敏，占位符到原文的还原表只留在 daemon 进程内存里的**任务级 vault**（绝不落盘、绝不上送 server）。daemon 发出去的是脱敏后的文本 + 隐私标签；团队收到的占位符在本地 `restore` 回原文再交给 Agent。群隐私策略由 daemon 通过 server 的 HTTP 接口拉取并缓存。

## 约束

- **本地分类器复用 shared**：daemon 不另写一套正则，直接用 `@agent-chat-box/shared` 的 `classifyText` / `detectEntities` / `LEVEL_ORDER` / `maxLevel`（daemon 也能依赖 shared，现有代码已这么用）。
- **脱敏写法与 server 切片 2 一致**：命中区间不重叠、长实体优先；只处理调用方列出的实体类型。
  - `placeholder`：`<TYPE>_<n>`，同类型按出现顺序从 1 递增。
  - `hash`：`<TYPE>_<sha256(命中原文) 的前 8 位小写十六进制>`。
  - `drop`：删掉命中片段（占位符记为空字符串 `''`，不给 vault 映射）。
- **还原表绝不离开进程**：`RedactionVault` 只在内存里按 `taskId` 分桶；不写文件、不发网络、不写 server 库。
- **失败时闭门**：enforce 模式下拿不到策略（`policy` 为 `null`）时不出网——`prepareOutbound` 返回 `blocked: true`，不脱敏也不放行内容出去。
- **模式与 server 同规则**：`PRIVACY_MODE` 每次调用时读 `process.env`，`off` | `observe` | `enforce`，未设置或非法值按 `observe`。
- **不改现有行为**：`off` 时什么也不做；`observe` 只打标签不脱敏不改文本；导入 daemon 隐私模块不得有副作用（不读 env 于模块加载期、不写文件、不发请求）。
- **零新依赖**：复用 node 内置 `crypto`、全局 `fetch`；不新增 npm 包、不加表、不改 server 路由。
- **模块落点（契约）**：`packages/daemon/src/privacy/` 下五个文件 + 一个 barrel `index.ts`，导出如下（holdout 直接以这些导出为观察面）：

### 1. `vault.ts` — `RedactionVault`

```ts
export class RedactionVault {
  save(taskId: string, mapping: Record<string, string>): void;
  restore(taskId: string, text: string): string;
  drop(taskId: string): void;
  has(taskId: string): boolean;
}
```
- `save` 合并进该任务的映射；同一个占位符已存在时**保留先写入的原文**；空字符串占位符忽略。
- `restore` 把该任务映射里所有已知占位符替换回原文（字面匹配、全部出现处都换）；**更长的占位符先换**（`PHONE_10` 不能被 `PHONE_1` 截胡）；未知占位符/无映射任务原样返回。
- `drop(taskId)` 清掉该任务的全部映射，之后 `has()` 为 false、`restore()` 原样返回。
- 任务之间完全隔离：`restore(t2, …)` 永远不用 `t1` 的映射。

### 2. `local-classify.ts` — `classifyLocal`

```ts
export function classifyLocal(text: string): ClassifyResult;
```
等于 shared `classifyText(text)`（全量可检测实体）：`{ level, taint, entity_counts }`，不回显原文。

### 3. `local-redact.ts` — `redactLocal`

```ts
export interface LocalRedactResult {
  content: string;
  redactions: PrivacyRedaction[];
  mapping: Record<string, string>; // placeholder → 原文（drop 不带映射）
  level: DataLevel;                // 原文本的分类级别（全量检测器，不是只算 entities）
  taint: EntityType[];             // 原文本的 taint
}
export function redactLocal(text: string, entities: readonly EntityType[], mode: OutboundMode): LocalRedactResult;
```
- 无命中：`content` 原样、`redactions=[]`、`mapping={}`、`level`/`taint` 仍按原文本给出。
- `level`/`taint` 始终按**原文本**用全量可检测实体计算（例如 `entities=['PHONE']` 而原文里还有身份证 → `level='L3'`、`taint` 含 `ID_CARD`，但只有手机号被替换）。

### 4. `policy-sync.ts` — 从 server 拉策略并缓存

```ts
export type PolicySyncResult = { ok: true; policy: PrivacyPolicy } | { ok: false; error: string };
export async function syncGroupPolicy(serverUrl: string, groupId: string, options?: { force?: boolean }): Promise<PolicySyncResult>;
export function getCachedGroupPolicy(groupId: string): PrivacyPolicy | undefined;
export function clearPolicyCache(): void;
```
- `serverUrl` 接受 `http(s)://` 也接受 `ws(s)://`（自动换成 http(s)），容忍末尾斜杠。
- 请求 `GET {base}/api/groups/{groupId}/privacy`，200 且响应带 `privacy` 对象 → 缓存到该 groupId 下并返回 `{ ok: true, policy }`。
- 有缓存时非 `force` 调用直接返回缓存，不再发 HTTP；`force: true` 重新拉取并覆盖缓存。
- 非 2xx（如 404 未知群）、响应体不合法、网络错误 → 返回 `{ ok: false, error: string }`，**不抛异常、不缓存、不覆盖已有缓存**。
- `getCachedGroupPolicy(groupId)`：没有缓存返回 `undefined`；`clearPolicyCache()` 清空全部缓存。

### 5. `guard.ts` — `getDaemonPrivacyMode` 与 `DaemonPrivacyGuard`

```ts
export type DaemonPrivacyMode = 'off' | 'observe' | 'enforce';
export function getDaemonPrivacyMode(): DaemonPrivacyMode;

export interface PrepareOutboundInput {
  text: string;
  policy: PrivacyPolicy | null;
  policyId?: string;   // 缺省 'default'
  taskId?: string;     // 给了且发生了脱敏 → 映射进 vault（按该 taskId）
}
export interface PreparedOutbound {
  content: string;
  privacy?: PrivacyLabel;   // off 时不出现
  blocked?: boolean;        // enforce 且拿不到策略时为 true
  reason?: string;          // blocked 时为 'policy_unavailable'
}
export class DaemonPrivacyGuard {
  vault: RedactionVault;
  constructor(options?: { getMode?: () => DaemonPrivacyMode });
  prepareOutbound(input: PrepareOutboundInput): PreparedOutbound;
  restoreInbound(taskId: string, text: string): string;
  finishTask(taskId: string): void;
}
```
`prepareOutbound` 判定（`getMode` 缺省用 `getDaemonPrivacyMode`）：
- **off**：`{ content: text }`，不写 vault，不带 `privacy`。
- **observe**：`{ content: text, privacy: { level, taint, redacted: false, policyId } }`；`policy` 为 `null` 时按默认策略算（`default_level='L1'`）；不写 vault。
- **enforce**：
  - `policy === null` → `{ content: text, blocked: true, reason: 'policy_unavailable' }`，不写 vault、不带 `privacy`。
  - `policy.outbound.auto_redact === false` → `{ content: text, privacy: { level, taint, redacted: false, policyId } }`。
  - `auto_redact === true` → 调 `redactLocal(text, policy.outbound.entities, policy.outbound.mode)`；`taskId` 给了且 `mapping` 非空 → `vault.save(taskId, mapping)`；返回 `{ content: 脱敏后文本, privacy: { level: max(default_level, 原文本分类级别), taint: 原文本 taint, redacted: true, redactions, policyId } }`。
- `level` 一律取 `maxLevel(policy.default_level, 原文本分类级别)`（`policy` 为 `null` 时用 `L1`）。
- `restoreInbound(taskId, text)` = `vault.restore(taskId, text)`；`finishTask(taskId)` = `vault.drop(taskId)`。
- `privacy.redactions` 只在 `redacted === true` 时出现（与切片 2 标签形状一致）。

### 6. `index.ts`（barrel）与 daemon 接入

- `packages/daemon/src/privacy/index.ts` 重导出以上全部。
- **接入 daemon 现有发送路径**（行为在 `PRIVACY_MODE` 未设 / `off` 时完全不变）：
  - 任务输出：`process-manager.ts` 在 `TASK_UPDATE`（completed / failed）带 `output` 时，先经 guard `prepareOutbound`（`taskId` = 该任务 id；`policy` 用 `policy-sync` 缓存里该群的策略，群 id 取 `task.groupId`），`blocked` 时不发该输出；任务结束（完成 / 失败 / 被杀）时 `finishTask(taskId)` 清掉 vault。
  - 聊天回复：`index.ts` 里 agent 回复的 `MSG_SEND` 内容同样先经 guard 脱敏（不带 taskId，不建映射）。
  - 服务端来的消息（`message.new` 等）在交给 Agent 前用 `restoreInbound` 还原（有对应 taskId 上下文时）。
  - 以上接入不改变现有测试行为、不新增 WS 消息类型。

## 失败条件

- 还原表（占位符 → 原文）出现在 server 数据库、审计、上送 payload 或磁盘文件里。
- 任务隔离失效：一个任务的 `restoreInbound` 用到了另一个任务的映射。
- 占位符前缀冲突导致还原错乱（`PHONE_10` 被还原成 `PHONE_1` 的原文）。
- enforce 下拿不到策略仍把原文当 `content` 返回（没有 `blocked`）。
- observe / off 下改写了文本、写了 vault 或出现 `privacy.redacted === true`。
- `syncGroupPolicy` 在 404 / 网络错误时抛异常，或把失败结果缓存下来。
- 改写了现有 daemon 行为导致现有测试（534 条）或既有场景回归。
- 新增 npm 依赖，或 daemon 隐私模块在 import 时产生副作用。
