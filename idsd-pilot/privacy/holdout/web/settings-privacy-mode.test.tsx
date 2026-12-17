import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPage } from '../pages/SettingsPage';

interface Call {
  url: string;
  method: string;
  body: unknown;
}

let calls: Call[] = [];

function respond(data: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  vi.restoreAllMocks();
  calls = [];
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === '/api/server-info') {
      return respond({ version: '0.3.0', name: 'acb', host: 'h', port: 3000, wsUrl: 'ws://h:3000/ws', daemonUrl: 'ws://h:3000/daemon/connect', dbPath: '/d', uptime: 10 });
    }
    if (url === '/api/machines') return respond({ machines: [] });
    if (url === '/api/federation/peers') return respond({ peers: [] });
    if (url === '/api/privacy/mode' && method === 'GET') {
      return respond({ mode: 'observe', source: 'env', env_mode: 'observe' });
    }
    if (url === '/api/privacy/mode' && method === 'PUT') {
      const mode = (JSON.parse(String(init?.body)) as { mode: string }).mode;
      return respond({ mode, source: 'runtime', env_mode: 'observe' });
    }
    if (url === '/api/privacy/mode' && method === 'DELETE') {
      return respond({ mode: 'observe', source: 'env', env_mode: 'observe' });
    }
    return respond({});
  }) as never;
});

describe('SettingsPage privacy mode section', () => {
  it('loads the current mode, saves a runtime override and resets to env', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<SettingsPage />);
    });

    await waitFor(() => expect(screen.getByTestId('privacy-mode-select')).toBeDefined());
    const select = screen.getByTestId('privacy-mode-select') as HTMLSelectElement;
    expect(select.value).toBe('observe');
    await waitFor(() => expect(screen.getByTestId('privacy-mode-source').textContent).toBe('env'));

    await user.selectOptions(select, 'enforce');
    await user.click(screen.getByTestId('privacy-mode-save'));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.url === '/api/privacy/mode');
      expect(put).toBeDefined();
      expect(put!.body).toEqual({ mode: 'enforce' });
    });
    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain('Privacy mode saved'),
    );
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('runtime');
    expect((screen.getByTestId('privacy-mode-select') as HTMLSelectElement).value).toBe('enforce');

    await user.click(screen.getByTestId('privacy-mode-reset'));

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/privacy/mode')).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain(
        'Privacy mode reset to env',
      ),
    );
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('env');
    expect((screen.getByTestId('privacy-mode-select') as HTMLSelectElement).value).toBe('observe');
  });
});
