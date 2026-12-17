import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PrivacyAuditPage } from './PrivacyAuditPage';
import App from '../App';

// IDSD Slice 5: privacy audit page (list / filter / empty / error) and /privacy route

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

const records = [
  {
    id: 'a-1',
    ts: 10,
    group_id: 'g-1',
    domain_id: null,
    task_id: null,
    channel: 'chat',
    actor_id: null,
    actor_team_id: null,
    receiver_team_id: null,
    level: 'L3',
    decision: 'deny',
    reason: 'max inbound level exceeded',
    entity_counts: { PHONE: 1, ID_CARD: 2 },
    payload_hash: 'abcdef1234567890',
    policy_id: 'g-1',
    attestation_id: null,
  },
  {
    id: 'a-2',
    ts: 9,
    group_id: 'g-1',
    domain_id: null,
    task_id: null,
    channel: 'tool',
    actor_id: null,
    actor_team_id: null,
    receiver_team_id: null,
    level: 'L1',
    decision: 'allow',
    reason: null,
    entity_counts: {},
    payload_hash: null,
    policy_id: 'g-1',
    attestation_id: null,
  },
];

function mockFetchByUrl(handler: (url: string) => { data: unknown; ok?: boolean }) {
  (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL) => {
    const next = handler(String(input));
    return Promise.resolve({
      ok: next.ok !== false,
      json: () => Promise.resolve(next.data),
    } as Response);
  });
}

describe('PrivacyAuditPage', () => {
  it('lists audit records with all fields formatted', async () => {
    mockFetchByUrl(() => ({ data: { records } }));

    await act(async () => {
      render(<PrivacyAuditPage />);
    });

    expect(screen.getByText('Privacy Audit')).toBeDefined();
    expect(global.fetch).toHaveBeenCalledWith('/api/privacy/audit');

    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));

    const rows = screen.getAllByTestId('audit-row');
    expect(rows[0].getAttribute('data-decision')).toBe('deny');
    expect(rows[0].getAttribute('data-level')).toBe('L3');
    expect(rows[0].querySelector('[data-testid="audit-level"]')?.textContent).toBe('L3');
    expect(rows[0].querySelector('[data-testid="audit-decision"]')?.textContent).toBe('deny');
    expect(rows[0].querySelector('[data-testid="audit-reason"]')?.textContent).toBe('max inbound level exceeded');
    expect(rows[0].querySelector('[data-testid="audit-channel"]')?.textContent).toBe('chat');
    expect(rows[0].querySelector('[data-testid="audit-entities"]')?.textContent).toBe('PHONE:1 ID_CARD:2');
    expect(rows[0].querySelector('[data-testid="audit-hash"]')?.textContent).toBe('abcdef12');

    expect(rows[1].querySelector('[data-testid="audit-reason"]')?.textContent).toBe('-');
    expect(rows[1].querySelector('[data-testid="audit-entities"]')?.textContent).toBe('none');
    expect(rows[1].querySelector('[data-testid="audit-hash"]')?.textContent).toBe('-');
  });

  it('filters by decision and refreshes with the current filter', async () => {
    const denyOnly = records.filter(record => record.decision === 'deny');
    mockFetchByUrl(url => {
      if (url === '/api/privacy/audit?decision=deny') return { data: { records: denyOnly } };
      return { data: { records } };
    });

    await act(async () => {
      render(<PrivacyAuditPage />);
    });
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));

    const user = userEvent.setup();
    const filter = screen.getByTestId('audit-decision-filter');
    await user.selectOptions(filter, 'deny');

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/privacy/audit?decision=deny');
      expect(screen.getAllByTestId('audit-row')).toHaveLength(1);
    });
    expect(screen.getByTestId('audit-row').getAttribute('data-decision')).toBe('deny');

    await user.selectOptions(filter, 'all');
    await waitFor(() => {
      expect(screen.getAllByTestId('audit-row')).toHaveLength(2);
    });
    expect(global.fetch).toHaveBeenLastCalledWith('/api/privacy/audit');

    const callsBeforeRefresh = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.length;
    await user.click(screen.getByTestId('audit-refresh'));
    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBeforeRefresh + 1);
    });
    expect(global.fetch).toHaveBeenLastCalledWith('/api/privacy/audit');
  });

  it('shows the empty state when there are no records', async () => {
    mockFetchByUrl(() => ({ data: { records: [] } }));

    await act(async () => {
      render(<PrivacyAuditPage />);
    });

    await waitFor(() => expect(screen.getByTestId('audit-empty').textContent).toBe('No privacy audit records'));
    expect(screen.queryAllByTestId('audit-row')).toHaveLength(0);
  });

  it('shows the error state when the request fails', async () => {
    mockFetchByUrl(() => ({ data: { error: 'boom' }, ok: false }));

    await act(async () => {
      render(<PrivacyAuditPage />);
    });

    await waitFor(() => expect(screen.getByTestId('audit-error').textContent).toBe('Failed to load privacy audit'));
    expect(screen.queryByTestId('audit-empty')).toBeNull();
    expect(screen.queryAllByTestId('audit-row')).toHaveLength(0);
  });

  it('shows the error state when fetch throws', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network down'));

    await act(async () => {
      render(<PrivacyAuditPage />);
    });

    await waitFor(() => expect(screen.getByTestId('audit-error')).toBeDefined());
  });
});

describe('App /privacy route and navigation', () => {
  class FakeWebSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    close() {
      this.readyState = 3;
    }
    send() {}
  }

  beforeEach(() => {
    global.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
    localStorage.setItem('acb-username', 'Tester');
  });

  it('navigates to Privacy Audit from the Privacy nav link', async () => {
    mockFetchByUrl(url => {
      if (url === '/api/privacy/audit') return { data: { records } };
      if (url === '/api/channels') return { data: { channels: [] } };
      return { data: {} };
    });

    await act(async () => {
      render(<App />);
    });

    const link = screen.getByRole('link', { name: 'Privacy' });
    expect(link.getAttribute('href')).toBe('/privacy');

    const user = userEvent.setup();
    await user.click(link);

    await waitFor(() => expect(screen.getByText('Privacy Audit')).toBeDefined());
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));
  });
});
