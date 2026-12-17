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
