import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GroupsPage } from './GroupsPage';

// IDSD Slice 5: group privacy panel (collapsed by default, load on first expand, PUT on save)

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

type MockResponse = { data: unknown; ok?: boolean };

function mockFetchSequence(responses: MockResponse[]) {
  let idx = 0;
  (global.fetch as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const next = responses[idx++] ?? { data: [] };
    return Promise.resolve({
      json: () => Promise.resolve(next.data),
      ok: next.ok !== false,
    } as Response);
  });
}

const alpha = {
  id: 'g-1',
  name: 'Alpha',
  description: 'Alpha group',
  owner_team_id: 'team-default',
  members: [{ team_id: 'team-default', team_name: 'My Team', role: 'owner' }],
};

const alphaDetail = { ...alpha };

const privacyPolicy = {
  version: 1,
  default_level: 'L2',
  max_inbound_level: 'L3',
  outbound: { auto_redact: true, entities: ['PHONE', 'ID_CARD'], mode: 'hash' },
  logging: { store_content: false, store_metadata: true, retention_days: 30 },
  model_tier: 'confidential',
  require_attestation: true,
  capability_levels: [{ name: 'code', max_level: 'L2', min_trust: 0.4 }],
};

const contractResponse = { contract: { authorization: 'manual', trust_threshold: 0.5 } };

async function selectAlpha() {
  await act(async () => {
    render(<GroupsPage />);
  });
  await waitFor(() => screen.getByText('Alpha'));
  await userEvent.setup().click(screen.getByText('Alpha'));
  await waitFor(() => screen.getByText('Save Contract'));
}

describe('GroupsPage privacy panel', () => {
  it('is collapsed by default and does not fetch privacy until expanded', async () => {
    mockFetchSequence([
      { data: [alpha] }, // initial groups
      { data: alphaDetail }, // GET /api/groups/g-1
      { data: contractResponse }, // GET contract
      { data: [] }, // GET reputation
      { data: { privacy: privacyPolicy } }, // GET privacy (only after expand)
    ]);

    await selectAlpha();

    expect(screen.getByTestId('privacy-panel-toggle').textContent).toBe('Privacy');
    expect(screen.queryByTestId('privacy-default-level')).toBeNull();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    const urls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.map(call => call[0]);
    expect(urls).not.toContain('/api/groups/g-1/privacy');

    const user = userEvent.setup();
    await user.click(screen.getByTestId('privacy-panel-toggle'));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/groups/g-1/privacy');
    });
    await waitFor(() => {
      expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L2');
    });
    expect((screen.getByTestId('privacy-max-inbound-level') as HTMLSelectElement).value).toBe('L3');
    expect((screen.getByTestId('privacy-auto-redact') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('privacy-mode') as HTMLSelectElement).value).toBe('hash');
  });

  it('saves edited fields and preserves the rest of the loaded policy', async () => {
    mockFetchSequence([
      { data: [alpha] },
      { data: alphaDetail },
      { data: contractResponse },
      { data: [] },
      { data: { privacy: privacyPolicy } },
      { data: { success: true, privacy: privacyPolicy } },
    ]);

    await selectAlpha();
    const user = userEvent.setup();
    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => {
      expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L2');
    });

    await user.selectOptions(screen.getByTestId('privacy-default-level'), 'L3');
    await user.click(screen.getByTestId('privacy-auto-redact'));
    await user.selectOptions(screen.getByTestId('privacy-mode'), 'drop');
    await user.click(screen.getByTestId('privacy-save'));

    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Privacy saved');
    });

    const putCall = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.find(
      call => call[0] === '/api/groups/g-1/privacy' && call[1]?.method === 'PUT',
    );
    expect(putCall).toBeDefined();
    expect(putCall![1].headers).toEqual({ 'Content-Type': 'application/json' });
    const body = JSON.parse(putCall![1].body as string);
    expect(body.privacy.default_level).toBe('L3');
    expect(body.privacy.max_inbound_level).toBe('L3');
    expect(body.privacy.outbound.auto_redact).toBe(false);
    expect(body.privacy.outbound.mode).toBe('drop');
    expect(body.privacy.outbound.entities).toEqual(['PHONE', 'ID_CARD']);
    expect(body.privacy.capability_levels).toEqual(privacyPolicy.capability_levels);
    expect(body.privacy.logging).toEqual(privacyPolicy.logging);
    expect(body.privacy.version).toBe(1);
    expect(body.privacy.model_tier).toBe('confidential');
    expect(body.privacy.require_attestation).toBe(true);
  });

  it('reports a failed save without losing the edited values', async () => {
    mockFetchSequence([
      { data: [alpha] },
      { data: alphaDetail },
      { data: contractResponse },
      { data: [] },
      { data: { privacy: privacyPolicy } },
      { data: { error: 'rejected' }, ok: false },
    ]);

    await selectAlpha();
    const user = userEvent.setup();
    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => {
      expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L2');
    });

    await user.selectOptions(screen.getByTestId('privacy-default-level'), 'L3');
    await user.click(screen.getByTestId('privacy-save'));

    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Failed to save privacy');
    });
    expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L3');
  });

  it('reports a failed load', async () => {
    mockFetchSequence([
      { data: [alpha] },
      { data: alphaDetail },
      { data: contractResponse },
      { data: [] },
      { data: { error: 'Group not found' }, ok: false },
    ]);

    await selectAlpha();
    const user = userEvent.setup();
    await user.click(screen.getByTestId('privacy-panel-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('privacy-status').textContent).toContain('Failed to load privacy');
    });
  });

  it('resets the panel when another group is selected', async () => {
    const beta = { ...alpha, id: 'g-2', name: 'Beta', description: 'Beta group', members: [] };
    mockFetchSequence([
      { data: [alpha, beta] }, // initial groups
      { data: alphaDetail }, // GET g-1
      { data: contractResponse }, // GET g-1 contract
      { data: [] }, // GET g-1 reputation
      { data: { privacy: privacyPolicy } }, // GET g-1 privacy
      { data: beta }, // GET g-2
      { data: contractResponse }, // GET g-2 contract
      { data: [] }, // GET g-2 reputation
      { data: { privacy: { ...privacyPolicy, default_level: 'L1', max_inbound_level: 'L1', outbound: { ...privacyPolicy.outbound, auto_redact: false, mode: 'placeholder' } } } }, // GET g-2 privacy
    ]);

    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    const user = userEvent.setup();
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));
    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => {
      expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L2');
    });

    await user.click(screen.getByText('Beta'));
    await waitFor(() => screen.getByText('Beta group'));
    // Panel is collapsed again for the new group.
    expect(screen.queryByTestId('privacy-default-level')).toBeNull();

    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => {
      expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L1');
    });
    expect(global.fetch).toHaveBeenCalledWith('/api/groups/g-2/privacy');
  });
});
