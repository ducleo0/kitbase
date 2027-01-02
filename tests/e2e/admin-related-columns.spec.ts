// K01-P7 ca 10, 14: a related block shows the child list view's columns. The
// metadata and the HTTP data plane are fakes on the neutral `sample` module:
// one batch read per page, each value formatted by its kind, a denied ref
// never leaking its title, rows two-tier on a phone and a column grid with a
// header row from 768px.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000071';
const parentId = '00000000-0000-4000-8000-000000000001';
const firstId = '00000000-0000-4000-8000-000000000011';
const secondId = '00000000-0000-4000-8000-000000000012';
const refOneId = '00000000-0000-4000-8000-000000000021';
const refTwoId = '00000000-0000-4000-8000-000000000022';
const parentName = 'Liên hệ cha';
const firstName = 'Công việc một';
const secondName = 'Công việc hai';
const visibleRefTitle = 'Khách liên kết';
const hiddenRefTitle = 'Tên bí mật bị ẩn';

const column = (field: string, kind: string, labelKey: string) => ({
  field,
  kind,
  labelKey,
});
const relatedColumns = [
  column('name', 'text', 'admin.demo.name'),
  column('amount', 'money', 'admin.demo.retail.cashbook.amount'),
  column('count', 'int', 'admin.demo.retail.stock.qty'),
  column('day', 'date', 'admin.demo.retail.cashbook.date'),
  {
    ...column('state', 'enum', 'admin.demo.status'),
    enumLabels: { active: 'admin.all' },
  },
  { ...column('link', 'ref', 'admin.demo.link'), ref: 'sample.item' },
];
const rows = [
  {
    id: firstId,
    name: firstName,
    amount: 1_250_000,
    count: 1_280,
    day: '2026-11-14',
    state: 'active',
    link: refOneId,
    refs: {
      link: { id: refOneId, title: visibleRefTitle, hidden: false },
    },
  },
  {
    id: secondId,
    name: secondName,
    amount: null,
    count: null,
    day: null,
    state: null,
    link: refTwoId,
    refs: { link: { id: refTwoId, title: hiddenRefTitle, hidden: true } },
  },
];

const views = () => [
  {
    entity: 'sample.record',
    kind: 'list',
    labelKey: 'admin.demo.records',
    query: 'sample.records',
    titleField: 'name',
    columns: [column('name', 'text', 'admin.demo.name')],
  },
  {
    entity: 'sample.record',
    kind: 'detail',
    labelKey: 'admin.demo.records',
    query: 'sample.records',
    titleField: 'name',
    columns: [column('name', 'text', 'admin.demo.name')],
    related: [
      {
        entity: 'sample.item',
        query: 'sample.items',
        field: 'parent',
        titleField: 'name',
        labelKey: 'admin.demo.items',
        columns: relatedColumns,
      },
    ],
  },
  {
    entity: 'sample.item',
    kind: 'detail',
    query: 'sample.items',
    labelKey: 'admin.demo.items',
    titleField: 'name',
    columns: [column('name', 'text', 'admin.demo.name')],
  },
];

async function fake(page: Page) {
  const reads: unknown[][] = [];
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'columns@example.com' },
        session: { id: 'related-columns-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'columns@example.com',
        workspaces: [
          { id: workspaceId, name: 'Khối liên quan thử', role: 'owner' },
        ],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Khối liên quan thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({
        queries: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                schemaHash: 'related-columns',
                modules: [
                  {
                    id: 'sample',
                    labelKey: 'admin.list',
                    screens: [],
                    views: views(),
                  },
                ],
              },
            },
          ],
        },
      });
    reads.push(queries);
    await route.fulfill({
      json: {
        results: queries.map((query) => {
          const ids = z.array(z.string()).optional().parse(query.input.ids);
          return {
            ok: true,
            data: {
              nextCursor: null,
              items:
                query.name === 'sample.records'
                  ? [{ id: parentId, name: parentName }]
                  : rows.filter((row) => !ids || ids.includes(row.id)),
            },
          };
        }),
      },
    });
  });
  return { reads };
}

const openDetail = (page: Page) =>
  page.goto(`/w/${workspaceId}/collections/sample.record/${parentId}`);

test('K01-P7 ca 10: related rows show formatted columns in one batch read and open the child from a value cell', async ({
  page,
}, info) => {
  const { reads } = await fake(page);
  await openDetail(page);
  await expect(
    page.getByRole('heading', { name: parentName, exact: true }),
  ).toBeVisible();
  const block = page.getByRole('region', {
    name: vi['admin.demo.items'],
    exact: true,
  });
  await expect(block).toBeVisible();
  // One batch read for the record and its block: no per-row query.
  expect(reads).toHaveLength(1);
  expect(reads[0]).toEqual([
    {
      name: 'sample.records',
      input: { ids: [parentId], include: { refs: true } },
    },
    {
      name: 'sample.items',
      input: {
        filter: { parent: { eq: parentId } },
        limit: 25,
        include: { refs: true },
      },
    },
  ]);
  const rowsLocator = block.locator('.related-row');
  await expect(rowsLocator).toHaveCount(2);
  await expect(block.getByRole('link')).toHaveCount(2);
  await expect(
    block.getByRole('link', { name: firstName, exact: true }),
  ).toHaveAttribute(
    'href',
    `/w/${workspaceId}/collections/sample.item/${firstId}`,
  );
  await expect(
    block.getByRole('link', { name: secondName, exact: true }),
  ).toHaveAttribute(
    'href',
    `/w/${workspaceId}/collections/sample.item/${secondId}`,
  );
  const firstCells = rowsLocator.nth(0).locator('.related-cell');
  await expect(firstCells).toHaveCount(5);
  expect(await firstCells.nth(0).textContent()).toBe(
    `${vi['admin.demo.retail.cashbook.amount']} 1.250.000\u00a0₫`,
  );
  expect(await firstCells.nth(1).textContent()).toBe(
    `${vi['admin.demo.retail.stock.qty']} 1.280`,
  );
  expect(await firstCells.nth(2).textContent()).toBe(
    `${vi['admin.demo.retail.cashbook.date']} 14/11/2026`,
  );
  expect(await firstCells.nth(3).textContent()).toBe(
    `${vi['admin.demo.status']} ${vi['admin.all']}`,
  );
  expect(await firstCells.nth(4).textContent()).toBe(
    `${vi['admin.demo.link']} ${visibleRefTitle}`,
  );
  const secondCells = rowsLocator.nth(1).locator('.related-cell');
  await expect(secondCells).toHaveCount(5);
  for (const [index, label] of [
    [0, vi['admin.demo.retail.cashbook.amount']],
    [1, vi['admin.demo.retail.stock.qty']],
    [2, vi['admin.demo.retail.cashbook.date']],
    [3, vi['admin.demo.status']],
  ] as const)
    expect(await secondCells.nth(index).textContent()).toBe(`${label} —`);
  expect(await secondCells.nth(4).textContent()).toBe(
    `${vi['admin.demo.link']} ${vi['admin.no_access']}`,
  );
  expect(await page.locator('body').textContent()).not.toContain(
    hiddenRefTitle,
  );
  expect(reads).toHaveLength(1);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`related-columns-${info.project.name}.png`),
    fullPage: true,
  });
  // A click on the value area (not the name) still opens the child record.
  const rowBox = await rowsLocator.nth(0).boundingBox();
  const valueBox = await firstCells.nth(0).boundingBox();
  if (!rowBox || !valueBox) throw new Error('related row boxes missing');
  await rowsLocator.nth(0).click({
    position: {
      x: valueBox.x - rowBox.x + valueBox.width / 2,
      y: valueBox.y - rowBox.y + valueBox.height / 2,
    },
  });
  await expect(
    page.getByRole('heading', { name: firstName, exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    new RegExp(`/collections/sample.item/${firstId}$`),
  );
});

test('K01-P7 ca 10, 14: related rows are two-tier at 360px and a column grid from 768px', async ({
  page,
}, info) => {
  const mobile = info.project.name === 'mobile';
  if (mobile) await page.setViewportSize({ width: 360, height: 800 });
  await fake(page);
  await openDetail(page);
  const block = page.getByRole('region', {
    name: vi['admin.demo.items'],
    exact: true,
  });
  await expect(block.locator('.related-row')).toHaveCount(2);
  const row = block.locator('.related-row').first();
  const name = row.getByRole('link', { name: firstName, exact: true });
  const value = row.locator('.related-cell').first();
  const rowBox = await row.boundingBox();
  const nameBox = await name.boundingBox();
  const valueBox = await value.boundingBox();
  if (!rowBox || !nameBox || !valueBox)
    throw new Error('related row boxes missing');
  // ca 14: rows keep a 44px touch target and never scroll sideways.
  expect(rowBox.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  if (mobile) {
    // ca 10: a phone row has two tiers — the value sits below the name.
    await expect(block.locator('.related-head')).toBeHidden();
    expect(valueBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height);
  } else {
    // ca 10: from 768px the header row shows labels and the value shares
    // the name's line, to its right.
    const head = block.locator('.related-head');
    await expect(head).toBeVisible();
    for (const label of [
      vi['admin.demo.name'],
      vi['admin.demo.retail.cashbook.amount'],
      vi['admin.demo.retail.stock.qty'],
      vi['admin.demo.retail.cashbook.date'],
      vi['admin.demo.status'],
      vi['admin.demo.link'],
    ])
      await expect(head).toContainText(label);
    expect(valueBox.y).toBeLessThan(nameBox.y + nameBox.height);
    expect(nameBox.y).toBeLessThan(valueBox.y + valueBox.height);
    expect(valueBox.x).toBeGreaterThan(nameBox.x);
  }
  await page.screenshot({
    path: info.outputPath(
      `related-columns-${mobile ? '360' : '1280'}-${info.project.name}.png`,
    ),
    fullPage: true,
  });
});
