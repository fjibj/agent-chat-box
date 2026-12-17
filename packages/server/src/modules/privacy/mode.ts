import { getDatabase } from '../../db/index.js';

/** Runtime privacy gate mode vocabulary. */
export type PrivacyMode = 'off' | 'observe' | 'enforce';

const RUNTIME_MODE_KEY = 'mode';

/** Type guard for the privacy mode vocabulary. */
export function isPrivacyMode(value: unknown): value is PrivacyMode {
  return value === 'off' || value === 'observe' || value === 'enforce';
}

/** Read the baseline privacy mode from PRIVACY_MODE (off / enforce, else observe). */
export function getEnvPrivacyMode(): PrivacyMode {
  const raw = (process.env.PRIVACY_MODE || '').trim().toLowerCase();
  if (raw === 'off') return 'off';
  if (raw === 'enforce') return 'enforce';
  return 'observe';
}

/** Read the runtime override from privacy_settings; null when absent or unreadable. */
export function getRuntimePrivacyMode(): PrivacyMode | null {
  try {
    const db = getDatabase();
    const stmt = db.prepare('SELECT value FROM privacy_settings WHERE key = ?');
    stmt.bind([RUNTIME_MODE_KEY]);
    if (!stmt.step()) {
      stmt.free();
      return null;
    }
    const row = stmt.getAsObject() as { value: string };
    stmt.free();
    return isPrivacyMode(row.value) ? row.value : null;
  } catch {
    return null;
  }
}

/** Effective privacy mode: runtime override when set, otherwise the env baseline. */
export function getEffectivePrivacyMode(): PrivacyMode {
  return getRuntimePrivacyMode() ?? getEnvPrivacyMode();
}

/** Effective mode plus where it came from and the env baseline. */
export function getPrivacyModeState(): {
  mode: PrivacyMode;
  source: 'runtime' | 'env';
  env_mode: PrivacyMode;
} {
  const envMode = getEnvPrivacyMode();
  const runtimeMode = getRuntimePrivacyMode();
  if (runtimeMode !== null) {
    return { mode: runtimeMode, source: 'runtime', env_mode: envMode };
  }
  return { mode: envMode, source: 'env', env_mode: envMode };
}

/** Persist the runtime override in privacy_settings (key='mode'). */
export function setRuntimePrivacyMode(mode: PrivacyMode): void {
  const db = getDatabase();
  const now = Math.floor(Date.now() / 1000);
  db.run(
    `INSERT INTO privacy_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [RUNTIME_MODE_KEY, mode, now],
  );
  db.save();
}

/** Remove the runtime override so the env baseline applies again. */
export function clearRuntimePrivacyMode(): void {
  const db = getDatabase();
  db.run('DELETE FROM privacy_settings WHERE key = ?', [RUNTIME_MODE_KEY]);
  db.save();
}
