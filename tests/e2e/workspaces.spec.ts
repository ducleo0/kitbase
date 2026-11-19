import { expect, test } from '@playwright/test';
import { expectNoOverflow, loginByUI, newEmail } from './auth-helpers.js';
import { vi } from '../../apps/admin/src/i18n/vi.js';

test('C01-S03 AC1–6: first workspace, validation, switch, reload, rename and empty home', async ({
  page,
}, testInfo) => {
  await loginByUI(page, newEmail());
  await page.screenshot({
    path: testInfo.outputPath('create.png'),
    fullPage: true,
    animations: 'disabled',
  });
  const name = page.getByRole('textbox', {
    name: vi['workspace.create.name_label'],
    exact: true,
  });
  const submit = page.getByRole('button', {
    name: vi['workspace.create.submit'],
    exact: true,
  });
  await submit.click();
  await expect(
    page.getByText(vi['workspace.create.error_empty'], { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('create-empty.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await name.fill('a'.repeat(81));
  await submit.click();
  await expect(
    page.getByText(vi['workspace.create.error_long'], { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('81/80', { exact: true })).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('create-long.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await name.fill('Tiệm Bánh A');
  await submit.click();
  await expect(
    page.getByRole('heading', {
      name: 'Tiệm Bánh A chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspaceA = /\/w\/([^/]+)/.exec(page.url())?.[1] ?? '';
  if (!workspaceA) throw new Error('Missing workspace A');
  expect(workspaceA).toBeDefined();
  await expect(
    // C06-S08 AC8 replaces the approved C01 placeholder with the apps entry.
    page.getByText(vi['workspace.home.empty_body_apps'], { exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('home.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await expect(page.getByRole('menuitemradio')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page
    .getByRole('menuitem', {
      name: vi['workspace.switcher.create'],
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['workspace.create.title'],
      exact: true,
    }),
  ).toBeVisible();
  await name.fill('Doanh nghiệp B');
  await submit.click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp B chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspaceB = /\/w\/([^/]+)/.exec(page.url())?.[1] ?? '';
  if (!workspaceB) throw new Error('Missing workspace B');
  expect(workspaceB).not.toBe(workspaceA);
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(2);
  await expect(
    page.getByRole('menuitemradio', { name: /Tiệm Bánh A/ }),
  ).toContainText(vi['workspace.role.owner']);
  await page.screenshot({
    path: testInfo.outputPath('switcher.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('menuitemradio', { name: /Tiệm Bánh A/ }).click();
  await expect(
    page.getByRole('heading', {
      name: 'Tiệm Bánh A chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceA}$`));
  await expect(
    page.getByRole('heading', {
      name: 'Tiệm Bánh A chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: vi['nav.settings'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['workspace.settings.title'],
      exact: true,
    }),
  ).toBeVisible();
  await name.fill('Tiệm Bánh mới');
  await page
    .getByRole('button', { name: vi['workspace.settings.save'], exact: true })
    .click();
  await expect(
    page.getByText(vi['workspace.settings.saved'], { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: vi['workspace.switcher.label'],
      exact: true,
    }),
  ).toContainText('Tiệm Bánh mới');
  await page.reload();
  await expect(name).toHaveValue('Tiệm Bánh mới');
  await page.screenshot({
    path: testInfo.outputPath('settings.png'),
    fullPage: true,
    animations: 'disabled',
  });
  const other = await page.request.get(`/api/w/${workspaceB}/me`);
  expect(await other.json()).toMatchObject({
    workspace: { id: workspaceB, name: 'Doanh nghiệp B' },
  });
  const outsider = await page.request.get(
    '/api/w/0a30da9e-6fc0-4c92-8f34-26d77808e091/me',
  );
  expect(outsider.status()).toBe(404);
  await expectNoOverflow(page);
});

test('B4 staff sees a readonly name and cannot see rename; switching cancels a late response from the old workspace', async ({
  page,
}) => {
  // UI role rendering and request races; independent real HTTP permission checks
  // are covered in the Postgres contract suite.
  const a = '0a30da9e-6fc0-4c92-8f34-26d77808e091';
  const b = 'af8e74d4-a001-4c58-a004-1f58d22441ce';
  const email = 'staff@example.test';
  await page.route('**/api/auth/get-session', (route) =>
    route.fulfill({ json: { user: { id: a, email } } }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email,
        lastWorkspaceId: a,
        workspaces: [
          { id: a, name: 'Staff A', role: 'staff' },
          { id: b, name: 'Staff B', role: 'staff' },
        ],
      },
    }),
  );
  await page.route('**/api/me/last-workspace', (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route('**/api/w/*/queries', (route) =>
    route.fulfill({
      json: {
        results: [{ ok: true, data: { schemaHash: 'staff', modules: [] } }],
      },
    }),
  );
  let delayA = false;
  let releaseA = () => {};
  const delayed = new Promise<void>((resolve) => {
    releaseA = resolve;
  });
  await page.route('**/api/w/*/me', async (route) => {
    const id = route.request().url().includes(a) ? a : b;
    if (id === a && delayA) await delayed;
    return route.fulfill({
      json: {
        workspace: { id, name: id === a ? 'Staff A' : 'Staff B' },
        role: 'staff',
        permissions: ['identity.view_workspace', 'identity.view_members'],
      },
    });
  });
  await page.goto(`/w/${a}/settings`);
  await expect(
    page.getByRole('textbox', {
      name: vi['workspace.settings.name_label'],
      exact: true,
    }),
  ).toHaveAttribute('readonly', '');
  await expect(
    page.getByText(vi['workspace.settings.owner_only'], { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: vi['workspace.settings.save'],
      exact: true,
    }),
  ).toHaveCount(0);
  delayA = true;
  await page.getByRole('button', { name: vi['nav.home'], exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(vi['common.loading']);
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await page.getByRole('menuitemradio', { name: /Staff B/ }).click();
  releaseA();
  await expect(
    page.getByRole('heading', {
      name: 'Staff B chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText('Staff A chưa có ứng dụng nào', { exact: true }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
});

test('QA regression: create another workspace while a real context response is still loading', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  const name = page.getByRole('textbox', {
    name: vi['workspace.create.name_label'],
    exact: true,
  });
  const create = page.getByRole('button', {
    name: vi['workspace.create.submit'],
    exact: true,
  });
  await name.fill('Doanh nghiệp trước');
  await create.click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp trước chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspaceId = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspaceId) throw new Error('Missing workspace fixture');
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let received = () => {};
  const contextReceived = new Promise<void>((resolve) => {
    received = resolve;
  });
  let delivered = () => {};
  const deliveryComplete = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  const path = `**/api/w/${workspaceId}/me`;
  await page.route(path, async (route) => {
    // Fetch the real authenticated response, then hold delivery to the browser.
    // No session, membership, permission or workspace payload is fabricated.
    const response = await route.fetch();
    received();
    await delayed;
    await route.fulfill({ response });
    delivered();
  });
  try {
    await page
      .getByRole('button', { name: vi['nav.settings'], exact: true })
      .click();
    await contextReceived;
    await expect(page.getByRole('status')).toHaveText(vi['common.loading']);
    await page
      .getByRole('button', {
        name: vi['workspace.switcher.label'],
        exact: true,
      })
      .click();
    await page
      .getByRole('menuitem', {
        name: vi['workspace.switcher.create'],
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/workspaces\/new$/);
    await expect(name).toBeVisible({ timeout: 3_000 });
    await expect(create).toBeEnabled();
    await expect(page.getByRole('status')).toHaveCount(0);
    // Deliver the abandoned response; it must not replace B1 or its input.
    await name.fill('Doanh nghiệp tiếp theo');
    release();
    await deliveryComplete;
    await page.unroute(path);
    await expect(name).toHaveValue('Doanh nghiệp tiếp theo');
    await expect(page).toHaveURL(/\/workspaces\/new$/);
    await create.click();
    await expect(
      page.getByRole('heading', {
        name: 'Doanh nghiệp tiếp theo chưa có ứng dụng nào',
        exact: true,
      }),
    ).toBeVisible();
    const overview = await page.request.get('/api/me');
    expect(await overview.json()).toMatchObject({
      workspaces: expect.arrayContaining([
        expect.objectContaining({ name: 'Doanh nghiệp trước', role: 'owner' }),
        expect.objectContaining({
          name: 'Doanh nghiệp tiếp theo',
          role: 'owner',
        }),
      ]),
    });
    await expectNoOverflow(page);
  } finally {
    release();
  }
});
