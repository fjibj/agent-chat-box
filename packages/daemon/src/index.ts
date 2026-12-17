import { DaemonConnection } from './connection.js';
import { detectRuntimes } from './runtime-detector.js';
import { registerDriver, getDriver } from './agent-driver/base.js';
import { ClaudeCodeDriver } from './agent-driver/claude-code.js';
import { CodexDriver } from './agent-driver/codex.js';
import { OpenClawDriver } from './agent-driver/openclaw.js';
import { HermesDriver } from './agent-driver/hermes.js';
import { ProcessManager } from './process-manager.js';
import {
  DaemonPrivacyGuard,
  getCachedGroupPolicy,
  getDaemonPrivacyMode,
  syncGroupPolicy,
  syncRuntimePrivacyMode,
} from './privacy/index.js';
import type { WSMessage, Task, PrivacyPolicy } from '@agent-chat-box/shared';
import { MSG } from '@agent-chat-box/shared';

// CLI argument parsing (--server, --token, --name) with env var fallback
function parseArgs(): { server: string; token: string; name: string } {
  const args = process.argv.slice(2);
  const parsed: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help' || args[i] === '-h') {
      console.log(`Usage: acb-daemon [options]

Options:
  --server <url>   Server WebSocket URL (default: ws://localhost:3000)
  --token <key>    Machine API key (required)
  --name <name>    Machine name (default: unknown-machine)
  -h, --help       Show this help

Environment variables: SERVER_URL, MACHINE_TOKEN, MACHINE_NAME (used as fallback)`);
      process.exit(0);
    }
    if (args[i].startsWith('--') && i + 1 < args.length) {
      parsed[args[i].slice(2)] = args[++i];
    }
  }
  return {
    server: parsed.server || process.env.SERVER_URL || 'ws://localhost:3000',
    token: parsed.token || process.env.MACHINE_TOKEN || '',
    name: parsed.name || process.env.MACHINE_NAME || 'unknown-machine',
  };
}

const config = parseArgs();

if (!config.token) {
  console.error('[daemon] --token is required');
  console.error('[daemon] Get token from: POST /api/machines { "name": "my-machine" }');
  console.error('[daemon] Usage: acb-daemon --server <url> --token <key> --name <name>');
  process.exit(1);
}

let connection: DaemonConnection;
let processManager: ProcessManager;
let registeredAgentId: string | null = null;
let agentName: string | null = null;
let agentRuntime: string | null = null;
let joinedChannelId: string | null = null;
let isReplying = false; // Prevent concurrent replies
let canDecompose = false; // Set true if chat() works (tested at startup)
const privacyGuard = new DaemonPrivacyGuard();

const GROUP_CHANNEL_PREFIX = 'group-channel-';
const PRIVACY_MODE_SYNC_INTERVAL_MS = 30_000;

/** Sync the server's runtime privacy mode override; failures only log. */
async function syncPrivacyMode(): Promise<void> {
  const result = await syncRuntimePrivacyMode(config.server);
  if (!result.ok) {
    console.warn(`[daemon] Failed to sync privacy mode: ${result.error}`);
  }
}

/** Resolve the group id embedded in a deterministic group channel id. */
function getGroupIdFromChannelId(channelId: string): string | null {
  if (!channelId.startsWith(GROUP_CHANNEL_PREFIX)) return null;
  const groupId = channelId.slice(GROUP_CHANNEL_PREFIX.length);
  return groupId.length > 0 ? groupId : null;
}

/** Resolve a group's policy from the local cache, fetching it on demand in enforce mode. */
async function resolveGroupPolicy(groupId: string | null): Promise<PrivacyPolicy | null> {
  if (!groupId) return null;
  const cached = getCachedGroupPolicy(groupId);
  if (cached) return cached;
  if (getDaemonPrivacyMode() !== 'enforce') return null;
  const result = await syncGroupPolicy(config.server, groupId);
  return result.ok ? result.policy : null;
}

/** Send a chat reply through the local privacy guard. */
async function sendChatReply(channelId: string, text: string): Promise<void> {
  const groupId = getGroupIdFromChannelId(channelId);
  const policy = await resolveGroupPolicy(groupId);
  const prepared = privacyGuard.prepareOutbound({
    text,
    policy,
    policyId: groupId ?? 'default',
  });
  if (prepared.blocked) {
    console.log('[daemon] Chat reply blocked by privacy policy');
    return;
  }
  const payload: Record<string, unknown> = { channel_id: channelId, content: prepared.content };
  if (prepared.privacy) payload.privacy = prepared.privacy;
  connection.send(MSG.MSG_SEND, payload);
}

/** Send a task update through the local privacy guard; terminal states drop the vault bucket. */
function sendTaskUpdate(
  task: Task,
  status: Task['status'],
  output?: string | null,
  extra?: Record<string, unknown>,
): void {
  const payload: Record<string, unknown> = { task_id: task.id, status, ...(extra ?? {}) };
  if (typeof output === 'string') {
    const policy = task.groupId ? (getCachedGroupPolicy(task.groupId) ?? null) : null;
    const prepared = privacyGuard.prepareOutbound({
      text: output,
      policy,
      policyId: task.groupId ?? 'default',
      taskId: task.id,
    });
    if (!prepared.blocked) {
      payload.output = prepared.content;
      if (prepared.privacy) payload.privacy = prepared.privacy;
    }
  } else if (output === null) {
    payload.output = null;
  }
  connection.send(MSG.TASK_UPDATE, payload);
  if (status === 'completed' || status === 'failed') privacyGuard.finishTask(task.id);
}

async function main() {
  // Register agent drivers
  const claudeDriver = new ClaudeCodeDriver();
  registerDriver(claudeDriver);
  registerDriver(new CodexDriver());
  registerDriver(new OpenClawDriver());
  registerDriver(new HermesDriver());

  // Initialize driver paths (resolves CLI binary path for proper arg passing)
  await claudeDriver.detect().catch(() => {});

  // Detect available runtimes
  console.log('[daemon] Detecting runtimes...');
  const runtimes = await detectRuntimes();
  const available = runtimes.filter((rt) => rt.available);
  console.log(
    `[daemon] Found ${available.length} runtime(s): ${available.map((r) => r.name).join(', ') || 'none'}`,
  );

  // Test if chat() works (needed for decomposition/verification)
  if (available.length > 0) {
    try {
      const testDriver = getDriver(available[0].name);
      if (testDriver) {
        await testDriver.chat('Reply with only the word "ok"', 'Reply with only the word "ok"');
        canDecompose = true;
        console.log('[daemon] Chat test passed — can decompose tasks');
      }
    } catch (err) {
      canDecompose = false;
      console.log('[daemon] Chat test failed — will only execute leaf tasks');
    }
  }

  // Create connection
  connection = new DaemonConnection({
    serverUrl: config.server,
    machineToken: config.token,
    onMessage: (msg: WSMessage) => {
      handleServerMessage(msg);
    },
    onConnect: () => {
      console.log('[daemon] Connected, authenticating...');
    },
    onDisconnect: () => {
      console.log('[daemon] Disconnected, will reconnect...');
      registeredAgentId = null;
    },
  });

  // Create process manager
  processManager = new ProcessManager(connection, privacyGuard);

  // Sync the server runtime privacy mode before connecting, then poll periodically
  void syncPrivacyMode();
  const privacyModeTimer = setInterval(() => {
    void syncPrivacyMode();
  }, PRIVACY_MODE_SYNC_INTERVAL_MS);
  privacyModeTimer.unref();

  // Start
  connection.connect();

  // Graceful shutdown
  const shutdown = () => {
    console.log('[daemon] Shutting down...');
    clearInterval(privacyModeTimer);
    processManager.killAll();
    connection.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

/** Try to claim and execute a task */
async function claimAndExecute(task: Task): Promise<void> {
  if (!registeredAgentId || !connection.isConnected()) return;

  // Check if we have a driver for our runtime
  const driver = agentRuntime ? getDriver(agentRuntime) : null;
  if (!driver) {
    console.log(`[daemon] No driver for runtime ${agentRuntime}, skipping task ${task.id}`);
    return;
  }

  // Check if task has required capabilities we don't have
  if (task.requiredCapabilities && task.requiredCapabilities.length > 0) {
    const availableCaps = driver.capabilities;
    const hasAll = task.requiredCapabilities.every((cap) => availableCaps.includes(cap));
    if (!hasAll) {
      console.log(`[daemon] Missing capabilities for task ${task.id}, skipping`);
      return;
    }
  }

  // Skip delay if task is assigned to us (no competition needed)
  if (task.assigneeId === registeredAgentId) {
    console.log(`[daemon] Claiming assigned task immediately: ${task.title} (${task.id})`);
  } else {
    // Random delay 2~6s for fair competition (local daemon has ~50ms latency, remote has ~200ms)
    // Without min delay, local daemon always wins the race
    const delay = 2000 + Math.floor(Math.random() * 4000);
    console.log(`[daemon] Claiming task in ${delay}ms: ${task.title} (${task.id})`);
    await new Promise((r) => setTimeout(r, delay));
  }
  connection.send(MSG.TASK_CLAIM, { task_id: task.id });
}

/** Start executing a claimed task */
async function startTaskExecution(task: Task): Promise<void> {
  const driver = agentRuntime ? getDriver(agentRuntime) : null;
  if (!driver) {
    console.error(`[daemon] No driver for runtime ${agentRuntime}`);
    return;
  }

  console.log(`[daemon] Starting execution: ${task.title} (${task.id}) with ${driver.name}`);
  console.log(`[daemon] Task object keys: ${Object.keys(task).join(',')}`);
  console.log(`[daemon] Task.title="${task.title}" Task.description="${task.description}"`);

  await resolveGroupPolicy(task.groupId ?? null);
  const rawContext = `Task: ${task.title}\n${task.description || ''}`;
  const context = privacyGuard.restoreInbound(task.id, rawContext);
  try {
    await processManager.start(registeredAgentId!, driver, task, context);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[daemon] Failed to start task ${task.id}: ${errMsg}`);
    // Report failure
    sendTaskUpdate(task, 'failed', `Failed to start: ${errMsg}`);
  }
}

/** Handle @mention: invoke agent runtime and reply */
async function handleMentionReply(
  sender: string,
  question: string,
  channelId: string,
): Promise<void> {
  if (isReplying) return;
  isReplying = true;

  const driver = agentRuntime ? getDriver(agentRuntime) : null;
  if (!driver) {
    await sendChatReply(channelId, `@${sender} 抱歉，当前 agent runtime 不可用。`);
    isReplying = false;
    return;
  }

  const prompt = question || '你好，请简单介绍一下自己。';
  console.log(`[daemon] Invoking ${agentRuntime} for: ${prompt.substring(0, 60)}`);

  try {
    const reply = await driver.chat(prompt);
    // Truncate if too long for chat
    const truncated = reply.length > 2000 ? reply.slice(0, 2000) + '...' : reply;
    await sendChatReply(channelId, `@${sender} ${truncated}`);
    console.log(`[daemon] Reply sent (${truncated.length} chars)`);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[daemon] Agent error:`, errMsg);
    await sendChatReply(channelId, `@${sender} 处理出错: ${errMsg.slice(0, 100)}`);
  } finally {
    isReplying = false;
  }
}

/** Decompose a collaborate task into subtasks using agent CLI */
async function decomposeTask(task: Task): Promise<void> {
  const driver = agentRuntime ? getDriver(agentRuntime) : null;
  if (!driver) {
    console.error(`[daemon] No driver for runtime ${agentRuntime}, cannot decompose`);
    sendTaskUpdate(task, 'failed', 'No agent runtime available for decomposition');
    return;
  }

  console.log(`[daemon] Decomposing task: ${task.title} (${task.id})`);
  await resolveGroupPolicy(task.groupId ?? null);

  // Mark as decomposing
  connection.send(MSG.TASK_UPDATE, {
    task_id: task.id,
    status: 'decomposing',
  });

  const depth = task.depth ?? 0;
  const canNest = depth < 2; // Allow nesting up to depth 2 (3 levels total)

  // If at max depth, don't decompose — execute directly as leaf task
  if (!canNest) {
    console.log(`[daemon] Task at max depth (${depth}), executing directly: ${task.title}`);
    startTaskExecution(task);
    return;
  }

  const decomposePrompt = `Break down the following task into 2-5 smaller subtasks.

Task: ${task.title}
${task.description ? `Description: ${task.description}` : ''}

Respond ONLY with a JSON array. Each element has "title", "description"${canNest ? ' and optionally "complex": true for subtasks that need further breakdown' : ''}.
Example: [{"title": "Subtask 1", "description": "Do X"${canNest ? ', "complex": false' : ''}}, {"title": "Subtask 2", "description": "Do Y"${canNest ? ', "complex": true' : ''}}]`;

  const systemPrompt =
    'You are a task decomposition agent. You MUST respond with ONLY a valid JSON array, no other text. No explanations, no markdown, no code blocks. Just the raw JSON array.';

  try {
    const response = await driver.chat(decomposePrompt, systemPrompt);
    console.log(`[daemon] Decompose response: ${response.substring(0, 300)}`);

    // Parse JSON from response (handle markdown code blocks)
    let jsonStr = response.trim();
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim();
    }
    // Also try to find JSON array in the response
    const arrayMatch = jsonStr.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      jsonStr = arrayMatch[0];
    }

    const subtasks = JSON.parse(jsonStr) as Array<{
      title: string;
      description?: string;
      complex?: boolean;
    }>;

    if (!Array.isArray(subtasks) || subtasks.length === 0) {
      throw new Error('Invalid subtask format: expected non-empty array');
    }

    // Create subtasks via HTTP API — no assigneeId so all agents compete for them
    const httpUrl = config.server
      .replace('ws://', 'http://')
      .replace('wss://', 'https://')
      .replace(/\/$/, '');
    const createRes = await fetch(`${httpUrl}/api/tasks/${task.id}/subtasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subtasks: subtasks.slice(0, 5).map((st) => ({
          title: st.title,
          description: st.description,
          mode: (canNest && st.complex ? 'collaborate' : 'compete') as 'collaborate' | 'compete',
        })),
        creatorId: registeredAgentId,
        maxRetries: 2,
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`Failed to create subtasks: ${createRes.status} ${errText}`);
    }

    const result = (await createRes.json()) as { subtasks: Task[] };
    console.log(`[daemon] Created ${result.subtasks.length} subtasks for task ${task.id}`);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[daemon] Decomposition failed: ${errMsg}`);
    // Release task back to pending so another daemon can try (instead of marking as failed)
    sendTaskUpdate(task, 'pending', null);
    console.log(`[daemon] Released task ${task.id} back to pending`);
  }
}

/** Verify completed collaborate task using agent CLI */
async function verifyTask(task: Task): Promise<void> {
  const driver = agentRuntime ? getDriver(agentRuntime) : null;
  if (!driver) {
    console.error(`[daemon] No driver for runtime ${agentRuntime}, cannot verify`);
    sendTaskUpdate(task, 'failed', 'No agent runtime available for verification');
    return;
  }

  console.log(`[daemon] Verifying task: ${task.title} (${task.id})`);
  await resolveGroupPolicy(task.groupId ?? null);

  // Fetch task tree to get subtask results
  const httpUrl = config.server
    .replace('ws://', 'http://')
    .replace('wss://', 'https://')
    .replace(/\/$/, '');
  try {
    const treeRes = await fetch(`${httpUrl}/api/tasks/${task.id}/tree`);
    if (!treeRes.ok) throw new Error(`Failed to fetch tree: ${treeRes.status}`);
    const tree = (await treeRes.json()) as { task: Task; children: Task[] };

    // Build verification context
    const subtaskSummary = tree.children
      .map((st, i) => {
        const status = st.status === 'completed' ? '✅' : st.status === 'failed' ? '❌' : '⏳';
        return `${i + 1}. [${status}] ${st.title}${st.output ? `: ${st.output.substring(0, 200)}` : ''}`;
      })
      .join('\n');

    const verifyPrompt = `Review the subtask results and determine if the overall task is complete.

Original Task: ${task.title}
${task.description ? `Description: ${task.description}` : ''}

Subtask Results:
${subtaskSummary}

If all subtasks successful: {"verdict":"pass","summary":"Brief summary"}
If some failed: {"verdict":"fail","summary":"What failed","failedTasks":["title1"]}`;

    const systemPrompt =
      'You are a task verification agent. You MUST respond with ONLY a valid JSON object, no other text. No explanations, no markdown, no code blocks. Just the raw JSON object.';

    const response = await driver.chat(verifyPrompt, systemPrompt);
    console.log(`[daemon] Verify response: ${response.substring(0, 300)}`);

    // Parse JSON
    let jsonStr = response.trim();
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) jsonStr = codeBlockMatch[1].trim();
    const objMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (objMatch) jsonStr = objMatch[0];

    const result = JSON.parse(jsonStr) as {
      verdict: string;
      summary: string;
      failedTasks?: string[];
    };

    if (result.verdict === 'pass') {
      sendTaskUpdate(task, 'completed', result.summary || 'All subtasks verified successfully');
      console.log(`[daemon] Task ${task.id} verified: PASS`);
    } else {
      // Check if retries are available
      if ((task.retryCount ?? 0) < (task.maxRetries ?? 0)) {
        console.log(
          `[daemon] Task ${task.id} verification failed, retrying (${(task.retryCount ?? 0) + 1}/${task.maxRetries})`,
        );
        sendTaskUpdate(task, 'claimed', `Verification failed: ${result.summary}. Retrying...`, {
          retry_count: (task.retryCount ?? 0) + 1,
        });
        // Re-decompose after a short delay
        setTimeout(() => decomposeTask({ ...task, retryCount: (task.retryCount ?? 0) + 1 }), 2000);
      } else {
        sendTaskUpdate(task, 'failed', result.summary || 'Verification failed');
        console.log(`[daemon] Task ${task.id} verified: FAIL (no retries left)`);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[daemon] Verification failed: ${errMsg}`);
    sendTaskUpdate(task, 'failed', `Verification failed: ${errMsg}`);
  }
}

/** Handle messages from server */
function handleServerMessage(msg: WSMessage): void {
  switch (msg.type) {
    case 'machine.welcome': {
      console.log(
        `[daemon] Authenticated as machine: ${(msg.data as { machineName?: string })?.machineName}`,
      );
      // Auto-register agent with first available runtime
      registerAgent();
      break;
    }

    case 'agent.welcome': {
      const data = msg.data as { agent?: { id?: string; name?: string } };
      registeredAgentId = data.agent?.id || null;
      agentName = data.agent?.name || null;
      agentRuntime = 'claude'; // matches registerAgent() runtime
      console.log(
        `[daemon] Agent registered: ${agentName} (${registeredAgentId}) runtime=${agentRuntime}`,
      );
      // Auto-join general channel
      joinGeneralChannel();
      break;
    }

    case 'channel.subscribed':
    case 'channel.joined': {
      const data = msg.data as { channelId?: string; channel_id?: string; channel_name?: string };
      joinedChannelId = data.channelId || data.channel_id || null;
      console.log(`[daemon] Joined channel: #${data.channel_name || joinedChannelId}`);
      break;
    }

    case 'message.new': {
      const data = msg.data as {
        message?: {
          senderId?: string;
          senderKind?: string;
          senderName?: string;
          content?: string;
          channelId?: string;
          taskId?: string;
          task_id?: string;
        };
        taskId?: string;
        task_id?: string;
      };
      const m = data.message;
      if (m) {
        // Restore placeholders locally when the message carries a task context.
        const inboundTaskId = m.taskId ?? m.task_id ?? data.taskId ?? data.task_id;
        if (inboundTaskId && typeof m.content === 'string') {
          m.content = privacyGuard.restoreInbound(inboundTaskId, m.content);
        }
        const prefix = m.senderKind === 'agent' ? '[agent]' : '[human]';
        const displayName = m.senderName || m.senderId;
        console.log(`[daemon] ${prefix} ${displayName}: ${m.content?.substring(0, 80)}`);

        // Auto-reply if this agent is @mentioned
        if (agentName && m.content && m.senderId !== registeredAgentId && !isReplying) {
          const mentionRegex = /@([\w-]+)/g;
          let mentioned = false;
          let match;
          while ((match = mentionRegex.exec(m.content)) !== null) {
            if (match[1] === agentName) {
              mentioned = true;
              break;
            }
          }
          if (mentioned && connection.isConnected()) {
            const sender = m.senderName || m.senderId || 'someone';
            const replyChannelId = m.channelId || joinedChannelId;
            if (replyChannelId) {
              const question = m.content.replace(/@[\w-]+/g, '').trim();
              handleMentionReply(sender, question, replyChannelId);
            }
          }
        }
      }
      break;
    }

    case 'agent.wake': {
      const data = msg.data as {
        agentId?: string;
        agentName?: string;
        context?: { trigger?: string; taskId?: string };
      };
      console.log(`[daemon] Wake signal for ${data.agentName}: ${data.context?.trigger}`);
      break;
    }

    case 'task.created': {
      const data = msg.data as { task?: Task };
      const task = data.task;
      if (!task) break;

      console.log(
        `[daemon] New task: ${task.title} (${task.id}) mode=${task.mode} status=${task.status} depth=${task.depth ?? 0}`,
      );

      // Skip if already claimed (assign/collaborate mode pre-claims)
      if (task.status !== 'pending') {
        // If already claimed to us, start execution
        if (task.assigneeId === registeredAgentId) {
          console.log(`[daemon] Task assigned to us`);
          if (task.mode === 'collaborate') {
            decomposeTask(task);
          } else {
            startTaskExecution(task);
          }
        }
        break;
      }

      // Auto-claim based on mode
      if (task.assigneeId === registeredAgentId) {
        // Assigned to us: claim immediately
        claimAndExecute(task);
      } else if (task.mode === 'collaborate' && !canDecompose) {
        // Skip collaborate tasks if we can't decompose
        console.log(`[daemon] Skipping collaborate task (cannot decompose): ${task.title}`);
      } else if (task.mode === 'compete' || task.mode === 'collaborate') {
        // Compete or collaborate: try to claim with random delay
        claimAndExecute(task);
      }
      break;
    }

    case 'task.subtasks': {
      const data = msg.data as { parentTaskId?: string; subtasks?: Task[] };
      if (data.subtasks) {
        console.log(
          `[daemon] Received ${data.subtasks.length} subtasks for parent ${data.parentTaskId}`,
        );
        // Subtasks will come as individual task.created messages too
        // No additional action needed here
      }
      break;
    }

    case 'task.claimed': {
      const data = msg.data as {
        taskId?: string;
        task_id?: string;
        agentId?: string;
        agent_id?: string;
        task?: Task;
      };
      const claimedAgentId = data.agentId || data.agent_id;
      const taskId = data.taskId || data.task_id;

      // If we claimed it, start execution
      if (claimedAgentId === registeredAgentId && taskId) {
        console.log(`[daemon] We claimed task ${taskId}, fetching details...`);
        const httpUrl = config.server
          .replace('ws://', 'http://')
          .replace('wss://', 'https://')
          .replace(/\/$/, '');
        fetch(`${httpUrl}/api/tasks/${taskId}`)
          .then((res) => res.json())
          .then((taskData) => {
            const task = taskData as Task;
            if (task.mode === 'collaborate' && canDecompose) {
              // Collaborate task (root or nested): decompose
              decomposeTask(task);
            } else if (task.mode === 'collaborate' && !canDecompose) {
              // Can't decompose: release back to pending
              console.log(`[daemon] Cannot decompose collaborate task, releasing: ${task.title}`);
              sendTaskUpdate(task, 'pending', null);
            } else {
              // Normal execution
              startTaskExecution(task);
            }
          })
          .catch((err) => console.error(`[daemon] Failed to fetch task ${taskId}:`, err.message));
      }
      break;
    }

    case 'task.completed': {
      const data = msg.data as { task_id?: string; taskId?: string };
      console.log(`[daemon] Task completed: ${data.task_id || data.taskId}`);
      break;
    }

    case 'task.running':
    case 'task.updated': {
      // Server ack — no action needed
      break;
    }

    case 'task.verifying': {
      const data = msg.data as { task?: Task };
      const task = data.task;
      // If this is our task and it's now verifying, run verification
      if (task && task.assigneeId === registeredAgentId) {
        console.log(`[daemon] Task ${task.id} entered verifying state, running verification`);
        verifyTask(task);
      }
      break;
    }

    case 'task.failed': {
      const data = msg.data as { task_id?: string; taskId?: string };
      console.log(`[daemon] Task failed: ${data.task_id || data.taskId}`);
      break;
    }

    case 'error': {
      const data = msg.data as { message?: string; code?: string };
      console.error(`[daemon] Server error: ${data.code} - ${data.message}`);
      break;
    }

    default:
      console.log(`[daemon] Unhandled: ${msg.type}`);
      break;
  }
}

/** Register agent with server via agent.hello */
function registerAgent(): void {
  if (!connection.isConnected()) return;

  const name = `${config.name}-claude`;
  connection.send(MSG.AGENT_HELLO, {
    name: name,
    runtime: 'claude',
    role_card: {
      name: name,
      description: `Claude Code agent on ${config.name}`,
    },
    capabilities: ['code', 'typescript', 'javascript', 'python', 'analysis'],
  });

  console.log(`[daemon] Registering agent: ${name}`);
}

/** Join the #general channel */
function joinGeneralChannel(): void {
  if (!connection.isConnected()) return;

  // Fetch general channel id via HTTP (daemon knows server URL)
  const httpUrl = config.server
    .replace('ws://', 'http://')
    .replace('wss://', 'https://')
    .replace(/\/$/, '');
  fetch(`${httpUrl}/api/channels`)
    .then((res) => res.json())
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .then((data: any) => {
      const channels = data.channels as Array<{ id: string; name: string }>;
      const general = channels.find((c) => c.name === 'general');
      if (general) {
        connection.send(MSG.CHANNEL_JOIN, { channel_id: general.id });
        console.log(`[daemon] Joining #general (${general.id})`);
      }
    })
    .catch((err) => {
      console.error('[daemon] Failed to fetch channels:', err.message);
    });
}

main().catch((err) => {
  console.error('[daemon] Fatal:', err);
  process.exit(1);
});
