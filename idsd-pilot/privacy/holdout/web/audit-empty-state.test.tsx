import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PrivacyAuditPage } from '../pages/PrivacyAuditPage';

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ records: [] }),
  } as Response) as never;
});

describe('PrivacyAuditPage empty state', () => {
  it('shows the empty state message and no rows when there are no records', async () => {
    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getByTestId('audit-empty')).toBeDefined());
    expect(screen.getByTestId('audit-empty').textContent).toContain('No privacy audit records');
    expect(screen.queryAllByTestId('audit-row')).toHaveLength(0);
    expect(screen.queryByTestId('audit-error')).toBeNull();
  });
});
