import { ok, fail } from './_lib.js';

export default async function () {
  const mod = await import('../../../../packages/shared/src/constants.js');
  const MSG = mod.MSG as Record<string, unknown>;
  if (MSG.PRIVACY_APPROVAL === 'privacy.approval') {
    return ok('MSG.PRIVACY_APPROVAL = privacy.approval');
  }
  return fail(`expected MSG.PRIVACY_APPROVAL === 'privacy.approval', got ${String(MSG.PRIVACY_APPROVAL)}`);
}
