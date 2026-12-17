# Checkpoint: 隐私计算切片 0 —— 评估自动化

## 版本标签
- slice0-sanity：评估器自检（2/2 通过）
- slice1-baseline：切片 1 考卷对空实现的基线（2/31，29 个新场景全部 404）

## 做了什么
- 复用域层的 `idsd-pilot/domain/holdout/evaluate.ts`（目录同深度，`../../../packages/...` 相对路径不用改）。
- 新增两个评估器能力（只加不改既有语义）：
  - `expect.bodyNotContains: string[]` —— 响应原始文本里绝不能出现的片段（防原文/密钥回显）；
  - `check.delayMs` —— 执行前等待，用于审计按时间倒序的断言。
- 自检场景 2 个：health + 建群 + 列表 + 详情（success）、读不存在的群 404（boundary）。
- 自查踩坑 1 次：`GET /api/groups` 需要 `team_id` 查询参数，初版漏了 → 400，补上后 2/2。

## 切片 1 考卷：31 个场景
- 2 个 slice0 回归 + 29 个隐私切片 1 场景（success 13 / failure 9 / boundary 7）。

---

# Checkpoint: 隐私计算切片 1 —— 隐私契约、数据分级与观测审计

## 版本标签
- slice1-v1：构建代理交卷版本，**holdout 31/31（100%）一次通过**（含 slice0 回归 2 个）
- slice1-baseline：空实现基线 2/31（29 个隐私场景全 404）

## 完成期望

### 成功场景
- ✅ 未配置隐私策略的群读出默认值（version / default_level / max_inbound_level / outbound / logging / model_tier / capability_levels 全默认）。
- ✅ 写完整隐私策略后读回一致；只写部分字段时与默认值合并成完整策略。
- ✅ 分类：普通文本 L1；手机号/邮箱 L2；身份证/银行卡/API Key L3；多实体取最高（entity_counts 精确计数）。
- ✅ 群频道发消息 → 201 + `message.privacy` 标签（level/taint/redacted/policyId）；审计多一条 chat 记录（decision=allow、reason=observe、payload_hash sha256、policy_id=groupId）。
- ✅ 默认频道（channel-general）发消息 → policy_id=default，同样分级审计。
- ✅ 审计按 group_id 过滤、倒序、limit 生效，按群隔离。

### 失败场景
- ✅ version≠1 / 非法级别 / 不在 shared_capabilities 的能力名 / min_trust 越界 / outbound.mode 非法 / 缺 privacy 对象 → 400 且策略不变。
- ✅ 不存在的群读写策略 → 404 `Group not found`。
- ✅ 发消息缺 content → 400；频道不存在 → 404。
- ✅ 分类缺 text / text 非字符串 → 400。

### 边界场景
- ✅ 写隐私策略不破坏原契约字段（shared_capabilities / authorization / trust_threshold / visibility 原样），`GET /contract` 能看到 privacy 段。
- ✅ 18 位身份证整段只算一个 ID_CARD（不重复算 PHONE）。
- ✅ 同类实体多次命中计数正确（两个手机号 → PHONE: 2）；`entities` 过滤生效。
- ✅ 审计只有哈希与计数，响应里找不到原文（bodyNotContains）。
- ✅ observe 模式下级别超限也不拦不改写（content 原样、decision=allow、reason=observe）。
- ✅ 消息读回（GET messages）带 privacy 标签。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✅、`npm run typecheck` ✅。
- 构建代理自测：根 76 + server 370 + web 54 = 500 通过（server 新增 45 个用例）；lint 0 errors；quality:gates 3/3。
- **Holdout 评估：slice1-v1 31/31（100%）** —— success 14、failure 9、boundary 8（含 2 个 slice0 回归）。

## 交付物
- `packages/shared/src/privacy.ts`（+ `index.ts` 导出）：`DataLevel` / `LEVEL_ORDER` / `maxLevel` / `EntityType` / `PrivacyLabel` / `PrivacyPolicy` + 正则分类器（不重叠区间、长实体优先、不回显原文）。
- `packages/server/src/modules/privacy/`：`classify.ts`、`policy.ts`（默认值/深合并/校验/契约读写）、`audit.ts`（写入/查询/sha256）、`gateway.ts`（模式判定 + 群频道解析 + 出站网关）、`index.ts`。
- `packages/server/src/api/privacy.ts`：`POST /api/privacy/classify`、`GET /api/privacy/audit`、`GET/PUT /api/groups/:id/privacy`。
- `packages/server/src/api/messages.ts`：`POST /api/channels/:id/messages` + privacy_json 持久化 + 读回带标签。
- `packages/server/src/ws/handler.ts`：`handleMessageSend` 接同一网关。
- `db/schema.sql` + `db/index.ts`：schema v13（privacy_audit 表 + messages.privacy_json 列 + 索引，迁移幂等）。
- `index.ts` / `test-helpers.ts`：路由注册。

## 考官备注
- 构建代理不可见 holdout（红线），一次交卷即 31/31——考卷本身没有出现「考题问题」。
- 代理自报的 500 用例/全绿与评估器内置基线门禁一致。
- 改动了 `api/domains.test.ts` 两处 schema 版本断言（12→13），属 schema 升级的必要同步，未动其它断言。
- 代为拍板的点：v1 只自动检测 5 类正则实体（PERSON/ADDRESS/INTERNAL_URL 仅类型占位）；新增 `POST /api/channels/:id/messages` 作为消息的 REST 入口；`PRIVACY_MODE=enforce` 在切片 1 暂按 observe 行为（切片 2 实现）。

## 遗留事项（后续切片）
- 切片 2：enforce 拦截与脱敏（placeholder / hash / drop），decision 扩到 redact / deny。
- 切片 3：信任门槛与跨团队审批联动；切片 4：daemon 本地脱敏 + vault；切片 5：前端徽标/隐私面板/审计页。

---

# Checkpoint: 隐私计算切片 2 —— enforce：拦截与脱敏

## 版本标签
- slice2-v1：构建代理交卷版本，**holdout 44/44（100%）一次通过**（含切片 1 的 31 个回归）
- slice2-baseline：切片 1 代码上的基线 35/44（9 个 enforce 专属场景失败）

## 完成期望

### 成功场景
- ✅ enforce 下级别未超 `max_inbound_level` → 原样放行（redacted=false，审计 allow）。
- ✅ 超限 + auto_redact + placeholder：内容变「电话 PHONE_1 请回电」，`privacy.redacted=true`、`redactions=[{placeholder:PHONE_1,type:PHONE}]`、审计 decision=redact / reason=redacted_to_fit。
- ✅ 同类两个实体编号递增：PHONE_1 / PHONE_2，审计 entity_counts PHONE:2。
- ✅ hash 模式：占位符 `PHONE_<8 位十六进制>`（sha256 前 8 位），响应不出现原文。
- ✅ drop 模式：命中片段被删掉、其余文本原样。
- ✅ 审计按 decision 过滤：deny 查得到，allow 查不到。

### 失败场景
- ✅ 超限且 auto_redact=false → 403 `{ error: 'Message blocked by privacy policy', code: 'PRIVACY_DENIED', audit_id }`，不落库，审计 decision=deny / reason=level_exceeds_max_inbound，记录 id 与 403 的 audit_id 一致。
- ✅ 只能脱敏部分实体（手机号能脱、身份证脱不掉）→ 脱敏后仍超限 → 403，不落库，审计 level=L3。
- ✅ 非法 PRIVACY_MODE 值 → 按 observe 处理（allow / reason=observe）。

### 边界场景
- ✅ PRIVACY_MODE=off：201、响应里连 privacy 字段都没有、审计为空（完全旁路）。
- ✅ 不设 PRIVACY_MODE → 默认 observe，行为与切片 1 一致。
- ✅ 脱敏放行后 privacy.level 仍记原级别 L2（不是脱敏后降下来的 L1）；读回消息是脱敏后的内容 + redacted=true。
- ✅ 默认频道在 enforce 下按默认策略（max_inbound L1、不脱敏）拒绝，policy_id=default。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✅、`npm run typecheck` ✅；考官补跑 `npm run lint`（0 errors / 54 warnings）、`npm run quality:gates` 3/3 ✅。
- 构建代理自测新增 `modules/privacy/enforce.test.ts`（20 KB）。
- **Holdout 评估：slice2-v1 44/44（100%）** —— success 20、failure 12、boundary 12（含前序 31 个回归）。
- 对比：slice2-baseline 35/44（9 个 enforce 场景在切片 1 代码上失败）→ 实现补齐后 44/44。

## 交付物
- `packages/shared/src/privacy.ts` — 新增 `PrivacyRedaction`；`PrivacyLabel.redactions?`。
- `packages/server/src/modules/privacy/redact.ts` — placeholder / hash / drop 三种脱敏（不重叠区间、长实体优先）。
- `packages/server/src/modules/privacy/gateway.ts` — enforce 判定顺序（allow / redact / deny）+ decision + audit_id。
- `packages/server/src/modules/privacy/enforce.test.ts` — 构建代理自证单测。
- `api/messages.ts` / `ws/handler.ts` — 403 拒绝路径（不落库、不广播）+ `privacy.decision` 事件。
- `packages/shared/src/constants.ts` — 新增 `PRIVACY_DECISION` 消息类型。

## 考官备注
- 评估器新增 per-scenario env 覆写（front-matter `"env": {"PRIVACY_MODE": "enforce"}`），切片 2 的 enforce 考卷靠它在单进程评估器里切模式。
- 两次评估（slice1-v1、slice2-v1）均一次过，没有出现需要修考卷的考题问题，也没有实现缺陷返工。
- 构建代理自报门禁与考官复核一致（test/typecheck/lint/gates 全绿）。

## 遗留事项（后续切片）
- 切片 3：信任门槛与跨团队审批联动 —— 已完成，见下。
- 切片 4：daemon 本地脱敏 + vault；切片 5：前端徽标/隐私面板/审计页。

---

# Checkpoint: 隐私计算切片 3 —— 信任门槛与跨团队审批联动

## 版本标签
- slice3-v1：构建代理交卷版本，**holdout 56/56（100%）一次通过**（含前序 44 个回归）
- slice3-baseline：切片 2 代码上的基线 49/56（7 个门槛专属场景失败，5 个「不被覆盖」边界场景与 44 个旧回归均绿）

## 完成期望

### 成功场景
- ✅ 信誉达标的团队领取被门槛覆盖的任务：热身任务完成拿信誉 1 → 200 `claimed` / `auto_approved=true`，响应带 `privacy={decision:'allow', level:'L1', reason:'trust_meets_min_trust', audit_id}`，审计一条 allow（channel=task、payload_hash 64 位 hex）。
- ✅ 信誉不够但级别没超 → 200 `pending_authorization`，`privacy.decision=require_approval`（契约 auto 也不自动批），审计按 `decision=require_approval` 查得到、`decision=allow` 查不到；`POST /api/authorizations/:id/approve` 后任务 `claimed`。
- ✅ 级别正好在能力上限内（任务描述带身份证 L3、上限 L3）：allow，响应不回显身份证原文，审计 `level=L3`、`entity_counts={ID_CARD:1}`。

### 失败场景
- ✅ 任务级别超过能力 `max_level`（手机号 L2、上限 L1）：403 `{error:'Task blocked by privacy policy', code:'PRIVACY_DENIED', audit_id}`，响应不含手机号；任务仍 pending；没有创建授权请求；审计 deny / capability_level_exceeded / L2 / PHONE:1。
- ✅ 多能力取最严 `max_level`（code L3 + review L1 → 有效 L1）：带手机号的任务 403 deny。
- ✅ `default_level` 抬高任务级别（default L2、分类 L1、上限 L1）：403 deny，审计 level=L2、entity_counts={}。

### 边界场景
- ✅ observe（不设 PRIVACY_MODE）：门槛不生效，照旧自动批准、响应无 privacy、无 task 审计。
- ✅ `PRIVACY_MODE=off`：完全旁路，照旧自动批准、无审计。
- ✅ 老群没有 `capability_levels`：照旧自动批准、无审计。
- ✅ 任务没有 `required_capabilities`：不被门槛覆盖，照旧自动批准、无审计。
- ✅ 任务要的能力不在 `capability_levels` 里：不被覆盖，照旧自动批准、无审计。
- ✅ 多能力取最严 `min_trust`（code 0 + review 1 → 有效 1）：信誉 0 不达标 → require_approval。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✅、`npm run typecheck` ✅；考官复核 `npm run lint` 0 errors / 54 存量 warnings、`npm run quality:gates` 3/3 ✅。
- 构建代理自测新增 `modules/privacy/task-gate.test.ts`（13 例）；server 391 → 404，合计 534 条全绿，无既有断言被改。
- **Holdout 评估：slice3-v1 56/56（100%）** —— success 23、failure 15、boundary 18（含前序 44 个回归）。
- 对比：slice3-baseline 49/56 → 实现补齐后 56/56。

## 交付物
- `packages/server/src/modules/privacy/task-gate.ts` — `gateTaskClaim()`：模式/门槛命中判断、有效条目合并（最低 max_level + 最高 min_trust）、任务文本分类（title + '\n' + description，与 default_level 取高）、deny → require_approval → allow 判定顺序、审计写入。
- `packages/server/src/api/group-tasks.ts` — 跨团队 claim：前置校验之后、创建授权请求之前接门槛；deny 回 403；require_approval 抑制 auto 自动批准；allow/require_approval 响应附 `privacy` 字段。
- `packages/server/src/modules/privacy/task-gate.test.ts` — 13 个单元/HTTP 测试。
- `packages/server/src/modules/privacy/index.ts` — 导出 task-gate。

## 考官备注
- 没有新增表/列/依赖；审批通过端点（`api/authorizations.ts`）未改。
- 构建代理自定：对畸形 `capability_levels` 条目（max_level 非法 / min_trust 非有限数）跳过、`default_level` 非法回退 L1（防御性，正常写入路径已校验）。
- 三次评估（slice1-v1、slice2-v1、slice3-v1）均一次过，至今没有出现需要修考卷的考题问题，也没有实现缺陷返工。

## 遗留事项（后续切片）
- 切片 4：daemon 本地脱敏 + vault；切片 5：前端徽标/隐私面板/审计页。
- 域层/联邦级级别匹配（设计文档 Stage 3）尚未纳入切片。

---

# Checkpoint: 隐私计算切片 4 —— Daemon 本地脱敏 + vault

## 版本标签
- slice4-v1：构建代理交卷版本，**holdout 69/69（100%）一次通过**（含前序 56 个回归）
- slice4-baseline：切片 3 代码上的基线 56/69（13 个 daemon 场景因模块不存在而挂，前序 56 个全绿）

## 完成期望

### 成功场景（7）
- ✅ vault 存与还原：`save(t1, {PHONE_1, ID_CARD_1})` → `has(t1)=true` / `has(t2)=false`，`restore` 换回原文、多次出现全换、未映射占位符留着、没存过的任务原样返回。
- ✅ vault 合并与清除：`save` 合并新键、重复占位符保留先写入原文、`drop(t1)` 后 `has=false` 且可重新 `save`。
- ✅ 本地分类 `classifyLocal` 与 shared `classifyText` 一致（手机号+邮箱 → L2、taint 含 PHONE/EMAIL、计数对）。
- ✅ 本地脱敏 placeholder：两个手机号 → `PHONE_1` / `PHONE_2`、`mapping` 记占位符→原文、`level=L2`；只列 PHONE 时身份证不替换但 `level` 仍按原文算 L3、taint 含 ID_CARD；无命中原样且 `mapping={}`。
- ✅ 本地脱敏 hash / drop：hash 占位符 `PHONE_<sha256 前 8 位>` 带 mapping；drop 片段被删且 mapping 不含空占位符。
- ✅ enforce 下 `prepareOutbound` 脱敏 → `restoreInbound` 还原 → `finishTask` 清桶：文本变 `电话 PHONE_1 请回电`、`privacy={level:L2, taint:['PHONE'], redacted:true, redactions:[{placeholder:'PHONE_1',type:'PHONE'}], policyId}`；finishTask 后还原原样返回；不带 taskId 不建映射；没传 policyId 时为 `'default'`。
- ✅ 策略同步走真 HTTP 并缓存：`syncGroupPolicy(serverUrl, groupId)` 拿到 `PUT /api/groups/:id/privacy` 设置的策略（含默认值填充）、`getCachedGroupPolicy` 同一份；server 改后不带 force 返回缓存旧值、`force:true` 拿新值；`ws://` 地址也能同步。

### 失败场景（3）
- ✅ vault 不跨任务串台：tA / tB 各自 `PHONE_1` 指向不同原文各自还原；没存过的任务原样；`drop(tA)` 不影响 tB。
- ✅ enforce 拿不到策略 → 闭门：`policy=null` 返回 `blocked=true`、`reason='policy_unavailable'`、无 `privacy`、不写 vault。
- ✅ 策略同步出错不抛不污染缓存：未知群与不可达地址（`http://127.0.0.1:1`）→ `{ok:false, error}` 且不缓存；已有缓存的任务在 force 同步失败后缓存仍是旧值。

### 边界场景（5）
- ✅ observe（不设 `PRIVACY_MODE`）：文本原样、`privacy.redacted=false` 且带 level/taint/policyId、vault 没写；`policy=null` 按默认策略算（普通文本 L1）。
- ✅ `PRIVACY_MODE=off`：完全旁路，只返回 `{content: 原文}`，无 `privacy`、不 blocked、不写 vault（`policy=null` 也不 blocked）。
- ✅ `PRIVACY_MODE=bogus` → 按 observe 处理。
- ✅ enforce + `auto_redact=false`：不 blocked、文本原样、`privacy.redacted=false`、vault 没写（留给 server 侧判定）。
- ✅ 占位符前缀冲突：vault 里同时有 `PHONE_1` 与 `PHONE_10`，`PHONE_10` 不被 `PHONE_1` 截胡，重复出现都换对。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✅、`npm run typecheck` ✅；考官复核 `npm run lint` 0 errors / 54 存量 warnings、`npm run quality:gates` 3/3 ✅。
- 构建代理自测新增 `tests/unit/daemon-privacy.test.ts`（30 例）；根 76 → 106，合计 564 条全绿（server 404、web 54），无既有断言被改。
- **Holdout 评估：slice4-v1 69/69（100%）** —— success 28、failure 18、boundary 23（含前序 56 个回归）。
- 对比：slice4-baseline 56/69 → 实现补齐后 69/69。

## 交付物
- `packages/daemon/src/privacy/vault.ts` — `RedactionVault`（save 合并 / restore 长占位符优先 / drop / has，任务间隔离）。
- `packages/daemon/src/privacy/local-classify.ts` — `classifyLocal`（转调 shared `classifyText`）。
- `packages/daemon/src/privacy/local-redact.ts` — `redactLocal`（placeholder / hash / drop，level 与 taint 按原文全量检测器算，drop 不入 mapping）。
- `packages/daemon/src/privacy/policy-sync.ts` — `syncGroupPolicy`（支持 http(s) 与 ws(s)、缓存、force、失败不抛不污染缓存、按默认值补齐）/ `getCachedGroupPolicy` / `clearPolicyCache`。
- `packages/daemon/src/privacy/guard.ts` — `DaemonPrivacyGuard`（prepareOutbound / restoreInbound / finishTask / vault）与 `getDaemonPrivacyMode`（每次读 env，off / observe / enforce，其余按 observe）。
- `packages/daemon/src/privacy/index.ts` — barrel。
- `packages/daemon/src/process-manager.ts` — 可注入 guard；任务终态 output 走 prepareOutbound（blocked 不发 output）后 `finishTask`；kill 路径清 vault 桶。
- `packages/daemon/src/index.ts` — 聊天回复统一走 `sendChatReply`、任务更新统一走 `sendTaskUpdate`；仅在 enforce 且缓存未命中时 `syncGroupPolicy`（off / 默认不新增网络行为）；`message.new` 带 taskId 时 `restoreInbound`，任务上下文启动也还原。
- `idsd-pilot/privacy/holdout/evaluate.ts` — 新增 `check.unit`：惰性 `app.listen(0)` 起临时端口供 daemon 侧脚本走真 HTTP；`holdout/units/*.ts` 14 个单元脚本。
- `tests/unit/daemon-privacy.test.ts` — 30 例（含 ProcessManager 集成）。

## 考官备注
- 评估器新增 unit 检查（前 3 个切片只用 HTTP inject）；四个切片中首个需要扩展观察面的切片，但同进程真 server 让 policy-sync 的 HTTP 契约仍是端到端验证。
- 构建代理自定：`policy-sync` 本地按默认值补齐缺失字段（与服务端 `fillPrivacyPolicy` 对齐）；`privacy.redactions` 仅在 `redacted===true` 时出现；`blocked` 时仍发状态更新但不带 `output`。
- 接入层唯一依赖：服务端 `Message` 载荷目前不显式携带 `taskId`，`message.new` 的还原只在载荷或外层带 `taskId`/`task_id` 时生效；任务上下文启动路径已还原。
- 无新依赖（只用 node 内置 `crypto` + 全局 `fetch`）；未改 server 路由/schema/WS 消息类型；未新增表/列。
- 四次评估（slice1~4 v1）均一次过，没有考题问题需要修，也没有实现缺陷返工。

## 遗留事项（后续切片）
- 切片 5：前端徽标 / 隐私面板 / 审计页。
- `message.new` 的 taskId 传递：若要让聊天通道的入站消息也按任务还原，需要 server 侧在消息载荷补 taskId（设计文档未要求，记为待议）。
- 域层/联邦级级别匹配（设计文档 Stage 3）尚未纳入切片。

---

# Checkpoint: 隐私计算切片 5 —— 隐私前端（消息级别徽标 / 群隐私面板 / 审计页）

## 版本标签
- slice5-v1：构建代理交卷版本，**holdout 79/79（100%）一次通过**（含前序 69 个回归）
- slice5-baseline：切片 4 代码上的基线 69/79（10 个 UI 场景失败，前序 69 个全绿）

## 完成期望

### 成功场景（6）
- ✅ 消息级别徽标：`MessageBubble` 传 `privacy` → `privacy-badge` 文本/`data-level` 为级别，L1 `bg-gray-600` / L2 `bg-yellow-600` / L3 `bg-red-600`；`redacted: true` 多出 `privacy-redacted`；agent 气泡的 `BOT` 标旁同样有徽标。
- ✅ 消息列表透传：`MessageList` 历史接口返回带 `privacy` 的消息与 WS `message.new` 推来的带 `privacy` 消息都在气泡上出徽标，不带标签的无徽标。
- ✅ 群隐私面板加载与保存：默认折叠（页面仍只有 1 个 combobox、没有隐私请求）→ 点 `Privacy` 展开 → `GET /api/groups/g-1/privacy` 回填四个控件 → 修改后 `PUT`，body 隐私字段是新值、`outbound.entities` / `logging` / `capability_levels` / `model_tier` 原样保留；状态行 `Privacy saved`。
- ✅ 审计页列表：挂载请求不带 decision 参数；行上 `data-decision` / `data-level`、行内 level / decision / reason / channel / entities（`PHONE:1`，空为 `none`）/ hash 前 8 位（空为 `-`）均对；多实体 `PHONE:1 ID_CARD:2`。
- ✅ 审计页过滤与刷新：改为 `deny` → 请求 `/api/privacy/audit?decision=deny` 且只剩 deny 行；改回 `all` → 请求不带查询串、两条回来；`Refresh` 按当前过滤再拉一次。
- ✅ 审计页路由：`App` 导航有 `Privacy` 链接（href `/privacy`），点进去出现 `Privacy Audit` 标题且审计页挂载。

### 失败场景（1）
- ✅ 审计请求失败（reject 或 `ok:false` 500）→ 显示 `audit-error`（`Failed to load privacy audit`），无 `audit-row`，不崩溃。

### 边界场景（3）
- ✅ 无标签不显示徽标：human / agent 不传 `privacy` 时无 `privacy-badge`；`system` 即使传了 `privacy` 也不渲染徽标；`PrivacyBadge` 不传 `redacted` 时无 redacted 标。
- ✅ 群隐私保存失败：`PUT` 400 → 状态行 `Failed to save privacy`，下拉仍为已改的 L3。
- ✅ 审计页空态：`records: []` → `audit-empty`（`No privacy audit records`），无行、无错误态。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✅、`npm run typecheck` ✅；考官复核 `npm run lint` 0 errors / 54 存量 warnings、`npm run quality:gates` 3/3 ✅。
- 构建代理自测新增 4 个前端测试文件（22 例）；web 54 → 76，合计 586 条全绿（根 106、server 404、web 76），既有 54 条 web 测试一条未改。
- **Holdout 评估：slice5-v1 79/79（100%）** —— success 34、failure 19、boundary 26（含前序 69 个回归）。
- 对比：slice5-baseline 69/79 → 实现补齐后 79/79。

## 交付物
- `packages/web/src/components/PrivacyBadge.tsx` — 级别徽标（`data-testid="privacy-badge"`、`data-level`、color token、`privacy-redacted`）。
- `packages/web/src/components/MessageBubble.tsx` — 新增可选 `privacy`，human/agent 在名字行渲染徽标，system 不渲染。
- `packages/web/src/components/MessageList.tsx` — 透传 `msg.privacy`；历史与 WS 消息改为按 id 去重合并（修了历史返回晚到会覆盖先到 WS 消息的旧竞态）。
- `packages/web/src/pages/GroupsPage.tsx` — Contract 下方默认折叠的 `Privacy` 面板：首次展开 GET 策略，四控件可编辑，PUT 保存保留其余字段，切换群重置。
- `packages/web/src/pages/PrivacyAuditPage.tsx` — 审计列表 + decision 过滤 + Refresh + 空态/错误态。
- `packages/web/src/App.tsx` — `/privacy` 路由与 `Privacy` 导航链接。
- `idsd-pilot/privacy/holdout/evaluate.ts` — 新增 `check.web`：把 `holdout/web/*.test.tsx` 临时拷到 `packages/web/src/__holdout__/` 用 web 包 vitest 跑，跑完（含异常路径与启动清理）删除临时目录。
- `idsd-pilot/privacy/holdout/web/*.test.tsx` — 10 个组件测试（对应 10 个场景 md）。
- `.gitignore` — 加 `packages/web/src/__holdout__/`。

## 考官备注
- 设计文档里的两项前端改动**明确未做**并在 Intent 里写了理由：SettingsPage 的「隐私模块开关」（`PRIVACY_MODE` 是 server 环境变量，要做得先加后端配置 API）、AuthorizationsPage 的「隐私审批 tab」（切片 3 已走标准授权请求，现有页面已能批准）。
- 设计文档说隐私面板在「契约编辑区」，实际做成 Contract 下方的折叠区块：因为现有 `TC-G023-005` 用 `getByRole('combobox')` 取唯一契约下拉框，折叠前不得多出 `<select>` 或 fetch——折叠面板同时满足设计意图与既有测试。
- 构建代理自定：`privacy-redacted` 作徽标根元素的兄弟节点（保证根元素文本恰为级别）；展开即渲染控件占位、GET 返回后回填；加载失败后点 Save 不发送 PUT。
- 五次评估（slice1~5 v1）均一次过，没有考题问题需要修，也没有实现缺陷返工。

## 遗留事项
- `message.new` 的 taskId 传递（见切片 4 待议）。
- `capability_levels` 列表编辑、SettingsPage 模式开关（需后端配置 API）未做。
- 域层/联邦级级别匹配（设计文档 Stage 3）尚未纳入切片。
- 前端尚未做浏览器 E2E（设计文档 6.3 的 Playwright 场景）。

---

# Checkpoint: 隐私计算切片 6 —— 运行时隐私模式开关 + 隐私审批

## 版本标签
- slice6-v1：构建代理交卷版本，**holdout 93/93（100%）一次通过**（含前序 79 个回归）
- slice6-baseline：切片 5 代码上的基线 79/93（14 个新场景失败，前序 79 个全绿）

## 完成期望

### 成功场景（7）
- ✅ 模式查询默认值：`GET /api/privacy/mode` → `{ mode, source: 'env', env_mode }`，未设 `PRIVACY_MODE` 时两者都是 `observe`。
- ✅ 运行时覆盖生效并回落：`PUT {mode:'enforce'}` → 200 `{mode:'enforce', source:'runtime', env_mode:'observe'}`；随后默认频道发手机号 → 403 `PRIVACY_DENIED`、响应体不含原文号码、审计 deny；`DELETE` → 200 `source:'env'`、`mode` 回 `observe`，同一条消息变 201、`privacy.redacted=false`、审计 allow（reason observe）。
- ✅ 隐私审批列表：命中 `require_approval` 的领单出现在 `GET /api/privacy/approvals?team_id=` 且字段齐（authorization_request_id / task_id / group_id / task_title / level / reason / audit_id / requesting_team_id / requires_team_id / status）。
- ✅ 审批批准后清空 pending：`POST /api/authorizations/:id/approve` 后 `status=pending` 为空、`status=all` 里该条为 `approved`。
- ✅ `MSG.PRIVACY_APPROVAL === 'privacy.approval'`（unit）。
- ✅ SettingsPage 隐私模式区块：读模式回显 select 与 source；改成 enforce 保存 → PUT `{mode}`、状态 `Privacy mode saved`、source 变 runtime；Reset to Env → DELETE、状态 `Privacy mode reset to env`、select 回 env 值。
- ✅ AuthorizationsPage 隐私审批 tab：默认 tab 不发 `/api/privacy/approvals` 请求；切 tab → `GET /api/privacy/approvals?team_id=…`，卡片有标题 / `privacy-approval-level` / `privacy-approval-reason`；卡片内 Approve / Reject 走既有 `/api/authorizations/:id/approve|reject`，Approve 后重拉列表。

### 失败场景（3）
- ✅ PUT 模式非法（`bogus` / 缺字段）→ 400 `{error:'Invalid privacy mode'}`，GET 仍是 env 值。
- ✅ 非隐私门槛驱动的普通人工审批请求不出现在 `/api/privacy/approvals`。
- ✅ Settings 保存模式收到 400 → 状态 `Failed to save privacy mode`，select 保留用户选的 enforce。

### 边界场景（4）
- ✅ `PRIVACY_MODE=bogus` 环境值按 observe；`GET /api/privacy/mode` 如实回 `env_mode:'observe'`。
- ✅ `status` 参数非法 → 400 `{error:'status must be pending or all'}`。
- ✅ observe 模式下走自动批准的任务不进 approvals 列表（无 require_approval 审计）。
- ✅ 隐私审批空态 `privacy-approvals-empty`（`No pending privacy approvals`），收到 `privacy.approval` WS 消息后重拉 approvals。

## 验证结果
- 基线门禁（评估器内置）：`npm test` ✓、`npm run typecheck` ✓；考官复核 `npm run lint` 0 errors / 54 存量 warnings、`npm run quality:gates` 3/3 ✓。
- 构建代理自测新增 17 条 server（`modules/privacy/mode-and-approvals.test.ts`）+ 2 条 SettingsPage + 3 条 AuthorizationsPage；server 404 → 421，web 76 → 81，合计 608 条全绿（根 106），既有断言未改。
- **Holdout 评估：slice6-v1 93/93（100%）** —— success 41、failure 22、boundary 30（含前序 79 个回归）。
- 对比：slice6-baseline 79/93 → 实现补齐后 93/93。

## 交付物
- `packages/server/src/modules/privacy/mode.ts` —— `PrivacyMode`、`isPrivacyMode`、`getEnvPrivacyMode`、`getRuntimePrivacyMode`、`getEffectivePrivacyMode`、`getPrivacyModeState`、`setRuntimePrivacyMode`、`clearRuntimePrivacyMode`（读写 `privacy_settings`，读错/无行 → null）。
- `packages/server/src/modules/privacy/gateway.ts` —— `getPrivacyMode()` 委托 `getEffectivePrivacyMode()`；`PrivacyMode` 仍从 gateway 导出；消息网关与 task-gate 自动跟随。
- `packages/server/src/modules/privacy/approvals.ts` —— `listPrivacyApprovals({teamId,status})`：以 `authorization_requests` 为主表，`JOIN privacy_audit` 取该任务最新一条 `channel='task' AND decision='require_approval'`；`requires_team_id = group_tasks.source_team_id`；默认 pending，`all` 不过滤状态。
- `packages/server/src/api/privacy.ts` —— `GET/PUT/DELETE /api/privacy/mode`、`GET /api/privacy/approvals`。
- `packages/server/src/db/schema.sql` + `db/index.ts` —— schema v14，新表 `privacy_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)`；`if (version <= 13)` 幂等建表并置 14（v11/v12/v13 都落到 14）。
- `packages/shared/src/constants.ts` —— `MSG.PRIVACY_APPROVAL = 'privacy.approval'`。
- `packages/server/src/api/group-tasks.ts` —— `require_approval` 分支在插入授权请求后向 `source_team_id` 广播 `privacy.approval` `{ auditId, groupId, taskId, authorizationRequestId, requiresTeamId, requestingTeamId, level }`。
- `packages/web/src/pages/SettingsPage.tsx` —— Privacy 区块：`privacy-mode-select` / `privacy-mode-source` / `privacy-mode-save` / `privacy-mode-reset` / `privacy-mode-status`。
- `packages/web/src/pages/AuthorizationsPage.tsx` —— `auth-tab-authorizations` / `auth-tab-privacy` 两个 tab（默认 tab 行为不变）、隐私审批卡片 `privacy-approval-card` + level/reason 字段、空态 `privacy-approvals-empty`、WS `privacy.approval` 触发重拉。
- `idsd-pilot/privacy/holdout/evaluate.ts` —— 每个场景结束后（`restoreEnv()` 之前）`DELETE /api/privacy/mode`，清掉运行时覆盖避免串场。
- `idsd-pilot/privacy/holdout/units/privacy-approval-event.ts` + 14 个场景 md（HTTP inject 7 / unit 1 / web 4 等）。

## 考官备注
- 构建代理越出「只改 domains.test.ts 两处版本号」红线的两处已申报：`modules/privacy/privacy-migration.test.ts` 一行 `toBe(13)` → `toBe(14)`（v12 库现在迁到 14）、`test-helpers.ts` 的 `PRAGMA user_version` 引脚 13 → 14（否则 `TC-D001-001` 读旧值）。均为 schema 升级的直接结果，非断言放宽。
- 构建代理自定：「最新 require_approval 审计」按 `ts DESC, rowid DESC` 取该任务最新一条；当前流程里每个授权请求紧跟一条 require_approval 审计，符合意图。`privacy.approval` 只广播给 `source_team_id`（审批方），不发给领单方。
- 六次评估（slice1~6 v1）均一次过，没有考题问题需要修，也没有实现缺陷返工。
- 设计文档里 SettingsPage 的「隐私模块开关」与 AuthorizationsPage 的「隐私审批 tab」两项遗留至此补齐；改为运行时覆盖后，`PRIVACY_MODE` 环境变量仍是默认基线，PUT 是持久化的运行时覆盖，DELETE 回落到 env。

## 遗留事项
- `message.new` 的 taskId 传递（见切片 4 待议）。
- `capability_levels` 列表编辑未做。
- 域层/联邦级级别匹配（设计文档 Stage 3）尚未纳入切片。
- 前端尚未做浏览器 E2E（设计文档 6.3 的 Playwright 场景）。
- daemon 侧 `getDaemonPrivacyMode()` 仍只读进程 env，不感知 server 运行时覆盖（daemon 有自己的守护进程环境，需另议）。

---

# Checkpoint: 隐私计算切片 7 —— 消息携带 `task_id` 贯通

## 版本标签
- slice7-v1：构建代理交卷版本；切片 7 的 9 个新场景全绿、前序 93 个全绿（共 103/122，剩下 19 挂均为切片 8/9/10 未实现场景）
- slice7-baseline：切片 6 代码上的基线 96/102（6 个新场景失败，3 个只断言“不出现 taskId”的边界基线即绿）

## 完成期望
- ✅ 带 `task_id` 发消息 → 201 `message.taskId` 回显；历史消息带回 `taskId`。
- ✅ observe 下带手机号 + `task_id` → `taskId` 与 `privacy { level:'L2', taint:['PHONE'], redacted:false }` 并存。
- ✅ `task_id` 为非字符串 → 400 `{ error: 'task_id must be a string' }`，不落库、不记审计。
- ✅ 不带 / 空串 / `null` 的 `task_id` → 201 且响应体不出现 `taskId`；不校验任务是否存在。
- ✅ schema v15：`messages.task_id TEXT`，`if (version <= 14)` 幂等迁移（`PRAGMA table_info` 检列），v11~v14 旧库都能迁到 15。

## 验证结果
- 基线门禁：`npm test` ✓（根 106 + server 425 + web 81 = 612）、`npm run typecheck` ✓；考官复核 `npm run lint` 0 errors / 54 warnings。
- 构建代理新增 `packages/server/src/api/messages-task-id.test.ts`（REST + WS 两条路径、空串/null/非法、历史、迁移幂等）。
- **Holdout 评估：slice7-v1 切片 7 场景 9/9 一次过**（全量 122 个中 103 通过，19 挂为后续切片场景）。

## 交付物
- `packages/shared/src/types.ts` —— `Message.taskId?: string`。
- `packages/server/src/api/messages.ts` —— `parseTaskId`、`saveMessage({ taskId })`、`rowToMessage`/三个 SELECT 带 `task_id`、REST 路由接受 `task_id`（非字符串 400，空串/null 当未提供）。
- `packages/server/src/ws/handler.ts` —— `message.send` 接受 `task_id`（非法类型 `INVALID_PAYLOAD`）。
- `packages/server/src/db/schema.sql` + `db/index.ts` —— schema v15 与幂等迁移。
- `packages/server/src/modules/privacy/mode-and-approvals.test.ts` —— 两处 schema 版本引脚 14→15（worker 申报）。
- `idsd-pilot/privacy/holdout/evaluate.ts` —— `parseScenario` 加 CRLF 归一化（老场景文件 CRLF 导致 front-matter 解析失败的考官修复）。

## 考官备注
- 本轮考官失误：写切片 7 考题时用 PowerShell 双引号内的 `$any`/`$none` 被展开为空串，导致 3 个场景首跑失败；已修正并回填。
- worker 自报两处越出“只改三处版本引脚”范围：`modules/privacy/mode-and-approvals.test.ts` 两处 14→15（切片 6 自己新增的迁移测试），属 schema 升级直结果，已认可。
- daemon 侧 `index.ts` 已按 `m.taskId ?? m.task_id` 取任务号，未改。

---

# Checkpoint: 隐私计算切片 8 —— daemon 感知 server 运行时模式覆盖

## 版本标签
- slice8-v1：构建代理交卷版本；切片 8 的 6 个 unit 场景全绿、前序 103 个全绿（共 109/122，剩下 13 挂为切片 9/10 未实现场景）
- slice8-baseline：切片 7 代码上的基线 103/122（切片 8 的 6 个新场景挂）

## 完成期望
- ✅ `syncRuntimePrivacyMode(serverUrl)`：`GET /api/privacy/mode`，`source==='runtime'` 缓存覆盖，`source==='env'` 清为 null；返回 `{ok:true, runtime_mode, mode, source}`；`ws://` 地址与末尾斜杠自动转换。
- ✅ `getDaemonPrivacyMode()` = 运行时覆盖 ?? 自己 env，env 规则不变。
- ✅ `DaemonPrivacyGuard` 默认模式跟随覆盖：enforce 下 `prepareOutbound` 脱敏（`电话 PHONE_1 请回电`），清除后回 observe（原文、`redacted:false`）。
- ✅ 失败不抛不污染缓存：不可达地址 / 500（error 含 `Failed to fetch privacy mode: 500`）后已有 enforce 覆盖保留。
- ✅ 非法响应（`mode:'bogus'`、非对象）→ `{ok:false, error:'Invalid privacy mode response'}`，缓存不变；`source:'env'` 即使 `mode:'enforce'` 也按无覆盖（`runtime_mode:null`）。

## 验证结果
- 基线门禁：`npm test` ✓、`npm run typecheck` ✓；考官复核 `npm run lint` 0 errors / 54 warnings。
- 构建代理新增 `tests/unit/daemon-runtime-mode.test.ts`。
- **Holdout 评估：slice8-v1 切片 8 场景 6/6 一次过**。

## 交付物
- `packages/daemon/src/privacy/runtime-mode.ts` —— `syncRuntimePrivacyMode` / `getRuntimePrivacyModeOverride` / `clearRuntimePrivacyModeCache`。
- `packages/daemon/src/privacy/guard.ts` —— `getDaemonPrivacyMode()` 先读运行时覆盖再读 env。
- `packages/daemon/src/privacy/index.ts` —— 导出 runtime-mode。
- `packages/daemon/src/index.ts` —— 启动时 `void syncPrivacyMode()` 与 30s 轮询（`timer.unref()`，shutdown 时清除），失败仅 `console.warn`。
- `tests/unit/daemon-runtime-mode.test.ts`。

## 考官备注
- daemon 同步轮询采用 30s 间隔；若 server 刚切换模式，daemon 最多滞后 30s 生效（测试通过直接调 `syncRuntimePrivacyMode` 验同步逻辑）。

---

# Checkpoint: 隐私计算切片 9 —— 群隐私面板 capability_levels 行编辑

## 版本标签
- slice9-v1：构建代理交卷版本；切片 9 的 4 个 web 场景全绿、前序 105 个全绿（115/124，剩下 9 挂为切片 10 未实现场景）
- slice9-baseline：切片 8 代码上的基线 105/122（切片 9 的 4 个新 web 场景挂）

## 完成期望
- ✅ 折叠时不渲染编辑器、不发 `/privacy` 请求、仍只有 1 个 combobox。
- ✅ 展开后回填 `capability_levels`，每行有 name/level/trust 输入与 Remove，底部 Add Capability（追加空名 L1/0.5）。
- ✅ 编辑/新增/删除下标前移后保存，PUT body 的 `privacy.capability_levels` 与编辑器一致。
- ✅ 保存归一化：空名（trim 后）丢弃、`min_trust` 空串/NaN→0、夹到 [0,1]、其余字段（default_level/max_inbound_level/outbound/logging…）原样保留。

## 验证结果
- 基线门禁：`npm test` ✓、`npm run typecheck` ✓；考官复核 `npm run lint` 0 errors / 54 warnings。
- **Holdout 评估：slice9-v1 → 切片 9 场景 4/4 一次过。**

## 交付物
- `packages/web/src/pages/GroupsPage.tsx` —— `CapabilityDraft` 草稿态 + `normalizeCapabilityLevels`；展开面板内 capability_levels 行编辑器（`privacy-capability-{name,level,trust,remove}-{i}`、`privacy-capability-add`）；`loadPrivacy`/切换群时填充/清空草稿；保存写入 `privacy.capability_levels`。
- `packages/web/src/pages/GroupsCapabilityLevels.test.tsx` —— 构建代理自测（4 例）。

## 考官备注
- 切片 9 考题的 4 个 web holdout 测试文件与 Intent 在更早的提交里已入索引（切片 7 提交时误带），本次一并随切片 9 补齐。

---

# Checkpoint: 隐私计算切片 11 —— Playwright 隐私 E2E

## 版本标签
- 切片 11 无产品代码改动（纯考卷 + 评估器观察面）；两条 E2E 场景在 `slice9-v1` 那轮评估中均已 PASS。

## 完成期望
- ✅ 评估器 `evaluate.ts` 支持 `check.e2e`：首次用到时 `npm run build:web`，把 spec 拷进 `e2e/__holdout__/` 跑 `npx playwright test <spec> --reporter=line`，结束清理；`main()` 启动时也清理残留目录。
- ✅ `.gitignore` 加 `e2e/__holdout__/`。
- ✅ `privacy-enforce-deny.spec.ts`：`/settings` UI 切 enforce 保存（source 变 runtime）→ API 建群 → `/groups` UI 限 `max_inbound_level=L2`、关 auto_redact 保存 → API 发含身份证消息 403 `PRIVACY_DENIED` → `/privacy` 审计页有 `data-decision="deny"` 行且 `audit-level` L3。
- ✅ `privacy-approval-tab.spec.ts`：API 造 require_approval 领单 → `/authorizations` 切 A 队进 Privacy Approvals tab 看到卡片（L1 / `trust_below_min_trust`）→ 点 Approve → 卡片消失且任务 `claimed`。
- ✅ 两条 spec 末尾 `DELETE /api/privacy/mode` 还原运行时覆盖。

## 验证结果
- 首次跑 `evaluate.ts slice9-v1` 因考官先前 edit 残留重复 `WEB_HOLDOUT_DIR` 声明导致 esbuild 报错；删掉重复声明后重跑，两条 E2E 首跑即过。

## 交付物
- `idsd-pilot/privacy/holdout/e2e/privacy-enforce-deny.spec.ts`、`privacy-approval-tab.spec.ts`
- `idsd-pilot/privacy/holdout/scenarios/success/ui-e2e-privacy-enforce-deny.md`、`ui-e2e-privacy-approval.md`
- `idsd-pilot/privacy/idsd/intents/slice11-playwright-e2e/{intent.md,expectations.md}`
- `idsd-pilot/privacy/holdout/evaluate.ts`（e2e 观察面）、`.gitignore`

## 考官备注
- 设计文档 6.3 场景 1 写的是「发 L3 消息 → 弹审批 → 批准 → 放行」，现实现里聊天消息超限直接 deny，审批流在跨团队领单；E2E 按实际行为写，没为对文档改实现。

---

# Checkpoint: 隐私计算切片 10 —— Stage 3 域能力 level_cap / 联邦级别匹配 / taint 传播

## 版本标签
- slice10-v1：构建代理交卷版本；全部 124 个场景一次过（含切片 11 的 2 条 E2E）
- 基线：切片 9 代码上 115/124（切片 10 的 9 个待实现场景挂，已在 slice9-v1 记录）

## 完成期望
- ✅ schema v16：`domain_members.level_cap TEXT`、`federation_task_index.required_level TEXT`（NULL 等价 L1），`if (version <= 15)` 幂等迁移。
- ✅ `POST/GET /api/domains/:id/capabilities`：可选 `level_cap`（非法 400 `level_cap must be L1, L2, or L3` 不写入；未给保持原值）；返回项带 `level_cap`（NULL→L1）。
- ✅ `GET /api/domains/:id/discover`：可选 `required_level`（非法 400 同文案；给了硬过滤 `LEVEL_ORDER[level_cap] >= LEVEL_ORDER[required_level]`）；返回项带 `level_cap`。
- ✅ `indexGroupTask` 第五参 `requiredLevel`（默认 `'L1'`）写 `required_level`；`POST /api/groups/:gid/tasks` 按 `classifyText(title + '\n' + description)` 得出级别，201 响应带 `required_level`。
- ✅ `GET /api/federation/poll`：可选 `level_cap`（非法 400；给了只返回 `required_level <= level_cap`）；返回项带 `requiredLevel`。
- ✅ taint 传播：带 `task_id` 的消息继承 `level = max(正文, 任务)` 与 `taint = 正文 ∪ 任务`（正文在前去重），继承后级别参与 allow/redact/deny 与审计 `level`；`entity_counts`/`payload_hash` 仍只算正文；任务不存在不继承。

## 验证结果
- 基线门禁：`npm test` ✓（根 115 / server 448 / web 87）、`npm run typecheck` ✓；考官复核 `npm run lint` 0 errors / 54 warnings。
- **Holdout 评估：slice10-v1 → 124/124（100%）一次通过**。

## 交付物
- `packages/server/src/db/{schema.sql,index.ts}` —— schema v16。
- `packages/server/src/api/domain-capabilities.ts`、`api/group-tasks.ts`、`api/messages.ts`、`ws/handler.ts`。
- `packages/server/src/federation/hub.ts` —— `indexGroupTask(…, requiredLevel)`、poll `level_cap` 过滤。
- `packages/server/src/modules/privacy/gateway.ts` —— `taskId` 继承级别与 taint。
- 新增测试：`api/domain-level-cap.test.ts`（5）、`modules/privacy/taint-propagation.test.ts`（7）、`federation/federation-level.test.ts`（3）。
- 版本引脚 15→16 共 9 处（`test-helpers.ts` 1、`api/domains.test.ts` 2、`modules/privacy/privacy-migration.test.ts` 1、`mode-and-approvals.test.ts` 2、`messages-task-id.test.ts` 3）。

## 考官备注
- worker 申报的越红线改动：除版本引脚外，`api/domain-capabilities.test.ts` TC-S2-001 整对象 `toEqual` 补了 `level_cap: 'L1'`——契约 B 要求 GET capabilities 每项返回 `level_cap`，不改该断言必挂，属机械补新字段，已认可。
- 未做（intent 明定为非目标）：域级消息转发与跨域 taint 扩散、`domain-collab.ts` 任务级别推导、`task-gate.ts` 改动。