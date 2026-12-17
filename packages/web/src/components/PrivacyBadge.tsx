import type { DataLevel } from '@agent-chat-box/shared';

export interface PrivacyBadgeProps {
  level: DataLevel;
  redacted?: boolean;
}

// Level -> color token mapping for the data classification badge.
const LEVEL_COLOR: Record<DataLevel, string> = {
  L1: 'bg-gray-600',
  L2: 'bg-yellow-600',
  L3: 'bg-red-600',
};

const LEVEL_TITLE: Record<DataLevel, string> = {
  L1: 'Privacy level L1 (public data)',
  L2: 'Privacy level L2 (sensitive data)',
  L3: 'Privacy level L3 (highly sensitive data)',
};

export function PrivacyBadge({ level, redacted }: PrivacyBadgeProps) {
  return (
    <>
      <span
        data-testid="privacy-badge"
        data-level={level}
        title={LEVEL_TITLE[level]}
        className={`ml-1.5 inline-block text-[10px] px-1 py-0.5 rounded text-white ${LEVEL_COLOR[level]}`}
      >
        {level}
      </span>
      {redacted === true && (
        <span
          data-testid="privacy-redacted"
          title="Message content was redacted"
          className="ml-1 inline-block text-[10px] px-1 py-0.5 rounded bg-gray-500 text-gray-100"
        >
          redacted
        </span>
      )}
    </>
  );
}
