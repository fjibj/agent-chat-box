import type { CapabilityLevel, DataLevel, ModelTier, PrivacyPolicy } from '@agent-chat-box/shared';

/** Result of syncing a group's privacy policy from the server. */
export type PolicySyncResult = { ok: true; policy: PrivacyPolicy } | { ok: false; error: string };

const policyCache = new Map<string, PrivacyPolicy>();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalize http(s):// or ws(s):// server URLs to an HTTP base without a trailing slash. */
function normalizeServerUrl(serverUrl: string): string {
  let base = serverUrl.trim();
  if (base.startsWith('ws://')) base = `http://${base.slice('ws://'.length)}`;
  else if (base.startsWith('wss://')) base = `https://${base.slice('wss://'.length)}`;
  return base.replace(/\/+$/, '');
}

/** Fill missing privacy fields from the defaults (mirrors server policy defaults). */
function fillPrivacyPolicy(raw: Record<string, unknown>): PrivacyPolicy {
  const base: PrivacyPolicy = {
    version: 1,
    default_level: 'L1',
    max_inbound_level: 'L1',
    outbound: { auto_redact: false, entities: [], mode: 'placeholder' },
    logging: { store_content: true, store_metadata: true, retention_days: 30 },
    model_tier: 'normal',
    require_attestation: false,
    capability_levels: [],
  };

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

/**
 * Fetch a group's privacy policy from the server and cache it by group id.
 * Returns the cached policy unless force is true; failures never throw and never touch the cache.
 */
export async function syncGroupPolicy(
  serverUrl: string,
  groupId: string,
  options?: { force?: boolean },
): Promise<PolicySyncResult> {
  const cached = policyCache.get(groupId);
  if (cached && !options?.force) return { ok: true, policy: cached };

  const base = normalizeServerUrl(serverUrl);
  const url = `${base}/api/groups/${encodeURIComponent(groupId)}/privacy`;

  let response: Response;
  try {
    response = await fetch(url, { method: 'GET' });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  if (!response.ok) {
    return { ok: false, error: `Failed to fetch group privacy policy: ${response.status}` };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  if (!isPlainObject(body) || !isPlainObject(body.privacy)) {
    return { ok: false, error: 'Invalid privacy policy response' };
  }

  const policy = fillPrivacyPolicy(body.privacy);
  policyCache.set(groupId, policy);
  return { ok: true, policy };
}

/** Return the cached policy for a group, or undefined when none is cached. */
export function getCachedGroupPolicy(groupId: string): PrivacyPolicy | undefined {
  return policyCache.get(groupId);
}

/** Clear every cached group privacy policy. */
export function clearPolicyCache(): void {
  policyCache.clear();
}
