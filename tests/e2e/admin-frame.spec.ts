import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow, loginByUI, newEmail } from './auth-helpers.js';

// C05-S14: frame T1, navigation T12, workspace switcher T11 (flow C05).
const labels = [
  'admin.demo.records',
  'admin.demo.items',
  'admin.demo.retail.products',
  'admin.demo.retail.orders',
  'admin.demo.retail.stock',
  'admin.demo.retail.suppliers',
  'admin.demo.retail.cashbook',
  'admin.demo.retail.promos',
] as const;
const moduleOf = (index: number) => `m${String(index + 1)}`;
const schemaFor = (moduleIndexes: number[], create: boolean) => ({
  schemaHash: moduleIndexes.join(','),
  modules: moduleIndexes.map((index) => {
    const id = moduleOf(index);
    return {
      id,
      labelKey: 'admin.list',
      icon: 'contact-round',
      views: [
        {
          entity: `${id}.rows`,
          kind: 'list',
          labelKey: labels[index],
          query: `${id}.rows`,
        },
        ...(create
          ? [
              {
                entity: `${id}.rows`,
                kind: 'form',
                formMode: 'create',
                labelKey: labels[index],
                command: `${id}.create`,
                form: { idOutput: 'id', fields: [] },
              },
            ]
          : []),
      ],
      screens: [],
    };
  }),
});

async function mockWorkspace(
  page: Page,
  id: string,
  modules: number[],
  kit: { installed: boolean },
) {
  await page.route(`**/api/w/${id}/queries`, async (route) => {
    const body = route.request().postDataJSON() as {
      queries: { name: string }[];
    };
    const first = body.queries[0]?.name;
    await route.fulfill({
      json: {
        results: [
          first === 'platform.get_workspace_schema'
            ? { ok: true, data: schemaFor(modules, true) }
            : { ok: true, data: { rows: [], nextCursor: null } },
        ],
      },
    });
  });
  await page.route(`**/api/w/${id}/applications`, async (route) => {
    await route.fulfill({
      json: {
        kits: [
          {
            id: 'starter',
            version: '1.0.0',
            labelKey: 'kits.starter.name',
            summaryKey: 'kits.starter.summary',
            installedAt: kit.installed ? '2026-12-24T00:00:00.000Z' : null,
            installed: kit.installed,
            modules: [],
          },
        ],
      },
    });
  });
}

async function createWorkspaces(page: Page) {
  await loginByUI(page, newEmail());
  const nameField = page.getByRole('textbox', {
    name: vi['workspace.create.name_label'],
    exact: true,
  });
  await nameField.fill('Cửa hàng A');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Cửa hàng A chưa có ứng dụng nào' }),
  ).toBeVisible();
  const a = /\/w\/([^/]+)/.exec(page.url())?.[1] ?? '';
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await page
    .getByRole('menuitem', {
      name: vi['workspace.switcher.create'],
      exact: true,
    })
    .click();
  await nameField.fill('Cửa hàng B');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Cửa hàng B chưa có ứng dụng nào' }),
  ).toBeVisible();
  const b = /\/w\/([^/]+)/.exec(page.url())?.[1] ?? '';
  if (!a || !b || a === b) throw new Error('Missing workspaces');
  return { a, b };
}

test('C05-S14 AC1-AC2 frame and eight-module navigation order', async ({
  page,
}, info) => {
  const { a } = await createWorkspaces(page);
  await mockWorkspace(page, a, [0, 1, 2, 3, 4, 5, 6, 7], { installed: true });
  await page.goto(`/w/${a}/collections/m1.rows`);
  const navigation = page.getByRole('navigation', {
    name: vi['commands.nav.label'],
  });
  const names = [
    vi['nav.home'],
    ...labels.map((key) => vi[key]),
    vi['nav.apps'],
    vi['members.title'],
    vi['commands.nav.history'],
    vi['nav.settings'],
  ];
  await expect(navigation.getByRole('button')).toHaveCount(names.length);
  await expect(navigation.getByRole('button')).toHaveText(names);
  // No grouping or collapsing: every entry is visible at once.
  for (const name of names)
    await expect(
      navigation.getByRole('button', { name, exact: true }),
    ).toBeVisible();
  const isDesktop = (page.viewportSize()?.width ?? 0) >= 768;
  if (isDesktop) {
    // The separator sits between the last module and Ứng dụng.
    const separator = navigation.locator('.nav-sep');
    await expect(separator).toHaveCount(1);
    const [last, sep, apps] = await Promise.all([
      navigation
        .getByRole('button', { name: vi[labels[7]], exact: true })
        .boundingBox(),
      separator.boundingBox(),
      navigation
        .getByRole('button', { name: vi['nav.apps'], exact: true })
        .boundingBox(),
    ]);
    expect(sep?.y ?? 0).toBeGreaterThan((last?.y ?? 0) + (last?.height ?? 0));
    expect(sep?.y ?? 0).toBeLessThan(apps?.y ?? 0);
    // T1: sidebar on the page background, content is a sheet with its own bar.
    const sidebar = page.locator('.workspace-sidebar');
    const content = page.locator('.workspace-content');
    expect(
      await sidebar.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe('rgba(0, 0, 0, 0)');
    expect(
      await page
        .locator('.workspace-app')
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe(
      await content.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    expect(
      await content.evaluate((el) => getComputedStyle(el).borderTopLeftRadius),
    ).not.toBe('0px');
    const bar = page.locator('.page-bar');
    await expect(bar.locator('.nav-icon')).toHaveAttribute(
      'data-icon',
      'contact-round',
    );
    await expect(
      bar.getByRole('heading', { name: vi[labels[0]], exact: true }),
    ).toBeVisible();
    await expect(
      bar.getByRole('button', { name: vi['admin.create'], exact: true }),
    ).toBeVisible();
    // Short window: the sidebar scrolls instead of clipping Cài đặt.
    await page.setViewportSize({ width: 1280, height: 400 });
    expect(
      await sidebar.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    await navigation
      .getByRole('button', { name: vi['nav.settings'], exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      navigation.getByRole('button', { name: vi['nav.settings'], exact: true }),
    ).toBeInViewport();
  }
  await expectNoOverflow(page);
  await page.screenshot({ path: info.outputPath('frame.png'), fullPage: true });
});

test('C05-S14 AC3-AC6 switcher lists kits, keeps the module, always offers create', async ({
  page,
}, info) => {
  const { a, b } = await createWorkspaces(page);
  await mockWorkspace(page, a, [0, 2, 4], { installed: true });
  await mockWorkspace(page, b, [2, 3], { installed: false });
  await page.goto(`/w/${a}/collections/m3.rows`);
  await expect(
    page.getByRole('heading', { name: vi[labels[2]], exact: true }),
  ).toBeVisible();
  const kitLine = vi['admin.kit_group'].replace(
    '{kit}',
    vi['kits.starter.name'],
  );
  const trigger = page.getByRole('button', {
    name: vi['workspace.switcher.label'],
    exact: true,
  });
  // The kit shows under the name on the switcher button.
  await expect(trigger).toContainText(kitLine);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    // AC5 at 360px: switcher stays in the top bar, above the open navigation.
    const triggerBox = await trigger.boundingBox();
    const navBox = await page.getByRole('navigation').first().boundingBox();
    expect(triggerBox && navBox && triggerBox.y < navBox.y).toBe(true);
  }
  await trigger.click();
  const options = page.getByRole('menuitemradio');
  await expect(options).toHaveCount(2);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const box = await options.first().boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  }
  await expect(
    page.getByRole('menuitemradio', { name: /Cửa hàng A/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('menuitemradio', { name: /Cửa hàng A/ }),
  ).toContainText(kitLine);
  await expect(
    page.getByRole('menuitemradio', { name: /Cửa hàng B/ }),
  ).toContainText(vi['apps.module.not_installed']);
  await expect(
    page.getByRole('menuitem', {
      name: vi['workspace.switcher.create'],
      exact: true,
    }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('switcher.png'),
    fullPage: true,
  });
  // AC4: B has the same module, so it opens there.
  await page.getByRole('menuitemradio', { name: /Cửa hàng B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${b}/collections/m3\\.rows`));
  await expect(
    page.getByRole('heading', { name: vi[labels[2]], exact: true }),
  ).toBeVisible();
  // Back to A on a module B lacks (m5): B opens its first module (m3).
  await page.goto(`/w/${a}/collections/m5.rows`);
  await expect(
    page.getByRole('heading', { name: vi[labels[4]], exact: true }),
  ).toBeVisible();
  await trigger.click();
  await page.getByRole('menuitemradio', { name: /Cửa hàng B/ }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${b}/collections/m3\\.rows`));
});

test('C05-S14 AC6 single workspace still opens a list with create', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Cửa hàng duy nhất');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Cửa hàng duy nhất chưa có ứng dụng nào',
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: vi['workspace.switcher.label'], exact: true })
    .click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(1);
  await expect(page.getByRole('menuitemradio')).toContainText(
    vi['apps.module.not_installed'],
  );
  await expect(
    page.getByRole('menuitem', {
      name: vi['workspace.switcher.create'],
      exact: true,
    }),
  ).toBeVisible();
});
