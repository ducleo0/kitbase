// C16-S09 T03: move fields up/down, restore an archived field, stale list and
// one toast at a time (flow C05 T18; ADR-021 §6 "Đổi thứ tự trường").
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  command,
  expectNoOverflow,
  joinStaff,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';
import { salesKit } from '../../packages/kits/sales/manifest.js';

const entity = 'contacts.contact';
const listUrl = (workspaceId: string) =>
  `/w/${workspaceId}/collections/${entity}`;
const editUrl = (workspaceId: string, contactId: string) =>
  `/w/${workspaceId}/collections/${entity}/${contactId}/edit`;
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

interface ListedField {
  id: string;
  key: string;
  label: string;
  status: string;
}

async function setup(page: Page, labels: readonly string[] = []) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Trường dữ liệu', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  await command(page, base, 'platform.install_kit', {
    kitId: 'starter',
    version: '1.0.0',
  });
  const fields = new Map<string, { fieldId: string; key: string }>();
  for (const label of labels) {
    const result = await command(page, base, 'platform.define_custom_field', {
      entity,
      kind: 'text',
      label,
      pii: false,
    });
    const output = result.outputs[0] as
      { fieldId: string; key: string } | undefined;
    if (!output) throw new Error('Missing define_custom_field output');
    fields.set(label, output);
  }
  const contact = await command(page, base, 'contacts.create_contact', {
    name: 'Khách Trường',
    phone: '0901234567',
  });
  const contactId = (contact.outputs[0] as { contactId?: string } | undefined)
    ?.contactId;
  if (!contactId) throw new Error('Missing contactId');
  return { workspaceId, base, fields, contactId };
}

async function listFields(
  page: Page,
  workspaceId: string,
): Promise<ListedField[]> {
  const response = await page.request.post(`/api/w/${workspaceId}/queries`, {
    headers: jsonHeaders,
    data: {
      queries: [{ name: 'platform.list_custom_fields', input: { entity } }],
    },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    results: {
      ok: boolean;
      data?: { fields: ListedField[] };
    }[];
  };
  const result = body.results[0];
  if (!result?.ok || !result.data) throw new Error('list_custom_fields failed');
  return result.data.fields;
}

async function openFieldsPage(page: Page, workspaceId: string) {
  await page.goto(listUrl(workspaceId));
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await page
    .getByRole('button', { name: vi['admin.page_more'], exact: true })
    .click();
  await page
    .getByRole('menuitem', { name: vi['admin.fields_manage'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/contacts\\.contact/fields$`),
  );
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: fill(vi['admin.fields_title'], {
        entity: vi['contacts.module.label'],
      }),
      exact: true,
    }),
  ).toBeVisible();
}

const group = (page: Page, title: string) =>
  page
    .locator('.fields-group')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const customGroup = (page: Page) => group(page, vi['admin.fields_custom']);
const archivedGroup = (page: Page) => group(page, vi['admin.fields_archived']);
const activeNames = (page: Page) =>
  customGroup(page).locator('.fields-item .fields-name');
const activeOrder = (page: Page) => activeNames(page).allTextContents();
const moreButton = (page: Page, label: string) =>
  page.getByRole('button', {
    name: fill(vi['admin.field_actions'], { name: label }),
    exact: true,
  });
const toast = (page: Page) => page.locator('.record-toast');

test('C16-S09 T03: move down, toast and undo; table and edit form follow the new order', async ({
  page,
}) => {
  const { workspaceId, fields, contactId } = await setup(page, [
    'Mã nội bộ',
    'Ghi chú thêm',
  ]);
  const first = fields.get('Mã nội bộ');
  const second = fields.get('Ghi chú thêm');
  if (!first || !second) throw new Error('Missing defined fields');

  await openFieldsPage(page, workspaceId);
  await expect(
    page.getByText(fill(vi['admin.field_count'], { count: '2', max: '30' })),
  ).toBeVisible();
  await expect(activeNames(page)).toHaveText(['Mã nội bộ', 'Ghi chú thêm']);

  // Ends hide the move that has nowhere to go (no disabled item).
  await moreButton(page, 'Mã nội bộ').click();
  await expect(
    page.getByRole('menuitem', {
      name: vi['admin.field_move_up'],
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', {
      name: vi['admin.field_move_down'],
      exact: true,
    }),
  ).toBeVisible();

  // Chuyển xuống: order swaps, toast names the new position, focus returns.
  await page
    .getByRole('menuitem', { name: vi['admin.field_move_down'], exact: true })
    .click();
  await expect(activeNames(page)).toHaveText(['Ghi chú thêm', 'Mã nội bộ']);
  await expect(toast(page)).toHaveCount(1);
  await expect(toast(page)).toContainText(
    fill(vi['admin.field_moved'], { name: 'Mã nội bộ', n: '2' }),
  );
  await expect(moreButton(page, 'Mã nội bộ')).toBeFocused();

  // The last row now has no Chuyển xuống either.
  await moreButton(page, 'Mã nội bộ').click();
  await expect(
    page.getByRole('menuitem', {
      name: vi['admin.field_move_down'],
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', {
      name: vi['admin.field_move_up'],
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Hoàn tác puts the whole list back in the earlier order.
  await page
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(activeNames(page)).toHaveText(['Mã nội bộ', 'Ghi chú thêm']);
  await expect(toast(page)).toContainText(vi['admin.undone']);

  // Move again and keep it: the table columns and the edit form follow.
  await moreButton(page, 'Mã nội bộ').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_move_down'], exact: true })
    .click();
  await expect(activeNames(page)).toHaveText(['Ghi chú thêm', 'Mã nội bộ']);
  await expect(toast(page)).toHaveCount(1);

  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(page.locator('.collection-row').first()).toBeVisible();
  if (wide(page)) {
    const column = async (key: string) => {
      const box = await page
        .locator(`.collection-table-head [data-field-head="custom.${key}"]`)
        .boundingBox();
      if (!box) throw new Error('Missing custom column head');
      return box;
    };
    expect((await column(second.key)).x).toBeLessThan(
      (await column(first.key)).x,
    );
  }
  await page.goto(editUrl(workspaceId, contactId));
  const input = async (key: string) => {
    const box = await page
      .locator(`[id="record-field-custom.${key}"]`)
      .boundingBox();
    if (!box) throw new Error('Missing custom form field');
    return box;
  };
  expect((await input(second.key)).y).toBeLessThan((await input(first.key)).y);
  await expectNoOverflow(page);
});

test('C16-S09 T03 AC5: restore from Đã lưu trữ, then Hoàn tác archives it again', async ({
  page,
}) => {
  const { workspaceId } = await setup(page, ['Mã nội bộ', 'Ghi chú thêm']);
  await openFieldsPage(page, workspaceId);
  await expect(activeNames(page)).toHaveText(['Mã nội bộ', 'Ghi chú thêm']);

  await moreButton(page, 'Ghi chú thêm').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_archive'], exact: true })
    .click();
  await expect(activeNames(page)).toHaveText(['Mã nội bộ']);
  await expect(toast(page)).toContainText(
    fill(vi['admin.field_archived'], { name: 'Ghi chú thêm' }),
  );
  await expect(
    archivedGroup(page).locator('.fields-item .fields-name'),
  ).toHaveText(['Ghi chú thêm']);

  // Khôi phục trường: back at its old place with a toast that can be undone.
  await archivedGroup(page)
    .getByRole('button', { name: vi['admin.field_restore'], exact: true })
    .click();
  await expect(activeNames(page)).toHaveText(['Mã nội bộ', 'Ghi chú thêm']);
  await expect(
    archivedGroup(page).getByText(vi['admin.fields_archived_empty']),
  ).toBeVisible();
  await expect(toast(page)).toHaveCount(1);
  await expect(toast(page)).toContainText(
    fill(vi['admin.field_restored'], { name: 'Ghi chú thêm' }),
  );
  await page
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(vi['admin.undone']);
  await expect(activeNames(page)).toHaveText(['Mã nội bộ']);
  await expect(
    archivedGroup(page).locator('.fields-item .fields-name'),
  ).toHaveText(['Ghi chú thêm']);
  await expectNoOverflow(page);
});

test('C16-S09 T03: an order changed elsewhere is refused, reloaded and shown', async ({
  page,
}) => {
  const { workspaceId } = await setup(page, ['Mã nội bộ', 'Ghi chú thêm']);
  await openFieldsPage(page, workspaceId);
  await expect(activeNames(page)).toHaveText(['Mã nội bộ', 'Ghi chú thêm']);

  // Someone else swaps the two fields after this page was opened.
  const ids = (await listFields(page, workspaceId))
    .filter((field) => field.status === 'active')
    .map((field) => field.id);
  expect(ids).toHaveLength(2);
  const [firstId, secondId] = ids;
  if (!firstId || !secondId) throw new Error('Expected two active fields');
  const swapped = [secondId, firstId];
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'platform.reorder_custom_fields',
          input: { entity, expectedFieldIds: ids, fieldIds: swapped },
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { status: string; code?: string };
  expect(body.status, body.code ?? '').toBe('applied');

  // The stale page tries Chuyển xuống: refused, no toast, latest order shown.
  await moreButton(page, 'Mã nội bộ').click();
  await page
    .getByRole('menuitem', { name: vi['admin.field_move_down'], exact: true })
    .click();
  await expect(page.getByText(vi['admin.field_order_changed'])).toBeVisible();
  await expect(activeNames(page)).toHaveText(['Ghi chú thêm', 'Mã nội bộ']);
  await expect(toast(page)).toHaveCount(0);
  expect(await activeOrder(page)).toEqual(['Ghi chú thêm', 'Mã nội bộ']);
});

test('C16-S09 T03 at 360px: enter through "…", add a field through the sheet, no sideways scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const { workspaceId } = await setup(page);
  await openFieldsPage(page, workspaceId);
  await expectNoOverflow(page);
  await expect(
    page.getByText(fill(vi['admin.field_count'], { count: '0', max: '30' })),
  ).toBeVisible();

  await page
    .getByRole('button', { name: vi['admin.add_field'], exact: true })
    .click();
  const kinds = page.getByRole('dialog', {
    name: vi['admin.field_kind_choose'],
  });
  await kinds
    .getByRole('button', { name: vi['admin.kind.text'], exact: true })
    .click();
  const form = page.getByRole('dialog', {
    name: vi['admin.add_field'],
    exact: true,
  });
  await expect(form).toBeVisible();
  const box = await form.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('Missing sheet box');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  // Below 768px the field form is a bottom sheet.
  expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThan(2);
  await expectNoOverflow(page);

  await form.getByLabel(vi['admin.field_name']).fill('Sinh nhật');
  await form
    .getByRole('button', { name: vi['admin.add_field'], exact: true })
    .click();
  await expect(form).toBeHidden();
  await expect(activeNames(page)).toHaveText(['Sinh nhật']);
  await expect(
    page.getByText(fill(vi['admin.field_count'], { count: '1', max: '30' })),
  ).toBeVisible();
  await expect(toast(page)).toHaveCount(1);
  await expectNoOverflow(page);
});

test('C16-S09 T03 AC4: Nhân viên reads fields only, without archive block or add', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await setup(page, ['Mã nội bộ']);
  const { staff, context } = await joinStaff(page, browser, base);
  try {
    await staff.goto(listUrl(workspaceId));
    await expect(staff.locator('.collection-row').first()).toBeVisible();
    await staff
      .getByRole('button', { name: vi['admin.page_more'], exact: true })
      .click();
    await staff
      .getByRole('menuitem', { name: vi['admin.fields_manage'], exact: true })
      .click();
    await expect(
      staff.getByRole('heading', {
        level: 1,
        name: fill(vi['admin.fields_title'], {
          entity: vi['contacts.module.label'],
        }),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      staff.getByText(vi['admin.field_owner_only'], { exact: true }),
    ).toBeVisible();
    await expect(activeNames(staff)).toHaveText(['Mã nội bộ']);
    await expect(
      staff.getByRole('heading', {
        name: vi['admin.fields_archived'],
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      staff.getByRole('button', { name: vi['admin.add_field'], exact: true }),
    ).toHaveCount(0);
    await expect(moreButton(staff, 'Mã nội bộ')).toHaveCount(0);
    await expect(
      staff.getByText(fill(vi['admin.field_count'], { count: '1', max: '30' })),
    ).toHaveCount(0);
    await expectNoOverflow(staff);
  } finally {
    await context.close();
  }
});

test('C16-S09 AC1: a data type without custom fields has no menu, add or page', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Tồn kho', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  await command(page, `/api/w/${workspaceId}`, 'platform.install_kit', {
    kitId: 'sales',
    version: salesKit.version,
  });
  const stock = `/w/${workspaceId}/collections/inventory.stock_level`;
  await page.goto(stock);
  await expect(page.locator('.collection-page h1')).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.page_more'], exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: vi['admin.add_field'], exact: true }),
  ).toHaveCount(0);
  await page.goto(`${stock}/fields`);
  await expect(page.getByText(vi['admin.denied'])).toBeVisible();
});
