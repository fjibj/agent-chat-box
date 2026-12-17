import crypto from 'crypto';
import { detectEntities } from '@agent-chat-box/shared';
import type { EntityType, OutboundMode, PrivacyRedaction } from '@agent-chat-box/shared';

/** Result of redacting a piece of text: the rewritten text plus the redaction list. */
export interface RedactResult {
  content: string;
  redactions: PrivacyRedaction[];
}

/** First 8 lowercase hex characters of sha256(raw). */
function hashEntity(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 8);
}

/**
 * Replace hits of the listed entity types in text.
 * Only the requested entity types are detected and replaced; spans never overlap
 * and longer / more specific types win (same detector priority as classification).
 *
 * - placeholder: `<TYPE>_<n>`, numbering per type in order of appearance
 * - hash: `<TYPE>_<first 8 hex of sha256(raw)>`
 * - drop: the hit is removed (empty replacement)
 */
export function redactText(
  text: string,
  entities: readonly EntityType[],
  mode: OutboundMode,
): RedactResult {
  const hits = detectEntities(text, entities);
  if (hits.length === 0) return { content: text, redactions: [] };

  const counters = new Map<EntityType, number>();
  const redactions: PrivacyRedaction[] = [];
  let out = '';
  let cursor = 0;

  for (const hit of hits) {
    out += text.slice(cursor, hit.start);
    const raw = text.slice(hit.start, hit.end);
    let placeholder = '';
    if (mode === 'placeholder') {
      const next = (counters.get(hit.type) ?? 0) + 1;
      counters.set(hit.type, next);
      placeholder = `${hit.type}_${next}`;
    } else if (mode === 'hash') {
      placeholder = `${hit.type}_${hashEntity(raw)}`;
    }
    out += placeholder;
    cursor = hit.end;
    redactions.push({ placeholder, type: hit.type });
  }
  out += text.slice(cursor);

  return { content: out, redactions };
}
