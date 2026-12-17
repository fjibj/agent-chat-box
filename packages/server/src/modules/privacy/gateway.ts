import { classifyText, maxLevel } from '@agent-chat-box/shared';
import type { PrivacyLabel } from '@agent-chat-box/shared';
import { createDefaultPrivacyPolicy, loadGroupPrivacyPolicy } from './policy.js';
import { hashPayload, writePrivacyAudit } from './audit.js';

/** Global privacy gate mode (PRIVACY_MODE env, default observe). */
export type PrivacyMode = 'off' | 'observe' | 'enforce';

/** Read the current privacy mode from PRIVACY_MODE. */
export function getPrivacyMode(): PrivacyMode {
  const raw = (process.env.PRIVACY_MODE || '').trim().toLowerCase();
  if (raw === 'off') return 'off';
  if (raw === 'enforce') return 'enforce';
  return 'observe';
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
}

export interface MessageGatewayResult {
  mode: PrivacyMode;
  privacy?: PrivacyLabel;
  auditId?: string;
}

/**
 * Evaluate an outbound chat message.
 * Slice 1 is observe-only: classify, tag and audit, never block or rewrite.
 * PRIVACY_MODE=off bypasses the gateway completely (no label, no audit).
 */
export function gateMessageOutbound(input: MessageGatewayInput): MessageGatewayResult {
  const mode = getPrivacyMode();
  if (mode === 'off') {
    return { mode };
  }

  const groupId = getGroupIdFromChannelId(input.channelId);
  const policyId = groupId ?? 'default';
  const policy = groupId ? loadGroupPrivacyPolicy(groupId) : createDefaultPrivacyPolicy();

  const classification = classifyText(input.content);
  const level = maxLevel(policy.default_level, classification.level);

  const privacy: PrivacyLabel = {
    level,
    taint: classification.taint,
    redacted: false,
    policyId,
  };

  const auditId = writePrivacyAudit({
    groupId: groupId ?? null,
    channel: 'chat',
    actorId: input.senderId || 'anonymous',
    level,
    decision: 'allow',
    reason: 'observe',
    entityCounts: classification.entity_counts,
    payloadHash: hashPayload(input.content),
    policyId,
  });

  return { mode, privacy, auditId };
}
