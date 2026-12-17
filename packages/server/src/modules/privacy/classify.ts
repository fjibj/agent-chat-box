// Classification helpers: the regex detectors live in the shared privacy module.
export {
  classifyText,
  detectEntities,
  levelForEntities,
  maxLevel,
  DETECTABLE_ENTITY_TYPES,
  ENTITY_LEVEL,
} from '@agent-chat-box/shared';
export type { ClassifyResult, EntityHit, EntityType } from '@agent-chat-box/shared';
