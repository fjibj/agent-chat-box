/** Privacy mode vocabulary shared with the server runtime override. */
export type RuntimePrivacyMode = 'off' | 'observe' | 'enforce';

/** Result of syncing the server's runtime privacy mode override. */
export type RuntimeModeSyncResult =
  | {
      ok: true;
      runtime_mode: RuntimePrivacyMode | null;
      mode: RuntimePrivacyMode;
      source: 'runtime' | 'env';
    }
  | { ok: false; error: string };

let runtimeModeOverride: RuntimePrivacyMode | null = null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrivacyMode(value: unknown): value is RuntimePrivacyMode {
  return value === 'off' || value === 'observe' || value === 'enforce';
}

/** Normalize http(s):// or ws(s):// server URLs to an HTTP base without a trailing slash. */
function normalizeServerUrl(serverUrl: string): string {
  let base = serverUrl.trim();
  if (base.startsWith('ws://')) base = `http://${base.slice('ws://'.length)}`;
  else if (base.startsWith('wss://')) base = `https://${base.slice('wss://'.length)}`;
  return base.replace(/\/+$/, '');
}

/**
 * Fetch the server's runtime privacy mode override and cache it.
 * Only source === 'runtime' sets a local override; source === 'env' clears it.
 * Failures never throw and never touch the cache.
 */
export async function syncRuntimePrivacyMode(serverUrl: string): Promise<RuntimeModeSyncResult> {
  const base = normalizeServerUrl(serverUrl);
  const url = `${base}/api/privacy/mode`;

  let response: Response;
  try {
    response = await fetch(url, { method: 'GET' });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  if (!response.ok) {
    return { ok: false, error: `Failed to fetch privacy mode: ${response.status}` };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, error: 'Invalid privacy mode response' };
  }

  if (!isPlainObject(body) || !isPrivacyMode(body.mode)) {
    return { ok: false, error: 'Invalid privacy mode response' };
  }
  if (body.source !== 'runtime' && body.source !== 'env') {
    return { ok: false, error: 'Invalid privacy mode response' };
  }

  const mode = body.mode;
  const source = body.source;
  const runtimeMode = source === 'runtime' ? mode : null;
  runtimeModeOverride = runtimeMode;

  return { ok: true, runtime_mode: runtimeMode, mode, source };
}

/** Return the cached server runtime override, or null when absent. */
export function getRuntimePrivacyModeOverride(): RuntimePrivacyMode | null {
  return runtimeModeOverride;
}

/** Clear the cached server runtime override. */
export function clearRuntimePrivacyModeCache(): void {
  runtimeModeOverride = null;
}
