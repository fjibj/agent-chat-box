// Privacy data classification types and v1 regex classification.

/** Data sensitivity levels, ordered from least to most sensitive. */
export type DataLevel = 'L1' | 'L2' | 'L3';

export const DATA_LEVELS: readonly DataLevel[] = ['L1', 'L2', 'L3'];

export const LEVEL_ORDER: Record<DataLevel, number> = {
  L1: 0,
  L2: 1,
  L3: 2,
};

/** Return true when value is a valid DataLevel. */
export function isDataLevel(value: unknown): value is DataLevel {
  return typeof value === 'string' && (DATA_LEVELS as readonly string[]).includes(value);
}

/** Pick the higher of two data levels. */
export function maxLevel(a: DataLevel, b: DataLevel): DataLevel {
  return LEVEL_ORDER[a] >= LEVEL_ORDER[b] ? a : b;
}

/** Recognised entity types (v1 auto-detects only the regex-detectable subset). */
export type EntityType =
  | 'PERSON'
  | 'PHONE'
  | 'ID_CARD'
  | 'BANK_CARD'
  | 'EMAIL'
  | 'ADDRESS'
  | 'API_KEY'
  | 'INTERNAL_URL';

export const ENTITY_TYPES: readonly EntityType[] = [
  'PERSON',
  'PHONE',
  'ID_CARD',
  'BANK_CARD',
  'EMAIL',
  'ADDRESS',
  'API_KEY',
  'INTERNAL_URL',
];

/** Entity types the v1 regex classifier can detect. */
export const DETECTABLE_ENTITY_TYPES: readonly EntityType[] = [
  'ID_CARD',
  'BANK_CARD',
  'API_KEY',
  'EMAIL',
  'PHONE',
];

/** Minimum data level implied by each entity type. */
export const ENTITY_LEVEL: Record<EntityType, DataLevel> = {
  ID_CARD: 'L3',
  BANK_CARD: 'L3',
  API_KEY: 'L3',
  PHONE: 'L2',
  EMAIL: 'L2',
  PERSON: 'L2',
  ADDRESS: 'L2',
  INTERNAL_URL: 'L2',
};

/** Return true when value is a valid EntityType. */
export function isEntityType(value: unknown): value is EntityType {
  return typeof value === 'string' && (ENTITY_TYPES as readonly string[]).includes(value);
}

/** A detected entity span. Raw text is intentionally not retained. */
export interface EntityHit {
  type: EntityType;
  start: number;
  end: number;
}

/** Result of classifying a piece of text. */
export interface ClassifyResult {
  level: DataLevel;
  taint: EntityType[];
  entity_counts: Partial<Record<EntityType, number>>;
}

/** One redaction applied to a message: the placeholder that replaced a hit, and its type. */
export interface PrivacyRedaction {
  placeholder: string;
  type: EntityType;
}

/** Privacy tag carried by messages. */
export interface PrivacyLabel {
  level: DataLevel;
  taint: EntityType[];
  redacted: boolean;
  /** Present only when redacted is true. */
  redactions?: PrivacyRedaction[];
  policyId: string;
}

/** Group contract privacy policy (schema version 1). */
export type OutboundMode = 'placeholder' | 'hash' | 'drop';
export type ModelTier = 'normal' | 'confidential' | 'local';

export const OUTBOUND_MODES: readonly OutboundMode[] = ['placeholder', 'hash', 'drop'];
export const MODEL_TIERS: readonly ModelTier[] = ['normal', 'confidential', 'local'];

export interface PrivacyOutboundPolicy {
  auto_redact: boolean;
  entities: EntityType[];
  mode: OutboundMode;
}

export interface PrivacyLoggingPolicy {
  store_content: boolean;
  store_metadata: boolean;
  retention_days: number;
}

export interface CapabilityLevel {
  name: string;
  max_level: DataLevel;
  min_trust: number;
}

export interface PrivacyPolicy {
  version: number;
  default_level: DataLevel;
  max_inbound_level: DataLevel;
  outbound: PrivacyOutboundPolicy;
  logging: PrivacyLoggingPolicy;
  model_tier: ModelTier;
  require_attestation: boolean;
  capability_levels: CapabilityLevel[];
}

// Entity detectors in priority order: longer / more specific entities first so
// that overlapping ranges (e.g. an 18-digit ID card inside digits) are claimed
// by the most specific type.
const ENTITY_DETECTORS: Array<{ type: EntityType; source: string; flags: string }> = [
  // 18-digit resident ID card (17 digits + digit or X)
  { type: 'ID_CARD', source: '(?<![0-9A-Za-z])\\d{17}[0-9Xx](?![0-9A-Za-z])', flags: 'g' },
  // 16-19 digit bank card number
  { type: 'BANK_CARD', source: '(?<![0-9A-Za-z])\\d{16,19}(?![0-9A-Za-z])', flags: 'g' },
  // API key: sk_ prefix followed by at least 16 alphanumeric characters
  { type: 'API_KEY', source: '(?<![A-Za-z0-9_])sk_[A-Za-z0-9]{16,}', flags: 'g' },
  // Email address
  {
    type: 'EMAIL',
    source: '(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
    flags: 'g',
  },
  // Mainland China mobile phone number
  { type: 'PHONE', source: '(?<!\\d)1[3-9]\\d{9}(?!\\d)', flags: 'g' },
];

/**
 * Detect entity spans in text.
 * Each character belongs to at most one hit; earlier (higher priority) types
 * claim their ranges first so overlapping spans are never double-counted.
 */
export function detectEntities(
  text: string,
  entities?: readonly EntityType[],
): EntityHit[] {
  const allowed = new Set<EntityType>(entities ?? DETECTABLE_ENTITY_TYPES);
  const claimed: Array<{ start: number; end: number }> = [];
  const hits: EntityHit[] = [];

  for (const detector of ENTITY_DETECTORS) {
    if (!allowed.has(detector.type)) continue;
    const re = new RegExp(detector.source, detector.flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      if (match[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      const start = match.index;
      const end = start + match[0].length;
      const overlaps = claimed.some((range) => start < range.end && end > range.start);
      if (overlaps) continue;
      claimed.push({ start, end });
      hits.push({ type: detector.type, start, end });
    }
  }

  hits.sort((a, b) => a.start - b.start);
  return hits;
}

/** Compute the data level implied by a set of entity types. */
export function levelForEntities(entities: readonly EntityType[]): DataLevel {
  let level: DataLevel = 'L1';
  for (const entity of entities) {
    level = maxLevel(level, ENTITY_LEVEL[entity]);
  }
  return level;
}

/**
 * Classify text into a data level plus taint labels and entity counts.
 * Raw matched text is never returned.
 */
export function classifyText(
  text: string,
  entities?: readonly EntityType[],
): ClassifyResult {
  const hits = detectEntities(text, entities);
  const counts: Partial<Record<EntityType, number>> = {};
  const taint: EntityType[] = [];
  let level: DataLevel = 'L1';

  for (const hit of hits) {
    counts[hit.type] = (counts[hit.type] ?? 0) + 1;
    if (!taint.includes(hit.type)) taint.push(hit.type);
    level = maxLevel(level, ENTITY_LEVEL[hit.type]);
  }

  return { level, taint, entity_counts: counts };
}
