import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(): void {}
  close(): void {}
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  localStorage.setItem('acb-username', 'Tester');
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
  global.fetch = vi.fn().mockImplementation((url: string) => {
    const u = String(url);
    if (u.startsWith('/api/privacy/audit')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ records: [] }),
      } as Response);
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ messages: [], channels: [], records: [] }),
    } as Response);
  }) as never;
});

describe('privacy audit route and navigation', () => {
  it('nav has a Privacy link to /privacy which renders the Privacy Audit page', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(<App />);
    });

    const link = screen.getByRole('link', { name: 'Privacy' });
    expect(link.getAttribute('href')).toBe('/privacy');

    await user.click(link);

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Privacy Audit' })).toBeDefined());
    await waitFor(() => expect(screen.getByTestId('audit-empty')).toBeDefined());
  });
});
