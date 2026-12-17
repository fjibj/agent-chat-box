import { test, expect } from '@playwright/test';

// Holdout E2E: privacy-gated cross-team claim -> Privacy Approvals tab -> approve -> task claimed.

test.describe('E2E: privacy approvals tab', () => {
  test('privacy approval card is listed in the UI and Approve claims the task', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const stamp = Date.now();
    const taskTitle = `E2E Privacy Task ${stamp}`;

    try {
      // 1. Build the scenario through the REST API
      const teamARes = await request.post('/api/teams', {
        data: { name: `E2E Team A ${stamp}`, user_id: 'user-a' },
      });
      expect(teamARes.status()).toBe(201);
      const teamA = (await teamARes.json()).id as string;

      const teamBRes = await request.post('/api/teams', {
        data: { name: `E2E Team B ${stamp}`, user_id: 'user-b' },
      });
      expect(teamBRes.status()).toBe(201);
      const teamB = (await teamBRes.json()).id as string;

      const machineRes = await request.post('/api/machines', {
        data: { name: `E2E Machine ${stamp}` },
      });
      expect(machineRes.status()).toBe(201);
      const machineId = (await machineRes.json()).id as string;

      const agentRes = await request.post('/api/agents', {
        data: {
          machineId,
          name: `E2E Agent ${stamp}`,
          runtime: 'claude',
          capabilities: ['code', 'review'],
        },
      });
      expect(agentRes.status()).toBe(201);
      const agentId = (await agentRes.json()).id as string;

      const patchAgent = await request.patch(`/api/agents/${agentId}`, {
        data: { team_id: teamB },
      });
      expect(patchAgent.status()).toBe(200);

      const groupRes = await request.post('/api/groups', {
        data: { name: `E2E Approval Group ${stamp}`, owner_team_id: teamA },
      });
      expect(groupRes.status()).toBe(201);
      const groupId = (await groupRes.json()).id as string;

      const inviteRes = await request.post(`/api/groups/${groupId}/invite`, { data: {} });
      expect(inviteRes.status()).toBe(200);
      const inviteCode = (await inviteRes.json()).invite_code as string;

      const joinRes = await request.post('/api/groups/join', {
        data: { invite_code: inviteCode, team_id: teamB },
      });
      expect(joinRes.status()).toBe(200);

      const contractRes = await request.patch(`/api/groups/${groupId}/contract`, {
        data: {
          contract: {
            shared_capabilities: ['code', 'review', 'test'],
            resource_quota: { max_tasks_per_hour: 10, max_retry_per_task: 3 },
            authorization: 'auto',
            trust_threshold: 0,
            visibility: { task_input: true, task_output: true, internal_log: false },
          },
        },
      });
      expect(contractRes.status()).toBe(200);

      const modeRes = await request.put('/api/privacy/mode', { data: { mode: 'enforce' } });
      expect(modeRes.status()).toBe(200);

      const privacyRes = await request.put(`/api/groups/${groupId}/privacy`, {
        data: {
          privacy: { capability_levels: [{ name: 'code', max_level: 'L3', min_trust: 0.5 }] },
        },
      });
      expect(privacyRes.status()).toBe(200);

      const taskRes = await request.post(`/api/groups/${groupId}/tasks`, {
        data: {
          title: taskTitle,
          description: 'plain description',
          source_team_id: teamA,
          creator_id: 'user-a',
          required_capabilities: ['code'],
        },
      });
      expect(taskRes.status()).toBe(201);
      const taskId = (await taskRes.json()).id as string;

      const claimRes = await request.post(`/api/tasks/${taskId}/group-claim`, {
        data: { agent_id: agentId, team_id: teamB },
      });
      expect(claimRes.status()).toBe(200);
      const claim = await claimRes.json();
      expect(claim.status).toBe('pending_authorization');
      expect(claim.privacy?.decision).toBe('require_approval');

      // 2. Authorizations page: switch team to A and open the Privacy Approvals tab
      await page.goto('/authorizations');
      await expect(page.getByRole('heading', { name: 'Authorization Requests' })).toBeVisible();
      await page.getByPlaceholder('team-id').fill(teamA);
      await page.getByRole('button', { name: 'Switch' }).click();
      await page.locator('[data-testid="auth-tab-privacy"]').click();

      const card = page.locator('[data-testid="privacy-approval-card"]').filter({ hasText: taskTitle });
      await expect(card).toBeVisible();
      await expect(card.getByTestId('privacy-approval-level')).toHaveText('L1');
      await expect(card.getByTestId('privacy-approval-reason')).toHaveText('trust_below_min_trust');

      // 3. Approve in the card -> card disappears -> task becomes claimed
      await card.getByRole('button', { name: 'Approve' }).click();
      await expect(card).toHaveCount(0);

      const taskState = await request.get(`/api/tasks/${taskId}`);
      expect(taskState.status()).toBe(200);
      const taskBody = await taskState.json();
      expect(taskBody.status).toBe('claimed');
    } finally {
      await request.delete('/api/privacy/mode');
    }
  });
});
