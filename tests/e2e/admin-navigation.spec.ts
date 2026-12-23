import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow, loginByUI, newEmail } from './auth-helpers.js';

test('C05-S05 metadata navigation, direct denied/unavailable routes and live invalidation', async ({
  page,
}, info) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp điều hướng');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp điều hướng chưa có ứng dụng nào',
    }),
  ).toBeVisible();
  const id = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!id) throw new Error('Missing workspace');
  const navigation = page.getByRole('navigation', {
    name: vi['commands.nav.label'],
  });
  await expect(navigation.getByRole('button')).toHaveCount(5);
  let state: 'all' | 'denied' | 'disabled' = 'all';
  await page.route(`**/api/w/${id}/queries`, async (route) => {
    const views = [
      {
        entity: 'fixture.first',
        kind: 'list',
        labelKey: 'admin.demo.records',
        query: 'fixture.first',
      },
      ...(state === 'all'
        ? [
            {
              entity: 'fixture.second',
              kind: 'list',
              labelKey: 'admin.demo.items',
              query: 'fixture.second',
            },
          ]
        : []),
    ];
    await route.fulfill({
      json: {
        results: [
          {
            ok: true,
            data: {
              schemaHash: state,
              modules:
                state === 'disabled'
                  ? []
                  : [
                      {
                        id: 'fixture',
                        labelKey: 'admin.list',
                        ...(state === 'denied'
                          ? {}
                          : { icon: 'contact-round' }),
                        views,
                        screens: [],
                      },
                    ],
            },
          },
        ],
      },
    });
  });
  await page.goto(`/w/${id}/collections/fixture.first`);
  await expect(
    page.getByRole('heading', { name: vi['admin.demo.records'], exact: true }),
  ).toBeVisible();
  await expect(navigation.getByRole('button')).toHaveCount(7);
  await expect(
    navigation.getByRole('button', {
      name: vi['admin.demo.records'],
      exact: true,
    }),
  ).toHaveAttribute('aria-current', 'page');
  // C05-S13: core entries and a module that declares admin.icon have an icon;
  // history has none.
  const iconOf = (name: string) =>
    navigation.getByRole('button', { name, exact: true }).locator('svg');
  for (const [key, icon] of [
    ['nav.home', 'house'],
    ['nav.apps', 'layout-grid'],
    ['members.title', 'users'],
    ['nav.settings', 'settings'],
  ] as const) {
    await expect(iconOf(vi[key])).toHaveAttribute('data-icon', icon);
    await expect(iconOf(vi[key])).toHaveAttribute('aria-hidden', 'true');
  }
  await expect(iconOf(vi['admin.demo.records'])).toHaveAttribute(
    'data-icon',
    'contact-round',
  );
  await expect(iconOf(vi['commands.nav.history'])).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('navigation.png'),
    fullPage: true,
  });
  state = 'denied';
  await navigation
    .getByRole('button', { name: vi['admin.demo.items'], exact: true })
    .click();
  await expect(
    page.getByText(vi['admin.denied'], { exact: true }),
  ).toBeVisible();
  await expect(navigation.getByRole('button')).toHaveCount(6);
  // Module without admin.icon: no icon and no placeholder.
  await expect(iconOf(vi['admin.demo.records'])).toHaveCount(0);
  state = 'disabled';
  await page.evaluate(
    (workspaceId) =>
      window.dispatchEvent(
        new CustomEvent('workspace-metadata-invalidated', {
          detail: { workspaceId },
        }),
      ),
    id,
  );
  await expect(
    page.getByRole('heading', { name: vi['admin.unavailable'], exact: true }),
  ).toBeVisible();
  await expect(navigation.getByRole('button')).toHaveCount(5);
  await page
    .getByRole('button', { name: vi['workspace.forbidden.home'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp điều hướng chưa có ứng dụng nào',
    }),
  ).toBeVisible();
});
