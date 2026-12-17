import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GroupsPage } from '../pages/GroupsPage';

const GROUP = {
  id: 'g-1',
  name: 'Alpha',
  description: 'Alpha group',
  owner_team_id: 'team-default',
  members: [],
};

const POLICY = {
  version: 1,
  default_level: 'L2',
  max_inbound_level: 'L3',
  outbound: { auto_redact: true, entities: ['PHONE'], mode: 'hash' },
  logging: { store_content: false, store_metadata: true, retention_days: 30 },
  model_tier: 'normal',
  require_attestation: false,
  capability_levels: [
    { name: 'code', max_level: 'L2', min_trust: 0.5 },
    { name: 'review', max_level: 'L3', min_trust: 0.8 },
  ],
};

interface Call {
  url: string;
  method: string;
  body: any;
}

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

let calls: Call[] = [];

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  calls = [];
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === '/api/groups?team_id=team-default') return respond([GROUP]);
    if (url === '/api/groups/g-1') return respond(GROUP);
    if (url === '/api/groups/g-1/contract') return respond({ contract: { authorization: 'manual', trust_threshold: 0.5 } });
    if (url === '/api/groups/g-1/reputation') return respond([]);
    if (url === '/api/groups/g-1/privacy' && method === 'GET') return respond({ privacy: POLICY });
    if (url === '/api/groups/g-1/privacy' && method === 'PUT') return respond({ success: true, privacy: POLICY });
    return respond({});
  }) as never;
});

describe('group privacy panel capability_levels remove', () => {
  it('removes the first row and shifts the remaining row to index 0', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));
    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => expect(screen.getByTestId('privacy-capability-name-0')).toBeDefined());

    expect((screen.getByTestId('privacy-capability-name-0') as HTMLInputElement).value).toBe('code');
    expect((screen.getByTestId('privacy-capability-name-1') as HTMLInputElement).value).toBe('review');

    await user.click(screen.getByTestId('privacy-capability-remove-0'));

    await waitFor(() => expect(screen.queryByTestId('privacy-capability-name-1')).toBeNull());
    const remaining = screen.getByTestId('privacy-capability-name-0') as HTMLInputElement;
    expect(remaining.value).toBe('review');
    expect((screen.getByTestId('privacy-capability-level-0') as HTMLSelectElement).value).toBe('L3');
    expect(Number((screen.getByTestId('privacy-capability-trust-0') as HTMLInputElement).value)).toBe(0.8);

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/groups/g-1/privacy')).toBe(true),
    );
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body.privacy.capability_levels).toEqual([
      { name: 'review', max_level: 'L3', min_trust: 0.8 },
    ]);
  });
});
