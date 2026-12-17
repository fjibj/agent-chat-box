import { test, expect } from '@playwright/test';

// Holdout E2E: runtime enforce via Settings UI -> group privacy panel caps inbound at L2
// -> L3 message is denied -> privacy audit page shows the deny row.

test.describe('E2E: privacy enforce through UI', () => {
  test('enforce mode, group cap L2, deny L3 message, audit page shows deny', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const stamp = Date.now();
    const groupName = `E2E Privacy ${stamp}`;

    try {
      // 1. Switch runtime privacy mode to enforce in Settings UI
      await page.goto('/settings');
      const modeSelect = page.locator('[data-testid="privacy-mode-select"]');
      await expect(modeSelect).toBeVisible();
      await modeSelect.selectOption('enforce');
      await page.locator('[data-testid="privacy-mode-save"]').click();
      await expect(page.locator('[data-testid="privacy-mode-status"]')).toContainText(
        'Privacy mode saved',
      );
      await expect(page.locator('[data-testid="privacy-mode-source"]')).toHaveText('runtime');

      // 2. Create a group via API
      const groupRes = await request.post('/api/groups', {
        data: { name: groupName, owner_team_id: 'team-default' },
      });
      expect(groupRes.status()).toBe(201);
      const group = await groupRes.json();
      const groupId = group.id as string;
      expect(groupId).toBeTruthy();

      // 3. In Groups UI: select group, open Privacy panel, cap max inbound at L2, disable auto redact
      await page.goto('/groups');
      await page.getByText(groupName, { exact: true }).click();
      await expect(page.getByText('Save Contract')).toBeVisible();
      await page.locator('[data-testid="privacy-panel-toggle"]').click();
      const maxInbound = page.locator('[data-testid="privacy-max-inbound-level"]');
      await expect(maxInbound).toBeVisible();
      await maxInbound.selectOption('L2');
      const autoRedact = page.locator('[data-testid="privacy-auto-redact"]');
      if (await autoRedact.isChecked()) {
        await autoRedact.uncheck();
      }
      await page.locator('[data-testid="privacy-save"]').click();
      await expect(page.locator('[data-testid="privacy-status"]')).toContainText('Privacy saved');

      // 4. Send an L3 message (ID card) into the group channel -> denied
      const msgRes = await request.post(`/api/channels/group-channel-${groupId}/messages`, {
        data: {
          content: '身份证 110101199003072316',
          sender_id: 'e2e-user',
          sender_kind: 'human',
        },
      });
      expect(msgRes.status()).toBe(403);
      const msgBody = await msgRes.json();
      expect(msgBody.code).toBe('PRIVACY_DENIED');

      // 5. Privacy audit page shows the deny row with level L3
      await page.goto('/privacy');
      await expect(page.getByRole('heading', { name: 'Privacy Audit' })).toBeVisible();
      const denyRows = page.locator('[data-testid="audit-row"][data-decision="deny"]');
      await expect(denyRows.first()).toBeVisible();
      await expect(denyRows.first().getByTestId('audit-level')).toHaveText('L3');
      await expect(denyRows.first().getByTestId('audit-decision')).toHaveText('deny');
    } finally {
      await request.delete('/api/privacy/mode');
    }
  });
});
