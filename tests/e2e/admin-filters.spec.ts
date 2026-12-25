import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

test('C05-S07 filters, marks, member/ref picker, empty state, paging and memory', async ({
  page,
}, info) => {
  const id = '00000000-0000-4000-8000-000000000007';
  const email = 'filter@example.com';
  const workspace = { id, name: 'Filter fixture' };
  await page.route('**/api/auth/get-session', (route) =>
    route.fulfill({ json: { user: { id, email }, session: { id } } }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email,
        workspaces: [{ ...workspace, role: 'owner' }],
        lastWorkspaceId: id,
      },
    }),
  );
  await page.route(`**/api/w/${id}/me`, (route) =>
    route.fulfill({ json: { workspace, role: 'owner', permissions: [] } }),
  );
  await page.route(`**/api/w/${id}/members`, (route) =>
    route.fulfill({ json: { active: [{ memberId: 'active', email }] } }),
  );
  const requests: unknown[] = [];
  await page.route(`**/api/w/${id}/queries`, async (route) => {
    const query = z
      .object({
        queries: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON()).queries[0];
    if (!query) throw new Error('Missing query');
    let data: unknown;
    if (query.name === 'platform.get_workspace_schema')
      data = {
        schemaHash: 'filters',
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
                labelKey: 'admin.list',
                titleField: 'title',
                search: true,
                columns: [{ field: 'title', kind: 'text' }],
                filters: [
                  {
                    field: 'stage',
                    kind: 'enum',
                    enumLabels: {
                      todo: 'admin.demo.todo',
                      done: 'admin.demo.done',
                    },
                  },
                  { field: 'member', kind: 'member', labelKey: 'admin.mine' },
                  {
                    field: 'contact',
                    kind: 'ref',
                    labelKey: 'admin.demo.link',
                    query: 'sample.targets',
                    titleField: 'title',
                  },
                ],
                namedFilters: {
                  overdue: {
                    labelKey: 'admin.demo.overdue',
                    filter: { stage: { eq: 'todo' } },
                    markRows: true,
                  },
                },
              },
            ],
          },
        ],
      };
    else if (query.name === 'sample.targets')
      data = {
        items: [{ id: 'target', title: 'Đích rất dài '.repeat(8) }],
        nextCursor: null,
      };
    else if (Array.isArray(query.input.select))
      data = {
        items: [
          {
            id: 'old-record',
            member: 'removed',
            refs: {
              member: {
                id: 'removed',
                title: 'Người cũ',
                inactive: true,
                hidden: false,
              },
            },
          },
        ],
        nextCursor: null,
      };
    else {
      requests.push(query.input);
      const empty = query.input.q === 'missing';
      const start = query.input.cursor ? 25 : 0;
      data = {
        items: empty
          ? []
          : Array.from({ length: 25 }, (_, i) => ({
              id: String(start + i),
              title: `Bản ghi ${String(start + i)}`,
              matches: i === 0 ? ['overdue'] : [],
            })),
        nextCursor: !empty && !start ? 'next' : null,
        total: { value: empty ? 0 : 50, capped: false },
      };
    }
    await route.fulfill({ json: { results: [{ ok: true, data }] } });
  });
  await page.goto(`/w/${id}/collections/sample.record`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(25);
  await expect(rows.first()).toContainText(vi['admin.demo.overdue']);
  expect(requests).toHaveLength(1);
  // C05-S15 T2: named filters live in the view menu next to "Tất cả".
  await page
    .getByRole('group', { name: vi['admin.views'] })
    .getByRole('button', { name: new RegExp(vi['admin.all']) })
    .click();
  await page
    .getByRole('menuitemradio', { name: vi['admin.demo.overdue'], exact: true })
    .click();
  await expect
    .poll(() => requests.at(-1))
    .toMatchObject({ namedFilter: 'overdue' });
  await page
    .getByRole('button', { name: vi['admin.demo.todo'], exact: true })
    .click();
  await page
    .getByRole('textbox', { name: vi['admin.search'], exact: true })
    .fill('record');
  await expect
    .poll(() => requests.at(-1))
    .toMatchObject({
      q: 'record',
      namedFilter: 'overdue',
      filter: { stage: { eq: 'todo' } },
    });
  await page
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect(rows).toHaveCount(50);
  expect(requests.at(-1)).toMatchObject({
    q: 'record',
    namedFilter: 'overdue',
    filter: { stage: { eq: 'todo' } },
    cursor: 'next',
  });
  const before = requests.length;
  // C05-S17: the name cell opens the quick view from 768px; the row edge opens the page.
  await rows.first().click({ position: { x: 2, y: 2 } });
  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(rows).toHaveCount(50);
  expect(requests).toHaveLength(before);
  await page
    .getByRole('button', { name: vi['admin.mine'], exact: true })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: vi['admin.mine'], exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('button', {
      name: vi['admin.left'].replace('{name}', 'Người cũ'),
    }),
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', {
      name: vi['admin.left'].replace('{name}', 'Người cũ'),
    })
    .click();
  await expect
    .poll(() => requests.at(-1))
    .toMatchObject({ filter: { member: { eq: 'removed' } } });
  await page
    .getByRole('button', { name: vi['admin.demo.link'], exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Đích rất dài '.repeat(8), exact: true })
    .click();
  await expect
    .poll(() => requests.at(-1))
    .toMatchObject({ filter: { contact: { eq: 'target' } } });
  await page
    .getByRole('textbox', { name: vi['admin.search'], exact: true })
    .fill('missing');
  await expect(rows).toHaveCount(0);
  await expect(page.getByText(/Không có kết quả cho/)).toContainText(
    vi['admin.demo.overdue'],
  );
  await page
    .locator('.collection-placeholder')
    .getByRole('button', { name: vi['admin.clear'], exact: true })
    .click();
  await expect(rows).toHaveCount(25);
  expect(requests.at(-1)).toMatchObject({ filter: {} });
  expect(requests.at(-1)).not.toHaveProperty('namedFilter');
  await expectNoOverflow(page);
  const chips = page.locator('.collection-filters');
  expect(
    await chips.evaluate((element) => getComputedStyle(element).flexWrap),
  ).toBe('nowrap');
  await page.screenshot({
    path: info.outputPath(`filters-${info.project.name}.png`),
    fullPage: true,
  });
});
