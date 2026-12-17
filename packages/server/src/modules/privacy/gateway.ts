import { LEVEL_ORDER, classifyText, maxLevel } from '@agent-chat-box/shared';
import type { DataLevel, EntityType, PrivacyLabel, PrivacyRedaction } from '@agent-chat-box/shared';
import { getDatabase } from '../../db/index.js';
import { createDefaultPrivacyPolicy, loadGroupPrivacyPolicy } from './policy.js';
import { hashPayload, writePrivacyAudit } from './audit.js';
import { redactText } from './redact.js';
import { getEffectivePrivacyMode } from './mode.js';
import type { PrivacyMode } from './mode.js';

// Global privacy gate mode (runtime override in privacy_settings, else PRIVACY_MODE env).
export type { PrivacyMode };

/** Outbound decision taken by the gateway for a single message. */
export type GatewayDecision = 'allow' | 'redact' | 'deny';

/** Read the current effective privacy mode (runtime override, else PRIVACY_MODE). */
export function getPrivacyMode(): PrivacyMode {
  return getEffectivePrivacyMode();
}

const GROUP_CHANNEL_PREFIX = 'group-channel-';

/** Resolve the group id embedded in a deterministic group channel id. */
export function getGroupIdFromChannelId(channelId: string): string | null {
  if (!channelId.startsWith(GROUP_CHANNEL_PREFIX)) return null;
  const groupId = channelId.slice(GROUP_CHANNEL_PREFIX.length);
  return groupId.length > 0 ? groupId : null;
}

export interface MessageGatewayInput {
  channelId: string;
  content: string;
  senderId?: string;
  senderKind?: string;
  taskId?: string;
}

export interface MessageGatewayResult {
  mode: PrivacyMode;
  decision: GatewayDecision;
  /** Effective outbound content: redacted text when decision is redact, else the original. */
  content: string;
  /** Effective data level of the message (undefined when the gateway is bypassed). */
  level?: DataLevel;
  privacy?: PrivacyLabel;
  auditId?: string;
  redactions?: PrivacyRedaction[];
}

/**
 * Evaluate an outbound chat message.
 * - off: bypasses the gateway completely (no label, no audit).
 * - observe: classify, tag and audit, never block or rewrite.
 * - enforce: allow / redact / deny against the group privacy policy.
 */
export function gateMessageOutbound(input: MessageGatewayInput): MessageGatewayResult {
  const mode = getPrivacyMode();
  if (mode === 'off') {
    return { mode, decision: 'allow', content: input.content };
  }

  const groupId = getGroupIdFromChannelId(input.channelId);
  const policyId = groupId ?? 'default';
  const policy = groupId ? loadGroupPrivacyPolicy(groupId) : createDefaultPrivacyPolicy();

  const classification = classifyText(input.content);
  let level = maxLevel(policy.default_level, classification.level);
  const taint: EntityType[] = [...classification.taint];
  let inheritedLevel: DataLevel = 'L1';

  // Inherit the level and taint of the referenced task when it exists.
  const taskId = input.taskId?.trim();
  if (taskId) {
    try {
      const db = getDatabase();
      const taskStmt = db.prepare('SELECT title, description FROM tasks WHERE id = ?');
      taskStmt.bind([taskId]);
      if (taskStmt.step()) {
        const taskRow = taskStmt.getAsObject() as {
          title: string | null;
          description: string | null;
        };
        const taskClass = classifyText(
          (taskRow.title ?? '') + '\n' + (taskRow.description ?? ''),
        );
        inheritedLevel = maxLevel(inheritedLevel, taskClass.level);
        level = maxLevel(level, taskClass.level);
        for (const t of taskClass.taint) {
          if (!taint.includes(t)) taint.push(t);
        }
      }
      taskStmt.free();
    } catch {
      // Task lookup unavailable: fall back to the body classification only.
    }
  }

  const actorId = input.senderId || 'anonymous';
  const payloadHash = hashPayload(input.content);

  if (mode !== 'enforce') {
    const privacy: PrivacyLabel = {
      level,
      taint,
      redacted: false,
      policyId,
    };

    const auditId = writePrivacyAudit({
      groupId: groupId ?? null,
      channel: 'chat',
      actorId,
      level,
      decision: 'allow',
      reason: 'observe',
      entityCounts: classification.entity_counts,
      payloadHash,
      policyId,
    });

    return { mode, decision: 'allow', content: input.content, level, privacy, auditId };
  }

  // enforce mode: compare the message level with the group's max_inbound_level.
  if (LEVEL_ORDER[level] <= LEVEL_ORDER[policy.max_inbound_level]) {
    const privacy: PrivacyLabel = {
      level,
      taint,
      redacted: false,
      policyId,
    };

    const auditId = writePrivacyAudit({
      groupId: groupId ?? null,
      channel: 'chat',
      actorId,
      level,
      decision: 'allow',
      reason: 'level_within_max_inbound',
      entityCounts: classification.entity_counts,
      payloadHash,
      policyId,
    });

    return { mode, decision: 'allow', content: input.content, level, privacy, auditId };
  }

  // Over the limit: try to redact down to the allowed level when the policy permits it.
  if (policy.outbound.auto_redact) {
    const redacted = redactText(input.content, policy.outbound.entities, policy.outbound.mode);
    const levelAfter = maxLevel(classifyText(redacted.content).level, inheritedLevel);

    if (LEVEL_ORDER[levelAfter] <= LEVEL_ORDER[policy.max_inbound_level]) {
      const privacy: PrivacyLabel = {
        level,
        taint,
        redacted: true,
        redactions: redacted.redactions,
        policyId,
      };

      const auditId = writePrivacyAudit({
        groupId: groupId ?? null,
        channel: 'chat',
        actorId,
        level,
        decision: 'redact',
        reason: 'redacted_to_fit',
        entityCounts: classification.entity_counts,
        payloadHash,
        policyId,
      });

      return {
        mode,
        decision: 'redact',
        content: redacted.content,
        level,
        privacy,
        auditId,
        redactions: redacted.redactions,
      };
    }
  }

  // Not allowed to redact, or redaction could not bring the message within the limit.
  const auditId = writePrivacyAudit({
    groupId: groupId ?? null,
    channel: 'chat',
    actorId,
    level,
    decision: 'deny',
    reason: 'level_exceeds_max_inbound',
    entityCounts: classification.entity_counts,
    payloadHash,
    policyId,
  });

  return { mode, decision: 'deny', content: input.content, level, auditId };
}
