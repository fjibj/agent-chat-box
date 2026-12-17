import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PrivacyAuditPage } from '../pages/PrivacyAuditPage';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('PrivacyAuditPage failure handling', () => {
  it('shows the error state when the audit request rejects', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('network down')) as never;
    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getByTestId('audit-error')).toBeDefined());
    expect(screen.getByTestId('audit-error').textContent).toContain('Failed to load privacy audit');
    expect(screen.queryAllByTestId('audit-row')).toHaveLength(0);
  });

  it('shows the error state when the audit request answers non-2xx', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'boom' }),
    } as Response) as never;
    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getByTestId('audit-error')).toBeDefined());
    expect(screen.getByTestId('audit-error').textContent).toContain('Failed to load privacy audit');
    expect(screen.queryAllByTestId('audit-row')).toHaveLength(0);
  });
});
