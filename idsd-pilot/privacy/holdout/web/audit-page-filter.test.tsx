import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PrivacyAuditPage } from '../pages/PrivacyAuditPage';

function record(id: string, decision: string, level: string) {
  return {
    id,
    ts: 1766000000,
    group_id: 'g-1',
    domain_id: null,
    task_id: null,
    channel: 'chat',
    actor_id: 'u1',
    actor_team_id: null,
    receiver_team_id: null,
    level,
    decision,
    reason: 'some_reason',
    entity_counts: { PHONE: 1 },
    payload_hash: 'abcdef0123456789',
    policy_id: 'g-1',
    attestation_id: null,
  };
}

const ALLOW = record('a1', 'allow', 'L1');
const DENY = record('a2', 'deny', 'L3');

let urls: string[] = [];

function respond(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  urls = [];
  global.fetch = vi.fn().mockImplementation((url: string) => {
    urls.push(String(url));
    if (String(url).includes('decision=deny')) return respond({ records: [DENY] });
    return respond({ records: [ALLOW, DENY] });
  }) as never;
});

describe('PrivacyAuditPage filter and refresh', () => {
  it('refetches with ?decision= when the filter changes, and without it for all', async () => {
    const user = userEvent.setup();
    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));

    const filter = screen.getByTestId('audit-decision-filter') as HTMLSelectElement;
    expect(filter.value).toBe('all');

    await user.selectOptions(filter, 'deny');

    await waitFor(() => expect(urls).toContain('/api/privacy/audit?decision=deny'));
    await waitFor(() => {
      const rows = screen.getAllByTestId('audit-row');
      expect(rows).toHaveLength(1);
      expect(rows[0].getAttribute('data-decision')).toBe('deny');
    });

    const before = urls.length;
    await user.selectOptions(filter, 'all');
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));
    expect(urls.slice(before).some((u) => !u.includes('decision='))).toBe(true);
  });

  it('Refresh button refetches with the current filter', async () => {
    const user = userEvent.setup();
    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));

    await user.selectOptions(screen.getByTestId('audit-decision-filter'), 'deny');
    await waitFor(() => expect(urls).toContain('/api/privacy/audit?decision=deny'));

    const before = urls.length;
    await user.click(screen.getByTestId('audit-refresh'));
    await waitFor(() => expect(urls.length).toBeGreaterThan(before));
    expect(urls[urls.length - 1]).toContain('decision=deny');
  });
});
