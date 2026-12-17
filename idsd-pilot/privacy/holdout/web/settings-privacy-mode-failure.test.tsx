import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPage } from '../pages/SettingsPage';

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (url === '/api/server-info') {
      return respond({ version: '0.3.0', name: 'acb', host: 'h', port: 3000, wsUrl: 'ws://h:3000/ws', daemonUrl: 'ws://h:3000/daemon/connect', dbPath: '/d', uptime: 10 });
    }
    if (url === '/api/machines') return respond({ machines: [] });
    if (url === '/api/federation/peers') return respond({ peers: [] });
    if (url === '/api/privacy/mode' && method === 'GET') {
      return respond({ mode: 'observe', source: 'env', env_mode: 'observe' });
    }
    if (url === '/api/privacy/mode' && method === 'PUT') {
      return respond({ error: 'Invalid privacy mode' }, false, 400);
    }
    return respond({});
  }) as never;
});

describe('SettingsPage privacy mode failure', () => {
  it('shows a failure status and keeps the selected value when PUT is rejected', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<SettingsPage />);
    });
    await waitFor(() => expect(screen.getByTestId('privacy-mode-select')).toBeDefined());

    await user.selectOptions(screen.getByTestId('privacy-mode-select'), 'enforce');
    await user.click(screen.getByTestId('privacy-mode-save'));

    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain(
        'Failed to save privacy mode',
      ),
    );
    expect((screen.getByTestId('privacy-mode-select') as HTMLSelectElement).value).toBe('enforce');
  });
});
