import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import type {
  AccountOverview,
  WorkspaceContext,
} from '../../packages/platform/identity/workspaces.js';
import { expectNoOverflow } from './auth-helpers.js';

test('C05-S06 list pages, private debounced search, memory, states and refresh', async ({
  page,
}, info) => {
  // This list fixture already stubs queries. Stub its account context too so
  // each viewport does not spend the shared auth quota on unrelated setup.
  const id = '00000000-0000-4000-8000-000000000006';
  const email = 'list-fixture@example.com';
  const workspace = { id, name: 'Danh sách thử' };
  await page.route('**/api/auth/**', async (route) => {
    expect(new URL(route.request().url()).pathname).toBe(
      '/api/auth/get-session',
    );
    await route.fulfill({
      json: { user: { id, email }, session: { id: 'list-fixture' } },
    });
  });
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email,
        workspaces: [{ ...workspace, role: 'owner' }],
        lastWorkspaceId: id,
      } satisfies AccountOverview,
    }),
  );
  await page.route(`**/api/w/${id}/me`, (route) =>
    route.fulfill({
      json: {
        workspace,
        role: 'owner',
        permissions: [],
      } satisfies WorkspaceContext,
    }),
  );
  let calls = 0;
  let schemaCalls = 0;
  let mode: 'rows' | 'error' | 'empty' = 'rows';
  const terms: string[] = [];
  let revision = '';
  await page.route(`**/api/w/${id}/queries`, async (route) => {
    const query = z
      .object({
        queries: z.array(
          z.object({
            name: z.string(),
            input: z.object({
              q: z.string().optional(),
              cursor: z.string().optional(),
              limit: z.number().optional(),
            }),
          }),
        ),
      })
      .parse(route.request().postDataJSON()).queries[0];
    if (!query) throw new Error('Missing query');
    if (query.name === 'platform.get_workspace_schema') {
      schemaCalls++;
      await route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                schemaHash: 'fixture',
                modules: [
                  {
                    id: 'sample',
                    labelKey: 'admin.list',
                    screens: [],
                    views: [
                      {
                        entity: 'sample.record',
                        kind: 'list',
                        query: 'sample.list',
                        labelKey: 'admin.demo.records',
                        titleField: 'title',
                        search: true,
                        columns: [
                          {
                            field: 'title',
                            kind: 'text',
                            labelKey: 'admin.list',
                          },
                          {
                            field: 'day',
                            kind: 'date',
                            labelKey: 'admin.list',
                          },
                          {
                            field: 'stage',
                            kind: 'enum',
                            labelKey: 'admin.list',
                            enumLabels: { active: 'admin.all' },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      });
      return;
    }
    calls++;
    terms.push(query.input.q ?? '');
    expect(query.input.limit).toBe(25);
    if (mode === 'error') {
      await route.fulfill({ status: 500, json: {} });
      return;
    }
    const start = query.input.cursor ? 25 : 0;
    const items =
      mode === 'empty' || query.input.q
        ? []
        : Array.from({ length: 25 }, (_, index) => ({
            id: String(start + index),
            title: `${revision}Bản ghi ${String(start + index)} ${'Tên rất dài '.repeat(8)}`,
            day: '2026-11-05',
            stage: 'active',
          }));
    await route.fulfill({
      json: {
        results: [
          {
            ok: true,
            data: {
              items,
              nextCursor: start === 0 && items.length ? 'next' : null,
              total: { value: items.length ? 50 : 0, capped: false },
            },
          },
        ],
      },
    });
  });
  await page.goto(`/w/${id}/collections/sample.record`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(25);
  await expect(page.getByText('50 bản ghi', { exact: true })).toBeVisible();
  await expect(rows.first()).toContainText('05/11/2026');
  await expect(rows.first()).toContainText(vi['admin.all']);
  await expectNoOverflow(page);
  await page
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect(rows).toHaveCount(50);
  const beforeDetail = calls;
  await rows.last().scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  // C05-S17: the name cell opens the quick view from 768px; the row edge opens the page.
  await rows.last().click({ position: { x: 2, y: 2 } });
  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(rows).toHaveCount(50);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  expect(calls).toBe(beforeDetail);
  const search = page.getByRole('textbox', {
    name: vi['admin.search'],
    exact: true,
  });
  await search.fill('l');
  await search.fill('la');
  await search.fill('lan');
  await expect(
    page.getByText(vi['admin.no_results'].replace('{conditions}', 'lan'), {
      exact: true,
    }),
  ).toBeVisible();
  expect(terms.filter(Boolean)).toEqual(['lan']);
  expect(page.url()).not.toContain('lan');
  await page
    .getByRole('button', { name: vi['admin.clear'], exact: true })
    .click();
  await expect(rows).toHaveCount(25);
  mode = 'error';
  await page
    .getByRole('button', { name: vi['admin.refresh'], exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(vi['admin.load_error']);
  mode = 'empty';
  await page
    .getByRole('button', { name: vi['common.retry'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: vi['admin.empty'], exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.create'], exact: true }),
  ).toHaveCount(0);
  mode = 'rows';
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(rows).toHaveCount(25);
  await expectNoOverflow(page);
  revision = 'Đã cập nhật ';
  await page.evaluate((workspaceId) => {
    window.dispatchEvent(
      new CustomEvent('workspace-metadata-invalidated', {
        detail: { workspaceId },
      }),
    );
  }, id);
  await expect(rows.first()).toContainText('Đã cập nhật');
  await search.fill('lan');
  await expect(rows).toHaveCount(0);
  const beforeInvalidation = { rows: calls, schema: schemaCalls };
  const beforeScroll = await page.evaluate(() => window.scrollY);
  await page.evaluate((workspaceId) => {
    for (const target of ['another-workspace', workspaceId])
      window.dispatchEvent(
        new CustomEvent('workspace-metadata-invalidated', {
          detail: { workspaceId: target },
        }),
      );
  }, id);
  await expect.poll(() => calls).toBe(beforeInvalidation.rows + 1);
  await expect.poll(() => schemaCalls).toBe(beforeInvalidation.schema + 1);
  await expect(search).toHaveValue('lan');
  await expect(rows).toHaveCount(0);
  expect(terms.at(-1)).toBe('lan');
  expect(await page.evaluate(() => window.scrollY)).toBe(beforeScroll);
  await page
    .getByRole('button', { name: vi['admin.clear'], exact: true })
    .click();
  await expect(rows.first()).toContainText('Đã cập nhật');
  for (const button of await page.locator('.collection-page button').all()) {
    const box = await button.boundingBox();
    if (box) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  }
  await page.screenshot({ path: info.outputPath('list.png'), fullPage: true });
});
