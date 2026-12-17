import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPage } from './SettingsPage';

// IDSD Slice 6: Settings privacy mode panel.

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

type MockResponse = { data: unknown; ok?: boolean };

function mockFetchByUrl(handler: (url: string, init?: RequestInit) => MockResponse) {
  (global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const next = handler(String(input), init);
      return Promise.resolve({
        ok: next.ok !== false,
        json: () => Promise.resolve(next.data),
      } as Response);
    },
  );
}

function modeCalls() {
  return (global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
    call => String(call[0]) === '/api/privacy/mode',
  );
}

describe('SettingsPage privacy block', () => {
  it('loads the current mode and source, saves a runtime mode and resets to env', async () => {
    mockFetchByUrl((url, init) => {
      if (url === '/api/privacy/mode') {
        const method = init?.method ?? 'GET';
        if (method === 'PUT') return { data: { mode: 'enforce', source: 'runtime', env_mode: 'observe' } };
        if (method === 'DELETE') return { data: { mode: 'observe', source: 'env', env_mode: 'observe' } };
        return { data: { mode: 'observe', source: 'env', env_mode: 'observe' } };
      }
      if (url === '/api/machines') return { data: { machines: [] } };
      if (url === '/api/federation/peers') return { data: { peers: [] } };
      return { data: {} };
    });

    await act(async () => {
      render(<SettingsPage />);
    });

    expect(screen.getByText('Privacy')).toBeDefined();
    const select = screen.getByTestId('privacy-mode-select') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('observe'));
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('env');

    const user = userEvent.setup();
    await user.selectOptions(select, 'enforce');
    await user.click(screen.getByTestId('privacy-mode-save'));

    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain('Privacy mode saved'),
    );
    expect(select.value).toBe('enforce');
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('runtime');

    const putCall = modeCalls().find(call => (call[1] as RequestInit | undefined)?.method === 'PUT');
    expect(putCall).toBeDefined();
    expect((putCall?.[1] as RequestInit).headers).toEqual({ 'Content-Type': 'application/json' });
    expect((putCall?.[1] as RequestInit).body).toBe('{"mode":"enforce"}');

    await user.click(screen.getByTestId('privacy-mode-reset'));

    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain(
        'Privacy mode reset to env',
      ),
    );
    expect(select.value).toBe('observe');
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('env');

    const deleteCall = modeCalls().find(
      call => (call[1] as RequestInit | undefined)?.method === 'DELETE',
    );
    expect(deleteCall).toBeDefined();
  });

  it('shows a failure message and keeps the selected value when saving fails', async () => {
    mockFetchByUrl((url, init) => {
      if (url === '/api/privacy/mode') {
        const method = init?.method ?? 'GET';
        if (method === 'PUT') return { data: { error: 'Invalid privacy mode' }, ok: false };
        return { data: { mode: 'observe', source: 'env', env_mode: 'observe' } };
      }
      if (url === '/api/machines') return { data: { machines: [] } };
      if (url === '/api/federation/peers') return { data: { peers: [] } };
      return { data: {} };
    });

    await act(async () => {
      render(<SettingsPage />);
    });

    const select = screen.getByTestId('privacy-mode-select') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('observe'));

    const user = userEvent.setup();
    await user.selectOptions(select, 'enforce');
    await user.click(screen.getByTestId('privacy-mode-save'));

    await waitFor(() =>
      expect(screen.getByTestId('privacy-mode-status').textContent).toContain(
        'Failed to save privacy mode',
      ),
    );
    expect(select.value).toBe('enforce');
    expect(screen.getByTestId('privacy-mode-source').textContent).toBe('env');
  });
});
