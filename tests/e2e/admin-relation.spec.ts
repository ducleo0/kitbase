// C16-S07: Relation on the generated admin — chips (AC1), pickers on the
// cell and in forms (AC2), chips opening the linked record (AC3), a target
// the reader may not see (AC4), a refused choice (AC5) and a read-only
// relation cell (AC6); flow C05 T27, at desktop (1280) and phone (360),
// against the real API and Postgres.
import { expect, test, type Locator, type Page } from '@playwright/test';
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

const ONE = 'Người giới thiệu';
const MANY = 'Việc liên quan';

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

interface RunResult {
  runId: string;
  outputs: Record<string, unknown>[];
}
async function run(
  page: Page,
  workspaceId: string,
  commands: { name: string; input: object }[],
): Promise<RunResult> {
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: { idempotencyKey: crypto.randomUUID(), commands },
  });
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    runId?: string;
    outputs?: Record<string, unknown>[];
  };
  return { runId: body.runId ?? '', outputs: body.outputs ?? [] };
}

/** Undoes a creation through the real undo flow (draft, then applied). */
async function undo(page: Page, workspaceId: string, runId: string) {
  const response = await page.request.post(
    `/api/w/${workspaceId}/runs/${runId}/undo`,
    { headers: jsonHeaders },
  );
  expect(response.ok()).toBe(true);
  let result = (await response.json()) as { id?: string; status: string };
  if (result.status === 'draft' && result.id) {
    const applied = await page.request.post(
      `/api/w/${workspaceId}/changesets/${result.id}/apply`,
      { headers: jsonHeaders },
    );
    expect(applied.ok()).toBe(true);
    result = (await applied.json()) as { id?: string; status: string };
  }
  expect(result.status).toBe('applied');
}

async function setup(page: Page, name = 'Quan hệ') {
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
  const { outputs } = await run(page, workspaceId, [
    {
      name: 'platform.define_custom_field',
      input: { entity: 'contacts.contact', pii: false, ...input },
    },
  ]);
  const [output] = outputs;
  if (!output) throw new Error('Missing define output');
  return { id: String(output.fieldId), key: String(output.key) };
}

async function relationFields(
  page: Page,
  workspaceId: string,
): Promise<{ one: Field; many: Field }> {
  const one = await defineField(page, workspaceId, {
    kind: 'relation',
    label: ONE,
    target: 'contacts.contact',
    multiple: false,
  });
  const many = await defineField(page, workspaceId, {
    kind: 'relation',
    label: MANY,
    target: 'tasks.task',
    multiple: true,
  });
  return { one, many };
}

async function createContactRun(
  page: Page,
  workspaceId: string,
  input: Record<string, unknown>,
) {
  const result = await run(page, workspaceId, [
    { name: 'contacts.create_contact', input },
  ]);
  const [output] = result.outputs;
  if (!output) throw new Error('Missing contact output');
  return { id: String(output.contactId), runId: result.runId };
}
async function createContact(
  page: Page,
  workspaceId: string,
  input: Record<string, unknown>,
) {
  return (await createContactRun(page, workspaceId, input)).id;
}

async function createTasks(
  page: Page,
  workspaceId: string,
  titles: readonly string[],
) {
  const { outputs } = await run(
    page,
    workspaceId,
    titles.map((title) => ({
      name: 'tasks.create_task',
      input: { title },
    })),
  );
  return outputs.map((output) => String(output.taskId));
}
async function createTask(page: Page, workspaceId: string, title: string) {
  const result = await run(page, workspaceId, [
    { name: 'tasks.create_task', input: { title } },
  ]);
  const [output] = result.outputs;
  if (!output) throw new Error('Missing task output');
  return { id: String(output.taskId), runId: result.runId };
}

const listUrl = (workspaceId: string) =>
  `/w/${workspaceId}/collections/contacts.contact`;
const detailUrl = (workspaceId: string, id: string) =>
  `${listUrl(workspaceId)}/${id}`;
const rowByText = (page: Page, text: string) =>
  page.locator('.collection-row').filter({ hasText: text });
const cellIn = (row: Locator, key: string) =>
  row.locator(`[data-cell="custom.${key}"]`);
const toast = (page: Page) => page.locator('.record-toast');
const panel = (page: Page) =>
  page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });
const detailValue = (page: Page, label: string) =>
  page
    .locator('.record-detail dl > div')
    .filter({ has: page.locator('dt', { hasText: label }) })
    .locator('dd');
const savedMessage = (field: string, name: string) =>
  fill(vi['admin.cell_saved'], { field, name });

interface QueryResult {
  ok: boolean;
  data?: {
    modules?: {
      id: string;
      references?: Record<string, unknown>;
      views?: unknown[];
    }[];
    items?: Record<string, unknown>[];
  };
}
/** AC4: targets read as hidden and the target module loses its references. */
async function hideTargets(page: Page, fields: readonly string[]) {
  await page.route('**/api/w/*/queries', async (route) => {
    const post = route.request().postData() ?? '';
    const response = await route.fetch();
    const body = (await response.json()) as { results: QueryResult[] };
    if (post.includes('platform.get_workspace_schema')) {
      for (const result of body.results) {
        if (!result.ok || !result.data?.modules) continue;
        for (const module of result.data.modules) {
          if (!module.references) continue;
          delete module.references['contacts.contact'];
          delete module.references['tasks.task'];
        }
      }
    } else {
      for (const result of body.results) {
        if (!result.ok || !result.data?.items) continue;
        for (const item of result.data.items) {
          if (
            typeof item.refs !== 'object' ||
            item.refs === null ||
            Array.isArray(item.refs)
          )
            continue;
          const refs = item.refs as Record<string, unknown>;
          for (const field of fields) {
            const seen = refs[field];
            if (seen === undefined) continue;
            const list = Array.isArray(seen) ? seen : [seen];
            const hidden = list.map((entry) => {
              const id = (entry as { id?: unknown }).id;
              return {
                id: typeof id === 'string' ? id : '',
                title: null,
                hidden: true,
              };
            });
            refs[field] = Array.isArray(seen) ? hidden : hidden[0];
          }
        }
      }
    }
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
}

test('C16-S07 AC1: relation chips show target names on the table and the record page', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Chip quan hệ');
  const { one, many } = await relationFields(page, workspaceId);
  const targetId = await createContact(page, workspaceId, {
    name: 'Lan Đích',
    phone: '0900000001',
  });
  const taskIds = await createTasks(page, workspaceId, [
    'Việc Một',
    'Việc Hai',
  ]);
  const sourceId = await createContact(page, workspaceId, {
    name: 'Khách Nguồn',
    phone: '0900000002',
    custom: { [one.key]: targetId, [many.key]: taskIds },
  });

  if (wide(page)) {
    await page.goto(listUrl(workspaceId));
    const row = page
      .locator('.collection-row')
      .filter({ hasText: 'Khách Nguồn' });
    await expect(row).toBeVisible();
    const singleCell = row.locator(`[data-cell="custom.${one.key}"]`);
    await expect(
      singleCell.locator('.record-chip > span:last-child'),
    ).toHaveText(['Lan Đích']);
    await expect(singleCell).not.toContainText(targetId);
    const manyCell = row.locator(`[data-cell="custom.${many.key}"]`);
    await expect(manyCell.locator('.record-chip > span:last-child')).toHaveText(
      ['Việc Một', 'Việc Hai'],
    );
    for (const id of taskIds) await expect(manyCell).not.toContainText(id);
    await expectNoOverflow(page);
  }

  await page.goto(detailUrl(workspaceId, sourceId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Khách Nguồn', exact: true }),
  ).toBeVisible();
  const oneValue = detailValue(page, ONE);
  await expect(oneValue.locator('.record-chip > span:last-child')).toHaveText([
    'Lan Đích',
  ]);
  await expect(oneValue).not.toContainText(targetId);
  const manyValue = detailValue(page, MANY);
  await expect(manyValue.locator('.record-chip > span:last-child')).toHaveText([
    'Việc Một',
    'Việc Hai',
  ]);
  for (const id of taskIds) await expect(manyValue).not.toContainText(id);
  await expectNoOverflow(page);
});

test('C16-S07 AC2: the single relation cell picks, changes and clears (desktop)', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Chọn một');
  const { one } = await relationFields(page, workspaceId);
  const lan = await createContact(page, workspaceId, {
    name: 'Lan Đích',
    phone: '0900000001',
  });
  const binh = await createContact(page, workspaceId, {
    name: 'Bình Đích',
    phone: '0900000002',
  });
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Chọn Một',
    phone: '0900000003',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cellIn(rowByText(page, 'Khách Chọn Một'), one.key);
  await expect(target).toHaveText('—');

  await target.click();
  const dialog = page.getByRole('dialog', { name: ONE });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('combobox')).toBeFocused();
  await dialog.getByRole('option', { name: 'Lan Đích', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(target.locator('.record-chip > span:last-child')).toHaveText([
    'Lan Đích',
  ]);
  await expect(toast(page)).toContainText(savedMessage(ONE, 'Khách Chọn Một'));
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toEqual({
    commands: [
      {
        name: 'contacts.update_contact',
        input: { contactId, custom: { [one.key]: lan } },
      },
    ],
    idempotencyKey: expect.any(String) as unknown as string,
  });

  await target.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('option', { name: 'Bình Đích', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(target.locator('.record-chip > span:last-child')).toHaveText([
    'Bình Đích',
  ]);
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [one.key]: binh } },
    },
  ]);

  await target.click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: vi['admin.remove_choice'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(target).toHaveText('—');
  await expect.poll(() => commands.length).toBe(3);
  expect(commands[2]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [one.key]: null } },
    },
  ]);
  await expectNoOverflow(page);
});

test('C16-S07 AC2: the multiple relation cell picks two, keeps chosen on a new search and has no Create (desktop)', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Chọn nhiều quan hệ');
  const { many } = await relationFields(page, workspaceId);
  const titles = ['Gọi khách A', 'Gửi báo giá', 'Dọn kho'];
  const ids = await createTasks(page, workspaceId, titles);
  const idOf = (title: string) => ids[titles.indexOf(title)] ?? '';
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Chọn Nhiều',
    phone: '0900000001',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cellIn(rowByText(page, 'Khách Chọn Nhiều'), many.key);
  await expect(target).toHaveText('—');

  await target.click();
  const dialog = page.getByRole('dialog', { name: MANY });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('listbox', { name: MANY })).toHaveAttribute(
    'aria-multiselectable',
    'true',
  );
  await expect(
    dialog.getByRole('option', { name: 'Gọi khách A', exact: true }),
  ).toHaveAttribute('aria-selected', 'false');
  await dialog
    .getByRole('option', { name: 'Gọi khách A', exact: true })
    .click();
  await dialog
    .getByRole('option', { name: 'Gửi báo giá', exact: true })
    .click();
  const search = dialog.getByLabel(vi['admin.search']);
  await search.fill('kho');
  await expect(
    dialog.getByRole('option', { name: 'Dọn kho', exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('option', { name: 'Gọi khách A', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(
    dialog.getByRole('option', { name: 'Gửi báo giá', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  const createOption = vi['admin.option_create'].split('{name}')[0] ?? '';
  await expect(dialog.getByText(createOption)).toHaveCount(0);
  await dialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(target.locator('.record-chip > span:last-child')).toHaveText([
    'Gọi khách A',
    'Gửi báo giá',
  ]);
  await expect(toast(page)).toContainText(
    savedMessage(MANY, 'Khách Chọn Nhiều'),
  );
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0]).toEqual({
    commands: [
      {
        name: 'contacts.update_contact',
        input: {
          contactId,
          custom: {
            [many.key]: [idOf('Gọi khách A'), idOf('Gửi báo giá')],
          },
        },
      },
    ],
    idempotencyKey: expect.any(String) as unknown as string,
  });

  await target.click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('option', { name: 'Gọi khách A', exact: true })
    .click();
  await dialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(target.locator('.record-chip > span:last-child')).toHaveText([
    'Gửi báo giá',
  ]);
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: {
        contactId,
        custom: { [many.key]: [idOf('Gửi báo giá')] },
      },
    },
  ]);
  await expectNoOverflow(page);
});

test('C16-S07 AC2: create and edit forms pick both relation kinds and save at every width', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Form quan hệ');
  const { one, many } = await relationFields(page, workspaceId);
  const lan = await createContact(page, workspaceId, {
    name: 'Lan Đích',
    phone: '0900000001',
  });
  const binh = await createContact(page, workspaceId, {
    name: 'Bình Đích',
    phone: '0900000002',
  });
  const tasks = await createTasks(page, workspaceId, ['Việc Một', 'Việc Hai']);
  const sourceId = await createContact(page, workspaceId, {
    name: 'Khách Sửa Form',
    phone: '0900000003',
    custom: { [one.key]: lan, [many.key]: [tasks[0]] },
  });
  const commands = watch(page);

  await page.goto(`/w/${workspaceId}/collections/contacts.contact/new`);
  await page.locator('#record-field-name').fill('Khách Tạo Mới');
  await page.getByRole('button', { name: ONE, exact: true }).click();
  const singleDialog = page.getByRole('dialog', { name: ONE });
  await expect(singleDialog).toBeVisible();
  await singleDialog
    .getByRole('option', { name: 'Lan Đích', exact: true })
    .click();
  await expect(
    page.locator(`[data-testid="record-field-custom.${one.key}-value"]`),
  ).toContainText('Lan Đích');
  await page.getByRole('button', { name: MANY, exact: true }).click();
  const manyDialog = page.getByRole('dialog', { name: MANY });
  await expect(manyDialog).toBeVisible();
  await manyDialog
    .getByRole('option', { name: 'Việc Một', exact: true })
    .click();
  await manyDialog
    .getByRole('option', { name: 'Việc Hai', exact: true })
    .click();
  await manyDialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(manyDialog).toHaveCount(0);
  const manyField = page.locator('.record-field').filter({
    has: page.locator(`[id="record-field-custom.${many.key}"]`),
  });
  await expect(manyField.locator('.record-chip > span:last-child')).toHaveText([
    'Việc Một',
    'Việc Hai',
  ]);
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    /\/collections\/contacts\.contact\/[0-9a-f-]{36}$/,
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Khách Tạo Mới', exact: true }),
  ).toBeVisible();
  await expect(toast(page)).toContainText(vi['admin.saved']);
  await expect
    .poll(() => commands.flatMap((body) => body.commands).length)
    .toBe(1);
  expect(commands[0]?.commands).toEqual([
    {
      name: 'contacts.create_contact',
      input: {
        name: 'Khách Tạo Mới',
        custom: { [one.key]: lan, [many.key]: tasks },
      },
    },
  ]);
  await expect(
    detailValue(page, ONE).locator('.record-chip > span:last-child'),
  ).toHaveText(['Lan Đích']);
  await expect(
    detailValue(page, MANY).locator('.record-chip > span:last-child'),
  ).toHaveText(['Việc Một', 'Việc Hai']);
  await expectNoOverflow(page);

  await page.goto(`${detailUrl(workspaceId, sourceId)}/edit`);
  await expect(page.locator('#record-field-name')).toHaveValue(
    'Khách Sửa Form',
  );
  await page.getByRole('button', { name: ONE, exact: true }).click();
  await expect(singleDialog).toBeVisible();
  await singleDialog
    .getByRole('option', { name: 'Bình Đích', exact: true })
    .click();
  await expect(
    page.locator(`[data-testid="record-field-custom.${one.key}-value"]`),
  ).toContainText('Bình Đích');
  await page.getByRole('button', { name: MANY, exact: true }).click();
  await expect(manyDialog).toBeVisible();
  await expect(
    manyDialog.getByRole('option', { name: 'Việc Một', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await manyDialog
    .getByRole('option', { name: 'Việc Hai', exact: true })
    .click();
  await manyDialog
    .getByRole('option', { name: 'Việc Một', exact: true })
    .click();
  await manyDialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(manyDialog).toHaveCount(0);
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/contacts\\.contact/${sourceId}$`),
  );
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Khách Sửa Form',
      exact: true,
    }),
  ).toBeVisible();
  await expect(toast(page)).toContainText(vi['admin.saved']);
  const sent = commands.flatMap((body) => body.commands);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual({
    name: 'contacts.update_contact',
    input: {
      contactId: sourceId,
      custom: { [one.key]: binh, [many.key]: [tasks[1]] },
    },
  });
  await expect(
    detailValue(page, ONE).locator('.record-chip > span:last-child'),
  ).toHaveText(['Bình Đích']);
  await expect(
    detailValue(page, MANY).locator('.record-chip > span:last-child'),
  ).toHaveText(['Việc Hai']);
  await expectNoOverflow(page);
});

test('C16-S07 AC2: twenty chosen blocks the 21st choice until one is removed (desktop)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Giới hạn hai mươi');
  const { many } = await relationFields(page, workspaceId);
  const titles = Array.from(
    { length: 21 },
    (_item, index) => `Việc ${String(index + 1).padStart(2, '0')}`,
  );
  const ids = await createTasks(page, workspaceId, titles);
  const byTitle = new Map(
    titles.map((title, index) => [title, ids[index] ?? '']),
  );
  const contactId = await createContact(page, workspaceId, {
    name: 'Khách Giới Hạn',
    phone: '0900000001',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cellIn(rowByText(page, 'Khách Giới Hạn'), many.key);
  await target.click();
  const dialog = page.getByRole('dialog', { name: MANY });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('option')).toHaveCount(21);
  const names = await dialog
    .locator('[role="option"] .record-chip > span:last-child')
    .allTextContents();
  expect(names).toHaveLength(21);
  const chosen = names.slice(0, 20);
  const last = names[20] ?? '';
  for (const name of chosen)
    await dialog.getByRole('option', { name, exact: true }).click();
  const lastOption = dialog.getByRole('option', { name: last, exact: true });
  await expect(lastOption).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByRole('status')).toHaveText(
    fill(vi['admin.multi_max'], { max: '20' }),
  );
  // A blocked option is aria-disabled: dispatch the click like a pointer.
  await lastOption.dispatchEvent('click');
  await expect(lastOption).toHaveAttribute('aria-selected', 'false');
  await dialog
    .getByRole('option', { name: chosen[0] ?? '', exact: true })
    .click();
  await expect(lastOption).not.toHaveAttribute('aria-disabled', 'true');
  await lastOption.click();
  await expect(lastOption).toHaveAttribute('aria-selected', 'true');
  await dialog
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => commands.length).toBe(1);
  const expected = [...chosen.slice(1), last].map(
    (title) => byTitle.get(title) ?? '',
  );
  expect(commands[0]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId, custom: { [many.key]: expected } },
    },
  ]);
  await expect(target.locator('.record-chip')).toHaveCount(20);
  await expectNoOverflow(page);
});

test('C16-S07 AC3: chips open the target record; desktop keeps it in the panel, phone opens the page', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Chip mở đích');
  const { one, many } = await relationFields(page, workspaceId);
  const targetId = await createContact(page, workspaceId, {
    name: 'Lan Đích',
    phone: '0900000001',
  });
  const taskIds = await createTasks(page, workspaceId, [
    'Việc Một',
    'Việc Hai',
  ]);
  const sourceId = await createContact(page, workspaceId, {
    name: 'Khách Nguồn',
    phone: '0900000002',
    custom: { [one.key]: targetId, [many.key]: taskIds },
  });

  if (wide(page)) {
    await page.goto(listUrl(workspaceId));
    const row = page
      .locator('.collection-row')
      .filter({ hasText: 'Khách Nguồn' });
    await row.locator('.collection-title').click();
    const side = panel(page);
    await expect(side).toBeVisible();
    await expect(
      side.getByRole('heading', { level: 2, name: 'Khách Nguồn' }),
    ).toBeVisible();
    await expect(
      side.getByRole('button', {
        name: fill(vi['admin.edit_value'], { field: ONE }),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      side.getByRole('button', {
        name: fill(vi['admin.edit_value'], { field: MANY }),
        exact: true,
      }),
    ).toBeVisible();
    await side.getByRole('link', { name: 'Lan Đích', exact: true }).click();
    await expect(
      side.getByRole('heading', { level: 2, name: 'Lan Đích' }),
    ).toBeVisible();
    await row.locator('.collection-title').click();
    await expect(
      side.getByRole('heading', { level: 2, name: 'Khách Nguồn' }),
    ).toBeVisible();
    await side.getByRole('link', { name: 'Việc Một', exact: true }).click();
    await expect(
      side.getByRole('heading', { level: 2, name: 'Việc Một' }),
    ).toBeVisible();

    await page.goto(detailUrl(workspaceId, sourceId));
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Khách Nguồn',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: fill(vi['admin.edit_value'], { field: ONE }),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: fill(vi['admin.edit_value'], { field: MANY }),
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Việc Hai', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    await expect(
      panel(page).getByRole('heading', { level: 2, name: 'Việc Hai' }),
    ).toBeVisible();
    await expectNoOverflow(page);
    return;
  }

  await page.goto(detailUrl(workspaceId, sourceId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Khách Nguồn', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Lan Đích', exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/contacts\\.contact/${targetId}$`),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Lan Đích', exact: true }),
  ).toBeVisible();
  await page.goto(detailUrl(workspaceId, sourceId));
  await page.getByRole('link', { name: 'Việc Một', exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/tasks\\.task/${taskIds[0] ?? ''}$`),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Việc Một', exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);
});

test('C16-S07 AC4: a target the reader may not see shows no_access, pick_denied and keeps the link on save', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Ẩn đích');
  const { one, many } = await relationFields(page, workspaceId);
  const hiddenContact = await createContact(page, workspaceId, {
    name: 'Đích Bí Mật',
    phone: '0900000001',
  });
  const hiddenTask = await createTask(page, workspaceId, 'Việc Bí Mật');
  const sourceId = await createContact(page, workspaceId, {
    name: 'Người Xem',
    phone: '0900000002',
    custom: { [one.key]: hiddenContact, [many.key]: [hiddenTask.id] },
  });
  const commands = watch(page);
  await hideTargets(page, [`custom.${one.key}`, `custom.${many.key}`]);

  await page.goto(listUrl(workspaceId));
  const row = page.locator('.collection-row').filter({ hasText: 'Người Xem' });
  await expect(row).toBeVisible();
  if (wide(page)) {
    const oneCell = row.locator(`[data-cell="custom.${one.key}"]`);
    const manyCell = row.locator(`[data-cell="custom.${many.key}"]`);
    await expect(oneCell).toContainText(vi['admin.no_access']);
    await expect(manyCell).toContainText(vi['admin.no_access']);
    for (const target of [oneCell, manyCell]) {
      await expect(target.locator('a')).toHaveCount(0);
      await expect(target.locator('.record-chip')).toHaveCount(0);
    }
    await expect(oneCell).not.toContainText('Đích Bí Mật');
    await expect(manyCell).not.toContainText('Việc Bí Mật');
    await expect(row).not.toContainText(hiddenContact);
    await expect(row).not.toContainText(hiddenTask.id);
  } else {
    await expect(row).toContainText(vi['admin.no_access']);
    await expect(row).not.toContainText('Đích Bí Mật');
    await expect(row).not.toContainText('Việc Bí Mật');
    await expect(row.locator('a')).toHaveCount(0);
    await expect(row.locator('.record-chip')).toHaveCount(0);
  }

  await page.goto(detailUrl(workspaceId, sourceId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Người Xem', exact: true }),
  ).toBeVisible();
  const oneValue = detailValue(page, ONE);
  const manyValue = detailValue(page, MANY);
  await expect(oneValue).toContainText(vi['admin.no_access']);
  await expect(manyValue).toContainText(vi['admin.no_access']);
  for (const value of [oneValue, manyValue]) {
    await expect(value.locator('a')).toHaveCount(0);
    await expect(value.locator('.record-chip')).toHaveCount(0);
  }
  const detailHtml = await page.content();
  for (const secret of [
    'Đích Bí Mật',
    'Việc Bí Mật',
    hiddenContact,
    hiddenTask.id,
  ])
    expect(detailHtml).not.toContain(secret);
  await expectNoOverflow(page);

  await page.goto(`${detailUrl(workspaceId, sourceId)}/edit`);
  await expect(page.locator('#record-field-name')).toHaveValue('Người Xem');
  const pickOne = page.getByRole('button', { name: ONE, exact: true });
  const pickMany = page.getByRole('button', { name: MANY, exact: true });
  await expect(pickOne).toBeDisabled();
  await expect(pickMany).toBeDisabled();
  await expect(page.getByText(vi['admin.pick_denied'])).toHaveCount(2);
  const formHtml = await page.content();
  for (const secret of [
    'Đích Bí Mật',
    'Việc Bí Mật',
    hiddenContact,
    hiddenTask.id,
  ])
    expect(formHtml).not.toContain(secret);
  await page.locator('#record-field-name').fill('Người Xem Mới');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/contacts\\.contact/${sourceId}$`),
  );
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Người Xem Mới',
      exact: true,
    }),
  ).toBeVisible();
  await expect(toast(page)).toContainText(vi['admin.saved']);
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId: sourceId, name: 'Người Xem Mới' },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);

  const read = await page.request.post(`/api/w/${workspaceId}/queries`, {
    headers: jsonHeaders,
    data: {
      queries: [
        {
          name: 'contacts.search_contacts',
          input: {
            ids: [sourceId],
            include: { refs: true, custom: true },
          },
        },
      ],
    },
  });
  expect(read.ok()).toBe(true);
  const readBody = (await read.json()) as { results: QueryResult[] };
  const saved = readBody.results[0]?.data?.items?.[0];
  expect(saved?.custom).toEqual({
    [one.key]: hiddenContact,
    [many.key]: [hiddenTask.id],
  });
  const refs = (saved?.refs ?? {}) as Record<string, unknown>;
  expect(refs[`custom.${one.key}`]).toEqual({
    id: hiddenContact,
    title: 'Đích Bí Mật',
    hidden: false,
  });
  expect(refs[`custom.${many.key}`]).toEqual([
    { id: hiddenTask.id, title: 'Việc Bí Mật', hidden: false },
  ]);
});

test('C16-S07 AC5: a refused relation choice at the cell shows choice_gone and can be chosen again (desktop)', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const workspaceId = await setup(page, 'Đích đã xoá ô');
  const { one } = await relationFields(page, workspaceId);
  const doomed = await createContactRun(page, workspaceId, {
    name: 'Đích Sắp Xoá',
    phone: '0900000001',
  });
  const survivorId = await createContact(page, workspaceId, {
    name: 'Đích Còn Lại',
    phone: '0900000002',
  });
  const sourceId = await createContact(page, workspaceId, {
    name: 'Khách Lỗi Ô',
    phone: '0900000003',
  });
  const commands = watch(page);
  await page.goto(listUrl(workspaceId));
  const target = cellIn(rowByText(page, 'Khách Lỗi Ô'), one.key);
  await target.click();
  const dialog = page.getByRole('dialog', { name: ONE });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('option', { name: 'Đích Sắp Xoá', exact: true }),
  ).toBeVisible();
  await undo(page, workspaceId, doomed.runId);
  await dialog
    .getByRole('option', { name: 'Đích Sắp Xoá', exact: true })
    .click();
  const refused = page.getByRole('dialog', { name: ONE });
  const alert = refused.getByRole('alert');
  await expect(alert).toHaveText(vi['admin.choice_gone']);
  expect((await alert.textContent()) ?? '').not.toContain('Đích Sắp Xoá');
  expect((await alert.textContent()) ?? '').not.toContain(doomed.id);
  await expect(
    refused.getByRole('option', { name: 'Đích Còn Lại', exact: true }),
  ).toBeVisible();
  await expect(
    refused.getByRole('option', { name: 'Đích Sắp Xoá', exact: true }),
  ).toHaveCount(0);
  await refused
    .getByRole('option', { name: 'Đích Còn Lại', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(target.locator('.record-chip > span:last-child')).toHaveText([
    'Đích Còn Lại',
  ]);
  await expect(toast(page)).toContainText(savedMessage(ONE, 'Khách Lỗi Ô'));
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[0]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId: sourceId, custom: { [one.key]: doomed.id } },
    },
  ]);
  expect(commands[1]?.commands).toEqual([
    {
      name: 'contacts.update_contact',
      input: { contactId: sourceId, custom: { [one.key]: survivorId } },
    },
  ]);
  await expectNoOverflow(page);
});

test('C16-S07 AC5: a refused form relation shows choice_gone under the field and can be chosen again', async ({
  page,
}) => {
  const workspaceId = await setup(page, 'Đích đã xoá form');
  const { many } = await relationFields(page, workspaceId);
  const doomed = await createTask(page, workspaceId, 'Việc Sắp Xoá');
  const survivor = await createTask(page, workspaceId, 'Việc Còn Lại');
  const sourceId = await createContact(page, workspaceId, {
    name: 'Khách Lỗi Form',
    phone: '0900000001',
  });
  const commands = watch(page);
  await page.goto(`${detailUrl(workspaceId, sourceId)}/edit`);
  await expect(page.locator('#record-field-name')).toHaveValue(
    'Khách Lỗi Form',
  );
  await page.getByRole('button', { name: MANY, exact: true }).click();
  const editor = page.getByRole('dialog', { name: MANY });
  await expect(editor).toBeVisible();
  await editor
    .getByRole('option', { name: 'Việc Sắp Xoá', exact: true })
    .click();
  await editor
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  const field = page.locator('.record-field').filter({
    has: page.locator(`[id="record-field-custom.${many.key}"]`),
  });
  await expect(field.locator('.record-chip > span:last-child')).toHaveText([
    'Việc Sắp Xoá',
  ]);
  await undo(page, workspaceId, doomed.runId);
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  const error = page.locator(`[id="record-field-custom.${many.key}-error"]`);
  await expect(error).toHaveText(vi['admin.choice_gone']);
  expect((await error.textContent()) ?? '').not.toContain('Việc Sắp Xoá');
  expect((await error.textContent()) ?? '').not.toContain(doomed.id);
  await page.getByRole('button', { name: MANY, exact: true }).click();
  const again = page.getByRole('dialog', { name: MANY });
  await expect(
    again.getByRole('option', { name: 'Việc Sắp Xoá', exact: true }),
  ).toBeVisible();
  await again
    .getByRole('option', { name: 'Việc Sắp Xoá', exact: true })
    .click();
  await again
    .getByRole('option', { name: 'Việc Còn Lại', exact: true })
    .click();
  await again
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(again).toHaveCount(0);
  await expect(error.locator('p')).toHaveCount(0);
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/contacts\\.contact/${sourceId}$`),
  );
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Khách Lỗi Form',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    detailValue(page, MANY).locator('.record-chip > span:last-child'),
  ).toHaveText(['Việc Còn Lại']);
  const calls = commands
    .flatMap((body) => body.commands)
    .filter((command) => command.name === 'contacts.update_contact');
  expect(calls).toHaveLength(2);
  expect(calls[0]?.input).toEqual({
    contactId: sourceId,
    custom: { [many.key]: [doomed.id] },
  });
  expect(calls[1]?.input).toEqual({
    contactId: sourceId,
    custom: { [many.key]: [survivor.id] },
  });
  await expectNoOverflow(page);
});

test('C16-S07 AC6: without an edit form a relation cell opens the first linked record (desktop)', async ({
  page,
}) => {
  test.skip(!wide(page), 'Xem nhanh chỉ từ 768px');
  const workspaceId = await setup(page, 'Chỉ xem quan hệ');
  const { one, many } = await relationFields(page, workspaceId);
  const targetId = await createContact(page, workspaceId, {
    name: 'Lan Đầu',
    phone: '0900000001',
  });
  const taskIds = await createTasks(page, workspaceId, [
    'Việc Đầu',
    'Việc Sau',
  ]);
  await createContact(page, workspaceId, {
    name: 'Khách Chỉ Xem',
    phone: '0900000002',
    custom: { [one.key]: targetId, [many.key]: taskIds },
  });
  await page.route('**/api/w/*/queries', async (route) => {
    const post = route.request().postData() ?? '';
    if (!post.includes('platform.get_workspace_schema')) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = (await response.json()) as { results: QueryResult[] };
    for (const result of body.results) {
      if (!result.ok || !result.data?.modules) continue;
      for (const module of result.data.modules) {
        module.views = (module.views ?? []).filter((view) => {
          const candidate = view as { kind?: string; formMode?: string };
          return !(candidate.kind === 'form' && candidate.formMode === 'edit');
        });
      }
    }
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await page.goto(listUrl(workspaceId));
  const row = page
    .locator('.collection-row')
    .filter({ hasText: 'Khách Chỉ Xem' });
  await expect(row).toBeVisible();
  await expect(row.locator('[data-cell]')).toHaveCount(0);
  const side = panel(page);
  await row.getByText('Việc Đầu', { exact: true }).click();
  await expect(side).toBeVisible();
  await expect(
    side.getByRole('heading', { level: 2, name: 'Việc Đầu', exact: true }),
  ).toBeVisible();
  await side
    .getByRole('button', { name: vi['admin.close_quick_view'], exact: true })
    .click();
  await expect(side).toHaveCount(0);
  await row.getByText('Lan Đầu', { exact: true }).click();
  await expect(side).toBeVisible();
  await expect(
    side.getByRole('heading', { level: 2, name: 'Lan Đầu', exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);
});
