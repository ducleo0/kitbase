import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

test('C05-S08 detail batches reads, formats fields, hides denied refs, pages related rows and handles missing ids', async ({
  page,
}, info) => {
  const workspaceId = '00000000-0000-4000-8000-000000000008';
  const recordId = '00000000-0000-4000-8000-000000000001';
  const targetId = '00000000-0000-4000-8000-000000000002';
  const email = `${'long'.repeat(30)}@example.com`;
  const title = 'Bản ghi có tên rất dài '.repeat(12);
  let denied = false;
  let missing = false;
  let editable = true;
  let emptyRelated = false;
  const reads: unknown[][] = [];
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'detail@example.com' },
        session: { id: 'detail-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'detail@example.com',
        workspaces: [{ id: workspaceId, name: 'Chi tiết thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Chi tiết thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  const column = (field: string, kind = 'text') => ({
    field,
    kind,
    labelKey: `admin.demo.${field}`,
  });
  const views = () => [
    {
      entity: 'sample.record',
      kind: 'list',
      labelKey: 'admin.demo.records',
      query: 'sample.records',
      titleField: 'name',
      columns: [column('name')],
    },
    {
      entity: 'sample.record',
      kind: 'detail',
      labelKey: 'admin.demo.records',
      query: 'sample.records',
      titleField: 'name',
      columns: [
        column('name'),
        column('phone', 'phone'),
        column('email', 'email'),
        { ...column('status', 'enum'), enumLabels: { active: 'admin.all' } },
        { ...column('link', 'ref'), ref: 'sample.item' },
        column('person', 'member'),
        column('date', 'date'),
        column('datetime', 'datetime'),
      ],
      related: denied
        ? []
        : [
            {
              entity: 'sample.item',
              query: 'sample.items',
              field: 'parent',
              titleField: 'name',
              labelKey: 'admin.demo.items',
              sort: { field: 'name', dir: 'desc' },
            },
          ],
    },
    {
      entity: 'sample.item',
      kind: 'detail',
      query: 'sample.items',
      labelKey: 'admin.demo.items',
      titleField: 'name',
      columns: [column('name')],
    },
    ...(editable
      ? [
          {
            entity: 'sample.record',
            kind: 'form',
            command: 'sample.edit',
            query: 'sample.records',
            formMode: 'edit',
            labelKey: 'admin.demo.records',
            // ADR-019 §6: only forms with full metadata are rendered.
            form: {
              idInput: 'recordId',
              idOutput: 'id',
              fields: [
                {
                  input: 'name',
                  field: 'name',
                  kind: 'text',
                  labelKey: 'admin.demo.name',
                  required: false,
                  nullable: false,
                },
              ],
            },
          },
        ]
      : []),
  ];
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
                schemaHash: 'detail',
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
        results: queries.map((query) => ({
          ok: true,
          data: {
            nextCursor:
              query.name === 'sample.items' &&
              !query.input.ids &&
              !query.input.cursor &&
              !emptyRelated
                ? 'page-2'
                : null,
            items:
              query.name === 'sample.records'
                ? missing
                  ? []
                  : [
                      {
                        id: recordId,
                        name: title,
                        phone: '0901234567',
                        email,
                        status: 'active',
                        link: targetId,
                        person: targetId,
                        date: '2026-11-14',
                        datetime: '2026-11-15T07:30:00Z',
                        refs: {
                          link: {
                            id: targetId,
                            title: denied ? null : 'Đích liên kết',
                            hidden: denied,
                          },
                          person: {
                            id: targetId,
                            title: 'Thành viên cũ',
                            hidden: false,
                            inactive: true,
                          },
                        },
                      },
                    ]
                : emptyRelated
                  ? []
                  : [
                      {
                        id: query.input.cursor
                          ? '00000000-0000-4000-8000-000000000003'
                          : targetId,
                        name: query.input.cursor
                          ? 'Bản ghi thứ hai'
                          : 'Đích liên kết',
                      },
                    ],
          },
        })),
      },
    });
  });
  const open = () =>
    page.goto(`/w/${workspaceId}/collections/sample.record/${recordId}`);
  await open();
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  const statusBadge = page.locator('.record-status');
  await expect(statusBadge).toBeVisible();
  await expect(statusBadge.locator('[aria-hidden="true"]')).toHaveText('○');
  await expect(statusBadge.locator('span').last()).toHaveText(vi['admin.all']);
  await expect(statusBadge).toHaveCSS('display', 'inline-flex');
  expect(
    await statusBadge.evaluate((element) => {
      const style = getComputedStyle(element);
      return (
        parseFloat(style.borderRadius) > 0 &&
        parseFloat(style.paddingLeft) > 0 &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)'
      );
    }),
  ).toBe(true);
  expect(reads).toHaveLength(1);
  expect(reads[0]).toEqual([
    {
      name: 'sample.records',
      input: { ids: [recordId], include: { refs: true } },
    },
    {
      name: 'sample.items',
      input: {
        filter: { parent: { eq: recordId } },
        sort: { field: 'name', dir: 'desc' },
        limit: 25,
        include: { refs: true },
      },
    },
  ]);
  await expect(
    page.getByRole('link', { name: vi['admin.edit'], exact: true }),
  ).toHaveAttribute(
    'href',
    `/w/${workspaceId}/collections/sample.record/${recordId}/edit`,
  );
  await expect(
    page.getByRole('link', { name: vi['admin.call'] }),
  ).toHaveAttribute('href', 'tel:0901234567');
  await expect(
    page.getByRole('link', { name: vi['admin.email'] }),
  ).toHaveAttribute('href', `mailto:${email}`);
  await expect(
    page.getByText(vi['admin.left'].replace('{name}', 'Thành viên cũ'), {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText('14/11/2026', { exact: true })).toBeVisible();
  await expect(
    page.getByText('14:30 15/11/2026', { exact: true }),
  ).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page
    .getByRole('button', { name: vi['admin.copy'], exact: true })
    .first()
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.copied'] }),
  ).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    '0901234567',
  );
  await expectNoOverflow(page);
  const label = page.locator('.record-detail dt').first();
  const value = page.locator('.record-detail dd').first();
  const labelBox = await label.boundingBox();
  const valueBox = await value.boundingBox();
  expect(valueBox?.y).toBeGreaterThanOrEqual(
    (labelBox?.y ?? 0) + (labelBox?.height ?? 0),
  );
  await page.screenshot({
    path: info.outputPath(`detail-${info.project.name}.png`),
    fullPage: true,
  });
  await page
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Bản ghi thứ hai', exact: true }),
  ).toBeVisible();
  expect(reads).toHaveLength(2);
  await page.locator('dd').getByRole('link', { name: 'Đích liên kết' }).click();
  await expect(
    page.getByRole('heading', { name: 'Đích liên kết', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`sample.item/${targetId}$`));
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  denied = true;
  editable = false;
  await open();
  await expect(
    page.getByText(vi['admin.no_access'], { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: vi['admin.edit'] })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('heading', { name: new RegExp(vi['admin.related']) }),
  ).toHaveCount(0);
  await expect(page.getByText('Đích liên kết', { exact: true })).toHaveCount(0);
  denied = false;
  emptyRelated = true;
  await open();
  await expect(
    page.getByText(vi['admin.related_empty'], { exact: true }),
  ).toBeVisible();
  missing = true;
  for (const id of [
    recordId,
    targetId,
    '00000000-0000-4000-8000-000000000099',
  ]) {
    await page.goto(`/w/${workspaceId}/collections/sample.record/${id}`);
    await expect(
      page.getByRole('heading', { name: vi['admin.missing'], exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: vi['admin.back'], exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: new RegExp(vi['admin.related']) }),
    ).toHaveCount(0);
  }
  missing = false;
  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  // C05-S17: the name cell opens the quick view from 768px; the row edge opens the page.
  await page
    .locator('.collection-row')
    .first()
    .click({ position: { x: 2, y: 2 } });
  await expect(
    page.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
});
