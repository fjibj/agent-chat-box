import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GroupsPage } from './GroupsPage';

// IDSD Slice 9: capability_levels row editor inside the group privacy panel

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

const alpha = {
  id: 'g-1',
  name: 'Alpha',
  description: 'Alpha group',
  owner_team_id: 'team-default',
  members: [{ team_id: 'team-default', team_name: 'My Team', role: 'owner' }],
};

const contractResponse = { contract: { authorization: 'manual', trust_threshold: 0.5 } };

function basePolicy(capabilityLevels: unknown) {
  return {
    version: 1,
    default_level: 'L2',
    max_inbound_level: 'L3',
    outbound: { auto_redact: true, entities: ['PHONE'], mode: 'hash' },
    logging: { store_content: false, store_metadata: true, retention_days: 30 },
    model_tier: 'confidential',
    require_attestation: true,
    capability_levels: capabilityLevels,
  };
}

type FetchCall = { url: string; init?: RequestInit };

// Routes every endpoint GroupsPage calls; records calls for assertions.
function installFetchMock(options: {
  privacyResponse: { data: unknown; ok?: boolean };
  putResponse?: { data: unknown; ok?: boolean };
}): FetchCall[] {
  const calls: FetchCall[] = [];
  const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) } as Response);
  (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith('/api/groups?')) return ok([alpha]);
    if (url === '/api/groups/g-1/privacy') {
      if (init?.method === 'PUT') {
        const put = options.putResponse ?? { data: { success: true } };
        return Promise.resolve({ ok: put.ok !== false, json: () => Promise.resolve(put.data) } as Response);
      }
      const got = options.privacyResponse;
      return Promise.resolve({ ok: got.ok !== false, json: () => Promise.resolve(got.data) } as Response);
    }
    if (url === '/api/groups/g-1/contract') return ok(contractResponse);
    if (url === '/api/groups/g-1/reputation') return ok([]);
    if (url === '/api/groups/g-1') return ok(alpha);
    return ok([]);
  });
  return calls;
}

async function openPrivacyPanel() {
  await act(async () => {
    render(<GroupsPage />);
  });
  await waitFor(() => screen.getByText('Alpha'));
  const user = userEvent.setup();
  await user.click(screen.getByText('Alpha'));
  await waitFor(() => screen.getByText('Save Contract'));
  await user.click(screen.getByTestId('privacy-panel-toggle'));
  await waitFor(() => screen.getByTestId('privacy-default-level'));
  return user;
}

function putBody(calls: FetchCall[]) {
  const put = calls.find(call => call.url === '/api/groups/g-1/privacy' && call.init?.method === 'PUT');
  expect(put).toBeDefined();
  return JSON.parse(put!.init!.body as string);
}

describe('GroupsPage capability_levels editor', () => {
  it('does not render capability controls while the panel is collapsed', async () => {
    const calls = installFetchMock({
      privacyResponse: { data: { privacy: basePolicy([{ name: 'code', max_level: 'L2', min_trust: 0.5 }]) } },
    });

    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    const user = userEvent.setup();
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));

    expect(screen.queryByTestId('privacy-capability-add')).toBeNull();
    expect(screen.queryByTestId('privacy-capability-name-0')).toBeNull();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(calls.map(call => call.url)).not.toContain('/api/groups/g-1/privacy');
  });

  it('backfills rows, edits them, appends a row and submits on save', async () => {
    const calls = installFetchMock({
      privacyResponse: { data: { privacy: basePolicy([{ name: 'code', max_level: 'L2', min_trust: 0.5 }]) } },
      putResponse: { data: { success: true, privacy: basePolicy([]) } },
    });

    const user = await openPrivacyPanel();

    const name0 = screen.getByTestId('privacy-capability-name-0') as HTMLInputElement;
    const level0 = screen.getByTestId('privacy-capability-level-0') as HTMLSelectElement;
    const trust0 = screen.getByTestId('privacy-capability-trust-0') as HTMLInputElement;
    expect(name0.value).toBe('code');
    expect(level0.value).toBe('L2');
    expect(trust0.value).toBe('0.5');
    expect((screen.getByTestId('privacy-capability-level-0') as HTMLSelectElement).options).toHaveLength(3);

    await user.clear(trust0);
    await user.type(trust0, '0.8');

    await user.click(screen.getByTestId('privacy-capability-add'));
    const name1 = screen.getByTestId('privacy-capability-name-1') as HTMLInputElement;
    const level1 = screen.getByTestId('privacy-capability-level-1') as HTMLSelectElement;
    const trust1 = screen.getByTestId('privacy-capability-trust-1') as HTMLInputElement;
    // New rows start as { name: '', max_level: 'L1', min_trust: 0.5 }.
    expect(name1.value).toBe('');
    expect(level1.value).toBe('L1');
    expect(trust1.value).toBe('0.5');

    await user.type(name1, 'review');
    await user.selectOptions(level1, 'L3');
    await user.clear(trust1);
    await user.type(trust1, '0.9');

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved');
    });

    const body = putBody(calls);
    expect(body.privacy.capability_levels).toEqual([
      { name: 'code', max_level: 'L2', min_trust: 0.8 },
      { name: 'review', max_level: 'L3', min_trust: 0.9 },
    ]);
    expect(body.privacy.default_level).toBe('L2');
    expect(body.privacy.max_inbound_level).toBe('L3');
    expect(body.privacy.outbound).toEqual({ auto_redact: true, entities: ['PHONE'], mode: 'hash' });
    expect(body.privacy.logging).toEqual({ store_content: false, store_metadata: true, retention_days: 30 });
  });

  it('removes a row and shifts later indices down', async () => {
    const calls = installFetchMock({
      privacyResponse: {
        data: {
          privacy: basePolicy([
            { name: 'code', max_level: 'L2', min_trust: 0.5 },
            { name: 'review', max_level: 'L3', min_trust: 0.9 },
          ]),
        },
      },
    });

    const user = await openPrivacyPanel();
    expect(screen.getByTestId('privacy-capability-remove-0').textContent).toBe('Remove');

    await user.click(screen.getByTestId('privacy-capability-remove-0'));

    await waitFor(() => {
      expect(screen.queryByTestId('privacy-capability-name-1')).toBeNull();
    });
    expect((screen.getByTestId('privacy-capability-name-0') as HTMLInputElement).value).toBe('review');

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved');
    });

    expect(putBody(calls).privacy.capability_levels).toEqual([
      { name: 'review', max_level: 'L3', min_trust: 0.9 },
    ]);
  });

  it('drops unnamed rows, maps an empty trust to 0 and clamps trust into [0, 1]', async () => {
    const calls = installFetchMock({
      privacyResponse: { data: { privacy: basePolicy([{ name: 'code', max_level: 'L2', min_trust: 0.5 }]) } },
    });

    const user = await openPrivacyPanel();

    // Clamp above 1.
    const trust0 = screen.getByTestId('privacy-capability-trust-0') as HTMLInputElement;
    await user.clear(trust0);
    await user.type(trust0, '5');

    // Second row: named, trust cleared -> 0.
    await user.click(screen.getByTestId('privacy-capability-add'));
    await user.type(screen.getByTestId('privacy-capability-name-1'), 'review');
    const trust1 = screen.getByTestId('privacy-capability-trust-1') as HTMLInputElement;
    await user.clear(trust1);
    expect(trust1.value).toBe('');

    // Third row: left unnamed -> dropped.
    await user.click(screen.getByTestId('privacy-capability-add'));

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved');
    });

    expect(putBody(calls).privacy.capability_levels).toEqual([
      { name: 'code', max_level: 'L2', min_trust: 1 },
      { name: 'review', max_level: 'L1', min_trust: 0 },
    ]);
  });

  it('saves an empty array when no named rows exist', async () => {
    const calls = installFetchMock({
      privacyResponse: { data: { privacy: basePolicy([]) } },
    });

    const user = await openPrivacyPanel();

    expect(screen.queryByTestId('privacy-capability-name-0')).toBeNull();
    await user.click(screen.getByTestId('privacy-capability-add'));
    expect((screen.getByTestId('privacy-capability-name-0') as HTMLInputElement).value).toBe('');

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved');
    });

    const body = putBody(calls);
    expect(body.privacy.capability_levels).toEqual([]);
    expect(body.privacy.default_level).toBe('L2');
    expect(body.privacy.max_inbound_level).toBe('L3');
    expect(body.privacy.require_attestation).toBe(true);
  });

  it('shows an empty editor after a load failure and still refuses to PUT', async () => {
    const calls = installFetchMock({
      privacyResponse: { data: { error: 'Group not found' }, ok: false },
    });

    const user = await openPrivacyPanel();
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Failed to load privacy');
    });
    expect(screen.queryByTestId('privacy-capability-name-0')).toBeNull();

    await user.click(screen.getByTestId('privacy-save'));
    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Failed to save privacy');
    });
    expect(calls.some(call => call.init?.method === 'PUT')).toBe(false);
  });
});
