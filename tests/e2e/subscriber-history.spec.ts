import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';
import {
  historySubscriber,
  seedSubscriberHistory,
} from './fixtures/subscriber-history.js';

test.use({ extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.93' } });
test('C04-S03: real subscriber source is fully visible in journal list and detail', async ({
  page,
}, testInfo) => {
  await loginByUI(page, newEmail());
  const response = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: {
      name: `Doanh nghiệp ${'dài '.repeat(12)}`.trim(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.ok()).toBe(true);
  const { workspaceId } = (await response.json()) as { workspaceId: string };
  await seedSubscriberHistory(workspaceId);
  const source = `subscriber:${historySubscriber}`;
  await page.goto(`/w/${workspaceId}/history`);
  const row = page.locator('.history-row').filter({ hasText: source });
  await expect(row).toHaveCount(1);
  const label = row.getByText(source, { exact: true });
  await expect(label).toHaveText(source);
  await expect(label).toBeVisible();
  await expectNoOverflow(page);
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: testInfo.outputPath(
      `subscriber-history-${testInfo.project.name}.png`,
    ),
    fullPage: true,
  });
  await row.click();
  await expect(page.locator('.history-badge')).toHaveText(
    vi['commands.history.applied'],
  );
  const detail = page
    .locator('.history-head')
    .getByText(source, { exact: true });
  await expect(detail).toHaveText(source);
  await expect(detail).toBeVisible();
  await expectNoOverflow(page);
  expect(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: testInfo.outputPath(
      `subscriber-history-detail-${testInfo.project.name}.png`,
    ),
    fullPage: true,
  });
});
