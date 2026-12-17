import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WSMessage } from '@agent-chat-box/shared';
import { AuthorizationsPage } from './AuthorizationsPage';

// IDSD Slice 6: Privacy Approvals tab on the Authorizations page.

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
  localStorage.clear();
});

type MockResponse = { data: unknown; ok?: boolean };

function mockFetchByUrl(handler: (url: string, init?: RequestInit) => MockResponse) {
  (global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const next = handler(String(input), init);
      return Promise.resolve({
        ok: next.ok !== false,
        json: () => Promise.resolve(next.data),
      } as Response);
    },
  );
}

const approval = {
  authorization_request_id: 'ar-1',
  task_id: 'task-1',
  group_id: 'group-1',
  task_title: 'Privacy gated task',
  level: 'L3',
  reason: 'trust_below_min_trust',
  audit_id: 'audit-1',
  requesting_team_id: 'team-b',
  requesting_agent_id: 'agent-b',
  requires_team_id: 'team-default',
  status: 'pending',
  created_at: 100,
  expires_at: 200,
};

function callsMatching(fragment: string) {
  return (global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(call =>
    String(call[0]).includes(fragment),
  );
}

describe('AuthorizationsPage privacy approvals tab', () => {
  it('keeps the default tab on pending authorizations without fetching privacy approvals', async () => {
    mockFetchByUrl(url => {
      if (url.startsWith('/api/authorizations/pending')) return { data: [] };
      if (url.startsWith('/api/privacy/approvals')) return { data: { approvals: [approval] } };
      return { data: {} };
    });

    render(<AuthorizationsPage />);

    await waitFor(() => expect(callsMatching('/api/authorizations/pending').length).toBeGreaterThan(0));
    expect(screen.getByText('No pending authorization requests')).toBeDefined();
    expect(callsMatching('/api/privacy/approvals')).toHaveLength(0);

    const user = userEvent.setup();
    await user.click(screen.getByTestId('auth-tab-privacy'));

    await waitFor(() => expect(screen.getByTestId('privacy-approval-card')).toBeDefined());
    expect(
      (global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(
        call => String(call[0]) === '/api/privacy/approvals?team_id=team-default',
      ),
    ).toBe(true);
  });

  it('renders privacy approval cards and approves/rejects via the existing endpoints', async () => {
    mockFetchByUrl((url, init) => {
      if (url.startsWith('/api/authorizations/pending')) return { data: [] };
      if (url.startsWith('/api/privacy/approvals')) return { data: { approvals: [approval] } };
      if (url === '/api/authorizations/ar-1/approve' && init?.method === 'POST') {
        return { data: { success: true } };
      }
      if (url === '/api/authorizations/ar-1/reject' && init?.method === 'POST') {
        return { data: { success: true } };
      }
      return { data: {} };
    });

    const user = userEvent.setup();
    render(<AuthorizationsPage />);

    await user.click(screen.getByTestId('auth-tab-privacy'));
    await waitFor(() => expect(screen.getByTestId('privacy-approval-card')).toBeDefined());

    const card = screen.getByTestId('privacy-approval-card');
    expect(card.textContent).toContain('Privacy gated task');
    expect(screen.getByTestId('privacy-approval-level').textContent).toBe('L3');
    expect(screen.getByTestId('privacy-approval-reason').textContent).toBe('trust_below_min_trust');

    const approvalsBefore = callsMatching('/api/privacy/approvals').length;
    await user.click(card.querySelector('button') as HTMLButtonElement);

    await waitFor(() => {
      expect(
        (global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(
          call =>
            String(call[0]) === '/api/authorizations/ar-1/approve' &&
            (call[1] as RequestInit | undefined)?.method === 'POST',
        ),
      ).toBe(true);
      expect(callsMatching('/api/privacy/approvals').length).toBe(approvalsBefore + 1);
    });

    const approvalsBeforeReject = callsMatching('/api/privacy/approvals').length;
    const buttons = screen.getAllByText('Reject');
    await user.click(buttons[buttons.length - 1]);

    await waitFor(() => {
      expect(
        (global.fetch as ReturnType<typeof vi.fn>).mock.calls.some(
          call =>
            String(call[0]) === '/api/authorizations/ar-1/reject' &&
            (call[1] as RequestInit | undefined)?.method === 'POST',
        ),
      ).toBe(true);
      expect(callsMatching('/api/privacy/approvals').length).toBe(approvalsBeforeReject + 1);
    });
  });

  it('shows the empty state and refetches approvals on privacy.approval WS messages while on the tab', async () => {
    let approvalsBody: unknown[] = [];
    mockFetchByUrl(url => {
      if (url.startsWith('/api/authorizations/pending')) return { data: [] };
      if (url.startsWith('/api/privacy/approvals')) return { data: { approvals: approvalsBody } };
      return { data: {} };
    });

    const user = userEvent.setup();
    const { rerender } = render(<AuthorizationsPage wsMessages={[]} />);

    await user.click(screen.getByTestId('auth-tab-privacy'));
    await waitFor(() =>
      expect(screen.getByTestId('privacy-approvals-empty').textContent).toBe(
        'No pending privacy approvals',
      ),
    );

    const before = callsMatching('/api/privacy/approvals').length;
    approvalsBody = [approval];
    const wsMessage: WSMessage = {
      v: 1,
      type: 'privacy.approval',
      ts: Date.now(),
      data: {},
    };
    rerender(<AuthorizationsPage wsMessages={[wsMessage]} />);

    await waitFor(
      () => {
        expect(callsMatching('/api/privacy/approvals').length).toBe(before + 1);
        expect(screen.getByTestId('privacy-approval-card')).toBeDefined();
      },
      { timeout: 2000 },
    );
  });
});
