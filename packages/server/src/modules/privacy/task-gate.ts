import { LEVEL_ORDER, classifyText, isDataLevel, maxLevel } from '@agent-chat-box/shared';
import type { CapabilityLevel, DataLevel } from '@agent-chat-box/shared';
import { checkThreshold } from '../reputation.js';
import { hashPayload, writePrivacyAudit } from './audit.js';
import { getPrivacyMode } from './gateway.js';
import { isPlainObject, loadGroupPrivacyPolicy } from './policy.js';

/** Admission decision taken for a cross-team group task claim. */
export type TaskGateDecision = 'allow' | 'require_approval' | 'deny';

/** Fixed vocabulary for the reason recorded with a task gate decision. */
export type TaskGateReason =
  | 'trust_meets_min_trust'
  | 'trust_below_min_trust'
  | 'capability_level_exceeded';

export interface TaskGateInput {
  groupId: string;
  taskId: string;
  teamId: string;
  agentId: string;
  title: string;
  description?: string | null;
  requiredCapabilities: string[];
}

export interface TaskGateResult {
  decision: TaskGateDecision;
  level: DataLevel;
  reason: TaskGateReason;
  auditId: string;
}

/**
 * Evaluate a cross-team task claim against the group's capability trust gate.
 *
 * Returns null when the gate does not apply:
 * - privacy mode is not enforce (observe / off leave the claim untouched)
 * - the group has no privacy.capability_levels entries
 * - the task's required capabilities do not hit any capability_levels name
 *
 * When the gate applies, it merges every matched capability entry into one
 * effective threshold (lowest max_level, highest min_trust), classifies the
 * task text, writes one privacy_audit record and returns the decision.
 */
export function gateTaskClaim(input: TaskGateInput): TaskGateResult | null {
  if (getPrivacyMode() !== 'enforce') return null;

  if (!Array.isArray(input.requiredCapabilities) || input.requiredCapabilities.length === 0) {
    return null;
  }

  const policy = loadGroupPrivacyPolicy(input.groupId);
  if (!Array.isArray(policy.capability_levels) || policy.capability_levels.length === 0) {
    return null;
  }

  // Only entries matching a required capability with a well-formed threshold apply.
  const matched: CapabilityLevel[] = [];
  for (const entry of policy.capability_levels) {
    if (!isPlainObject(entry)) continue;
    const candidate: CapabilityLevel = entry;
    if (typeof candidate.name !== 'string') continue;
    if (!input.requiredCapabilities.includes(candidate.name)) continue;
    if (!isDataLevel(candidate.max_level)) continue;
    if (typeof candidate.min_trust !== 'number' || !Number.isFinite(candidate.min_trust)) continue;
    matched.push(candidate);
  }
  if (matched.length === 0) return null;

  // Merge matched entries: lowest max_level and highest min_trust win.
  let effectiveMaxLevel: DataLevel = matched[0].max_level;
  let effectiveMinTrust = matched[0].min_trust;
  for (const entry of matched.slice(1)) {
    if (LEVEL_ORDER[entry.max_level] < LEVEL_ORDER[effectiveMaxLevel]) {
      effectiveMaxLevel = entry.max_level;
    }
    if (entry.min_trust > effectiveMinTrust) {
      effectiveMinTrust = entry.min_trust;
    }
  }

  const description = input.description ?? '';
  const taskText = `${input.title}\n${description}`;
  const classification = classifyText(taskText);
  const defaultLevel: DataLevel = isDataLevel(policy.default_level) ? policy.default_level : 'L1';
  const level = maxLevel(defaultLevel, classification.level);

  let decision: TaskGateDecision;
  let reason: TaskGateReason;
  if (LEVEL_ORDER[level] > LEVEL_ORDER[effectiveMaxLevel]) {
    decision = 'deny';
    reason = 'capability_level_exceeded';
  } else if (!checkThreshold(input.teamId, input.groupId, effectiveMinTrust)) {
    decision = 'require_approval';
    reason = 'trust_below_min_trust';
  } else {
    decision = 'allow';
    reason = 'trust_meets_min_trust';
  }

  const auditId = writePrivacyAudit({
    groupId: input.groupId,
    taskId: input.taskId,
    channel: 'task',
    actorId: input.agentId,
    actorTeamId: input.teamId,
    level,
    decision,
    reason,
    entityCounts: classification.entity_counts,
    payloadHash: hashPayload(taskText),
    policyId: input.groupId,
  });

  return { decision, level, reason, auditId };
}
