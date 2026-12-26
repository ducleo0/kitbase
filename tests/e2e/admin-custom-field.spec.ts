// C16-S05: add a column from the table (AC1, AC2, AC4, AC5) against the real
// API and Postgres. Edit and archive from the column menu (AC3, AC6) need the
// field `id` of C16-S05a (#328) and get their e2e with that story's merge.
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const kinds = [
  'text',
  'longtext',
  'number',
  'money',
  'bool',
  'date',
  'datetime',
  'enum',
  'multi',
  'phone',
  'email',
  'link',
  'rating',
  'relation',
] as const;
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;

async function setup(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Thêm cột', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  for (const commands of [
    [
      {
        name: 'platform.install_kit',
        input: { kitId: 'starter', version: '1.0.0' },
      },
    ],
    [
      {
        name: 'contacts.create_contact',
        input: { name: 'Lê Văn Cột', phone: '0901234567' },
      },
    ],
  ]) {
    const response = await page.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
  }
  return workspaceId;
}
const listUrl = (workspaceId: string) =>
  `/w/${workspaceId}/collections/contacts.contact`;
const head = (page: Page, name: string) =>
  page.locator('.collection-table-head [data-field-head]', { hasText: name });

test('C16-S05 AC1, AC2: kind list, form, new column at the end, undo', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();

  // AC1: 14 kinds in the T20 order, search, no explanation lines.
  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  const list = page.getByRole('dialog', {
    name: vi['admin.field_kind_choose'],
  });
  await expect(list.locator('.field-kinds button')).toHaveText(
    kinds.map((kind) => vi[`admin.kind.${kind}`]),
  );
  await list.getByRole('textbox').fill('DATE');
  await expect(list.locator('.field-kinds button')).toHaveText([
    vi['admin.kind.date'],
    vi['admin.kind.datetime'],
  ]);
  await list.getByRole('textbox').fill('');
  await list
    .getByRole('button', { name: vi['admin.kind.text'], exact: true })
    .click();

  // AC2: Text field "Ngày sinh nhật" lands at the end, focus on its title.
  const form = page.getByRole('dialog', { name: vi['admin.add_field'] });
  await form.getByLabel(vi['admin.field_name']).fill('Sinh nhật');
  await expect(
    form.getByText(
      vi['admin.field_count'].replace('{count}', '0').replace('{max}', '30'),
    ),
  ).toBeVisible();
  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form).toBeHidden();
  const added = head(page, 'Sinh nhật');
  await expect(added).toBeVisible();
  await expect(added).toBeFocused();
  const titles = await page
    .locator(
      '.collection-table-head [data-field-head], .collection-table-head > span',
    )
    .allTextContents();
  expect(titles.at(-1)).toContain('Sinh nhật');
  const toast = page.getByText(
    vi['admin.field_created'].replace('{name}', 'Sinh nhật'),
  );
  await expect(toast).toBeVisible();

  // Undo of the toast archives the field: the column goes.
  await page.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(added).toBeHidden();
  await expectNoOverflow(page);

  // Select with a colour, Number with decimals, Relation target and one/many.
  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await page
    .getByRole('button', { name: vi['admin.kind.enum'], exact: true })
    .click();
  const select = page.getByRole('dialog', { name: vi['admin.add_field'] });
  await select.getByLabel(vi['admin.field_name']).fill('Hạng');
  await select
    .getByRole('textbox', {
      name: vi['admin.option_label'].replace('{n}', '1'),
      exact: true,
    })
    .fill('Vàng');
  await select
    .getByRole('button', {
      name: new RegExp(`^${vi['admin.option_color'].replace('{n}', '1')}:`),
    })
    .click();
  await select.getByRole('button', { name: vi['admin.color.1'] }).click();
  await select
    .getByRole('button', { name: vi['admin.option_add'], exact: true })
    .click();
  await select
    .getByRole('textbox', {
      name: vi['admin.option_label'].replace('{n}', '2'),
      exact: true,
    })
    .fill('Bạc');
  await select.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(head(page, 'Hạng')).toBeVisible();

  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await page
    .getByRole('button', { name: vi['admin.kind.number'], exact: true })
    .click();
  const number = page.getByRole('dialog', { name: vi['admin.add_field'] });
  await expect(number.getByText('1.234,5679')).toBeVisible();
  await number.getByLabel(vi['admin.field_name']).fill('Điểm');
  await number.getByText('1.234,6').click();
  await number.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(head(page, 'Điểm')).toBeVisible();

  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await page
    .getByRole('button', { name: vi['admin.kind.relation'], exact: true })
    .click();
  const relation = page.getByRole('dialog', { name: vi['admin.add_field'] });
  await expect(relation.getByText(vi['admin.relation_target'])).toBeVisible();
  await expect(relation.getByText(vi['admin.relation_one'])).toBeVisible();
  await expect(relation.getByText(vi['admin.relation_many'])).toBeVisible();
  await relation
    .getByRole('button', { name: vi['admin.field_cancel'] })
    .click();
});

test('C16-S05 AC4: field errors, offline, no close on outside click', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await page
    .getByRole('button', { name: vi['admin.kind.text'], exact: true })
    .click();
  const form = page.getByRole('dialog', { name: vi['admin.add_field'] });
  const name = form.getByLabel(vi['admin.field_name']);

  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form.getByText(vi['admin.field_name_required'])).toBeVisible();
  await expect(name).toBeFocused();
  await name.fill('a');
  await expect(form.getByText(vi['admin.field_name_required'])).toBeHidden();

  await name.fill('a'.repeat(81));
  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form.getByText(vi['admin.field_name_too_long'])).toBeVisible();

  // Outside click keeps the form open and the text.
  await page.mouse.click(2, 2);
  await expect(form).toBeVisible();
  await expect(name).toHaveValue('a'.repeat(81));

  // Offline: banner in the form, text kept, form open.
  await name.fill('Mạng yếu');
  await page.route(`**/api/w/${workspaceId}/commands`, (route) =>
    route.abort('failed'),
  );
  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form.getByText(vi['admin.field_save_error'])).toBeVisible();
  await expect(name).toHaveValue('Mạng yếu');

  // Session over (401): banner, form stays.
  await page.unroute(`**/api/w/${workspaceId}/commands`);
  await page.route(`**/api/w/${workspaceId}/commands`, (route) =>
    route.fulfill({ status: 401, json: { code: 'auth.unauthenticated' } }),
  );
  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form.getByText(vi['admin.session_error'])).toBeVisible();
  await expect(name).toHaveValue('Mạng yếu');
});

test('C16-S05 AC4: select without an option is refused under the list', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await page
    .getByRole('button', { name: vi['admin.kind.enum'], exact: true })
    .click();
  const form = page.getByRole('dialog', { name: vi['admin.add_field'] });
  await form.getByLabel(vi['admin.field_name']).fill('Hạng');
  await form.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(form.getByText(vi['admin.options_required'])).toBeVisible();
});

test('C16-S05 AC4: 30 fields open the limit message, not the kind list', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  for (let index = 0; index < 30; index++) {
    const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
      headers: jsonHeaders,
      data: {
        idempotencyKey: crypto.randomUUID(),
        commands: [
          {
            name: 'platform.define_custom_field',
            input: {
              entity: 'contacts.contact',
              kind: 'text',
              label: `Trường ${String(index + 1)}`,
              pii: false,
            },
          },
        ],
      },
    });
    expect(response.ok()).toBe(true);
  }
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await page.getByRole('button', { name: vi['admin.add_field'] }).click();
  await expect(
    page.getByText(vi['admin.field_limit'].replace('{max}', '30')),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.kind.text'], exact: true }),
  ).toBeHidden();
  await page.getByRole('button', { name: vi['common.close'] }).click();
  await expectNoOverflow(page);
});

test('C16-S05 AC5: Nhân viên has no + and no Thêm trường in Cột', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.route(`**/api/w/${workspaceId}/me`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      role: string;
      permissions: string[];
    };
    await route.fulfill({
      response,
      json: {
        ...body,
        role: 'staff',
        permissions: body.permissions.filter(
          (key) => key !== 'platform.manage_custom_fields',
        ),
      },
    });
  });
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.add_field'] }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  await expect(
    page
      .getByRole('dialog', { name: vi['admin.columns_title'] })
      .getByRole('button', { name: vi['admin.add_field'] }),
  ).toHaveCount(0);
});

test('C16-S05: long field name stays inside the frame at every width', async ({
  page,
}) => {
  const workspaceId = await setup(page);
  const label = 'Tên trường rất dài '.repeat(4).trim();
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'platform.define_custom_field',
          input: {
            entity: 'contacts.contact',
            kind: 'text',
            label,
            pii: false,
          },
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await expectNoOverflow(page);
  if (wide(page)) {
    const frame = await page.locator('.collection-grid').boundingBox();
    const text = await head(page, label).boundingBox();
    if (!frame || !text) throw new Error('Missing box');
    expect(text.x).toBeGreaterThanOrEqual(frame.x);
    await expect(head(page, label)).toHaveText(label);
  }
});

test('C16-S05 AC3: edit and archive a field from the column menu', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'platform.define_custom_field',
          input: {
            entity: 'contacts.contact',
            kind: 'number',
            label: 'Điểm',
            pii: false,
            scale: 1,
          },
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();

  // Sửa trường: kind and decimals are shown locked, the name can change.
  await head(page, 'Điểm').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_edit'], exact: true })
    .click();
  const form = page.getByRole('dialog', { name: vi['admin.field_edit'] });
  await expect(form.getByText(vi['admin.kind_locked'])).toBeVisible();
  await form.getByLabel(vi['admin.field_name']).fill('Điểm thưởng');
  await form
    .getByRole('button', { name: vi['admin.field_save'], exact: true })
    .click();
  await expect(head(page, 'Điểm thưởng')).toBeVisible();
  await expect(
    page.getByText(vi['admin.field_saved'].replace('{name}', 'Điểm thưởng')),
  ).toBeVisible();

  // Lưu trữ trường: no confirmation, column goes, Hoàn tác brings it back.
  await head(page, 'Điểm thưởng').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_archive'], exact: true })
    .click();
  await expect(head(page, 'Điểm thưởng')).toBeHidden();
  await expect(
    page.getByText(vi['admin.field_archived'].replace('{name}', 'Điểm thưởng')),
  ).toBeVisible();
  await page.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(head(page, 'Điểm thưởng')).toBeVisible();
});

test('C16-S05 AC3: hide then show a saved option in Sửa trường (T15)', async ({
  page,
}) => {
  test.skip(!wide(page), 'Ô + chỉ từ 768px');
  const workspaceId = await setup(page);
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'platform.define_custom_field',
          input: {
            entity: 'contacts.contact',
            kind: 'enum',
            label: 'Hạng',
            pii: false,
            enumValues: [
              { label: 'Vàng', color: 1 },
              { label: 'Bạc', color: 0 },
            ],
          },
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await head(page, 'Hạng').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_edit'], exact: true })
    .click();
  const form = page.getByRole('dialog', { name: vi['admin.field_edit'] });
  const hide = vi['admin.option_archive'].replace('{n}', '1');
  const show = vi['admin.option_restore'].replace('{n}', '1');
  await form.getByRole('button', { name: hide, exact: true }).click();
  await expect(
    form.getByRole('button', { name: show, exact: true }),
  ).toHaveText(show);
  await expect(
    form.getByRole('textbox', {
      name: vi['admin.option_label'].replace('{n}', '1'),
      exact: true,
    }),
  ).not.toBeEditable();
  await form.getByRole('button', { name: show, exact: true }).click();
  await expect(
    form.getByRole('button', { name: hide, exact: true }),
  ).toHaveText(hide);
});
