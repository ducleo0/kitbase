// C05-S09: generated create/edit form on a neutral fixture module. The API is
// faked at the HTTP boundary; the command contract itself is covered by
// tests/contract/admin-form-commands.test.ts on Postgres.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000009';
const holderId = '00000000-0000-4000-8000-000000000001';
const newId = '00000000-0000-4000-8000-000000000002';
const longName = 'Nguyễn Thị Bản Ghi Có Tên Rất Dài '.repeat(5).trim();
const longEmail = `${'rat.dai'.repeat(12)}@example.test`;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');

type Scenario =
  | 'ok'
  | 'offline'
  | 'session'
  | 'paths'
  | 'schema'
  | 'bare'
  | 'duplicate'
  | 'slow';
interface Fake {
  scenario: Scenario;
  canEdit: boolean;
  resolvable: boolean;
  undo: 'ok' | 'blocked' | 'unknown';
  commands: { name: string; input: Record<string, unknown>; key: string }[];
  reads: { name: string; input: Record<string, unknown> }[][];
  records: Record<string, unknown>[];
  undone: number;
}
const field = (
  input: string,
  kind: string,
  extra: Record<string, unknown> = {},
) => ({
  input,
  field: input === 'dueDate' ? 'due_date' : input,
  kind,
  labelKey: `admin.demo.${input === 'dueDate' ? 'date' : input}`,
  required: false,
  nullable: true,
  ...extra,
});
const fields = (edit: boolean) => [
  field('name', 'text', {
    required: !edit,
    nullable: false,
    maxLength: 200,
  }),
  field('phone', 'phone'),
  field('email', 'email'),
  field('status', 'enum', {
    nullable: false,
    enumLabels: { todo: 'admin.demo.todo', done: 'admin.demo.done' },
  }),
  field('dueDate', 'date'),
  field('note', 'longtext', { maxLength: 5000 }),
];
const column = (name: string, kind = 'text') => ({
  field: name,
  kind,
  labelKey: `admin.demo.${name}`,
});

async function fake(page: Page): Promise<Fake> {
  const state: Fake = {
    scenario: 'ok',
    canEdit: true,
    resolvable: true,
    undo: 'ok',
    commands: [],
    reads: [],
    undone: 0,
    records: [
      {
        id: holderId,
        name: 'Lan đang dùng số',
        phone: '0901234567',
        email: 'lan@example.test',
        status: 'todo',
        due_date: '2026-11-14',
        note: null,
      },
    ],
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'form@example.test' },
        session: { id: 'form-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'form@example.test',
        workspaces: [{ id: workspaceId, name: 'Form thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Form thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  const views = () => [
    {
      entity: 'sample.record',
      kind: 'list',
      labelKey: 'admin.demo.records',
      query: 'sample.records',
      titleField: 'name',
      columns: [column('name'), column('phone', 'phone')],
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
      ],
    },
    {
      entity: 'sample.item',
      kind: 'list',
      labelKey: 'admin.demo.items',
      query: 'sample.items',
      columns: [column('name')],
    },
    ...(state.canEdit
      ? [
          {
            entity: 'sample.record',
            kind: 'form',
            labelKey: 'admin.demo.records',
            command: 'sample.create_record',
            formMode: 'create',
            form: { idOutput: 'recordId', fields: fields(false) },
          },
          {
            entity: 'sample.record',
            kind: 'form',
            labelKey: 'admin.demo.records',
            command: 'sample.update_record',
            query: 'sample.records',
            formMode: 'edit',
            form: {
              idInput: 'recordId',
              idOutput: 'recordId',
              fields: fields(true),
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
                schemaHash: `form-${String(state.canEdit)}`,
                modules: [
                  {
                    id: 'sample',
                    labelKey: 'admin.list',
                    screens: [],
                    views: views(),
                    references: {
                      'sample.record': {
                        query: 'sample.records',
                        titleField: 'name',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      });
    state.reads.push(queries);
    return route.fulfill({
      json: {
        results: queries.map((query) => {
          const ids = z.array(z.string()).optional().parse(query.input.ids);
          // The reference lookup selects only the title (ADR-019 §4).
          const lookup =
            JSON.stringify(query.input.select) === JSON.stringify(['name']);
          const items = ids
            ? state.records.filter(
                (record) =>
                  ids.includes(String(record.id)) &&
                  (state.resolvable || !lookup),
              )
            : state.records;
          return {
            ok: true,
            data: {
              items,
              nextCursor: null,
              total: { value: items.length, capped: false },
            },
          };
        }),
      },
    });
  });
  const applied = new Set<string>();
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const body = z
      .object({
        commands: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
        idempotencyKey: z.string(),
      })
      .parse(route.request().postDataJSON());
    const call = body.commands[0];
    if (!call) throw new Error('missing call');
    state.commands.push({ ...call, key: body.idempotencyKey });
    const reply = (status: number, json: unknown) =>
      route.fulfill({ status, json });
    switch (state.scenario) {
      case 'offline':
        return route.abort('internetdisconnected');
      case 'session':
        return reply(401, { code: 'UNAUTHORIZED' });
      case 'paths':
        return reply(400, {
          status: 'rejected',
          code: 'command.invalid_input',
          details: { paths: ['email'] },
        });
      case 'schema':
        // The command layer's shape for refine failures on non-empty values
        // (packages/platform/command schemaFieldCodes). The fixture borrows the
        // contacts copy keys because only they exist in copy/vi.md.
        return reply(400, {
          status: 'rejected',
          code: 'command.invalid_input',
          details: {
            paths: ['phone', 'name'],
            fieldCodes: {
              phone: 'contacts.invalid_phone',
              name: 'contacts.name_too_long',
            },
          },
        });
      case 'bare':
        // A rejected input with a value but no copy key (e.g. a zod default).
        return reply(400, {
          status: 'rejected',
          code: 'command.invalid_input',
          details: { paths: ['phone'] },
        });
      case 'duplicate':
        return reply(403, {
          status: 'rejected',
          code: 'contacts.phone_taken',
          details: {
            paths: ['phone', `sample.record/${holderId}`],
            field: 'phone',
            reference: { entity: 'sample.record', id: holderId },
          },
        });
      default:
        break;
    }
    if (state.scenario === 'slow')
      await new Promise((resolve) => setTimeout(resolve, 600));
    // Replays of one key apply once (C03 idempotency).
    const first = !applied.has(body.idempotencyKey);
    applied.add(body.idempotencyKey);
    let recordId =
      typeof call.input.recordId === 'string' ? call.input.recordId : newId;
    if (first) {
      if (call.name === 'sample.create_record') {
        recordId = newId;
        state.records.push({
          id: newId,
          name: null,
          phone: null,
          email: null,
          status: null,
          due_date: null,
          note: null,
          ...call.input,
        });
      } else {
        const record = state.records.find((entry) => entry.id === recordId);
        if (record)
          for (const [key, value] of Object.entries(call.input))
            if (key !== 'recordId')
              record[key === 'dueDate' ? 'due_date' : key] = value;
      }
    }
    return reply(200, {
      status: 'applied',
      runId: `00000000-0000-4000-8000-0000000001${String(state.commands.length).padStart(2, '0')}`,
      outputs: [{ recordId }],
    });
  });
  await page.route(`**/api/w/${workspaceId}/runs/*/undo`, (route) =>
    state.undo === 'ok'
      ? route.fulfill({
          json: { id: '00000000-0000-4000-8000-000000000300', status: 'draft' },
        })
      : route.fulfill({
          status: 409,
          json: {
            status: 'rejected',
            code: 'contacts.contact_in_use',
            details: {
              referencedBy:
                state.undo === 'blocked' ? ['sample.item'] : ['secret.table'],
            },
          },
        }),
  );
  await page.route(`**/api/w/${workspaceId}/changesets/*/apply`, (route) => {
    state.undone += 1;
    state.records = state.records.filter((record) => record.id !== newId);
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000301',
        outputs: [],
      },
    });
  });
  return state;
}

const save = (page: Page) =>
  page.getByRole('button', { name: vi['admin.save'], exact: true });
const errorOf = (page: Page, name: string) =>
  page.locator(`#record-field-${name}-error`);

test('C05-S09 create form: field kinds, errors by field, retry without duplicates, save + undo', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/sample.record`);
  await page
    .getByRole('button', { name: vi['admin.create'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/collections\/sample\.record\/new$/);
  await expect(
    page.getByRole('heading', { name: vi['admin.create'], exact: true }),
  ).toBeVisible();

  // AC1: order, kinds and required marking from metadata.
  const labels = await page.locator('.record-field > label').allTextContents();
  expect(labels).toEqual([
    fill(vi['admin.required'], { field: vi['admin.demo.name'] }),
    vi['admin.demo.phone'],
    vi['admin.demo.email'],
    vi['admin.demo.status'],
    vi['admin.demo.date'],
    vi['admin.demo.note'],
  ]);
  await expect(page.locator('#record-field-name')).toHaveAttribute(
    'aria-required',
    'true',
  );
  await expect(page.locator('#record-field-phone')).toHaveAttribute(
    'type',
    'tel',
  );
  await expect(page.locator('#record-field-phone')).toHaveAttribute(
    'inputmode',
    'tel',
  );
  await expect(page.locator('#record-field-email')).toHaveAttribute(
    'type',
    'email',
  );
  await expect(page.locator('#record-field-dueDate')).toHaveAttribute(
    'type',
    'date',
  );
  expect(
    await page.locator('#record-field-note').evaluate((node) => node.tagName),
  ).toBe('TEXTAREA');
  await expect(page.locator('#record-field-status option')).toHaveText([
    fill(vi['admin.pick'], { field: vi['admin.demo.status'] }),
    vi['admin.demo.todo'],
    vi['admin.demo.done'],
  ]);

  // AC4: empty required → error under the field, focus, nothing sent.
  await save(page).click();
  await expect(errorOf(page, 'name')).toHaveText(
    fill(vi['admin.required_error'], { field: vi['admin.demo.name'] }),
  );
  await expect(page.locator('#record-field-name')).toBeFocused();
  await expect(page.locator('#record-field-name')).toHaveAttribute(
    'aria-describedby',
    'record-field-name-error',
  );
  expect(state.commands).toHaveLength(0);
  await page.locator('#record-field-name').fill(longName);
  await page.locator('#record-field-email').fill('chua-dung');
  await save(page).click();
  await expect(errorOf(page, 'email')).toHaveText(vi['admin.invalid_email']);
  await expect(page.locator('#record-field-email')).toBeFocused();
  expect(state.commands).toHaveLength(0);
  await page.locator('#record-field-email').fill(longEmail);
  await page.locator('#record-field-phone').fill('0901234567');
  await page.locator('#record-field-status').selectOption('done');
  await page.locator('#record-field-dueDate').fill('2026-12-24');

  // AC4: schema rejections with and without a module copy key put copy under
  // every rejected field and focus the first one in form order.
  state.scenario = 'paths';
  await save(page).click();
  await expect(errorOf(page, 'email')).toHaveText(vi['admin.invalid_email']);
  await expect(page.locator('#record-field-email')).toBeFocused();
  state.scenario = 'schema';
  await save(page).click();
  await expect(errorOf(page, 'name')).toHaveText(
    vi['contacts.error.name_too_long'],
  );
  await expect(errorOf(page, 'phone')).toHaveText(
    vi['contacts.error.invalid_phone'],
  );
  await expect(page.locator('#record-field-name')).toBeFocused();
  await expect(page.locator('#record-field-phone')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(errorOf(page, 'email')).toHaveText('');
  await expect(page.locator('#record-field-email')).not.toHaveAttribute(
    'aria-invalid',
    'true',
  );
  // No sentence for the field: no silent red field, the banner explains.
  state.scenario = 'bare';
  await save(page).click();
  await expect(
    page.getByRole('alert').filter({ hasText: vi['admin.save_error'] }),
  ).toBeVisible();
  await expect(page.locator('#record-field-phone')).not.toHaveAttribute(
    'aria-invalid',
    'true',
  );

  // AC5: duplicate shows under the field and opens the record using the value.
  state.scenario = 'duplicate';
  state.resolvable = false;
  await save(page).click();
  await expect(errorOf(page, 'phone')).toContainText(
    vi['contacts.error.phone_taken'],
  );
  await expect(errorOf(page, 'phone')).toContainText(
    vi['admin.reference_unavailable'],
  );
  await expect(errorOf(page, 'phone').getByRole('link')).toHaveCount(0);
  state.resolvable = true;
  await save(page).click();
  const open = errorOf(page, 'phone').getByRole('link', {
    name: fill(vi['admin.open_reference'], { name: 'Lan đang dùng số' }),
  });
  await expect(open).toBeVisible();
  expect(state.reads.at(-1)).toEqual([
    {
      name: 'sample.records',
      input: { ids: [holderId], select: ['name'] },
    },
  ]);
  expect(state.records.filter((record) => record.id === newId)).toHaveLength(0);

  // AC6: offline and expired session keep the typed text and the same key.
  state.scenario = 'offline';
  await save(page).click();
  await expect(
    page.getByRole('alert').filter({ hasText: vi['admin.save_error'] }),
  ).toBeVisible();
  await expect(page.locator('#record-field-name')).toHaveValue(longName);
  state.scenario = 'session';
  await save(page).click();
  await expect(
    page.getByRole('alert').filter({ hasText: vi['admin.session_error'] }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.sign_in'], exact: true }),
  ).toBeVisible();
  await expect(page.locator('#record-field-email')).toHaveValue(longEmail);
  const unknownKeys = state.commands.slice(-2).map((entry) => entry.key);
  expect(new Set(unknownKeys).size).toBe(1);

  // A blank optional field is trimmed away like validation does (not sent).
  await page.locator('#record-field-note').fill('   ');
  // AC9: a double tap while sending runs once; the retry reuses the key.
  state.scenario = 'slow';
  await save(page).dblclick();
  await expect(page).toHaveURL(
    new RegExp(`/collections/sample.record/${newId}$`),
  );
  const sent = state.commands.slice(-1)[0];
  expect(
    state.commands.filter((entry) => entry.key === sent?.key),
  ).toHaveLength(3);
  expect(state.commands.at(-2)?.key).toBe(unknownKeys[0]);
  expect(state.records.filter((record) => record.id === newId)).toHaveLength(1);
  // Only entered values are sent; no hidden inputs.
  expect(sent).toMatchObject({
    name: 'sample.create_record',
    input: {
      name: longName,
      phone: '0901234567',
      email: longEmail,
      status: 'done',
      dueDate: '2026-12-24',
    },
  });
  expect(Object.keys(sent?.input ?? {})).not.toContain('note');

  // AC2: detail of the new record, toast with undo (C03 draft then approve).
  await expect(
    page.getByRole('heading', { name: longName, exact: true }),
  ).toBeVisible();
  const toast = page.locator('.record-toast');
  await expect(toast).toContainText(vi['admin.saved']);
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(vi['admin.undone']);
  expect(state.undone).toBe(1);
  await expect(page).toHaveURL(/\/collections\/sample\.record$/);
  await expect(page.getByText(longName)).toHaveCount(0);
  await expectNoOverflow(page);
  // The toast stays with its collection: leaving it drops the old run.
  await page
    .getByRole('button', { name: vi['admin.demo.items'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/collections\/sample\.item$/);
  await expect(toast).toHaveCount(0);
  await page
    .getByRole('button', { name: vi['admin.demo.records'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/collections\/sample\.record$/);
  await expect(toast).toHaveCount(0);
});

test('C05-S09 edit form: prefilled snapshot, only changed fields, fresh list/detail, undo blocked, denied route', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/sample.record/${holderId}`);
  await page.getByRole('link', { name: vi['admin.edit'], exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/sample.record/${holderId}/edit$`),
  );
  // AC3: one read by id, current values in place.
  await expect(page.locator('#record-field-name')).toHaveValue(
    'Lan đang dùng số',
  );
  expect(state.reads.at(-1)).toEqual([
    {
      name: 'sample.records',
      input: {
        ids: [holderId],
        select: ['name', 'phone', 'email', 'status', 'due_date', 'note'],
      },
    },
  ]);
  await expect(page.locator('#record-field-dueDate')).toHaveValue('2026-11-14');
  await expect(page.locator('#record-field-name')).not.toHaveAttribute(
    'aria-required',
  );
  // Unchanged form sends nothing.
  await save(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/sample.record/${holderId}$`),
  );
  expect(state.commands).toHaveLength(0);

  await page.getByRole('link', { name: vi['admin.edit'], exact: true }).click();
  await page.locator('#record-field-name').fill('Lan đã đổi tên');
  await page.locator('#record-field-email').fill('');
  // A non-nullable value cannot be cleared to nothing.
  await page.locator('#record-field-status').selectOption('');
  await save(page).click();
  await expect(errorOf(page, 'status')).toHaveText(
    fill(vi['admin.required_error'], { field: vi['admin.demo.status'] }),
  );
  expect(state.commands).toHaveLength(0);
  await page.locator('#record-field-status').selectOption('todo');
  await save(page).click();
  await expect(
    page.getByRole('heading', { name: 'Lan đã đổi tên', exact: true }),
  ).toBeVisible();
  expect(state.commands.at(-1)).toMatchObject({
    name: 'sample.update_record',
    input: { recordId: holderId, name: 'Lan đã đổi tên', email: null },
  });
  expect(Object.keys(state.commands.at(-1)?.input ?? {}).sort()).toEqual([
    'email',
    'name',
    'recordId',
  ]);
  // AC7: undo refused while referenced names the entity label, never its id.
  state.undo = 'blocked';
  const toast = page.locator('.record-toast');
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(
    fill(vi['admin.undo_blocked'], { type: vi['admin.demo.items'] }),
  );
  await expect(toast).not.toContainText('sample.item');
  state.undo = 'unknown';
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(vi['commands.undo.unavailable']);
  await expect(toast).not.toContainText('secret');
  // List shows the new value without reloading the page.
  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(page.getByText('Lan đã đổi tên').first()).toBeVisible();

  // AC8: no form in metadata → direct URLs show the permission screen.
  state.canEdit = false;
  for (const path of ['new', `${holderId}/edit`]) {
    await page.goto(`/w/${workspaceId}/collections/sample.record/${path}`);
    await expect(
      page.getByText(vi['admin.denied'], { exact: true }),
    ).toBeVisible();
    await expect(page.locator('.record-form')).toHaveCount(0);
  }
});

test('C05-S09 form layout at 360px keeps Save in thumb reach and 16px text', async ({
  page,
}, info) => {
  await fake(page);
  await page.setViewportSize({ width: 360, height: 560 });
  await page.goto(
    `/w/${workspaceId}/collections/sample.record/${holderId}/edit`,
  );
  await expect(page.locator('#record-field-name')).toBeVisible();
  await page.locator('#record-field-email').fill(longEmail);
  await page.locator('#record-field-note').fill(longName);
  const size = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: window.innerHeight,
  }));
  expect(size.height).toBeGreaterThan(size.viewport);
  for (const position of ['top', 'bottom'] as const) {
    await page.evaluate((where) => {
      window.scrollTo(0, where === 'top' ? 0 : document.body.scrollHeight);
    }, position);
    const box = await save(page).boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(560);
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  }
  for (const selector of ['input', 'textarea', 'select'])
    for (const size of await page
      .locator(`.record-form ${selector}`)
      .evaluateAll((nodes) =>
        nodes.map((node) => parseFloat(getComputedStyle(node).fontSize)),
      ))
      expect(size).toBeGreaterThanOrEqual(16);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`form-${info.project.name}.png`),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectNoOverflow(page);
  const form = await page.locator('.record-form').boundingBox();
  expect(form?.width ?? 0).toBeLessThanOrEqual(560);
});
