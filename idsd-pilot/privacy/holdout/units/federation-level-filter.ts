import { ok, fail } from './_lib.js';
import type { UnitResult } from './_lib.js';

interface Ctx {
  vars: Record<string, any>;
  serverUrl: string;
}

interface FakeWs {
  readyState: number;
  sent: any[];
  handlers: Record<string, Array<(arg: any) => void>>;
  send: (raw: string) => void;
  close: () => void;
  on: (event: string, cb: (arg: any) => void) => void;
}

function makeFakeWs(): FakeWs {
  const handlers: Record<string, Array<(arg: any) => void>> = {};
  return {
    readyState: 1,
    sent: [],
    handlers,
    send(raw: string) {
      this.sent.push(JSON.parse(raw));
    },
    close() {
      /* noop */
    },
    on(event: string, cb: (arg: any) => void) {
      (handlers[event] ||= []).push(cb);
    },
  };
}

export default async function run(ctx: Ctx): Promise<UnitResult> {
  const hub = await import('../../../../packages/server/src/federation/hub.js');
  const protocol = await import('../../../../packages/server/src/federation/protocol.js');

  const teamId = 'team-fed-b';
  const inviteCode = String(ctx.vars.inviteCode);
  const taskLowId = String(ctx.vars.taskLowId);
  const taskHighId = String(ctx.vars.taskHighId);

  const ws = makeFakeWs();
  hub.handleFederationConnection(ws as any);
  const registerMsg = protocol.buildFedMsg('federation.register', 'runner', {
    inviteCode,
    teamId,
    labels: [],
  });
  const messageHandlers = ws.handlers.message || [];
  if (messageHandlers.length === 0) return fail('handleFederationConnection 没有注册 message 处理器');
  for (const h of messageHandlers) h(JSON.stringify(registerMsg));

  const reg = ws.sent.find((m) => m && m.type === 'federation.register.result');
  if (!reg || !reg.data || reg.data.success !== true) {
    return fail(`注册 peer 失败：${JSON.stringify(ws.sent)}`);
  }

  const poll = async (levelCap?: string) => {
    const qs = levelCap === undefined ? '' : `&level_cap=${encodeURIComponent(levelCap)}`;
    const res = await fetch(`${ctx.serverUrl}/api/federation/poll?team_id=${teamId}${qs}`);
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  };

  const ids = (body: any): string[] => (Array.isArray(body?.tasks) ? body.tasks.map((t: any) => t.taskId) : []);
  const levels = (body: any): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const t of Array.isArray(body?.tasks) ? body.tasks : []) out[t.taskId] = String(t.requiredLevel);
    return out;
  };

  // 1. 不带 level_cap：两个任务都在，且各带 requiredLevel
  const p0 = await poll();
  if (p0.status !== 200) return fail(`poll 无 level_cap 应 200，实际 ${p0.status} ${JSON.stringify(p0.body)}`);
  const lv0 = levels(p0.body);
  if (lv0[taskLowId] !== 'L1' || lv0[taskHighId] !== 'L3') {
    return fail(`requiredLevel 不符：${JSON.stringify(lv0)}`);
  }

  // 2. level_cap=L1 → 只剩 L1
  const p1 = await poll('L1');
  if (p1.status !== 200) return fail(`level_cap=L1 应 200，实际 ${p1.status}`);
  if (!ids(p1.body).includes(taskLowId) || ids(p1.body).includes(taskHighId)) {
    return fail(`level_cap=L1 应只剩 L1 任务，实际 ${JSON.stringify(ids(p1.body))}`);
  }

  // 3. level_cap=L2 → 只剩 L1
  const p2 = await poll('L2');
  if (!ids(p2.body).includes(taskLowId) || ids(p2.body).includes(taskHighId)) {
    return fail(`level_cap=L2 应只剩 L1 任务，实际 ${JSON.stringify(ids(p2.body))}`);
  }

  // 4. level_cap=L3 → 两个都在
  const p3 = await poll('L3');
  if (!ids(p3.body).includes(taskLowId) || !ids(p3.body).includes(taskHighId)) {
    return fail(`level_cap=L3 应两个都在，实际 ${JSON.stringify(ids(p3.body))}`);
  }

  // 5. 非法 level_cap → 400
  const p4 = await poll('L9');
  if (p4.status !== 400) return fail(`level_cap=L9 应 400，实际 ${p4.status}`);
  if (!p4.body || p4.body.error !== 'level_cap must be L1, L2, or L3') {
    return fail(`400 文案不对：${JSON.stringify(p4.body)}`);
  }

  // 清理：断开 peer，避免影响后续场景
  try {
    hub.disconnectPeerByTeamId(teamId, 'unit_done');
  } catch {
    /* ignore */
  }

  return ok('poll 按 level_cap 过滤（L1/L2/L3）与非法值 400 全部正确');
}
