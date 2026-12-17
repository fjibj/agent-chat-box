import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MessageBubble } from '../components/MessageBubble';

const label = (level: 'L1' | 'L2' | 'L3', redacted = false) => ({
  level,
  taint: ['PHONE'] as const,
  redacted,
  policyId: 'g1',
});

function renderWithPrivacy(privacy: ReturnType<typeof label>, senderKind: 'human' | 'agent' = 'human') {
  return render(
    <MessageBubble
      senderId={senderKind === 'agent' ? 'a1' : 'h1'}
      senderName={senderKind === 'agent' ? 'Bot' : 'Alice'}
      senderKind={senderKind}
      content="电话 PHONE_1 请回电"
      timestamp={Date.now()}
      privacy={privacy as never}
    />,
  );
}

describe('privacy badge levels on message bubbles', () => {
  it('L1 renders a gray badge with text L1', () => {
    renderWithPrivacy(label('L1'));
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L1');
    expect(badge.getAttribute('data-level')).toBe('L1');
    expect(badge.className).toContain('bg-gray-600');
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });

  it('L2 renders a yellow badge', () => {
    renderWithPrivacy(label('L2'));
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L2');
    expect(badge.getAttribute('data-level')).toBe('L2');
    expect(badge.className).toContain('bg-yellow-600');
  });

  it('L3 renders a red badge', () => {
    renderWithPrivacy(label('L3'));
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L3');
    expect(badge.getAttribute('data-level')).toBe('L3');
    expect(badge.className).toContain('bg-red-600');
  });

  it('redacted label adds the redacted marker', () => {
    renderWithPrivacy(label('L2', true));
    const marker = screen.getByTestId('privacy-redacted');
    expect(marker.textContent).toContain('redacted');
  });

  it('agent bubbles show the badge as well, next to BOT', () => {
    renderWithPrivacy(label('L3'), 'agent');
    expect(screen.getByText('BOT')).toBeDefined();
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L3');
    expect(badge.className).toContain('bg-red-600');
  });
});
