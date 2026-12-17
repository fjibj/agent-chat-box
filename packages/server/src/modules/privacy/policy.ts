import yaml from 'js-yaml';
import {
  MODEL_TIERS,
  OUTBOUND_MODES,
  isDataLevel,
  isEntityType,
} from '@agent-chat-box/shared';
import type {
  CapabilityLevel,
  DataLevel,
  ModelTier,
  PrivacyPolicy,
} from '@agent-chat-box/shared';
import { getDatabase } from '../../db/index.js';

/** Shared capabilities of the default group contract (mirrors api/groups.ts). */
const DEFAULT_SHARED_CAPABILITIES = ['code', 'review', 'test'];

/** Return true for plain (non-array, non-null) objects. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Build a fresh copy of the default privacy policy. */
export function createDefaultPrivacyPolicy(): PrivacyPolicy {
  return {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L1',
    outbound: { auto_redact: false, entities: [], mode: 'placeholder' },
    logging: { store_content: true, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
  };
}

export const DEFAULT_PRIVACY_POLICY: PrivacyPolicy = createDefaultPrivacyPolicy();

/** Fill missing privacy fields from the defaults (deep merge for nested objects). */
export function fillPrivacyPolicy(raw: unknown): PrivacyPolicy {
  const base = createDefaultPrivacyPolicy();
  if (!isPlainObject(raw)) return base;

  const outbound = isPlainObject(raw.outbound) ? raw.outbound : {};
  const logging = isPlainObject(raw.logging) ? raw.logging : {};

  return {
    ...base,
    ...(raw as Partial<PrivacyPolicy>),
    version: raw.version !== undefined ? (raw.version as number) : base.version,
    default_level: (raw.default_level !== undefined
      ? raw.default_level
      : base.default_level) as DataLevel,
    max_inbound_level: (raw.max_inbound_level !== undefined
      ? raw.max_inbound_level
      : base.max_inbound_level) as DataLevel,
    outbound: {
      ...base.outbound,
      ...(outbound as Partial<PrivacyPolicy['outbound']>),
    },
    logging: {
      ...base.logging,
      ...(logging as Partial<PrivacyPolicy['logging']>),
    },
    model_tier: (raw.model_tier !== undefined ? raw.model_tier : base.model_tier) as ModelTier,
    require_attestation: (raw.require_attestation !== undefined
      ? raw.require_attestation
      : base.require_attestation) as boolean,
    capability_levels: (raw.capability_levels !== undefined
      ? raw.capability_levels
      : base.capability_levels) as CapabilityLevel[],
  };
}

/** Merge a partial privacy patch over a base policy and fill remaining defaults. */
export function mergePrivacyPolicy(base: PrivacyPolicy, patch: unknown): PrivacyPolicy {
  if (!isPlainObject(patch)) return fillPrivacyPolicy(base);

  const mergedRaw: Record<string, unknown> = { ...base, ...patch };
  mergedRaw.outbound = {
    ...base.outbound,
    ...(isPlainObject(patch.outbound) ? patch.outbound : {}),
  };
  mergedRaw.logging = {
    ...base.logging,
    ...(isPlainObject(patch.logging) ? patch.logging : {}),
  };

  return fillPrivacyPolicy(mergedRaw);
}

/** Validate a privacy policy; returns an English error message, or null when valid. */
export function validatePrivacyPolicy(
  policy: PrivacyPolicy,
  sharedCapabilities: string[],
): string | null {
  if (policy.version !== 1) return 'privacy.version must be 1';
  if (!isDataLevel(policy.default_level)) return 'default_level must be L1, L2, or L3';
  if (!isDataLevel(policy.max_inbound_level)) return 'max_inbound_level must be L1, L2, or L3';

  const outbound: unknown = policy.outbound;
  if (!isPlainObject(outbound)) return 'outbound must be an object';
  if (typeof outbound.auto_redact !== 'boolean') {
    return 'outbound.auto_redact must be a boolean';
  }
  if (!(OUTBOUND_MODES as readonly string[]).includes(outbound.mode as string)) {
    return 'outbound.mode must be placeholder, hash, or drop';
  }
  if (!Array.isArray(outbound.entities)) return 'outbound.entities must be an array';
  for (const entity of outbound.entities) {
    if (!isEntityType(entity)) {
      return `outbound.entities contains invalid entity type: ${String(entity)}`;
    }
  }

  const logging: unknown = policy.logging;
  if (!isPlainObject(logging)) return 'logging must be an object';
  if (typeof logging.store_content !== 'boolean') {
    return 'logging.store_content must be a boolean';
  }
  if (typeof logging.store_metadata !== 'boolean') {
    return 'logging.store_metadata must be a boolean';
  }
  if (typeof logging.retention_days !== 'number' || !Number.isFinite(logging.retention_days)) {
    return 'logging.retention_days must be a number';
  }
  if (logging.retention_days < 0) return 'logging.retention_days must be 0 or greater';

  if (!(MODEL_TIERS as readonly string[]).includes(policy.model_tier as string)) {
    return 'model_tier must be normal, confidential, or local';
  }
  if (typeof policy.require_attestation !== 'boolean') {
    return 'require_attestation must be a boolean';
  }

  if (!Array.isArray(policy.capability_levels)) return 'capability_levels must be an array';
  for (const entry of policy.capability_levels) {
    const item: unknown = entry;
    if (!isPlainObject(item)) return 'capability_levels entries must be objects';
    if (typeof item.name !== 'string' || item.name.length === 0) {
      return 'capability_levels[].name is required';
    }
    if (!sharedCapabilities.includes(item.name)) {
      return `capability_levels[].name must be listed in the group shared_capabilities: ${item.name}`;
    }
    if (!isDataLevel(item.max_level)) {
      return 'capability_levels[].max_level must be L1, L2, or L3';
    }
    if (
      typeof item.min_trust !== 'number' ||
      !Number.isFinite(item.min_trust) ||
      item.min_trust < 0 ||
      item.min_trust > 1
    ) {
      return 'capability_levels[].min_trust must be a number between 0 and 1';
    }
  }

  return null;
}

/** Parsed group contract plus resolved privacy policy and shared capabilities. */
export interface GroupPrivacyContext {
  contract: Record<string, unknown>;
  policy: PrivacyPolicy;
  sharedCapabilities: string[];
}

function parseContractYaml(contractYaml: string | null | undefined): Record<string, unknown> {
  if (!contractYaml || contractYaml.trim().length === 0) return {};
  const parsed = yaml.load(contractYaml);
  return isPlainObject(parsed) ? parsed : {};
}

function extractSharedCapabilities(contract: Record<string, unknown>): string[] {
  const raw = contract.shared_capabilities;
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }
  return [...DEFAULT_SHARED_CAPABILITIES];
}

/**
 * Read the group's contract and privacy policy.
 * Returns null when the group does not exist; throws when contract YAML is invalid.
 */
export function readGroupPrivacyContext(groupId: string): GroupPrivacyContext | null {
  const db = getDatabase();
  const stmt = db.prepare('SELECT contract_yaml FROM groups WHERE id = ?');
  stmt.bind([groupId]);
  if (!stmt.step()) {
    stmt.free();
    return null;
  }
  const row = stmt.getAsObject() as { contract_yaml: string | null };
  stmt.free();

  const contract = parseContractYaml(row.contract_yaml);
  const storedPrivacy = isPlainObject(contract.privacy) ? contract.privacy : {};
  return {
    contract,
    policy: fillPrivacyPolicy(storedPrivacy),
    sharedCapabilities: extractSharedCapabilities(contract),
  };
}

/** Load a group's effective privacy policy, falling back to defaults on any error. */
export function loadGroupPrivacyPolicy(groupId: string): PrivacyPolicy {
  try {
    const context = readGroupPrivacyContext(groupId);
    return context ? context.policy : createDefaultPrivacyPolicy();
  } catch {
    return createDefaultPrivacyPolicy();
  }
}

export type PrivacyPolicyUpdateResult =
  | { ok: true; privacy: PrivacyPolicy }
  | { ok: false; status: 400 | 404 | 500; error: string };

/**
 * Merge, validate and persist a group's privacy policy inside contract_yaml.
 * Other contract fields are preserved untouched.
 */
export function updateGroupPrivacyPolicy(
  groupId: string,
  patch: unknown,
): PrivacyPolicyUpdateResult {
  if (!isPlainObject(patch)) {
    return { ok: false, status: 400, error: 'privacy object is required' };
  }

  let context: GroupPrivacyContext | null;
  try {
    context = readGroupPrivacyContext(groupId);
  } catch {
    return { ok: false, status: 500, error: 'Failed to parse contract YAML' };
  }
  if (!context) {
    return { ok: false, status: 404, error: 'Group not found' };
  }

  if (patch.outbound !== undefined && !isPlainObject(patch.outbound)) {
    return { ok: false, status: 400, error: 'outbound must be an object' };
  }
  if (patch.logging !== undefined && !isPlainObject(patch.logging)) {
    return { ok: false, status: 400, error: 'logging must be an object' };
  }
  if (patch.capability_levels !== undefined && !Array.isArray(patch.capability_levels)) {
    return { ok: false, status: 400, error: 'capability_levels must be an array' };
  }

  const merged = mergePrivacyPolicy(context.policy, patch);
  const validationError = validatePrivacyPolicy(merged, context.sharedCapabilities);
  if (validationError) {
    return { ok: false, status: 400, error: validationError };
  }

  try {
    const db = getDatabase();
    const nextContract = { ...context.contract, privacy: merged };
    const contractYaml = yaml.dump(nextContract);
    db.run('UPDATE groups SET contract_yaml = ? WHERE id = ?', [contractYaml, groupId]);
    db.save();
  } catch (err) {
    return { ok: false, status: 500, error: (err as Error).message };
  }

  return { ok: true, privacy: merged };
}
