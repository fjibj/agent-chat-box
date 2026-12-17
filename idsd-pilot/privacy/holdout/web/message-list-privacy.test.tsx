import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MessageList } from '../components/MessageList';

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

describe('MessageList passes privacy labels to bubbles', () => {
  it('history messages carry their privacy label to the badge', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          messages: [
            {
              id: 'm1',
              channelId: 'c1',
              senderId: 'h1',
              senderName: 'Alice',
              senderKind: 'human',
              content: '历史消息带标签',
              createdAt: 1766000000000,
              privacy: { level: 'L3', taint: ['ID_CARD'], redacted: true, policyId: 'g1' },
            },
            {
              id: 'm2',
              channelId: 'c1',
              senderId: 'a1',
              senderName: 'Bot',
              senderKind: 'agent',
              content: '历史消息没有标签',
              createdAt: 1766000001000,
            },
          ],
        }),
    } as Response);

    render(<MessageList channelId="c1" wsMessages={[]} />);

    await waitFor(() => expect(screen.getByText('历史消息带标签')).toBeDefined());

    const badges = screen.getAllByTestId('privacy-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe('L3');
    expect(badges[0].className).toContain('bg-red-600');
    expect(screen.getByTestId('privacy-redacted').textContent).toContain('redacted');
  });

  it('websocket message.new payloads carry their privacy label too', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ messages: [] }),
    } as Response);

    const wsMessages = [
      {
        v: 1,
        type: 'message.new',
        ts: Date.now(),
        data: {
          message: {
            id: 'm9',
            channelId: 'c1',
            senderId: 'a1',
            senderName: 'Bot',
            senderKind: 'agent',
            content: '实时消息带标签',
            createdAt: Date.now(),
            privacy: { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' },
          },
        },
      },
    ];

    render(<MessageList channelId="c1" wsMessages={wsMessages as never} />);

    await waitFor(() => expect(screen.getByText('实时消息带标签')).toBeDefined());

    const badges = screen.getAllByTestId('privacy-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe('L2');
    expect(badges[0].className).toContain('bg-yellow-600');
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });
});
