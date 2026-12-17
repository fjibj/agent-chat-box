import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import type { PrivacyLabel, WSMessage } from '@agent-chat-box/shared';
import { MessageBubble } from './MessageBubble';
import { MessageList } from './MessageList';

// IDSD Slice 5: privacy labels on message bubbles and passthrough in MessageList

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

const l2Label: PrivacyLabel = { level: 'L2', taint: ['PHONE'], redacted: false, policyId: 'g1' };
const l3Redacted: PrivacyLabel = {
  level: 'L3',
  taint: ['ID_CARD'],
  redacted: true,
  redactions: [{ placeholder: '[ID_CARD_1]', type: 'ID_CARD' }],
  policyId: 'g1',
};

describe('MessageBubble privacy badge', () => {
  it('shows the badge for a human message with a privacy label', () => {
    render(
      <MessageBubble
        senderId="user-1"
        senderName="Alice"
        senderKind="human"
        content="call me"
        timestamp={Date.now()}
        privacy={l2Label}
      />,
    );
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L2');
    expect(badge.className).toContain('bg-yellow-600');
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });

  it('shows the badge and redacted marker for an agent message', () => {
    render(
      <MessageBubble
        senderId="agent-1"
        senderName="TestBot"
        senderKind="agent"
        content="[ID_CARD_1]"
        timestamp={Date.now()}
        privacy={l3Redacted}
      />,
    );
    expect(screen.getByText('BOT')).toBeDefined();
    const badge = screen.getByTestId('privacy-badge');
    expect(badge.textContent).toBe('L3');
    expect(badge.className).toContain('bg-red-600');
    expect(screen.getByTestId('privacy-redacted').textContent).toBe('redacted');
  });

  it('renders no badge when privacy is missing', () => {
    render(
      <MessageBubble
        senderId="user-1"
        senderName="Alice"
        senderKind="human"
        content="plain"
        timestamp={Date.now()}
      />,
    );
    expect(screen.queryByTestId('privacy-badge')).toBeNull();
    expect(screen.queryByTestId('privacy-redacted')).toBeNull();
  });

  it('renders no badge for system messages even when privacy is provided', () => {
    render(
      <MessageBubble
        senderId="system"
        senderKind="system"
        content="Task completed"
        timestamp={Date.now()}
        privacy={l2Label}
      />,
    );
    expect(screen.getByText('Task completed')).toBeDefined();
    expect(screen.queryByTestId('privacy-badge')).toBeNull();
  });
});

function mockHistory(messages: unknown[]) {
  (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ messages }),
  } as Response);
}

describe('MessageList privacy passthrough', () => {
  it('shows badges for history messages that carry a privacy label', async () => {
    mockHistory([
      {
        id: 'm1',
        channelId: 'c1',
        senderId: 'u1',
        senderName: 'Alice',
        senderKind: 'human',
        content: 'tagged',
        createdAt: 1,
        privacy: l2Label,
      },
      {
        id: 'm2',
        channelId: 'c1',
        senderId: 'u1',
        senderName: 'Alice',
        senderKind: 'human',
        content: 'untagged',
        createdAt: 2,
      },
    ]);

    await act(async () => {
      render(<MessageList channelId="c1" wsMessages={[]} />);
    });

    await waitFor(() => expect(screen.getByText('tagged')).toBeDefined());
    const badges = screen.getAllByTestId('privacy-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe('L2');
    expect(screen.getByText('untagged')).toBeDefined();
  });

  it('shows badges for messages pushed over WebSocket message.new', async () => {
    mockHistory([]);
    const wsMessage: WSMessage = {
      v: 1,
      type: 'message.new',
      ts: 1,
      data: {
        message: {
          id: 'm-ws',
          channelId: 'c1',
          senderId: 'agent-1',
          senderName: 'TestBot',
          senderKind: 'agent',
          content: 'pushed',
          createdAt: 3,
          privacy: l3Redacted,
        },
      },
    };

    await act(async () => {
      render(<MessageList channelId="c1" wsMessages={[wsMessage]} />);
    });

    await waitFor(() => expect(screen.getByText('pushed')).toBeDefined());
    expect(screen.getByTestId('privacy-badge').textContent).toBe('L3');
    expect(screen.getByTestId('privacy-redacted').textContent).toBe('redacted');
  });
});
