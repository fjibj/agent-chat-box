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
  body: unknown;
}

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data),
  } as Response);
}

let calls: Call[] = [];

function installFetch(putResponse: () => Promise<Response>) {
  calls = [];
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === '/api/groups?team_id=team-default') return respond([GROUP]);
    if (url === '/api/groups/g-1') return respond(GROUP);
    if (url === '/api/groups/g-1/contract') return respond({ contract: { authorization: 'manual', trust_threshold: 0.5 } });
    if (url === '/api/groups/g-1/reputation') return respond([]);
    if (url === '/api/groups/g-1/privacy' && method === 'GET') return respond({ privacy: POLICY });
    if (url === '/api/groups/g-1/privacy' && method === 'PUT') return putResponse();
    return respond({});
  }) as never;
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('group privacy panel', () => {
  it('is collapsed by default: no extra select, no privacy fetch, no second combobox', async () => {
    installFetch(() => respond({ success: true, privacy: POLICY }));
    const user = userEvent.setup();
    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));

    expect(screen.getByTestId('privacy-panel-toggle')).toBeDefined();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.queryByTestId('privacy-default-level')).toBeNull();
    expect(calls.some((c) => c.url.includes('/privacy'))).toBe(false);
  });

  it('loads the policy on first expand, saves edited fields and keeps the rest intact', async () => {
    installFetch(() => respond({ success: true, privacy: POLICY }));
    const user = userEvent.setup();
    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));

    await user.click(screen.getByTestId('privacy-panel-toggle'));

    await waitFor(() => expect(screen.getByTestId('privacy-default-level')).toBeDefined());
    expect(calls.filter((c) => c.method === 'GET' && c.url === '/api/groups/g-1/privacy')).toHaveLength(1);

    const defaultLevel = screen.getByTestId('privacy-default-level') as HTMLSelectElement;
    const maxInbound = screen.getByTestId('privacy-max-inbound-level') as HTMLSelectElement;
    const autoRedact = screen.getByTestId('privacy-auto-redact') as HTMLInputElement;
    const mode = screen.getByTestId('privacy-mode') as HTMLSelectElement;

    expect(defaultLevel.value).toBe('L2');
    expect(maxInbound.value).toBe('L3');
    expect(autoRedact.checked).toBe(true);
    expect(mode.value).toBe('hash');

    await user.selectOptions(defaultLevel, 'L3');
    await user.click(autoRedact);
    await user.selectOptions(mode, 'drop');
    await user.click(screen.getByTestId('privacy-save'));

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/groups/g-1/privacy')).toBe(true),
    );
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({
      privacy: {
        ...POLICY,
        default_level: 'L3',
        max_inbound_level: 'L3',
        outbound: { auto_redact: false, entities: ['PHONE'], mode: 'drop' },
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved'),
    );
  });
});
