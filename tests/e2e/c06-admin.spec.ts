// C06-S09: Liên hệ and Công việc on the generated admin, end to end against
// the real API and database. No fakes: the screens come from module metadata.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  loginEmail,
  mailpit,
  newEmail,
} from './auth-helpers.js';

const copy = vi as Readonly<Record<string, string>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
// Enum value labels follow the manifest contract `<entity>.<column>.<value>`.
const status = (value: 'todo' | 'doing' | 'done' | 'cancelled') =>
  copy[`tasks.task.status.${value}`] ?? `tasks.task.status.${value}`;

async function command(page: Page, base: string, name: string, input: object) {
  const response = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: { idempotencyKey: crypto.randomUUID(), commands: [{ name, input }] },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { outputs: Record<string, string>[] };
}
async function ownerWorkspace(page: Page, name: string) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  await command(page, base, 'platform.install_kit', {
    kitId: 'starter',
    version: '1.0.0',
  });
  return { workspaceId, base };
}
/** A real staff member: invitation e-mail, sign-in by code, accept. */
async function joinStaff(page: Page, browser: Browser, base: string) {
  const email = `nhan-vien-${crypto.randomUUID()}@example.test`;
  await command(page, base, 'identity.invite_member', { email, role: 'staff' });
  let link = '';
  await expect
    .poll(async () => {
      const search = await page.request.get(`${mailpit}/api/v1/search`, {
        params: { query: `to:${email}` },
      });
      const found = (await search.json()) as { messages: { ID: string }[] };
      if (!found.messages[0]) return false;
      const message = (await (
        await page.request.get(
          `${mailpit}/api/v1/message/${found.messages[0].ID}`,
        )
      ).json()) as { Text: string };
      link = /http[^\s]+\/invite\/[^\s]+/.exec(message.Text)?.[0] ?? '';
      return !!link;
    })
    .toBe(true);
  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(link);
  await guest
    .getByRole('button', { name: vi['auth.login.submit'], exact: true })
    .click();
  const message = await loginEmail(guest.request, email, 2);
  await guest
    .getByRole('textbox', { name: vi['auth.code.label'], exact: true })
    .fill(message.code);
  await guest
    .getByRole('button', { name: vi['auth.code.submit'], exact: true })
    .click();
  await expect(guest).toHaveURL(/\/w\//);
  await context.close();
  return email.split('@')[0] ?? email;
}
const navigation = (page: Page) =>
  page.getByRole('navigation', { name: vi['commands.nav.label'] });
/** On a phone the navigation sits behind a toggle. */
async function showNav(page: Page) {
  const toggle = page.getByRole('button', {
    name: vi['admin.navigation'],
    exact: true,
  });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) !== 'true'
  )
    await toggle.click();
}
async function openNav(page: Page, label: string) {
  await showNav(page);
  await navigation(page)
    .getByRole('button', { name: label, exact: true })
    .click();
}
const save = (page: Page) =>
  page.getByRole('button', { name: vi['admin.save'], exact: true }).click();
const field = (page: Page, key: string) =>
  page.getByRole('textbox', { name: copy[key] ?? key });
async function pick(page: Page, labelKey: string, option: string | RegExp) {
  await page
    .getByRole('button', {
      name: fill(vi['admin.pick'], { field: copy[labelKey] ?? '' }),
    })
    .click();
  await page.getByRole('option', { name: option }).first().click();
}

test('C06-S09 AC2-4,7: owner adds a contact, assigns a task to staff, moves it to Xong, all journaled', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90_000);
  const { workspaceId, base } = await ownerWorkspace(
    page,
    'Doanh nghiệp liên hệ và công việc',
  );
  const staffName = await joinStaff(page, browser, base);
  await page.goto(`/w/${workspaceId}`);

  // AC4: empty lists follow the C05 empty state.
  await openNav(page, vi['contacts.module.label']);
  await expect(
    page.getByText(vi['admin.empty'], { exact: true }),
  ).toBeVisible();
  await openNav(page, vi['tasks.module.label']);
  await expect(
    page.getByText(vi['admin.empty'], { exact: true }),
  ).toBeVisible();

  // Contact: generated create form.
  await openNav(page, vi['contacts.module.label']);
  await page.getByRole('button', { name: vi['admin.create'] }).click();
  const longName = `Anh Minh ${'Nguyễn Văn '.repeat(6)}`.trim();
  await field(page, 'contacts.field.name').fill(longName);
  await field(page, 'contacts.field.phone').fill('0901 234 567');
  await save(page);
  await expect(
    page.getByRole('heading', { name: longName, exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);

  // AC3: the same number again names the contact already using it.
  await openNav(page, vi['contacts.module.label']);
  await page.getByRole('button', { name: vi['admin.create'] }).click();
  await field(page, 'contacts.field.name').fill('Người khác');
  await field(page, 'contacts.field.phone').fill('0901234567');
  await save(page);
  await expect(
    page.getByText(vi['contacts.error.phone_taken'], { exact: true }),
  ).toBeVisible();
  const open = page.getByRole('link', {
    name: fill(vi['admin.open_reference'], { name: longName }),
  });
  await expect(
    open.or(
      page.getByRole('button', {
        name: fill(vi['admin.open_reference'], { name: longName }),
      }),
    ),
  ).toBeVisible();
  await expect(page.getByText(/contacts\.phone_taken|\bcode\b/)).toHaveCount(0);
  await expectNoOverflow(page);

  // Task: due date, contact and a staff assignee through the pickers.
  await openNav(page, vi['tasks.module.label']);
  await page.getByRole('button', { name: vi['admin.create'] }).click();
  await field(page, 'tasks.field.title').fill('Gọi lại báo giá');
  await page.getByLabel(copy['tasks.field.due_date'] ?? '').fill('2000-01-07');
  await pick(page, 'tasks.field.contact', /Anh Minh/);
  await pick(page, 'tasks.field.assignee', new RegExp(staffName));
  await save(page);
  await expect(
    page.getByRole('heading', { name: 'Gọi lại báo giá', exact: true }),
  ).toBeVisible();

  // AC7: the overdue task is marked on the list without opening it.
  await openNav(page, vi['tasks.module.label']);
  const row = page
    .locator('.collection-row')
    .filter({ hasText: 'Gọi lại báo giá' });
  await expect(row.getByText(vi['tasks.due.overdue'])).toBeVisible();
  // Status renders on every viewport; assignee and contact are 4th/5th
  // columns, hidden on phones by the C05 two-tier row.
  await expect(row.getByText(status('todo'))).toBeVisible();
  if (info.project.name === 'desktop') {
    await expect(row.getByText(/Anh Minh/)).toBeVisible();
    await expect(row.getByText(new RegExp(staffName))).toBeVisible();
  }
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`c06-tasks-list-${info.project.name}.png`),
    fullPage: true,
  });

  // Board: Cần làm → Đang làm → Xong through the card menu.
  await page
    .getByRole('button', { name: vi['admin.board'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/collections\/tasks\.task\/board$/);
  for (const [from, to] of [
    ['todo', 'doing'],
    ['doing', 'done'],
  ] as const) {
    await page
      .locator(`.board-column[data-state="${from}"]`)
      .getByRole('button', {
        name: `${vi['admin.change_state']} · Gọi lại báo giá`,
      })
      .click();
    await page.getByRole('option', { name: status(to), exact: true }).click();
    await expect(
      page
        .locator(`.board-column[data-state="${to}"] .board-card`)
        .filter({ hasText: 'Gọi lại báo giá' }),
    ).toBeVisible();
    // The card moves at once; the command is still in flight and a second
    // move is ignored until it is applied, so wait for the confirmation.
    await expect(
      page.getByText(vi['admin.changed'], { exact: true }),
    ).toBeVisible();
  }
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`c06-tasks-board-${info.project.name}.png`),
    fullPage: true,
  });

  // AC2: every change is in the journal (contact, task, two moves).
  const history = await page.request.get(`${base}/history`);
  expect(history.ok()).toBe(true);
  const runs = JSON.stringify(await history.json());
  for (const name of [
    'contacts.create_contact',
    'tasks.create_task',
    'tasks.change_task_status',
  ])
    expect(runs).toContain(name);
  expect(
    runs.split('tasks.change_task_status').length - 1,
  ).toBeGreaterThanOrEqual(2);
});

test('C06-S09 AC6: with Công việc off, navigation hides it and Liên hệ still works', async ({
  page,
}) => {
  const { workspaceId, base } = await ownerWorkspace(page, 'Chỉ dùng liên hệ');
  await command(page, base, 'platform.uninstall_module', { moduleId: 'tasks' });
  await page.goto(`/w/${workspaceId}`);
  await showNav(page);
  await expect(
    navigation(page).getByRole('button', {
      name: vi['tasks.module.label'],
      exact: true,
    }),
  ).toHaveCount(0);
  await navigation(page)
    .getByRole('button', { name: vi['contacts.module.label'], exact: true })
    .click();
  await page.getByRole('button', { name: vi['admin.create'] }).click();
  await field(page, 'contacts.field.name').fill('Chị Lan');
  await save(page);
  await expect(
    page.getByRole('heading', { name: 'Chị Lan', exact: true }),
  ).toBeVisible();
  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  await expect(page.getByText(vi['admin.unavailable'])).toBeVisible();
});
