// C05-S10: record and member pickers in generated forms. The API is faked at
// the HTTP boundary; reference and assignee checks on write are covered by
// tests/contract/tasks.test.ts (ADR-018 §2).
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000019';
const taskId = '00000000-0000-4000-8000-000000000020';
const lanId = '00000000-0000-4000-8000-0000000000a1';
const lanhId = '00000000-0000-4000-8000-0000000000a2';
const minhId = '00000000-0000-4000-8000-0000000000a3';
const meId = '00000000-0000-4000-8000-0000000000b1';
const anId = '00000000-0000-4000-8000-0000000000b2';
const leftId = '00000000-0000-4000-8000-0000000000b3';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');

interface Fake {
  referencesVisible: boolean;
  searchSupported: boolean;
  members: 'ok' | 'denied';
  reject: boolean;
  commands: { name: string; input: Record<string, unknown> }[];
  lookups: Record<string, unknown>[];
}
const contacts = [
  { id: lanId, name: 'Lan Anh' },
  { id: lanhId, name: 'Lành Nguyễn' },
  { id: minhId, name: 'Minh' },
];
const field = (input: string, kind: string, extra = {}) => ({
  input,
  field: input,
  kind,
  labelKey:
    input === 'title'
      ? 'admin.demo.name'
      : input === 'contactId'
        ? 'admin.demo.link'
        : 'admin.demo.person',
  required: false,
  nullable: true,
  ...extra,
});
const fields = (edit: boolean) => [
  field('title', 'text', { required: !edit, nullable: false }),
  field('contactId', 'ref', { ref: 'contacts.contact' }),
  field('assigneeMemberId', 'member'),
];
const column = (name: string, kind = 'text') => ({
  field: name,
  kind,
  labelKey: 'admin.demo.name',
});

async function fake(page: Page, overrides: Partial<Fake> = {}) {
  const state: Fake = {
    referencesVisible: true,
    searchSupported: true,
    members: 'ok',
    reject: false,
    commands: [],
    lookups: [],
    ...overrides,
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'picker@example.test' },
        session: { id: 'picker-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'picker@example.test',
        workspaces: [{ id: workspaceId, name: 'Chọn thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Chọn thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/members`, (route) =>
    state.members === 'denied'
      ? route.fulfill({ status: 403, json: { code: 'workspace.forbidden' } })
      : route.fulfill({
          json: {
            active: [
              { memberId: anId, email: 'an.nguyen@example.test', isMe: false },
              { memberId: meId, email: 'toi@example.test', isMe: true },
            ],
            invited: [],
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
    const query = queries[0];
    if (query?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                schemaHash: `picker-${String(state.referencesVisible)}`,
                modules: [
                  {
                    id: 'tasks',
                    labelKey: 'admin.list',
                    screens: [],
                    views: [
                      {
                        entity: 'tasks.task',
                        kind: 'list',
                        labelKey: 'admin.demo.items',
                        query: 'tasks.list',
                        titleField: 'title',
                        columns: [column('title')],
                      },
                      {
                        entity: 'tasks.task',
                        kind: 'form',
                        labelKey: 'admin.demo.items',
                        command: 'tasks.create_task',
                        formMode: 'create',
                        form: { idOutput: 'taskId', fields: fields(false) },
                      },
                      {
                        entity: 'tasks.task',
                        kind: 'form',
                        labelKey: 'admin.demo.items',
                        command: 'tasks.update_task',
                        query: 'tasks.list',
                        formMode: 'edit',
                        form: {
                          idInput: 'taskId',
                          idOutput: 'taskId',
                          fields: fields(true),
                        },
                      },
                    ],
                  },
                  {
                    id: 'contacts',
                    labelKey: 'admin.list',
                    screens: [],
                    views: [],
                    ...(state.referencesVisible
                      ? {
                          references: {
                            'contacts.contact': {
                              query: 'contacts.list',
                              titleField: 'name',
                            },
                          },
                        }
                      : {}),
                  },
                ],
              },
            },
          ],
        },
      });
    if (query?.name === 'contacts.list') {
      state.lookups.push(query.input);
      const q = z.string().optional().parse(query.input.q);
      if (q && !state.searchSupported)
        return route.fulfill({
          json: { results: [{ ok: false, code: 'query.invalid_input' }] },
        });
      const fold = (text: string) =>
        text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
      const needle = fold(q ?? '');
      return route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                items: contacts.filter((contact) =>
                  fold(contact.name).includes(needle),
                ),
                nextCursor: null,
              },
            },
          ],
        },
      });
    }
    // tasks.list: the stored task, assigned to a member who left.
    return route.fulfill({
      json: {
        results: [
          {
            ok: true,
            data: {
              items: [
                {
                  id: taskId,
                  title: 'Gọi lại khách',
                  contactId: lanId,
                  assigneeMemberId: leftId,
                  refs: {
                    contactId: {
                      id: lanId,
                      title: 'Lan Anh',
                      hidden: false,
                    },
                    assigneeMemberId: {
                      id: leftId,
                      title: 'cu.nhan',
                      hidden: false,
                      inactive: true,
                    },
                  },
                },
              ],
              nextCursor: null,
            },
          },
        ],
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const body = z
      .object({
        commands: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON());
    const call = body.commands[0];
    if (!call) throw new Error('missing call');
    state.commands.push(call);
    if (state.reject)
      return route.fulfill({
        status: 400,
        json: {
          status: 'rejected',
          code: 'tasks.contact_unavailable',
          details: { paths: ['contactId'] },
        },
      });
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000101',
        outputs: [{ taskId }],
      },
    });
  });
  return state;
}

const names = (page: Page) =>
  page.locator('.record-option .record-chip > span:last-child');
const dialog = (page: Page) => page.getByRole('dialog');
const combobox = (page: Page) => page.getByRole('combobox');
const openPicker = (page: Page, label: string) =>
  page
    .getByRole('button', { name: fill(vi['admin.pick'], { field: label }) })
    .click();
const create = (page: Page) =>
  page.goto(`/w/${workspaceId}/collections/tasks.task/new`);

test('C05-S10 record picker: search, keyboard, choose, clear', async ({
  page,
}) => {
  const state = await fake(page);
  await create(page);
  await openPicker(page, vi['admin.demo.link']);
  // AC1: search field has focus; typing "lan" calls the target query with q.
  await expect(combobox(page)).toBeFocused();
  await combobox(page).fill('lan');
  await expect(names(page)).toHaveText(['Lan Anh', 'Lành Nguyễn']);
  expect(state.lookups.some((input) => input.q === 'lan')).toBe(true);
  // KO11: first result is pointed at; arrows move; Enter chooses.
  await expect(page.getByRole('option').first()).toHaveClass(/active/);
  await combobox(page).press('ArrowDown');
  await expect(page.getByRole('option').nth(1)).toHaveClass(/active/);
  await combobox(page).press('ArrowUp');
  await combobox(page).press('Enter');
  await expect(dialog(page)).toBeHidden();
  const value = page.locator('[data-testid="record-field-contactId-value"]');
  await expect(value).toContainText('Lan Anh');
  // Choosing back: remove the value with its own button.
  await page
    .getByRole('button', { name: vi['admin.remove_choice'] })
    .first()
    .click();
  await expect(value).toBeHidden();

  // Pick again, then save: the command carries the id.
  await openPicker(page, vi['admin.demo.link']);
  await page.getByRole('option', { name: 'Minh' }).click();
  await page.locator('#record-field-title').fill('Việc mới');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect.poll(() => state.commands.length).toBe(1);
  expect(state.commands[0]?.input).toEqual({
    title: 'Việc mới',
    contactId: minhId,
  });
});

test('C05-S10 target list without search falls back to a plain list', async ({
  page,
}) => {
  await fake(page, { searchSupported: false });
  await create(page);
  await openPicker(page, vi['admin.demo.link']);
  await combobox(page).fill('minh');
  await expect(names(page)).toHaveText(['Minh']);
});

test('C05-S10 no right to see the target: field explains and cannot be opened', async ({
  page,
}) => {
  await fake(page, { referencesVisible: false });
  await create(page);
  await expect(
    page.getByRole('button', {
      name: fill(vi['admin.pick'], { field: vi['admin.demo.link'] }),
    }),
  ).toBeDisabled();
  await expect(page.getByText(vi['admin.pick_denied'])).toBeVisible();
});

test('C05-S10 member picker: active members only, me first', async ({
  page,
}) => {
  await fake(page);
  await create(page);
  await openPicker(page, vi['admin.demo.person']);
  await expect(names(page)).toHaveText([vi['admin.me'], 'an.nguyen']);
  await combobox(page).fill('an');
  await expect(names(page)).toHaveText(['an.nguyen']);
  await combobox(page).press('Enter');
  await expect(
    page.locator('[data-testid="record-field-assigneeMemberId-value"]'),
  ).toContainText('an.nguyen');
});

test('C05-S10 member picker without view-members right shows the reason', async ({
  page,
}) => {
  await fake(page, { members: 'denied' });
  await create(page);
  await openPicker(page, vi['admin.demo.person']);
  await expect(page.getByRole('alert')).toHaveText(vi['admin.pick_denied']);
});

test('C05-S10 edit: assignee who left is shown, kept on save, not offered', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/tasks.task/${taskId}/edit`);
  const value = page.locator(
    '[data-testid="record-field-assigneeMemberId-value"]',
  );
  await expect(value).toContainText(
    fill(vi['admin.left'], { name: 'cu.nhan' }),
  );
  await page.locator('#record-field-title').fill('Gọi lại khách hàng');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect.poll(() => state.commands.length).toBe(1);
  // Untouched ref/member fields are not sent.
  expect(state.commands[0]?.input).toEqual({
    taskId,
    title: 'Gọi lại khách hàng',
  });
});

test('C05-S10 edit: the member who left is not in the list', async ({
  page,
}) => {
  await fake(page);
  await page.goto(`/w/${workspaceId}/collections/tasks.task/${taskId}/edit`);
  await openPicker(page, vi['admin.demo.person']);
  const listed = await names(page).allTextContents();
  expect(listed.join(' ')).not.toContain('cu.nhan');
});

test('C05-S10 stale choice: error under the field, nothing saved', async ({
  page,
}) => {
  await fake(page, { reject: true });
  await create(page);
  await openPicker(page, vi['admin.demo.link']);
  await page.getByRole('option', { name: 'Lan Anh' }).click();
  await page.locator('#record-field-title').fill('Việc');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page.locator('#record-field-contactId-error')).toHaveText(
    vi['tasks.error.contact_unavailable'],
  );
  await expect(page.locator('#record-field-contactId')).toBeFocused();
});

test('C05-S10 at 360px the picker is a bottom sheet, focused, no sideways scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await fake(page);
  await create(page);
  await openPicker(page, vi['admin.demo.link']);
  await expect(combobox(page)).toBeFocused();
  const box = await dialog(page).boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(359);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(635);
  await expectNoOverflow(page);
  await combobox(page).fill('lành nguyễn');
  await expect(page.getByRole('option')).toHaveCount(1);
  await expectNoOverflow(page);
});

test('C05-S10 closing the picker returns focus to its button', async ({
  page,
}) => {
  await fake(page);
  await create(page);
  const trigger = page.getByRole('button', {
    name: fill(vi['admin.pick'], { field: vi['admin.demo.link'] }),
  });
  // Esc, Close button and choosing a row all hand focus back.
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog(page)
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('option', { name: 'Minh' }).click();
  await expect(trigger).toBeFocused();
});

test('C05-S10 a long unbroken value stays inside the form at 360px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const long = 'x'.repeat(120);
  contacts.push({ id: '00000000-0000-4000-8000-0000000000a9', name: long });
  try {
    await fake(page);
    await create(page);
    await openPicker(page, vi['admin.demo.link']);
    await page.getByRole('option', { name: long }).click();
    const chip = page.locator('[data-testid="record-field-contactId-value"]');
    await expect(chip).toContainText(long);
    await expectNoOverflow(page);
  } finally {
    contacts.pop();
  }
});
