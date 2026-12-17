import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { PrivacyAuditPage } from '../pages/PrivacyAuditPage';

const REC_1 = {
  id: 'a1',
  ts: 1766000000,
  group_id: 'g-1',
  domain_id: null,
  task_id: null,
  channel: 'chat',
  actor_id: 'u1',
  actor_team_id: null,
  receiver_team_id: null,
  level: 'L2',
  decision: 'redact',
  reason: 'redacted_to_fit',
  entity_counts: { PHONE: 1 },
  payload_hash: 'abcdef0123456789abcdef0123456789',
  policy_id: 'g-1',
  attestation_id: null,
};

const REC_2 = {
  id: 'a2',
  ts: 1766000100,
  group_id: 'g-1',
  domain_id: null,
  task_id: 't1',
  channel: 'task',
  actor_id: 'a1',
  actor_team_id: 'team-b',
  receiver_team_id: null,
  level: 'L1',
  decision: 'allow',
  reason: null,
  entity_counts: {},
  payload_hash: null,
  policy_id: 'g-1',
  attestation_id: null,
};

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ records: [REC_1, REC_2] }),
  } as Response);
});

describe('PrivacyAuditPage listing', () => {
  it('fetches /api/privacy/audit on mount and renders one row per record', async () => {
    render(<PrivacyAuditPage />);

    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(2));
    const requested = (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) =>
      String(c[0]),
    );
    expect(requested).toContain('/api/privacy/audit');
    expect(requested.every((u) => !u.includes('decision='))).toBe(true);

    const rows = screen.getAllByTestId('audit-row');
    expect(rows[0].getAttribute('data-decision')).toBe('redact');
    expect(rows[0].getAttribute('data-level')).toBe('L2');
    expect(within(rows[0]).getByTestId('audit-level').textContent).toBe('L2');
    expect(within(rows[0]).getByTestId('audit-decision').textContent).toBe('redact');
    expect(within(rows[0]).getByTestId('audit-reason').textContent).toBe('redacted_to_fit');
    expect(within(rows[0]).getByTestId('audit-channel').textContent).toBe('chat');
    expect(within(rows[0]).getByTestId('audit-entities').textContent).toBe('PHONE:1');
    expect(within(rows[0]).getByTestId('audit-hash').textContent).toBe('abcdef01');

    expect(rows[1].getAttribute('data-decision')).toBe('allow');
    expect(within(rows[1]).getByTestId('audit-reason').textContent).toBe('-');
    expect(within(rows[1]).getByTestId('audit-entities').textContent).toBe('none');
    expect(within(rows[1]).getByTestId('audit-hash').textContent).toBe('-');
  });

  it('joins multiple entity counts with single spaces', async () => {
    const multi = {
      ...REC_1,
      entity_counts: { PHONE: 1, ID_CARD: 2 },
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ records: [multi] }),
    } as Response);

    render(<PrivacyAuditPage />);
    await waitFor(() => expect(screen.getAllByTestId('audit-row')).toHaveLength(1));
    expect(screen.getByTestId('audit-entities').textContent).toBe('PHONE:1 ID_CARD:2');
  });
});
