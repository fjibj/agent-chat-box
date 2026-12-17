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
  max_inbound_level: 'L2',
  outbound: { auto_redact: true, entities: ['PHONE'], mode: 'placeholder' },
  logging: { store_content: false, store_metadata: true, retention_days: 30 },
  model_tier: 'normal',
  require_attestation: false,
  capability_levels: [],
};

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (url === '/api/groups?team_id=team-default') return respond([GROUP]);
    if (url === '/api/groups/g-1') return respond(GROUP);
    if (url === '/api/groups/g-1/contract') return respond({ contract: { authorization: 'manual', trust_threshold: 0.5 } });
    if (url === '/api/groups/g-1/reputation') return respond([]);
    if (url === '/api/groups/g-1/privacy' && method === 'GET') return respond({ privacy: POLICY });
    if (url === '/api/groups/g-1/privacy' && method === 'PUT') {
      return respond({ error: 'privacy.version must be 1' }, false, 400);
    }
    return respond({});
  }) as never;
});

describe('group privacy panel save failure', () => {
  it('shows a failure status and keeps the edited values', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<GroupsPage />);
    });
    await waitFor(() => screen.getByText('Alpha'));
    await user.click(screen.getByText('Alpha'));
    await waitFor(() => screen.getByText('Save Contract'));

    await user.click(screen.getByTestId('privacy-panel-toggle'));
    await waitFor(() => expect(screen.getByTestId('privacy-default-level')).toBeDefined());

    const defaultLevel = screen.getByTestId('privacy-default-level') as HTMLSelectElement;
    await user.selectOptions(defaultLevel, 'L3');
    await user.click(screen.getByTestId('privacy-save'));

    await waitFor(() =>
      expect(screen.getByTestId('privacy-status').textContent).toContain('Failed to save privacy'),
    );
    expect((screen.getByTestId('privacy-default-level') as HTMLSelectElement).value).toBe('L3');
  });
});
