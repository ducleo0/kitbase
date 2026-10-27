import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow, loginByUI, newEmail } from './auth-helpers.js';

// Real session/workspace, with a controlled role transition at the HTTP boundary.
// Database authorization, journal and next-request role changes are independently
// covered against real Postgres in tests/contract/workspaces.test.ts.
test('S07 AC5/6: 403 refreshes permissions, shows C7 and removes owner actions', async ({
  page,
}, testInfo) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp quyền');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp quyền chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const id = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!id) throw new Error('Missing workspace');
  await page
    .getByRole('button', { name: vi['nav.settings'], exact: true })
    .click();
  const name = page.getByRole('textbox', {
    name: vi['workspace.settings.name_label'],
    exact: true,
  });
  await expect(name).toBeEditable();
  await name.fill('Tên bị từ chối');
  let refreshes = 0;
  await page.route(`**/api/w/${id}/me`, async (route) => {
    refreshes++;
    await route.fulfill({
      json: {
        workspace: { id, name: 'Doanh nghiệp quyền' },
        role: 'staff',
        permissions: ['identity.view_workspace', 'identity.view_members'],
      },
    });
  });
  await page.route(`**/api/w/${id}/commands`, (route) =>
    route.fulfill({ status: 403, json: { code: 'workspace.forbidden' } }),
  );
  await page
    .getByRole('button', { name: vi['workspace.settings.save'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['workspace.forbidden.title'],
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => refreshes).toBe(1);
  await expect(
    page.getByText(
      vi['workspace.forbidden.body'].replace('{name}', 'Doanh nghiệp quyền'),
      { exact: true },
    ),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('forbidden.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page
    .getByRole('button', { name: vi['workspace.forbidden.home'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp quyền chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => refreshes).toBe(2);
  await page
    .getByRole('button', { name: vi['nav.settings'], exact: true })
    .click();
  await expect(name).toHaveAttribute('readonly', '');
  await expect(
    page.getByRole('button', {
      name: vi['workspace.settings.save'],
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByText(vi['workspace.settings.owner_only'], { exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('staff.png'),
    fullPage: true,
    animations: 'disabled',
  });
});

test('S07 ignores an obsolete permission refresh after returning home', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  const id = '00000000-0000-4000-8000-000000000001';
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'role@example.test',
        lastWorkspaceId: id,
        workspaces: [{ id, name: 'Quyền hiện tại', role: 'owner' }],
      },
    }),
  );
  let refreshes = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delivered!: () => void;
  const obsoleteDelivered = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  await page.route(`**/api/w/${id}/me`, async (route) => {
    const ordinal = ++refreshes;
    if (ordinal === 2) await held;
    await route.fulfill({
      json: {
        workspace: {
          id,
          name: ordinal === 2 ? 'Phản hồi cũ' : 'Quyền hiện tại',
        },
        role: ordinal === 1 ? 'owner' : 'staff',
        permissions:
          ordinal === 1
            ? ['identity.view_workspace', 'identity.manage_workspace']
            : ['identity.view_workspace', 'identity.view_members'],
      },
    });
    if (ordinal === 2) delivered();
  });
  await page.route(`**/api/w/${id}/commands`, (route) =>
    route.fulfill({ status: 403, json: { code: 'workspace.forbidden' } }),
  );
  await page.goto(`/w/${id}/settings`);
  await page
    .getByRole('textbox', {
      name: vi['workspace.settings.name_label'],
      exact: true,
    })
    .fill('Tên bị từ chối');
  await page
    .getByRole('button', { name: vi['workspace.settings.save'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['workspace.forbidden.title'],
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => refreshes).toBe(2);
  await page
    .getByRole('button', { name: vi['workspace.forbidden.home'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Quyền hiện tại chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  release();
  await obsoleteDelivered;
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Quyền hiện tại chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: 'Phản hồi cũ chưa có ứng dụng nào',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect.poll(() => refreshes).toBe(3);
});
