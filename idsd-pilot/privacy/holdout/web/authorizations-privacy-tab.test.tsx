import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthorizationsPage } from '../pages/AuthorizationsPage';

const nowSec = Math.floor(Date.now() / 1000);

const PENDING = [
  {
    id: 'auth-p1',
    task_title: 'Pending task',
    task_description: 'Desc',
    agent_name: 'A1',
    agent_runtime: 'claude',
    requesting_team_id: 'team-b',
    group_id: 'g1',
    status: 'pending',
    created_at: nowSec - 10,
    expires_at: nowSec + 300,
  },
];

const APPROVAL = {
  authorization_request_id: 'ar-1',
  task_id: 't1',
  group_id: 'g1',
  task_title: 'Sensitive task',
  level: 'L3',
  reason: 'trust_below_min_trust',
  audit_id: 'a1',
  requesting_team_id: 'team-b',
  requesting_agent_id: 'ag1',
  requires_team_id: 'team-default',
  status: 'pending',
  created_at: nowSec - 5,
  expires_at: nowSec + 295,
};

interface Call {
  url: string;
  method: string;
}

let calls: Call[] = [];

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  calls = [];
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url: u, method });
    if (u.startsWith('/api/authorizations/pending')) return respond(PENDING);
    if (u.startsWith('/api/privacy/approvals')) return respond({ approvals: [APPROVAL] });
    if (u.startsWith('/api/resolve-names')) return respond({ names: {} });
    if (u.startsWith('/api/groups/g1/reputation')) return respond({ total_score: 1 });
    if (u === '/api/authorizations/ar-1/approve' && method === 'POST') {
      return respond({ success: true, status: 'approved' });
    }
    if (u === '/api/authorizations/ar-1/reject' && method === 'POST') {
      return respond({ success: true, status: 'rejected' });
    }
    return respond({});
  }) as never;
});

describe('AuthorizationsPage privacy approvals tab', () => {
  it('defaults to the authorizations tab and does not fetch privacy approvals', async () => {
    render(<AuthorizationsPage />);
    await waitFor(() => expect(screen.getByText('Pending task')).toBeDefined());
    expect(calls.some((c) => c.url.includes('/api/privacy/approvals'))).toBe(false);
    expect(screen.getByTestId('auth-tab-authorizations')).toBeDefined();
    expect(screen.getByTestId('auth-tab-privacy')).toBeDefined();
  });

  it('privacy tab fetches approvals with team_id and renders level and reason', async () => {
    const user = userEvent.setup();
    render(<AuthorizationsPage />);
    await waitFor(() => expect(screen.getByText('Pending task')).toBeDefined());

    await user.click(screen.getByTestId('auth-tab-privacy'));

    await waitFor(() => expect(screen.getByTestId('privacy-approval-card')).toBeDefined());
    expect(calls.some((c) => c.url === '/api/privacy/approvals?team_id=team-default' && c.method === 'GET')).toBe(true);

    const card = screen.getByTestId('privacy-approval-card');
    expect(within(card).getByText('Sensitive task')).toBeDefined();
    expect(within(card).getByTestId('privacy-approval-level').textContent).toBe('L3');
    expect(within(card).getByTestId('privacy-approval-reason').textContent).toBe('trust_below_min_trust');
  });

  it('Approve posts to the existing authorization endpoint and refetches approvals', async () => {
    const user = userEvent.setup();
    render(<AuthorizationsPage />);
    await waitFor(() => expect(screen.getByText('Pending task')).toBeDefined());
    await user.click(screen.getByTestId('auth-tab-privacy'));
    await waitFor(() => expect(screen.getByTestId('privacy-approval-card')).toBeDefined());

    const before = calls.filter((c) => c.url.includes('/api/privacy/approvals')).length;
    const card = screen.getByTestId('privacy-approval-card');
    await user.click(within(card).getByText('Approve'));

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/authorizations/ar-1/approve')).toBe(true),
    );
    await waitFor(() =>
      expect(calls.filter((c) => c.url.includes('/api/privacy/approvals')).length).toBeGreaterThan(before),
    );
  });

  it('Reject posts to the existing authorization endpoint', async () => {
    const user = userEvent.setup();
    render(<AuthorizationsPage />);
    await waitFor(() => expect(screen.getByText('Pending task')).toBeDefined());
    await user.click(screen.getByTestId('auth-tab-privacy'));
    await waitFor(() => expect(screen.getByTestId('privacy-approval-card')).toBeDefined());

    const card = screen.getByTestId('privacy-approval-card');
    await user.click(within(card).getByText('Reject'));

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/authorizations/ar-1/reject')).toBe(true),
    );
  });
});
