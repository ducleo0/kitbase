// C06-S09 QA: edge cases around the generated Liên hệ / Công việc screens.
// Real API and database; independent of the developer's spec.
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
  origin,
} from './auth-helpers.js';

const copy = vi as Readonly<Record<string, string>>;
type Outcome = {
  status: string;
  code?: string;
  outputs?: Record<string, string>[];
};

async function run(page: Page, base: string, name: string, input: object) {
  const response = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: { idempotencyKey: randomUUID(), commands: [{ name, input }] },
  });
  return { http: response.status(), body: (await response.json()) as Outcome };
}
async function workspaceFor(page: Page, name: string) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  const kit = await run(page, base, 'platform.install_kit', {
    kitId: 'starter',
    version: '1.0.0',
  });
  expect(kit.body.status).toBe('applied');
  return { workspaceId, base };
}
async function second(browser: Browser, name: string) {
  const context = await browser.newContext({ baseURL: origin });
  return { context, ...(await workspaceFor(await context.newPage(), name)) };
}

test('QA C06-S09: workspace B cannot read or change workspace A tasks and contacts; same phone is free in B', async ({
  page,
  browser,
}) => {
  const a = await workspaceFor(page, 'Doanh nghiệp A');
  const contact = await run(page, a.base, 'contacts.create_contact', {
    name: 'Chị Hạnh',
    phone: '0912 345 678',
  });
  const task = await run(page, a.base, 'tasks.create_task', {
    title: 'Việc của A',
  });
  const { taskId } = task.body.outputs?.[0] ?? {};
  expect(taskId).toBeTruthy();
  expect(contact.body.status).toBe('applied');
  const b = await second(browser, 'Doanh nghiệp B');
  try {
    const bPage = b.context.pages()[0];
    if (!bPage) throw new Error('Missing page');
    for (const [name, input] of [
      ['tasks.change_task_status', { taskId, status: 'done' }],
      ['tasks.update_task', { taskId, title: 'Bị đổi' }],
      ['contacts.create_contact', { name: 'Kẻ lạ' }],
    ] as const) {
      const write = await run(bPage, a.base, name, input);
      expect(write.http).toBe(404);
    }
    const read = await bPage.request.post(`${a.base}/queries`, {
      headers: jsonHeaders,
      data: { queries: [{ name: 'tasks.list_tasks', input: {} }] },
    });
    expect(read.status()).toBe(404);
    expect(await read.text()).not.toContain('Việc của A');
    // B's own workspace: A's task id does not exist, A's phone is not taken.
    const own = await run(bPage, b.base, 'tasks.change_task_status', {
      taskId,
      status: 'done',
    });
    expect(own.body.status).toBe('rejected');
    const samePhone = await run(bPage, b.base, 'contacts.create_contact', {
      name: 'Chị Hạnh B',
      phone: '0912345678',
    });
    expect(samePhone.body.status).toBe('applied');
    // A is untouched.
    const check = await page.request.post(`${a.base}/queries`, {
      headers: jsonHeaders,
      data: {
        queries: [{ name: 'tasks.list_tasks', input: { ids: [taskId] } }],
      },
    });
    expect(JSON.stringify(await check.json())).toContain('"todo"');
  } finally {
    await b.context.close();
  }
});

test('QA C06-S09: status command guards over HTTP (stale source, illegal edge, bad input, replay)', async ({
  page,
}) => {
  const { base } = await workspaceFor(page, 'Chuyển trạng thái');
  const created = await run(page, base, 'tasks.create_task', {
    title: 'Báo giá',
  });
  const taskId = created.body.outputs?.[0]?.taskId;
  const move = (status: string, expectedStatus?: string, key = randomUUID()) =>
    page.request
      .post(`${base}/commands`, {
        headers: jsonHeaders,
        data: {
          idempotencyKey: key,
          commands: [
            {
              name: 'tasks.change_task_status',
              input: { taskId, status, expectedStatus },
            },
          ],
        },
      })
      .then(async (r) => (await r.json()) as Outcome);
  const key = randomUUID();
  expect((await move('doing', 'todo', key)).status).toBe('applied');
  // Same key replays the stored outcome, not a second transition.
  const replay = await move('doing', 'todo', key);
  expect(replay.status).toBe('applied');
  // Card still thought to be in Cần làm: refused although doing→done exists.
  expect(await move('done', 'todo')).toMatchObject({
    status: 'rejected',
    code: 'tasks.transition_not_allowed',
  });
  expect((await move('done', 'doing')).status).toBe('applied');
  // Xong → Đang làm is not an edge; Xong → Cần làm is.
  expect(await move('doing', 'done')).toMatchObject({
    status: 'rejected',
    code: 'tasks.transition_not_allowed',
  });
  const bogus = await move('done', 'xyz');
  expect(bogus.status).toBe('rejected');
  expect((await move('todo', 'done')).status).toBe('applied');
  const history = await page.request.get(`${base}/history`);
  const text = JSON.stringify(await history.json());
  expect(
    text.split('tasks.change_task_status').length - 1,
  ).toBeGreaterThanOrEqual(3);
});

test('QA C06-S09: long Vietnamese/emoji data stays inside the frame; duplicate phone link opens the holder; keyboard moves a card', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { workspaceId, base } = await workspaceFor(page, 'Dữ liệu biên');
  const longTitle =
    `Gọi lại chị Ngọc 🎉 ${'Nguyễn Thị Thanh Thuỷ '.repeat(8)}`.slice(0, 200);
  const contact = await run(page, base, 'contacts.create_contact', {
    name: 'Cô Thuỷ 🌸',
    phone: '0987 654 321',
  });
  expect(contact.body.status).toBe('applied');
  expect(
    (await run(page, base, 'tasks.create_task', { title: longTitle })).body
      .status,
  ).toBe('applied');
  const tooLong = await run(page, base, 'tasks.create_task', {
    title: 'x'.repeat(201),
  });
  expect(tooLong.body.status).toBe('rejected');
  const empty = await run(page, base, 'tasks.create_task', { title: '   ' });
  expect(empty.body.status).toBe('rejected');

  // Duplicate phone through the form: copy, no technical code, link opens the holder.
  await page.goto(`/w/${workspaceId}/collections/contacts.contact/new`);
  await page
    .getByRole('textbox', { name: copy['contacts.field.name'] ?? '' })
    .fill('Người trùng');
  await page
    .getByRole('textbox', { name: copy['contacts.field.phone'] ?? '' })
    .fill('0987654321');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(
    page.getByText(vi['contacts.error.phone_taken'], { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/phone_taken|phone-taken|rejected/i)).toHaveCount(
    0,
  );
  await expectNoOverflow(page);
  await page
    .getByRole('link', {
      name: (copy['admin.open_reference'] ?? '').replace(
        '{name}',
        'Cô Thuỷ 🌸',
      ),
    })
    .or(
      page.getByRole('button', {
        name: (copy['admin.open_reference'] ?? '').replace(
          '{name}',
          'Cô Thuỷ 🌸',
        ),
      }),
    )
    .click();
  await expect(
    page.getByRole('heading', { name: 'Cô Thuỷ 🌸', exact: true }),
  ).toBeVisible();

  // Board with the long title: no overflow; keyboard-only move.
  await page.goto(`/w/${workspaceId}/collections/tasks.task/board`);
  await expect(page.locator('.board-card').first()).toBeVisible();
  await expectNoOverflow(page);
  const menuButton = page.getByRole('button', {
    name: new RegExp(`^${vi['admin.change_state']}`),
  });
  await menuButton.first().focus();
  await page.keyboard.press('Enter');
  const option = page.getByRole('option', {
    name: copy['tasks.task.status.doing'] ?? '',
    exact: true,
  });
  await expect(option).toBeVisible();
  await option.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.locator('.board-column[data-state="doing"] .board-card'),
  ).toHaveCount(1);
  await expect(
    page.getByText(vi['admin.changed'], { exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);
});
