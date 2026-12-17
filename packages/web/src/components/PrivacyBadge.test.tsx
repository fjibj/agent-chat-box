import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PrivacyBadge } from './PrivacyBadge';

// IDSD Slice 5: message-level privacy badge

describe('PrivacyBadge', () => {
  it('renders L1 with gray token', () => {
    render(<PrivacyBadge level="L1" />);
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L1');
    expect(badge.getAttribute('data-level')).toBe('L1');
    expect(badge.className).toContain('bg-gray-600');
    expect(badge.getAttribute('title')).toBeTruthy();
  });

  it('renders L2 with yellow token', () => {
    render(<PrivacyBadge level="L2" />);
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L2');
    expect(badge.className).toContain('bg-yellow-600');
  });

  it('renders L3 with red token', () => {
    render(<PrivacyBadge level="L3" />);
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L3');
    expect(badge.className).toContain('bg-red-600');
  });

  it('renders redacted marker when redacted is true', () => {
    render(<PrivacyBadge level="L2" redacted={true} />);
    const redacted = screen.getByTestId('privacy-redacted');
    expect(redacted.textContent).toBe('redacted');
    expect(screen.getByTestId('privacy-badge').textContent).toBe('L2');
  });

  it('omits redacted marker when redacted is false or missing', () => {
    const { rerender } = render(<PrivacyBadge level="L2" redacted={false} />);
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();

    rerender(<PrivacyBadge level="L2" />);
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });
});
