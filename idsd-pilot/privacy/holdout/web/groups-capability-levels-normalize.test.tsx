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
  capability_levels: [{ name: 'code', max_level: 'L2', min_trust: 0.5 }],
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

describe('group privacy panel capability_levels normalization', () => {
  it('drops blank names, clamps min_trust to [0,1] and turns empty min_trust into 0', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));
    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => expect(screen.getByTestId('privacy-capability-name-0')).toBeDefined());

    // row 0: code, trust 5 → clamp to 1
    const trust0 = screen.getByTestId('privacy-capability-trust-0') as HTMLInputElement;
    await user.clear(trust0);
    await user.type(trust0, '5');

    // row 1: blank name → dropped
    await user.click(screen.getByTestId('privacy-capability-add'));
    await screen.findByTestId('privacy-capability-name-1');

    // row 2: ops with cleared trust → 0
    await user.click(screen.getByTestId('privacy-capability-add'));
    const name2 = await screen.findByTestId('privacy-capability-name-2');
    await user.type(name2, 'ops');
    const trust2 = screen.getByTestId('privacy-capability-trust-2') as HTMLInputElement;
    await user.clear(trust2);

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/groups/g-1/privacy')).toBe(true),
    );
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body.privacy.capability_levels).toEqual([
      { name: 'code', max_level: 'L2', min_trust: 1 },
      { name: 'ops', max_level: 'L1', min_trust: 0 },
    ]);
  });
});
