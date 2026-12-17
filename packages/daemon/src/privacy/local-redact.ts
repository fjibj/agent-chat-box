import crypto from 'crypto';
import { classifyText, detectEntities } from '@agent-chat-box/shared';
import type { DataLevel, EntityType, OutboundMode, PrivacyRedaction } from '@agent-chat-box/shared';

/** Result of redacting locally: rewritten text, redactions, placeholder mapping and original classification. */
export interface LocalRedactResult {
  content: string;
  redactions: PrivacyRedaction[];
  /** placeholder -> raw value (never includes entries for dropped spans). */
  mapping: Record<string, string>;
  /** Data level of the original text (full detector set). */
  level: DataLevel;
  /** Taint labels of the original text (full detector set). */
  taint: EntityType[];
}

/** First 8 lowercase hex characters of sha256(raw). */
function hashEntity(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 8);
}

/**
 * Redact the requested entity types in text locally.
 * Mirrors the server redaction semantics: non-overlapping spans, longer/more specific entities win,
 * numbering per type in order of appearance for placeholders.
 */
export function redactLocal(
  text: string,
  entities: readonly EntityType[],
  mode: OutboundMode,
): LocalRedactResult {
  const classification = classifyText(text);
  const hits = detectEntities(text, entities);

  if (hits.length === 0) {
    return {
      content: text,
      redactions: [],
      mapping: {},
      level: classification.level,
      taint: classification.taint,
    };
  }

  const counters = new Map<EntityType, number>();
  const redactions: PrivacyRedaction[] = [];
  const mapping: Record<string, string> = {};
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
    if (placeholder.length > 0) mapping[placeholder] = raw;
    out += placeholder;
    cursor = hit.end;
    redactions.push({ placeholder, type: hit.type });
  }
  out += text.slice(cursor);

  return {
    content: out,
    redactions,
    mapping,
    level: classification.level,
    taint: classification.taint,
  };
}
