import { classifyText, maxLevel } from '@agent-chat-box/shared';
import type { PrivacyLabel, PrivacyPolicy } from '@agent-chat-box/shared';
import { redactLocal } from './local-redact.js';
import { RedactionVault } from './vault.js';
import { getRuntimePrivacyModeOverride } from './runtime-mode.js';

/** Daemon-local privacy mode, read from PRIVACY_MODE at call time. */
export type DaemonPrivacyMode = 'off' | 'observe' | 'enforce';

/** Read the current daemon privacy mode: server runtime override, else PRIVACY_MODE (default observe). */
export function getDaemonPrivacyMode(): DaemonPrivacyMode {
  const runtimeMode = getRuntimePrivacyModeOverride();
  if (runtimeMode !== null) return runtimeMode;
  const raw = (process.env.PRIVACY_MODE || '').trim().toLowerCase();
  if (raw === 'off') return 'off';
  if (raw === 'enforce') return 'enforce';
  return 'observe';
}

export interface PrepareOutboundInput {
  text: string;
  policy: PrivacyPolicy | null;
  /** Defaults to 'default'. */
  policyId?: string;
  /** When provided and redaction happened, the mapping is stored in the vault under this task id. */
  taskId?: string;
}

export interface PreparedOutbound {
  content: string;
  /** Absent in off mode (and when blocked). */
  privacy?: PrivacyLabel;
  /** True when enforce mode cannot obtain a policy. */
  blocked?: boolean;
  /** 'policy_unavailable' when blocked. */
  reason?: string;
}

/** Local outbound guard: classify, redact and manage the task-scoped restore vault. */
export class DaemonPrivacyGuard {
  vault: RedactionVault;
  private getMode: () => DaemonPrivacyMode;

  constructor(options?: { getMode?: () => DaemonPrivacyMode }) {
    this.vault = new RedactionVault();
    this.getMode = options?.getMode ?? getDaemonPrivacyMode;
  }

  /** Evaluate outbound text according to the current mode and group policy. */
  prepareOutbound(input: PrepareOutboundInput): PreparedOutbound {
    const mode = this.getMode();
    if (mode === 'off') {
      return { content: input.text };
    }

    const policyId = input.policyId ?? 'default';
    const classification = classifyText(input.text);
    const defaultLevel = input.policy ? input.policy.default_level : 'L1';
    const level = maxLevel(defaultLevel, classification.level);
    const taint = classification.taint;

    if (mode === 'observe') {
      return {
        content: input.text,
        privacy: { level, taint, redacted: false, policyId },
      };
    }

    // enforce mode: fail closed when no policy is available.
    if (!input.policy) {
      return { content: input.text, blocked: true, reason: 'policy_unavailable' };
    }

    if (!input.policy.outbound.auto_redact) {
      return {
        content: input.text,
        privacy: { level, taint, redacted: false, policyId },
      };
    }

    const redacted = redactLocal(
      input.text,
      input.policy.outbound.entities,
      input.policy.outbound.mode,
    );
    if (input.taskId && Object.keys(redacted.mapping).length > 0) {
      this.vault.save(input.taskId, redacted.mapping);
    }

    return {
      content: redacted.content,
      privacy: {
        level,
        taint,
        redacted: true,
        redactions: redacted.redactions,
        policyId,
      },
    };
  }

  /** Restore placeholders in inbound text for a task. */
  restoreInbound(taskId: string, text: string): string {
    return this.vault.restore(taskId, text);
  }

  /** Drop the task's restore mapping once the task has ended. */
  finishTask(taskId: string): void {
    this.vault.drop(taskId);
  }
}
