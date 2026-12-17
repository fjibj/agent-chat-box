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