import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { jsonHeaders, loginByUI, newEmail } from './auth-helpers.js';

async function createWorkspace(page: Page) {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp tên dài để kiểm tra bố cục trên điện thoại');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: vi['workspace.home.open_apps'],
      exact: true,
    }),
  ).toBeVisible();
  const workspaceId = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspaceId) throw new Error('Missing workspace');
  await page
    .getByRole('button', { name: vi['workspace.home.open_apps'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Khởi đầu', exact: true }),
  ).toBeVisible();
  return `/api/w/${workspaceId}`;
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const button of await page.locator('.apps-actions button').all()) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error('Missing viewport or button bounds');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  }
}
// K01-S03: the catalog offers more than one kit; each card has its own action.
const starterCard = (page: Page) =>
  page.getByRole('region', { name: vi['kits.starter.name'], exact: true });
const preview = (page: Page) =>
  starterCard(page)
    .getByRole('button', { name: vi['apps.kit.preview'], exact: true })
    .click();
const approve = (page: Page) =>
  page
    .getByRole('button', { name: 'Duyệt và cài bộ Khởi đầu', exact: true })
    .click();

// Real catalog/workspace; role projection is controlled at the HTTP boundary.
// The contract suite independently verifies staff reads and installation denial.
test('C06-S08 staff can read the catalog without installation actions', async ({
  page,
}, info) => {
  const base = await createWorkspace(page);
  await page.route(`**${base}/me`, async (route) => {
    const response = await route.fetch();
    const context = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      json: {
        ...context,
        role: 'staff',
        permissions: ['identity.view_workspace', 'identity.view_members'],
      },
    });
  });
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Khởi đầu', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['apps.kit.preview'], exact: true }),
  ).toHaveCount(0);
  await expect(
    starterCard(page).getByText(
      vi['apps.kit.owner_only'].replace(
        '{name}',
        'Doanh nghiệp tên dài để kiểm tra bố cục trên điện thoại',
      ),
      { exact: true },
    ),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath(`apps-staff-${info.project.name}.png`),
    fullPage: true,
  });
});

test('C06-S08 catalog, discard, dry-run, reload, approve, live disabled state and responsive layout', async ({
  page,
}, info) => {
  const base = await createWorkspace(page);
  await expect(page.locator('.apps-card h2')).toHaveCount(2);
  await expect(
    starterCard(page).getByText(vi['contacts.module.summary'], {
      exact: true,
    }),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath(`apps-available-${info.project.name}.png`),
    fullPage: true,
  });
  await preview(page);
  await expect(
    page.getByText(vi['apps.draft.no_undo_body'], { exact: true }),
  ).toBeVisible();
  const uninstalled = await page.request.get(`${base}/applications`);
  expect(await uninstalled.json()).toMatchObject({
    kits: [{ installed: false }, { installed: false }],
  });
  await page
    .getByRole('button', { name: vi['commands.draft.discard'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['commands.draft.discarded'],
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: vi['apps.back'], exact: true })
    .click();
  await preview(page);
  await expect(
    page.getByRole('button', { name: 'Duyệt và cài bộ Khởi đầu', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Duyệt và cài bộ Khởi đầu', exact: true }),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath(`apps-draft-${info.project.name}.png`),
    fullPage: true,
  });
  await approve(page);
  await expect(
    page.getByText(`✓ ${vi['apps.kit.installed']}`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('✓ Đang bật', { exact: true })).toHaveCount(2);
  await expect(page.getByText(/Cài lúc .+ ngày .+/)).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: info.outputPath(`apps-installed-${info.project.name}.png`),
    fullPage: true,
  });
  const disabled = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        { name: 'platform.uninstall_module', input: { moduleId: 'tasks' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(disabled.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText('⊘ Đang tắt', { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      'Đang tắt nên chưa ai mở được Công việc. Dữ liệu cũ vẫn được giữ.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.locator('.apps-page')).not.toContainText('1.0.0');
});

test('C06-S08 explains expired and superseded saved drafts without approval actions', async ({
  page,
}) => {
  const base = await createWorkspace(page);
  await preview(page);
  await expect(
    page.getByRole('button', { name: 'Duyệt và cài bộ Khởi đầu', exact: true }),
  ).toBeVisible();
  const id = page.url().split('/').at(-1);
  if (!id) throw new Error('Missing draft id');
  const response = await page.request.get(`${base}/changesets/${id}`);
  const saved = (await response.json()) as Record<string, unknown>;
  for (const status of ['expired', 'superseded'] as const) {
    await page.route(`**/changesets/${id}`, (route) =>
      route.fulfill({ json: { ...saved, status } }),
    );
    await page.reload();
    await expect(
      page.getByRole('heading', {
        name: vi[
          status === 'expired'
            ? 'commands.draft.expired'
            : 'commands.draft.replaced'
        ],
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Duyệt và cài bộ Khởi đầu',
        exact: true,
      }),
    ).toHaveCount(0);
    await noOverflow(page);
    await page.unroute(`**/changesets/${id}`);
  }
});

test('C06-S08 keeps draft on network failure, requires review after drift and explains concurrent installation', async ({
  page,
}) => {
  const base = await createWorkspace(page);
  await page.route('**/commands/dry-run', (route) => route.abort());
  await preview(page);
  await expect(
    page.getByRole('heading', {
      name: vi['apps.error.preview_offline'],
      exact: true,
    }),
  ).toBeVisible();
  await page.unroute('**/commands/dry-run');
  await page
    .getByRole('button', { name: vi['common.retry'], exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Duyệt và cài bộ Khởi đầu', exact: true }),
  ).toBeVisible();
  await page.route('**/changesets/*/apply', (route) => route.abort());
  await approve(page);
  await expect(
    page.getByRole('heading', {
      name: vi['apps.error.apply_offline'],
      exact: true,
    }),
  ).toBeVisible();
  const draftUrl = page.url();
  await page.unroute('**/changesets/*/apply');
  const installModule = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        {
          name: 'platform.install_module',
          // The released contacts version, so a version bump does not break it.
          input: { moduleId: 'contacts', version: contactsManifest.version },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(installModule.ok()).toBe(true);
  await page
    .getByRole('button', { name: vi['common.retry'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['commands.draft.changed'],
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(vi['apps.draft.changed_body'], { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: vi['commands.draft.open_new'], exact: true })
    .click();
  expect(page.url()).not.toBe(draftUrl);
  const contactsDiff = page.locator('.apps-diff').filter({
    has: page.getByRole('heading', {
      name: vi['contacts.module.label'],
      exact: true,
    }),
  });
  await expect(
    contactsDiff.getByText(vi['apps.module.enabled'], { exact: true }),
  ).toHaveCount(2);
  const installed = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        {
          name: 'platform.install_kit',
          input: { kitId: 'starter', version: '1.0.0' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(installed.ok()).toBe(true);
  await approve(page);
  await expect(
    page.getByRole('heading', {
      name: 'Bộ Khởi đầu đã được cài ở phiên khác',
      exact: true,
    }),
  ).toBeVisible();
});
