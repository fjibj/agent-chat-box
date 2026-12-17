import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthorizationsPage } from '../pages/AuthorizationsPage';

let calls: string[] = [];

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  calls = [];
  global.fetch = vi.fn().mockImplementation((url: string) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('/api/authorizations/pending')) return respond([]);
    if (u.startsWith('/api/privacy/approvals')) return respond({ approvals: [] });
    if (u.startsWith('/api/resolve-names')) return respond({ names: {} });
    return respond({});
  }) as never;
});

describe('AuthorizationsPage privacy approvals empty state and WS refresh', () => {
  it('shows the empty state and refetches approvals when privacy.approval arrives', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<AuthorizationsPage wsMessages={[]} />);

    await user.click(screen.getByTestId('auth-tab-privacy'));

    await waitFor(() => expect(screen.getByTestId('privacy-approvals-empty')).toBeDefined());
    expect(screen.getByTestId('privacy-approvals-empty').textContent).toContain(
      'No pending privacy approvals',
    );

    const before = calls.filter((u) => u.startsWith('/api/privacy/approvals')).length;
    expect(before).toBeGreaterThan(0);

    const wsMessages = [
      {
        v: 1,
        type: 'privacy.approval',
        ts: Date.now(),
        data: {
          auditId: 'a1',
          groupId: 'g1',
          taskId: 't1',
          authorizationRequestId: 'ar-1',
          requiresTeamId: 'team-default',
          requestingTeamId: 'team-b',
          level: 'L3',
        },
      },
    ];
    rerender(<AuthorizationsPage wsMessages={wsMessages as never} />);

    await waitFor(
      () =>
        expect(calls.filter((u) => u.startsWith('/api/privacy/approvals')).length).toBeGreaterThan(
          before,
        ),
      { timeout: 3000 },
    );
  });
});
