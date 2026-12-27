// C16-S06: custom field values on the generated admin — show by kind (AC1),
// edit on the cell (AC2–AC5) and a hidden option (AC6); flow C05 "Hiện và sửa
// theo kiểu" T22–T26 and ADR-025 §2, §4, against the real API and Postgres.
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '');
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;

interface CommandBody {
  commands: { name: string; input: Record<string, unknown> }[];
  idempotencyKey: string;
}
function watch(page: Page) {
  const commands: CommandBody[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    if (/\/api\/w\/[^/]+\/commands$/.test(request.url()))
      commands.push(request.postDataJSON() as CommandBody);
  });
  return commands;
}

async function run(
  page: Page,
  workspaceId: string,
  commands: { name: string; input: object }[],
): Promise<Record<string, unknown>[]> {
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: { idempotencyKey: crypto.randomUUID(), commands },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    outputs?: Record<string, unknown>[];
  };
  return body.outputs ?? [];
}

async function setup(page: Page, name = 'Trường tự thêm') {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  await run(page, workspaceId, [
    {
      name: 'platform.install_kit',
      input: { kitId: 'starter', version: '1.0.0' },
    },
  ]);
  return workspaceId;
}

interface Field {
  id: string;
  key: string;
}
async function defineField(
  page: Page,
  workspaceId: string,
  input: Record<string, unknown>,
): Promise<Field> {
  const [output] = await run(page, workspaceId, [
    {
      name: 'platform.define_custom_field',
      input: { entity: 'contacts.contact', pii: false, ...input },
    },
  ]);
  if (!output) throw new Error('Missing define output');
  return { id: String(output.fieldId), key: String(output.key) };
}

async function createContact(
  page: Page,
  workspaceId: string,
  input: Record<string, unknown>,
) {
  const [output] = await run(page, workspaceId, [
    { name: 'contacts.create_contact', input },
  ]);
  if (!output) throw new Error('Missing contact output');
  return String(output.contactId);
}

const listUrl = (workspaceId: string) =>
  `/w/${workspaceId}/collections/contacts.contact`;
const detailUrl = (workspaceId: string, id: string) =>
  `${listUrl(workspaceId)}/${id}`;
const cell = (page: Page, key: string) =>
  page.locator(`[data-cell="custom.${key}"]`);
const editor = (page: Page) => page.locator('.cell-editor .input');
const toast = (page: Page) => page.locator('.record-toast');
const savedMessage = (field: string, name: string) =>
  fill(vi['admin.cell_saved'], { field, name });
const detailValue = (page: Page, label: string) =>
  page
    .locator('.record-detail dl > div')
    .filter({ has: page.locator('dt', { hasText: label }) })
    .locator('dd');

test('C16-S06 AC1: every kind shows its value on the table and the record page', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Hiện theo kiểu');
  const number = await defineField(page, workspaceId, {
    kind: 'number',
    label: 'Cân nặng',
    scale: 1,
  });
  const money = await defineField(page, workspaceId, {
    kind: 'money',
    label: 'Công nợ',
  });
  const bool = await defineField(page, workspaceId, {
    kind: 'bool',
    label: 'Đã gọi',
  });
  const date = await defineField(page, workspaceId, {
    kind: 'date',
    label: 'Ngày sinh',
  });
  const datetime = await defineField(page, workspaceId, {
    kind: 'datetime',
    label: 'Hẹn lúc',
  });
  const select = await defineField(page, workspaceId, {
    kind: 'enum',
    label: 'Hạng',
    enumValues: [
      { label: 'Vàng', color: 1 },
      { label: 'Bạc', color: 2 },
    ],
  });
  const multi = await defineField(page, workspaceId, {
    kind: 'multi_select',
    label: 'Nhóm',
    enumValues: [
      { label: 'Mới', color: 3 },
      { label: 'VIP', color: 4 },
    ],
  });
  const link = await defineField(page, workspaceId, {
    kind: 'url',
    label: 'Trang web',
  });
  const rating = await defineField(page, workspaceId, {
    kind: 'rating',
    label: 'Đánh giá',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Kiểu',
    phone: '0901234567',
    custom: {
      [number.key]: 12.5,
      [money.key]: 1250000,
      [bool.key]: true,
      [date.key]: '2026-10-22',
      [datetime.key]: '2026-10-22T07:30:00Z',
      [select.key]: 'vang',
      [multi.key]: ['moi', 'vip'],
      [link.key]: 'https://www.mocan.vn/lan',
      [rating.key]: 3,
    },
  });

  if (wide(page)) {
    await page.goto(listUrl(workspaceId));
    await expect(page.locator('.collection-row').first()).toBeVisible();
    const numberCell = cell(page, number.key);
    await expect(numberCell).toHaveText('12,5');
    expect(
      await numberCell
        .locator('.collection-number')
        .evaluate((node) => getComputedStyle(node).textAlign),
    ).toBe('right');
    const moneyCell = cell(page, money.key);
    await expect(moneyCell).toHaveText('1.250.000\u00a0₫');
    expect(
      await moneyCell
        .locator('.collection-number')
        .evaluate((node) => getComputedStyle(node).textAlign),
    ).toBe('right');
    await expect(cell(page, bool.key).locator('.bool-value')).toHaveText(
      vi['admin.bool_yes'],
    );
    await expect(cell(page, date.key)).toHaveText('22/10/2026');
    await expect(cell(page, datetime.key)).toHaveText('22/10/2026 14:30');
    const selectCell = cell(page, select.key);
    await expect(selectCell.locator('.custom-tag')).toHaveText('Vàng');
    await expect(selectCell.locator('.custom-dot')).toHaveAttribute(
      'data-color',
      '1',
    );
    await expect(cell(page, multi.key).locator('.custom-tag')).toHaveText([
      'Mới',
      'VIP',
    ]);
    const linkCell = cell(page, link.key).locator('a.custom-link');
    await expect(linkCell).toHaveText('mocan.vn');
    await expect(linkCell).toHaveAttribute('href', 'https://www.mocan.vn/lan');
    await expect(linkCell).toHaveAttribute('target', '_blank');
    await expect(linkCell).toHaveAttribute(
      'rel',
      'noopener noreferrer nofollow',
    );
    const stars = cell(page, rating.key).locator('.custom-stars');
    await expect(stars).toHaveAttribute(
      'aria-label',
      fill(vi['admin.rating_value'], { n: '3' }),
    );
    await expect(stars.locator('.custom-star.full')).toHaveCount(3);
    await expect(stars.locator('.custom-star')).toHaveCount(5);
    await expectNoOverflow(page);
  }

  // The record page shows the same values at every width.
  await page.goto(detailUrl(workspaceId, contactId));
  await expect(
    page.getByRole('heading', { name: 'Khách Kiểu', exact: true }),
  ).toBeVisible();
  await expect(
    detailValue(page, 'Cân nặng').locator('.collection-number'),
  ).toHaveText('12,5');
  await expect(
    detailValue(page, 'Công nợ').locator('.collection-number'),
  ).toHaveText('1.250.000\u00a0₫');
  await expect(detailValue(page, 'Đã gọi').locator('.bool-value')).toHaveText(
    vi['admin.bool_yes'],
  );
  await expect(detailValue(page, 'Ngày sinh')).toHaveText('22/10/2026');
  await expect(detailValue(page, 'Hẹn lúc')).toHaveText('22/10/2026 14:30');
  await expect(detailValue(page, 'Hạng').locator('.custom-tag')).toHaveText(
    'Vàng',
  );
  await expect(
    detailValue(page, 'Hạng').locator('.custom-dot'),
  ).toHaveAttribute('data-color', '1');
  await expect(detailValue(page, 'Nhóm').locator('.custom-tag')).toHaveText([
    'Mới',
    'VIP',
  ]);
  const detailLink = detailValue(page, 'Trang web').locator('a.custom-link');
  await expect(detailLink).toHaveText('mocan.vn');
  await expect(detailLink).toHaveAttribute('href', 'https://www.mocan.vn/lan');
  await expect(detailLink).toHaveAttribute('target', '_blank');
  await expect(detailLink).toHaveAttribute(
    'rel',
    'noopener noreferrer nofollow',
  );
  // T24: the panel button names the short domain, not the full URL, and
  // carries the external-link icon.
  const openLink = detailValue(page, 'Trang web').locator('a.custom-open-link');
  const openDomain = fill(vi['admin.open_link'], { url: 'mocan.vn' });
  // Icon only from 768px (demo C05 :916); the phone detail shows the text (:945).
  const openText = openLink.locator('.custom-open-text');
  if (wide(page)) {
    const box = await openText.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(1);
  } else {
    await expect(openText).toHaveText(openDomain);
    await expect(openText).toBeVisible();
  }
  await expect(openLink).toHaveAttribute('aria-label', openDomain);
  await expect(openLink).toHaveAttribute('href', 'https://www.mocan.vn/lan');
  await expect(openLink).toHaveAttribute('target', '_blank');
  await expect(openLink).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(openLink.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  expect(openDomain).toContain('mocan.vn');
  expect(openDomain).not.toContain('/lan');
  expect(openDomain).not.toContain('https://');
  const detailStars = detailValue(page, 'Đánh giá').locator('.custom-stars');
  await expect(detailStars).toHaveAttribute(
    'aria-label',
    fill(vi['admin.rating_value'], { n: '3' }),
  );
  await expect(detailStars.locator('.custom-star.full')).toHaveCount(3);
  await expectNoOverflow(page);
});

test('C16-S06 AC2, AC4, AC5: money cell sends one command for 1.250.000 and 1250000, toast and undo', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Sửa tiền');
  const money = await defineField(page, workspaceId, {
    kind: 'money',
    label: 'Công nợ',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Tiền',
    phone: '0901234567',
    custom: { [money.key]: 500000 },
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, money.key);
  await expect(target).toHaveText('500.000\u00a0₫');

  // AC4 + AC5: grouped digits parse to the integer 1250000, one command only.
  await target.click();
  await expect(editor(page)).toHaveValue('500.000');
  await editor(page).fill('1.250.000');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    savedMessage('Công nợ', 'Khách Tiền'),
  );
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId, custom: { [money.key]: 1250000 } },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(target).toHaveText('1.250.000\u00a0₫');
  await expectNoOverflow(page);

  // AC5: Hoàn tác brings the earlier value back.
  await toast(page)
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(vi['admin.undone']);
  await expect(target).toHaveText('500.000\u00a0₫');
  expect(commands).toHaveLength(1);

  // AC4: plain digits reach the same integer.
  await target.click();
  await expect(editor(page)).toHaveValue('500.000');
  await editor(page).fill('1250000');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    savedMessage('Công nợ', 'Khách Tiền'),
  );
  await expect(target).toHaveText('1.250.000\u00a0₫');
  expect(commands).toHaveLength(2);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [money.key]: 1250000 } },
    },
  ]);
});

test('C16-S06 AC2: clicking a bool cell saves at once with no editor', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Bấm có không');
  const flag = await defineField(page, workspaceId, {
    kind: 'bool',
    label: 'Đã gọi',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Gọi',
    phone: '0901234567',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, flag.key);
  await expect(target).toContainText(vi['admin.bool_no']);

  await target.click();
  await expect(page.locator('.cell-editor')).toHaveCount(0);
  await expect(toast(page)).toContainText(savedMessage('Đã gọi', 'Khách Gọi'));
  await expect(target).toContainText(vi['admin.bool_yes']);
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId, custom: { [flag.key]: true } },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);

  await target.click();
  await expect(target).toContainText(vi['admin.bool_no']);
  expect(commands).toHaveLength(2);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [flag.key]: null } },
    },
  ]);
});

test('C16-S06 AC2: a link cell adds https:// and shows the domain', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Sửa liên kết');
  const link = await defineField(page, workspaceId, {
    kind: 'url',
    label: 'Trang web',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Liên Kết',
    phone: '0901234567',
    custom: { [link.key]: 'https://mocan.vn/cu' },
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, link.key);
  await expect(target.locator('a.custom-link')).toHaveText('mocan.vn');

  // F2 edits (a click on the anchor itself opens the link in a new tab).
  await target.focus();
  await target.press('F2');
  await expect(editor(page)).toHaveValue('https://mocan.vn/cu');
  await editor(page).fill('vd.vn');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    savedMessage('Trang web', 'Khách Liên Kết'),
  );
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          // parseCustom keeps the URL parser's normal form (trailing slash).
          input: { contactId, custom: { [link.key]: 'https://vd.vn/' } },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  const shown = target.locator('a.custom-link');
  await expect(shown).toHaveText('vd.vn');
  await expect(shown).toHaveAttribute('href', 'https://vd.vn/');
  await expect(shown).toHaveAttribute('target', '_blank');
  await expect(shown).toHaveAttribute('rel', 'noopener noreferrer nofollow');
});

test('C16-S06 AC2: the rating cell menu lists 5..1 and Bỏ chọn, picking 4 saves', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Chấm sao');
  const rating = await defineField(page, workspaceId, {
    kind: 'rating',
    label: 'Đánh giá',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Sao',
    phone: '0901234567',
    custom: { [rating.key]: 3 },
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, rating.key);
  await expect(target.locator('.custom-star.full')).toHaveCount(3);

  await target.click();
  const menu = page.getByRole('menu', { name: 'Đánh giá' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitemradio')).toHaveText(
    [5, 4, 3, 2, 1].map((n) => fill(vi['admin.rating_star'], { n: String(n) })),
  );
  await expect(
    menu.getByRole('menuitem', {
      name: vi['admin.remove_choice'],
      exact: true,
    }),
  ).toBeVisible();
  await menu
    .getByRole('menuitemradio', {
      name: fill(vi['admin.rating_star'], { n: '4' }),
      exact: true,
    })
    .click();
  await expect(toast(page)).toContainText(
    savedMessage('Đánh giá', 'Khách Sao'),
  );
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId, custom: { [rating.key]: 4 } },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(target.locator('.custom-star.full')).toHaveCount(4);
  await expect(target.locator('.custom-stars')).toHaveAttribute(
    'aria-label',
    fill(vi['admin.rating_value'], { n: '4' }),
  );

  // Bỏ chọn clears the rating.
  await target.click();
  await page
    .getByRole('menu', { name: 'Đánh giá' })
    .getByRole('menuitem', { name: vi['admin.remove_choice'], exact: true })
    .click();
  await expect(target.locator('.custom-stars')).toHaveCount(0);
  expect(commands).toHaveLength(2);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [rating.key]: null } },
    },
  ]);
});

test('C16-S06 AC2: the owner creates a new multi-select option from the cell', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Chọn nhiều');
  const multi = await defineField(page, workspaceId, {
    kind: 'multi_select',
    label: 'Sở thích',
    enumValues: [
      { label: 'Nhạc', color: 1 },
      { label: 'Thể thao', color: 2 },
    ],
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Chọn',
    phone: '0901234567',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, multi.key);
  await expect(target).toHaveText('—');

  await target.click();
  const dialog = page.getByRole('dialog', { name: 'Sở thích' });
  await expect(dialog).toBeVisible();
  const search = dialog.getByLabel(vi['admin.option_search']);
  await expect(search).toBeVisible();
  await expect(
    dialog.getByRole('listbox', { name: 'Sở thích' }),
  ).toHaveAttribute('aria-multiselectable', 'true');
  await expect(
    dialog.getByRole('option', { name: 'Nhạc', exact: true }),
  ).toHaveAttribute('aria-selected', 'false');
  await expect(
    dialog.getByRole('option', { name: 'Thể thao', exact: true }),
  ).toBeVisible();
  await search.fill('Đọc sách');
  const create = dialog.getByRole('option', {
    name: fill(vi['admin.option_create'], { name: 'Đọc sách' }),
    exact: true,
  });
  await expect(create).toBeVisible();
  await create.click();
  await expect(
    dialog.getByRole('option', { name: 'Đọc sách', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  const update = commands
    .flatMap((body) => body.commands)
    .find((command) => command.name === 'platform.update_custom_field');
  expect(update?.input.fieldId).toBe(multi.id);
  expect(update?.input.enumValues).toEqual([
    { value: 'nhac', label: 'Nhạc', color: 1, archived: false },
    { value: 'the_thao', label: 'Thể thao', color: 2, archived: false },
    { label: 'Đọc sách', color: 3, archived: false },
  ]);

  await dialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(toast(page)).toContainText(
    savedMessage('Sở thích', 'Khách Chọn'),
  );
  await expect(target.locator('.custom-tag')).toHaveText(['Đọc sách']);
  await expect(target.locator('.custom-tag .custom-dot')).toHaveAttribute(
    'data-color',
    '3',
  );
  const saved = commands
    .flatMap((body) => body.commands)
    .find((command) => command.name === 'contacts.update_contact');
  expect(saved?.input).toEqual({
    contactId,
    custom: { [multi.key]: ['doc_sach'] },
  });
});

test('C16-S06 AC2: Enter on the multi-select buttons runs that button, not the active option', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Chọn nhiều nút');
  const multi = await defineField(page, workspaceId, {
    kind: 'multi_select',
    label: 'Sở thích',
    enumValues: [
      { label: 'Nhạc', color: 1 },
      { label: 'Thể thao', color: 2 },
    ],
  });
  await createContact(page, workspaceId, {
    name: 'Khách Nút',
    phone: '0901234567',
    custom: { [multi.key]: ['nhac'] },
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, multi.key);
  await expect(target.locator('.custom-tag')).toHaveText(['Nhạc']);
  await target.click();
  const dialog = page.getByRole('dialog', { name: 'Sở thích' });
  await expect(dialog).toBeVisible();
  // A pending toggle is discarded by Huỷ: the layer closes, nothing is sent
  // and the value stays as it was.
  await dialog.getByRole('option', { name: 'Thể thao', exact: true }).click();
  const cancel = dialog.getByRole('button', {
    name: vi['admin.cancel'],
    exact: true,
  });
  await cancel.focus();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cell-editor')).toHaveCount(0);
  expect(commands).toHaveLength(0);
  await expect(target.locator('.custom-tag')).toHaveText(['Nhạc']);
});

test('C16-S06 AC3: invalid numbers, money and links stay at the cell and send nothing', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Lỗi định dạng');
  const weight = await defineField(page, workspaceId, {
    kind: 'number',
    label: 'Cân nặng',
    scale: 1,
  });
  const whole = await defineField(page, workspaceId, {
    kind: 'number',
    label: 'Số nguyên',
    scale: 0,
  });
  const money = await defineField(page, workspaceId, {
    kind: 'money',
    label: 'Công nợ',
  });
  const link = await defineField(page, workspaceId, {
    kind: 'url',
    label: 'Trang web',
  });
  await createContact(page, workspaceId, {
    name: 'Khách Lỗi',
    phone: '0901234567',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const alerts = page.locator('.cell-editor [role="alert"]');
  const cases = [
    [weight.key, 'abc', vi['admin.invalid_number']],
    [money.key, '12,5', vi['admin.invalid_money']],
    [link.key, 'ftp://x', vi['admin.invalid_link']],
    [whole.key, '1,5', vi['admin.invalid_whole']],
    [weight.key, '1,55', fill(vi['admin.invalid_decimals'], { n: '1' })],
  ] as const;
  for (const [key, text, message] of cases) {
    await cell(page, key).click();
    await editor(page).fill(text);
    await editor(page).press('Enter');
    await expect(alerts).toHaveText(message);
    // The typed text stays and no command leaves the page.
    await expect(editor(page)).toHaveValue(text);
    expect(commands).toHaveLength(0);
    await editor(page).press('Escape');
    await expect(page.locator('.cell-editor')).toHaveCount(0);
  }
});

test('C16-S06 AC5: clearing a text cell sends null', async ({ page }) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Xoá giá trị');
  const text = await defineField(page, workspaceId, {
    kind: 'text',
    label: 'Mã nội bộ',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Xoá',
    phone: '0901234567',
    custom: { [text.key]: 'A-01' },
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cell(page, text.key);
  await expect(target).toHaveText('A-01');
  await target.click();
  await expect(editor(page)).toHaveValue('A-01');
  await editor(page).fill('');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    savedMessage('Mã nội bộ', 'Khách Xoá'),
  );
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId, custom: { [text.key]: null } },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(target).toHaveText('—');
  await expectNoOverflow(page);
});

test('C16-S06 AC2, AC5: the edit form puts custom fields after the built-in ones; phone rating is 44px; save sends custom', async ({
  page,
}) => {
  const mobile = !wide(page);
  if (mobile) await page.setViewportSize({ width: 390, height: 800 });
  const workspaceId = await setup(page, 'Form sửa');
  const code = await defineField(page, workspaceId, {
    kind: 'text',
    label: 'Mã nội bộ',
  });
  const rating = await defineField(page, workspaceId, {
    kind: 'rating',
    label: 'Đánh giá',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Form',
    phone: '0901234567',
    custom: { [code.key]: 'A-01', [rating.key]: 3 },
  });
  const commands = watch(page);
  await page.goto(detailUrl(workspaceId, contactId));
  await page.getByRole('link', { name: vi['admin.edit'], exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${contactId}/edit$`));
  const codeInput = page.locator(`[id="record-field-custom.${code.key}"]`);
  await expect(codeInput).toHaveValue('A-01');
  const note = page.locator('#record-field-note');
  await expect(note).toBeVisible();
  const noteBox = await note.boundingBox();
  const codeBox = await codeInput.boundingBox();
  if (!noteBox || !codeBox) throw new Error('Missing form field box');
  expect(codeBox.y).toBeGreaterThan(noteBox.y);
  const group = page.getByRole('radiogroup', { name: 'Đánh giá' });
  await expect(group.getByRole('radio')).toHaveCount(5);
  const groupBox = await group.boundingBox();
  if (!groupBox) throw new Error('Missing rating group box');
  expect(groupBox.y).toBeGreaterThan(noteBox.y);
  if (mobile) {
    for (const n of [1, 2, 3, 4, 5]) {
      const star = group.getByRole('radio', {
        name: fill(vi['admin.rating_star'], { n: String(n) }),
        exact: true,
      });
      const starBox = await star.boundingBox();
      if (!starBox) throw new Error('Missing rating button box');
      expect(starBox.height).toBeGreaterThanOrEqual(44);
    }
  }
  await group
    .getByRole('radio', {
      name: fill(vi['admin.rating_star'], { n: '4' }),
      exact: true,
    })
    .click();
  // T26: every star up to the value is filled; one radio stays checked.
  await expect(group.locator('.custom-star.full')).toHaveCount(4);
  await expect(group.locator('[aria-checked="true"]')).toHaveCount(1);
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/${contactId}$`));
  await expect(
    page.getByRole('heading', { name: 'Khách Form', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.record-toast')).toContainText(vi['admin.saved']);
  expect(commands.flatMap((body) => body.commands)).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [rating.key]: 4 } },
    },
  ]);
  await expect(
    detailValue(page, 'Đánh giá').locator('.custom-stars'),
  ).toHaveAttribute('aria-label', fill(vi['admin.rating_value'], { n: '4' }));
  await expectNoOverflow(page);
});

test('C16-S06 AC6: an archived select option shows (đã ẩn) and cannot be picked', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Lựa chọn ẩn');
  const select = await defineField(page, workspaceId, {
    kind: 'enum',
    label: 'Hạng',
    enumValues: [
      { label: 'Vàng', color: 1 },
      { label: 'Bạc', color: 2 },
    ],
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Ẩn',
    phone: '0901234567',
    custom: { [select.key]: 'bac' },
  });
  await run(page, workspaceId, [
    {
      name: 'platform.update_custom_field',
      input: {
        fieldId: select.id,
        enumValues: [
          { value: 'vang', label: 'Vàng', color: 1 },
          { value: 'bac', label: 'Bạc', color: 2, archived: true },
        ],
      },
    },
  ]);
  const hidden = fill(vi['admin.option_archived'], { name: 'Bạc' });
  const commands = watch(page);
  await page.goto(detailUrl(workspaceId, contactId));
  await expect(detailValue(page, 'Hạng').locator('.custom-tag')).toContainText(
    hidden,
  );
  await expectNoOverflow(page);
  if (!wide(page)) return;

  await page.goto(listUrl(workspaceId));
  const target = cell(page, select.key);
  await expect(target).toContainText(hidden);
  await target.click();
  const menu = page.getByRole('menu', { name: 'Hạng' });
  await expect(menu).toBeVisible();
  const archived = menu.getByRole('menuitemradio', {
    name: hidden,
    exact: true,
  });
  await expect(archived).toHaveAttribute('aria-disabled', 'true');
  await expect(
    menu.getByRole('menuitemradio', { name: 'Vàng', exact: true }),
  ).toBeVisible();
  // The archived option cannot be picked: no command leaves the page.
  await archived.dispatchEvent('click');
  expect(commands).toHaveLength(0);
  await expect(menu).toBeVisible();
  await expectNoOverflow(page);
  await page.keyboard.press('Escape');
});
