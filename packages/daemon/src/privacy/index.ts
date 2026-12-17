export { RedactionVault } from './vault.js';
export { classifyLocal } from './local-classify.js';
export { redactLocal } from './local-redact.js';
export type { LocalRedactResult } from './local-redact.js';
export { syncGroupPolicy, getCachedGroupPolicy, clearPolicyCache } from './policy-sync.js';
export type { PolicySyncResult } from './policy-sync.js';
export { DaemonPrivacyGuard, getDaemonPrivacyMode } from './guard.js';
export type { DaemonPrivacyMode, PrepareOutboundInput, PreparedOutbound } from './guard.js';
export {
  syncRuntimePrivacyMode,
  getRuntimePrivacyModeOverride,
  clearRuntimePrivacyModeCache,
} from './runtime-mode.js';
export type { RuntimePrivacyMode, RuntimeModeSyncResult } from './runtime-mode.js';
