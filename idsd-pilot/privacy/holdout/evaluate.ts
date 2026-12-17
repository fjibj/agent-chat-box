#!/usr/bin/env tsx
/**
 * IDSD Holdout Set Evaluator v2 — scenario → API assertion automation.
 *
 * v1 (gap19) 的问题：每个场景只是跑一遍全量 `npm test + typecheck`，
 * 场景描述从未被真正验证，且迭代多次时成本线性爆炸。
 * v2 把场景文件升级为「人类语言描述 + 可执行 API 断言」：
 *   1. 基线门禁跑一次（npm test + typecheck），快速失败；
 *   2. 每个场景通过 Fastify app.inject 在进程内执行 HTTP 断言
 *      （不起服务、不占端口、每场景独立全新数据库）；
 *   3. 无断言的场景标记为 MANUAL（需要人工验证），不参与通过率。
 *
 * 用法：
 *   npx tsx evaluate.ts <version_tag> [--skip-baseline]
 *   例：npx tsx evaluate.ts slice1-v1
 *
 * 场景文件格式（scenarios/{success,failure,boundary}/*.md）：
 *   ---
 *   { "checks": [ ... ] }
 *   ---
 *   # 人类语言场景描述……
 *
 * check 结构：
 *   {
 *     "name": "创建群",                      // 可选，默认 "METHOD url"
 *     "method": "POST",                     // 默认 GET
 *     "url": "/api/groups",                 // 支持 {{var}} 替换
 *     "body": { ... },                      // 支持 {{var}} 替换
 *     "expect": {
 *       "status": 201,                      // 期望 HTTP 状态码
 *       "json": { ... },                    // 响应体部分匹配（见下）
 *       "bodyNotContains": ["..."]          // 响应原始文本里绝不能出现的片段（防原文泄漏）
 *     },
 *     "capture": { "groupId": "id", "channelId": "channel_id" }  // 匹配通过后按点路径捕获变量
 *     "delayMs": 1100,                      // 可选：执行前先等一下（测时间排序用）
 *     "unit": "xxx.ts"                      // 可选：改为运行 holdout/units/xxx.ts（daemon / 模块级断言）
 *   }
 *
 * web 检查（前端组件）：
 *   { "name": "...", "web": "xxx.test.tsx" }
 *   把 holdout/web/xxx.test.tsx 临时拷到 packages/web/src/__holdout__/ 下，
 *   在 packages/web 目录里跑 `npx vitest run src/__holdout__/xxx.test.tsx`，
 *   然后删掉临时文件（vitest 的 jsdom + testing-library 环境）。
 *
 * json 匹配器（部分匹配：只检查列出的字段；对象默认部分匹配）：
 *   字面值          → 严格相等
 *   数组字面值      → 深比较
 *   {"$exists":b}   → 键存在性
 *   {"$eq":v}       → 深相等（v 支持 {{var}}）
 *   {"$ne":v}       → 不相等
 *   {"$gt":n} {"$gte":n} {"$lt":n} {"$lte":n} → 数值比较
 *   {"$startsWith":s} {"$endsWith":s} {"$contains":s} → 字符串
 *   {"$matches":r}  → 正则（new RegExp(r)）
 *   {"$length":n}   → 数组长度
 *   {"$any":m}      → 数组中至少一项匹配 m
 *   {"$all":m}      → 数组中所有项匹配 m
 *   {"$none":m}     → 数组中无一项匹配 m
 *
 * 每个场景使用独立的全新数据库（DATA_DIR 指向临时目录，逐场景重建），
 * 场景之间互不影响。结果写入 results/<version>.json。
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import { execSync } from 'child_process';
import Fastify from 'fastify';
import fastifyCors from '@fastify/cors';
import fastifyMultipart from '@fastify/multipart';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const holdoutDir = __dirname;
const resultsDir = path.join(holdoutDir, 'results');
const SCENARIO_CATEGORIES = ['success', 'failure', 'boundary'];
const WEB_DIR = path.join(PROJECT_ROOT, 'packages', 'web');
const WEB_HOLDOUT_DIR = path.join(WEB_DIR, 'src', '__holdout__');
const E2E_HOLDOUT_DIR = path.join(holdoutDir, 'e2e');
const E2E_DIR = path.join(PROJECT_ROOT, 'e2e');
const E2E_TMP_DIR = path.join(E2E_DIR, '__holdout__');

/** Remove the temporary web holdout directory (stale files would leak into `npm test`). */
function cleanupWebHoldout(): void {
  try {
    fs.rmSync(WEB_HOLDOUT_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

/** Remove the temporary e2e holdout directory (stale specs would leak into `npm run test:e2e`). */
function cleanupE2EHoldout(): void {
  try {
    fs.rmSync(E2E_TMP_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

// ---- 必须在导入 server 模块之前设置（DATA_DIR 在模块加载时读取） ----
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'idsd-holdout-'));
const DATA_DIR = process.env.DATA_DIR;

// ---- 动态导入 server 模块 ----
const dbMod = await import('../../../packages/server/src/db/index.js');
const { createDatabase, getDatabase, resetDatabase } = dbMod;

const { ensureDefaultChannel } = await import('../../../packages/server/src/api/channels.js');

// ============================================================
// 场景加载
// ============================================================

function parseScenario(file: string) {
  const raw = fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const name = path.basename(file, '.md');
  const category = path.basename(path.dirname(file));
  let checks: Array<Record<string, any>> | null = null;
  let env: Record<string, string> | undefined;
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    try {
      const parsed = JSON.parse(fm[1]);
      checks = Array.isArray(parsed.checks) ? parsed.checks : null;
      env = parsed.env && typeof parsed.env === 'object' ? parsed.env : undefined;
    } catch {
      checks = null;
    }
  }
  return { name, category, checks, env, description: raw };
}

function loadScenarios() {
  const scenarios: Array<ReturnType<typeof parseScenario>> = [];
  for (const category of SCENARIO_CATEGORIES) {
    const dir = path.join(holdoutDir, 'scenarios', category);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      scenarios.push(parseScenario(path.join(dir, f)));
    }
  }
  return scenarios;
}

// ============================================================
// 模板替换与匹配器
// ============================================================

function substitute(value: any, ctx: Record<string, any>): any {
  if (typeof value === 'string') {
    return value.replace(/\{\{(\w+)\}\}/g, (_, k) =>
      k in ctx ? String(ctx[k]) : `{{${k}}}`,
    );
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, ctx));
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = substitute(v, ctx);
    return out;
  }
  return value;
}

function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a && b && typeof a === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

function matchValue(actual: any, expected: any, ctx: Record<string, any>): boolean {
  if (expected === null) return actual === null;
  if (typeof expected === 'object' && expected !== null && !Array.isArray(expected)) {
    const keys = Object.keys(expected);
    if (keys.length === 1 && keys[0].startsWith('$')) {
      return matchOp(actual, expected, keys[0], ctx);
    }
    // 部分匹配：actual 必须是对象，且所有期望字段存在并匹配
    if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) return false;
    return keys.every((k) => k in actual && matchValue(actual[k], expected[k], ctx));
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return false;
    return (
      expected.length === actual.length &&
      expected.every((e, i) => matchValue(actual[i], e, ctx))
    );
  }
  // 字面值：先做 {{var}} 替换再比较
  return actual === substitute(expected, ctx);
}

function matchOp(actual: any, spec: Record<string, any>, op: string, ctx: Record<string, any>): boolean {
  const arg = spec[op];
  switch (op) {
    case '$exists':
      return arg ? actual !== undefined && actual !== null : actual === undefined || actual === null;
    case '$eq':
      return deepEqual(actual, substitute(arg, ctx));
    case '$ne':
      return !deepEqual(actual, substitute(arg, ctx));
    case '$gt':
      return typeof actual === 'number' && actual > arg;
    case '$gte':
      return typeof actual === 'number' && actual >= arg;
    case '$lt':
      return typeof actual === 'number' && actual < arg;
    case '$lte':
      return typeof actual === 'number' && actual <= arg;
    case '$startsWith':
      return typeof actual === 'string' && actual.startsWith(arg);
    case '$endsWith':
      return typeof actual === 'string' && actual.endsWith(arg);
    case '$contains':
      return typeof actual === 'string' && actual.includes(arg);
    case '$matches':
      return typeof actual === 'string' && new RegExp(arg).test(actual);
    case '$length':
      return Array.isArray(actual) && actual.length === arg;
    case '$any':
      return Array.isArray(actual) && actual.some((item) => matchValue(item, arg, ctx));
    case '$all':
      return Array.isArray(actual) && actual.length > 0 && actual.every((item) => matchValue(item, arg, ctx));
    case '$none':
      return Array.isArray(actual) && !actual.some((item) => matchValue(item, arg, ctx));
    default:
      return false;
  }
}

function getPath(obj: any, dotPath: string): any {
  return dotPath.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

// ============================================================
// 检查执行
// ============================================================

// Lazily start the app on an ephemeral port so unit scripts (daemon-side checks)
// can reach the same in-process server over real HTTP.
let sharedServerUrl: string | null = null;
async function ensureServer(app: any): Promise<string> {
  if (sharedServerUrl) return sharedServerUrl;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = addr && typeof addr === 'object' ? addr.port : 0;
  sharedServerUrl = `http://127.0.0.1:${port}`;
  return sharedServerUrl;
}

async function runUnitCheck(
  app: any,
  check: Record<string, any>,
  ctx: Record<string, any>,
  name: string,
) {
  const unitFile = path.join(holdoutDir, 'units', String(check.unit));
  if (!fs.existsSync(unitFile)) {
    return { name, pass: false, detail: `unit script not found: ${check.unit}` };
  }
  try {
    const serverUrl = await ensureServer(app);
    const mod = await import(pathToFileURL(unitFile).href);
    const fn = mod.default;
    if (typeof fn !== 'function') {
      return { name, pass: false, detail: `unit ${check.unit} has no default export` };
    }
    const res = await fn({ vars: ctx, serverUrl });
    return { name, pass: Boolean(res && res.pass), detail: (res && res.detail) || (res && res.pass ? 'ok' : 'unit failed') };
  } catch (err) {
    return { name, pass: false, detail: `unit threw: ${(err as Error).message}` };
  }
}

/**
 * Run a component test from holdout/web inside the web package's own vitest
 * environment. The test file is copied into packages/web/src/__holdout__ for the
 * duration of the run and removed afterwards.
 */
function runWebCheck(check: Record<string, any>, name: string) {
  const srcFile = path.join(holdoutDir, 'web', String(check.web));
  if (!fs.existsSync(srcFile)) {
    return { name, pass: false, detail: `web check not found: ${check.web}` };
  }
  const base = path.basename(srcFile);
  const dest = path.join(WEB_HOLDOUT_DIR, base);
  try {
    fs.mkdirSync(WEB_HOLDOUT_DIR, { recursive: true });
    fs.copyFileSync(srcFile, dest);
    const rel = `src/__holdout__/${base}`;
    execSync(`npx vitest run ${rel} --reporter=dot`, {
      cwd: WEB_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
      encoding: 'utf8',
    });
    return { name, pass: true, detail: `vitest passed: ${rel}` };
  } catch (err: any) {
    const out = `${err.stdout || ''}\n${err.stderr || ''}`
      .replace(/\u001b\[[0-9;]*m/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tail = out.slice(-700);
    return { name, pass: false, detail: `vitest failed: ${tail || (err as Error).message}` };
  } finally {
    cleanupWebHoldout();
  }
}

let webBuilt = false;

/** Build the web bundle once so the Playwright webServer serves fresh UI assets. */
function ensureWebBuild(): { ok: boolean; error?: string } {
  if (webBuilt) return { ok: true };
  try {
    execSync('npm run build:web', {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600_000,
      encoding: 'utf8',
    });
    webBuilt = true;
    return { ok: true };
  } catch (err: any) {
    const out = `${err.stdout || ''}\n${err.stderr || ''}`
      .replace(/\u001b\[[0-9;]*m/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { ok: false, error: out.slice(-500) || (err as Error).message };
  }
}

/**
 * Run a Playwright spec from holdout/e2e inside the repo's existing e2e harness.
 * The spec is copied into e2e/__holdout__ for the duration of the run and removed afterwards.
 * Depends on the repo Playwright config (webServer on :3000 serving packages/web/dist).
 */
function runE2ECheck(check: Record<string, any>, name: string) {
  const specName = String(check.e2e);
  const srcFile = path.join(E2E_HOLDOUT_DIR, specName);
  if (!fs.existsSync(srcFile)) {
    return { name, pass: false, detail: `e2e spec not found: ${specName}` };
  }
  const build = ensureWebBuild();
  if (!build.ok) {
    return { name, pass: false, detail: `build:web failed: ${build.error}` };
  }
  const dest = path.join(E2E_TMP_DIR, specName);
  try {
    fs.mkdirSync(E2E_TMP_DIR, { recursive: true });
    fs.copyFileSync(srcFile, dest);
    const rel = `e2e/__holdout__/${specName}`;
    execSync(`npx playwright test ${rel} --reporter=line`, {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 420_000,
      encoding: 'utf8',
    });
    return { name, pass: true, detail: `playwright passed: ${rel}` };
  } catch (err: any) {
    const out = `${err.stdout || ''}\n${err.stderr || ''}`
      .replace(/\u001b\[[0-9;]*m/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tail = out.slice(-800);
    return { name, pass: false, detail: `playwright failed: ${tail || (err as Error).message}` };
  } finally {
    cleanupE2EHoldout();
  }
}

async function runCheck(app: any, check: Record<string, any>, ctx: Record<string, any>) {
  if (typeof check.delayMs === 'number' && check.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, check.delayMs));
  }
  if (typeof check.unit === 'string') {
    const unitName = check.name || `unit ${check.unit}`;
    return runUnitCheck(app, check, ctx, unitName);
  }
  if (typeof check.web === 'string') {
    const webName = check.name || `web ${check.web}`;
    return runWebCheck(check, webName);
  }
  if (typeof check.e2e === 'string') {
    const e2eName = check.name || `e2e ${check.e2e}`;
    return runE2ECheck(check, e2eName);
  }
  const method = String(check.method || 'GET').toUpperCase();
  const url = substitute(check.url, ctx);
  const body = check.body ? substitute(check.body, ctx) : undefined;
  const name = check.name || `${method} ${url}`;

  const res = await app.inject({ method, url, payload: body });
  let bodyObj: any = null;
  try {
    bodyObj = res.json();
  } catch {
    bodyObj = null;
  }

  const expect = check.expect || {};
  if (expect.status !== undefined && res.statusCode !== expect.status) {
    return {
      name,
      pass: false,
      detail: `status: expected ${expect.status}, got ${res.statusCode}; body=${JSON.stringify(bodyObj)}`,
    };
  }
  if (expect.json !== undefined && !matchValue(bodyObj, expect.json, ctx)) {
    return {
      name,
      pass: false,
      detail: `json mismatch; expected=${JSON.stringify(expect.json)} actual=${JSON.stringify(bodyObj)}`,
    };
  }
  if (Array.isArray(expect.bodyNotContains)) {
    const hit = (expect.bodyNotContains as string[]).find((s) => res.body.includes(s));
    if (hit !== undefined) {
      return { name, pass: false, detail: `response body leaked forbidden text: ${hit}` };
    }
  }
  if (check.capture) {
    for (const [varName, dotPath] of Object.entries(check.capture)) {
      ctx[varName] = getPath(bodyObj, String(dotPath));
    }
  }
  return { name, pass: true, detail: `${method} ${url} → ${res.statusCode}` };
}

// ============================================================
// 基线门禁
// ============================================================

function runBaseline(): Record<string, boolean> {
  const results: Record<string, boolean> = {};
  for (const [label, cmd] of [
    ['test', 'npm test'],
    ['typecheck', 'npm run typecheck'],
  ] as const) {
    try {
      execSync(cmd, { cwd: PROJECT_ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000 });
      results[label] = true;
    } catch (err: any) {
      results[label] = false;
      if (err.stdout) process.stdout.write(String(err.stdout).slice(-1500));
      if (err.stderr) process.stderr.write(String(err.stderr).slice(-1500));
    }
  }
  return results;
}

// ============================================================
// 主流程
// ============================================================

async function main() {
  const args = process.argv.slice(2);
  const version = args[0];
  if (!version) {
    console.log('Usage: npx tsx evaluate.ts <version_tag> [--skip-baseline]');
    process.exit(1);
  }
  const skipBaseline = args.includes('--skip-baseline');
  // Drop any leftovers from an interrupted run before the baseline gate runs `npm test`.
  cleanupWebHoldout();
  cleanupE2EHoldout();

  console.log('='.repeat(56));
  console.log('IDSD Holdout Set Evaluation v2');
  console.log(`Version: ${version}`);
  console.log('='.repeat(56));

  // 1. 基线门禁（跑一次）
  let baseline: Record<string, boolean> | null = null;
  if (!skipBaseline) {
    console.log('\n[1/3] Baseline gate (npm test + typecheck)…');
    baseline = runBaseline();
    console.log(`  test:      ${baseline.test ? 'PASS ✅' : 'FAIL ❌'}`);
    console.log(`  typecheck: ${baseline.typecheck ? 'PASS ✅' : 'FAIL ❌'}`);
    if (!baseline.test || !baseline.typecheck) {
      console.log('\nBaseline gate failed — 先修基线，再评估场景。');
    }
  }

  // 2. 构建 app + 逐场景评估
  console.log('\n[2/3] Building app + evaluating scenarios…');
  await createDatabase(); // 初始化数据库单例（路由注册/种子频道需要）
  const app = Fastify({ logger: false });
  await app.register(fastifyCors as any, { origin: true });
  await app.register(fastifyMultipart as any);
  app.get('/api/health', async () => ({ status: 'ok' }));
  // 自动发现并注册 api/ 下所有 register*Routes 模块
  // （新切片新增路由模块后无需再改本文件；联邦 Hub 路由在 federation/ 下，单独注册）
  const apiDir = path.resolve(PROJECT_ROOT, 'packages', 'server', 'src', 'api');
  const apiFiles = fs
    .readdirSync(apiDir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort();
  for (const file of apiFiles) {
    const mod = await import(`../../../packages/server/src/api/${file.replace(/\.ts$/, '.js')}`);
    const registerFn = Object.keys(mod).find(
      (k) => k.startsWith('register') && k.endsWith('Routes') && typeof mod[k] === 'function',
    );
    if (registerFn) {
      try {
        await mod[registerFn](app);
      } catch (err) {
        console.log(`  [warn] ${file} ${registerFn}: ${(err as Error).message}`);
      }
    }
  }
  try {
    const hubMod = await import('../../../packages/server/src/federation/hub.js');
    if (typeof hubMod.registerFederationHubRoutes === 'function') {
      await hubMod.registerFederationHubRoutes(app);
    }
  } catch (err) {
    console.log(`  [warn] federation hub routes: ${(err as Error).message}`);
  }
  ensureDefaultChannel();

  const scenarios = loadScenarios();
  const results: Record<string, any> = {
    version,
    total: 0,
    passed: 0,
    failed: 0,
    manual: 0,
    baseline,
    scenarios: [],
    timestamp: Math.floor(Date.now() / 1000),
  };

  for (const scenario of scenarios) {
    const ctx: Record<string, any> = {};
    // Apply per-scenario env overrides (front-matter "env"); restored after the scenario.
    const savedEnv: Record<string, string | undefined> = {};
    if (scenario.env) {
      for (const [k, v] of Object.entries(scenario.env)) {
        savedEnv[k] = process.env[k];
        process.env[k] = String(v);
      }
    }
    const restoreEnv = () => {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    };
    // 每个场景一个全新数据库
    resetDatabase();
    const dbFile = path.join(DATA_DIR, 'chatbox.sqlite');
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
    await createDatabase();

    console.log(`\n  Scenario: ${scenario.name} (${scenario.category})`);
    if (!scenario.checks || scenario.checks.length === 0) {
      results.manual += 1;
      results.total += 1;
      results.scenarios.push({ name: scenario.name, category: scenario.category, status: 'MANUAL', checks: [] });
      console.log('    (no checks — MANUAL verification required)');
      restoreEnv();
      continue;
    }

    const checkResults: Array<Record<string, any>> = [];
    for (const check of scenario.checks) {
      const r = await runCheck(app, check, ctx);
      checkResults.push(r);
      console.log(`    ${r.pass ? '✅' : '❌'} ${r.name} — ${r.detail}`);
      if (!r.pass) break;
    }
    const status = checkResults.every((r) => r.pass) ? 'PASS' : 'FAIL';
    // Clear any runtime privacy mode override set by the scenario (no-op when the route
    // does not exist yet) so later scenarios start from the env-derived mode.
    try {
      await app.inject({ method: 'DELETE', url: '/api/privacy/mode' });
    } catch {
      /* ignore */
    }
    restoreEnv();
    results.total += 1;
    if (status === 'PASS') results.passed += 1;
    else results.failed += 1;
    results.scenarios.push({ name: scenario.name, category: scenario.category, status, checks: checkResults });
  }

  // 3. 结果与汇总
  if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });
  const outFile = path.join(resultsDir, `${version}.json`);
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2));

  cleanupWebHoldout();

  // 清理临时数据库目录
  resetDatabase();
  try {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }

  console.log('\n' + '='.repeat(56));
  console.log(`Results saved: ${outFile}`);
  console.log('='.repeat(56));
  console.log(`Total scenarios: ${results.total}`);
  console.log(`Passed:          ${results.passed} ✅`);
  console.log(`Failed:          ${results.failed} ❌`);
  console.log(`Manual:          ${results.manual} ⏭️`);
  if (results.total - results.manual > 0) {
    const rate = (results.passed / (results.total - results.manual)) * 100;
    console.log(`Pass rate:       ${rate.toFixed(1)}%`);
  }
  console.log('='.repeat(56));

  if (sharedServerUrl) {
    try {
      await app.close();
    } catch {
      /* ignore */
    }
  }

  const baselineOk = baseline === null || (baseline.test && baseline.typecheck);
  if (results.failed > 0 || !baselineOk) process.exit(1);
}

main().catch((err) => {
  console.error('[evaluate] Fatal:', err);
  process.exit(1);
});
