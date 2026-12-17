import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MessageBubble } from '../components/MessageBubble';
import { PrivacyBadge } from '../components/PrivacyBadge';

const label = { level: 'L3' as const, taint: ['ID_CARD'] as const, redacted: false, policyId: 'g1' };

describe('badge absence without a privacy label', () => {
  it('human bubble without privacy renders no badge', () => {
    render(
      <MessageBubble
        senderId="h1"
        senderName="Alice"
        senderKind="human"
        content="普通消息"
        timestamp={Date.now()}
      />,
    );
    expect(screen.getByText('普通消息')).toBeDefined();
    expect(screen.queryByTestId('privacy-badge')).toBeNull();
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });

  it('agent bubble without privacy renders no badge', () => {
    render(
      <MessageBubble
        senderId="a1"
        senderName="Bot"
        senderKind="agent"
        content="普通回复"
        timestamp={Date.now()}
      />,
    );
    expect(screen.queryByTestId('privacy-badge')).toBeNull();
  });

  it('system bubble never renders a badge even when privacy is passed', () => {
    render(
      <MessageBubble
        senderId="system"
        senderKind="system"
        content="系统提示"
        timestamp={Date.now()}
        privacy={label as never}
      />,
    );
    expect(screen.getByText('系统提示')).toBeDefined();
    expect(screen.queryByTestId('privacy-badge')).toBeNull();
  });

  it('PrivacyBadge without redacted renders only the level badge', () => {
    render(<PrivacyBadge level="L1" />);
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L1');
    expect(badge.className).toContain('bg-gray-600');
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });
});
