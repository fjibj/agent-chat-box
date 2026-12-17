import { classifyText } from '@agent-chat-box/shared';
import type { ClassifyResult } from '@agent-chat-box/shared';

/** Classify text locally with the shared full detector set; raw matches are never echoed. */
export function classifyLocal(text: string): ClassifyResult {
  return classifyText(text);
}
