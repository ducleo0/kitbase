// C05-S18: edit a value in place on the generated admin (flow C05 T6–T8,
// ADR-024 §1), against the real API and Postgres. Cells edit from 768px;
// the phone layout keeps C05 (form only). Command-level rules (one run per
// key, undo after a later edit, last writer wins, RLS) are also covered on
// Postgres in tests/contract/admin-cell-edit.test.ts.
import { expect, test, type Page, type Request } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const longName = `Lan ${'Nguyễn Thị Phương Thảo '.repeat(4)}`.trim();
const longEmail = `${'rat.dai.'.repeat(8)}lan@example.test`;
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;

interface Setup {
  workspaceId: string;
  lan: string;
  binh: string;
  task: string;
}
async function setup(page: Page): Promise<Setup> {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Sửa trên ô', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const run = async (commands: { name: string; input: object }[]) => {
    const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
    return (
      (await response.json()) as {
        outputs: { contactId?: string; taskId?: string }[];
      }
    ).outputs;
  };
  await run([
    {
      name: 'platform.install_kit',
      input: { kitId: 'starter', version: '1.0.0' },
    },
  ]);
  // Bình first: the list shows the latest update on top, so Lan is row one.
  const [binh] = await run([
    {
      name: 'contacts.create_contact',
      input: { name: 'Bình', phone: '0912345678' },
    },
  ]);
  const [lan] = await run([
    {
      name: 'contacts.create_contact',
      input: { name: longName, phone: '0901234567', email: longEmail },
    },
  ]);
  const [task] = await run([
    {
      name: 'tasks.create_task',
      input: { title: 'Gọi khách', dueDate: '2020-01-02' },
    },
  ]);
  return {
    workspaceId,
    lan: lan?.contactId ?? '',
    binh: binh?.contactId ?? '',
    task: task?.taskId ?? '',
  };
}
interface CommandBody {
  commands: { name: string; input: Record<string, unknown> }[];
  idempotencyKey: string;
}
interface QueryBody {
  queries: { name: string; input: { ids?: string[] } }[];
}
function watch(page: Page) {
  const commands: CommandBody[] = [];
  const queries: QueryBody[] = [];
  page.on('request', (request: Request) => {
    if (request.method() !== 'POST') return;
    if (/\/api\/w\/[^/]+\/commands$/.test(request.url()))
      commands.push(request.postDataJSON() as CommandBody);
    if (/\/api\/w\/[^/]+\/queries$/.test(request.url()))
      queries.push(request.postDataJSON() as QueryBody);
  });
  return { commands, queries };
}
const editor = (page: Page) => page.locator('.cell-editor .input');
const toast = (page: Page) => page.locator('.record-toast');
const panel = (page: Page) =>
  page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });

test('C05-S18 AC1-3, AC9: Liên hệ cell saves one input, re-reads one row, undoes', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const { workspaceId, lan } = await setup(page);
  const seen = watch(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').filter({ hasText: longName });
  const phone = row.locator('[data-cell="phone"]');
  await expect(phone).toHaveText('0901234567');

  // AC1: Enter opens an editor of the right kind over the cell.
  await phone.focus();
  await phone.press('Enter');
  await expect(editor(page)).toHaveAttribute('type', 'tel');
  await expect(editor(page)).toHaveValue('0901234567');
  // Long values stay inside the frame with the editor open.
  await expectNoOverflow(page);
  const box = await page.locator('.cell-editor').boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1280);
  // AC2: unchanged + Enter sends nothing; Esc drops a change.
  await editor(page).press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await phone.click();
  await editor(page).fill('0909999999');
  await editor(page).press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(phone).toHaveText('0901234567');
  // Clicking outside with no change sends nothing either.
  await phone.click();
  await page.locator('.page-bar h1').click();
  await expect(editor(page)).toHaveCount(0);
  expect(seen.commands).toHaveLength(0);

  // AC3: a change sends one command, id + that input only; the cell shows
  // the new value and "Đang lưu…" while it waits.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/w/*/commands', async (route) => {
    await held;
    await route.continue();
  });
  await phone.click();
  await editor(page).fill('0909 999 999');
  await editor(page).press('Enter');
  await expect(phone).toContainText(vi['admin.saving']);
  await expect(phone).toContainText('0909 999 999');
  await expect(phone).toHaveAttribute('aria-busy', 'true');
  // Only this cell is locked: another cell still opens.
  await row.locator('[data-cell="email"]').click();
  await expect(editor(page)).toHaveValue(longEmail);
  await editor(page).press('Escape');
  const readsBefore = seen.queries.length;
  release();
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['contacts.field.phone'],
      name: longName,
    }),
  );
  await page.unroute('**/api/w/*/commands');
  expect(seen.commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId: lan, phone: '0909 999 999' },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(phone).toHaveText('0909999999');
  // AC9: the only read after the save is this one row.
  const reads = seen.queries.slice(readsBefore);
  expect(reads).toHaveLength(1);
  for (const query of reads[0]?.queries ?? [])
    expect(query.input.ids).toEqual([lan]);

  // Undo from the toast restores the earlier value.
  await toast(page)
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(vi['admin.undone']);
  await expect(phone).toHaveText('0901234567');

  // F2 edits the name; typing a character starts the editor with it.
  const name = row.locator('[data-cell="name"]');
  await name.focus();
  await name.press('F2');
  await expect(editor(page)).toHaveValue(longName);
  await editor(page).press('Escape');
  await row.locator('[data-cell="email"]').focus();
  await page.keyboard.press('x');
  await expect(editor(page)).toHaveValue('x');
  await editor(page).press('Escape');
  await expect(editor(page)).toHaveCount(0);
  // Enter on the name cell opens the record in the quick view, not an
  // editor (T5, C05-S17).
  await name.focus();
  await name.press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?open=${lan}$`));
});

test('C05-S18 AC8 + C05-S17: the name cell opens the panel; a panel value edits, saves and undoes', async ({
  page,
}) => {
  test.skip(!wide(page), 'Xem nhanh và sửa trên ô chỉ từ 768px');
  const { workspaceId, lan } = await setup(page);
  const seen = watch(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').filter({ hasText: longName });
  const listPhone = row.locator('[data-cell="phone"]');
  await expect(listPhone).toHaveText('0901234567');

  // The name cell opens the quick view; the other cells stay editors.
  await row.locator('.collection-title').click();
  await expect(panel(page)).toBeVisible();
  await expect(
    panel(page).getByRole('heading', { level: 2, name: longName }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?open=${lan}$`));
  await expect(editor(page)).toHaveCount(0);

  // Each panel value is an editable cell like the grid.
  const value = panel(page).locator('dd [data-cell="phone"]');
  await expect(value).toHaveClass(/cell-edit-panel/);
  // Esc in the editor drops the change and keeps the panel open.
  await value.click();
  await editor(page).fill('0909999999');
  await editor(page).press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await expect(value).toHaveText('0901234567');
  expect(seen.commands).toHaveLength(0);

  // Save: one command with the id and that input; toast with Hoàn tác.
  await value.click();
  await editor(page).fill('0901234569');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['contacts.field.phone'],
      name: longName,
    }),
  );
  expect(seen.commands).toEqual([
    {
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId: lan, phone: '0901234569' },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(value).toHaveText('0901234569');
  // The row under the panel reads the saved value again.
  await expect(listPhone).toHaveText('0901234569');
  await expectNoOverflow(page);

  // Undo restores the earlier value in the panel and on the row.
  await toast(page)
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(vi['admin.undone']);
  await expect(value).toHaveText('0901234567');
  await expect(listPhone).toHaveText('0901234567');
  await expect(panel(page)).toBeVisible();

  // Esc outside an editor closes the panel; focus returns to the name cell.
  await panel(page)
    .getByRole('button', { name: vi['admin.close_quick_view'] })
    .focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(row.locator('[data-cell="name"]')).toBeFocused();
});

test('C05-S18 AC5, AC6: errors stay at the cell; undo after a later edit is refused', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const { workspaceId, lan, binh } = await setup(page);
  const seen = watch(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').filter({ hasText: longName });
  const alert = page.locator('.cell-editor [role="alert"]');

  // Missing name: error under the cell, nothing sent.
  await row.locator('[data-cell="name"]').press('F2');
  await editor(page).fill('');
  await editor(page).press('Enter');
  await expect(alert).toHaveText(
    fill(vi['admin.required_error'], { field: vi['contacts.field.name'] }),
  );
  await expect(editor(page)).toHaveAttribute('aria-invalid', 'true');
  expect(seen.commands).toHaveLength(0);
  await editor(page).press('Escape');

  // Duplicate phone: the module's sentence + "Mở bản ghi đang dùng".
  const phone = row.locator('[data-cell="phone"]');
  await phone.click();
  await editor(page).fill('0912345678');
  await editor(page).press('Enter');
  await expect(alert).toContainText(vi['contacts.error.phone_taken']);
  await expect(
    alert.getByRole('button', { name: vi['admin.open_duplicate'] }),
  ).toBeVisible();
  await expect(editor(page)).toHaveValue('0912345678');
  await expect(phone).toContainText(vi['admin.cell_unsaved']);
  await expectNoOverflow(page);

  // Offline: kept value, "Chưa lưu", Enter retries with the same key.
  await page.route('**/api/w/*/commands', (route) => route.abort());
  await editor(page).fill('0901234568');
  await editor(page).press('Enter');
  await expect(alert).toHaveText(
    fill(vi['admin.cell_save_error'], { field: vi['contacts.field.phone'] }),
  );
  await expect(editor(page)).toHaveValue('0901234568');
  await page.unroute('**/api/w/*/commands');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['contacts.field.phone'],
      name: longName,
    }),
  );
  const keys = seen.commands.slice(-2).map((body) => body.idempotencyKey);
  expect(keys[0]).toBe(keys[1]);

  // Session expired: banner with sign-in, the cell keeps the value unsaved.
  await page.route('**/api/w/*/commands', (route) =>
    route.fulfill({ status: 401, json: { code: 'auth.required' } }),
  );
  const email = row.locator('[data-cell="email"]');
  await email.click();
  await editor(page).fill('lan@example.test');
  await editor(page).press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: vi['admin.session_error'] }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.sign_in'], exact: true }),
  ).toBeVisible();
  await expect(email).toContainText(vi['admin.cell_unsaved']);
  await email.click();
  await expect(editor(page)).toHaveValue('lan@example.test');
  await editor(page).press('Escape');
  await expect(email).not.toContainText(vi['admin.cell_unsaved']);
  await page.unroute('**/api/w/*/commands');

  // Undo after the record was edited again is refused, nothing overwritten.
  await email.click();
  await editor(page).fill('lan@example.test');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['contacts.field.email'],
      name: longName,
    }),
  );
  const later = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'contacts.update_contact',
          input: { contactId: lan, note: 'Sửa tiếp' },
        },
      ],
    },
  });
  expect(later.ok()).toBe(true);
  await toast(page)
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(
    fill(vi['admin.undo_stale'], { name: longName }),
  );
  await expect(email).toHaveText('lan@example.test');

  // "Mở bản ghi đang dùng" opens the holder of the phone.
  await phone.click();
  await editor(page).fill('0912345678');
  await editor(page).press('Enter');
  await alert
    .getByRole('button', { name: vi['admin.open_duplicate'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(binh));
  await expect(page.getByText('Bình').first()).toBeVisible();
});

test('C05-S18 AC1, AC4, AC9: Công việc cells; a saved row stays, marked outside the view', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô chỉ từ 768px');
  const { workspaceId, task } = await setup(page);
  const seen = watch(page);
  await page.goto(`/w/${workspaceId}/collections/tasks.task?view=overdue`);
  const row = page.locator('.collection-row').filter({ hasText: 'Gọi khách' });
  await expect(row).toBeVisible();
  // Status is not in the edit form. Since C05-S19 (ADR-024 §2) the list
  // moves with the status machine: the cell opens the moves menu instead
  // (tests/e2e/admin-row-status.spec.ts), never a form editor.
  await expect(row.locator('[data-cell]')).toHaveCount(5);
  await expect(row.locator('[data-cell="status"]')).toHaveAttribute(
    'aria-haspopup',
    'menu',
  );

  // Title: one input; Tab saves.
  const title = row.locator('[data-cell="title"]');
  await title.press('F2');
  await editor(page).fill('Gọi khách lại');
  await editor(page).press('Tab');
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['tasks.field.title'],
      name: 'Gọi khách lại',
    }),
  );
  expect(seen.commands.at(-1)?.commands).toEqual([
    {
      name: 'tasks.update_task',
      input: { taskId: task, title: 'Gọi khách lại' },
    },
  ]);

  // Assignee: picker with search, pick "Tôi".
  await row.locator('[data-cell="assignee_member_id"]').click();
  const picker = page.getByRole('dialog', { name: vi['tasks.field.assignee'] });
  await picker
    .getByRole('option', { name: new RegExp(vi['admin.me']) })
    .click();
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['tasks.field.assignee'],
      name: 'Gọi khách lại',
    }),
  );
  expect(
    Object.keys(seen.commands.at(-1)?.commands[0]?.input ?? {}).sort(),
  ).toEqual(['assigneeMemberId', 'taskId']);

  // Due date moved to the future: the row leaves "Trễ hạn" but stays put.
  const readsBefore = seen.queries.length;
  await row.locator('[data-cell="due_date"]').click();
  await page.locator('.cell-editor input[type="date"]').fill('2099-01-15');
  await page
    .locator('.cell-editor')
    .getByRole('button', { name: vi['admin.cell_save'], exact: true })
    .click();
  await expect(row).toContainText('15/01/2099');
  await expect(row).toContainText(vi['admin.row_outside']);
  const notice = page
    .getByRole('status')
    .filter({ hasText: vi['admin.stale_notice'] });
  await expect(notice).toBeVisible();
  const reads = seen.queries.slice(readsBefore);
  expect(reads).toHaveLength(1);
  for (const query of reads[0]?.queries ?? [])
    expect(query.input.ids).toEqual([task]);
  await expectNoOverflow(page);

  // Làm mới danh sách filters again; the notice and the row go.
  await notice
    .getByRole('button', { name: vi['admin.refresh'], exact: true })
    .click();
  await expect(notice).toHaveCount(0);
  await expect(row).toHaveCount(0);
});

test('C05-S18 AC1, AC8: read-only without an undoable form or below 768px; full page edits', async ({
  page,
}) => {
  const { workspaceId, lan } = await setup(page);
  if (wide(page)) {
    // Condition 5 missing: the metadata says the command cannot be undone.
    await page.route('**/api/w/*/queries', async (route) => {
      if (!route.request().postData()?.includes('get_workspace_schema')) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('"undoable":true,', '');
      await route.fulfill({ response, body });
    });
    await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
    await expect(page.locator('.collection-row').first()).toBeVisible();
    await expect(page.locator('[data-cell]')).toHaveCount(0);
    await page.unroute('**/api/w/*/queries');
    // Full page: each value is an editable cell like the grid.
    await page.goto(`/w/${workspaceId}/collections/contacts.contact/${lan}`);
    const value = page.locator('dd [data-cell="phone"]');
    await expect(value).toHaveClass(/cell-edit-panel/);
    await value.click();
    await editor(page).fill('0901234569');
    await editor(page).press('Enter');
    await expect(toast(page)).toContainText(
      fill(vi['admin.cell_saved'], {
        field: vi['contacts.field.phone'],
        name: longName,
      }),
    );
    await expect(value).toHaveText('0901234569');
    await expectNoOverflow(page);
    return;
  }
  // Below 768px: rows open the record; no cell editor anywhere.
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').filter({ hasText: longName });
  await expect(row).toBeVisible();
  await expect(page.locator('[data-cell]')).toHaveCount(0);
  await expectNoOverflow(page);
  await row.click();
  await expect(page).toHaveURL(new RegExp(lan));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-cell]')).toHaveCount(0);
  await expectNoOverflow(page);
});
