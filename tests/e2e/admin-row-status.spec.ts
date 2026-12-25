// C05-S19: change the state from the status cell of a list (ADR-024 §2,
// flow C05 T6). Công việc runs against the real API and Postgres; an edge
// with an action form (ADR-026 §6.3) and the read-only cases run on the
// neutral ticket fixture, whose metadata is the real platform projection.
// Cells change from 768px; the phone keeps C05 (rows open the record).
import { expect, test, type Page, type Request } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import type { ModuleManifest } from '../../packages/sdk/src/index.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';
import { ticketModule } from '../contract/fixtures/ticket-module.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
// A long title proves the cell, menu and toast stay inside the frame.
const LONG = `Gọi lại chị ${'Nguyễn Thị Phương Thảo '.repeat(3)}về báo giá`;
const status = (value: string) =>
  vi[`tasks.task.status.${value}` as keyof typeof vi];
const toast = (page: Page) => page.locator('.record-toast');

interface CommandBody {
  commands: { name: string; input: Record<string, unknown> }[];
  idempotencyKey: string;
}
function watch(page: Page) {
  const commands: CommandBody[] = [];
  page.on('request', (request: Request) => {
    if (
      request.method() === 'POST' &&
      /\/api\/w\/[^/]+\/commands$/.test(request.url())
    )
      commands.push(request.postDataJSON() as CommandBody);
  });
  return commands;
}

async function setup(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Trạng thái trên dòng', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const run = async (commands: { name: string; input: object }[]) => {
    const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { outputs: { taskId?: string }[] })
      .outputs;
  };
  await run([
    {
      name: 'platform.install_kit',
      input: { kitId: 'starter', version: '1.0.0' },
    },
  ]);
  const [task] = await run([
    { name: 'tasks.create_task', input: { title: LONG } },
  ]);
  return { workspaceId, task: task?.taskId ?? '', run };
}

test('C05-S19 AC1, AC4: the status cell runs the transition command, locks while saving, undoes', async ({
  page,
}) => {
  const { workspaceId, task } = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  const row = page.locator('.collection-row').filter({ hasText: 'Gọi lại' });
  await expect(row).toBeVisible();
  if (!wide(page)) {
    // Below 768px: rows open the record; no status cell anywhere (C05).
    await expect(page.locator('[data-cell]')).toHaveCount(0);
    await expectNoOverflow(page);
    return;
  }
  const commands = watch(page);
  const cell = row.locator('[data-cell="status"]');
  await expect(cell).toHaveText(status('todo'));

  // AC1: the current state and only the edges leaving it, as the machine
  // declares for an owner (todo → doing, done, cancelled).
  await cell.click();
  const menu = page.getByRole('menu', { name: vi['tasks.field.status'] });
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    status('todo'),
    status('doing'),
    status('done'),
    status('cancelled'),
  ]);
  await expect(
    menu.getByRole('menuitemradio', { name: status('todo') }),
  ).toHaveAttribute('aria-checked', 'true');
  await expectNoOverflow(page);
  // Choosing the current state is no change: nothing is sent.
  await menu.getByRole('menuitemradio', { name: status('todo') }).click();
  await expect(menu).toHaveCount(0);
  expect(commands).toHaveLength(0);

  // AC4 (#197): while the move is in flight the cell is locked.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/w/*/commands', async (route) => {
    await held;
    await route.continue();
  });
  await cell.press('Enter');
  await page
    .getByRole('menu', { name: vi['tasks.field.status'] })
    .getByRole('menuitemradio', { name: status('doing') })
    .click();
  await expect(cell).toContainText(status('doing'));
  await expect(cell).toContainText(vi['admin.saving']);
  await expect(cell).toHaveAttribute('aria-busy', 'true');
  await expect(cell).toHaveAttribute('aria-disabled', 'true');
  // Focus stays on the cell; neither a click nor Enter opens a second move.
  // Forced: Playwright treats aria-disabled as not clickable, a person can.
  await expect(cell).toBeFocused();
  await cell.click({ force: true });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(commands).toHaveLength(1);
  release();
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['tasks.field.status'],
      name: LONG,
    }),
  );
  await page.unroute('**/api/w/*/commands');
  // Exactly the edge's command: id, target and the source on the row.
  expect(commands).toEqual([
    {
      commands: [
        {
          name: 'tasks.change_task_status',
          input: { taskId: task, status: 'doing', expectedStatus: 'todo' },
        },
      ],
      idempotencyKey: expect.any(String) as unknown as string,
    },
  ]);
  await expect(cell).toHaveText(status('doing'));
  await expect(cell).not.toHaveAttribute('aria-disabled', 'true');
  await expectNoOverflow(page);
  await page.screenshot({
    path: test.info().outputPath('row-status-saved-desktop.png'),
  });

  // The menu now starts from the new state.
  await cell.click();
  await expect(
    page
      .getByRole('menu', { name: vi['tasks.field.status'] })
      .getByRole('menuitemradio'),
  ).toHaveText([status('doing'), status('done'), status('cancelled')]);
  await page.keyboard.press('Escape');

  // Undo runs the inverse of the transition command (ADR-002 §8).
  await toast(page)
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast(page)).toContainText(vi['admin.undone']);
  await expect(cell).toHaveText(status('todo'));
});

test('C05-S19 AC3: a stale source is refused; the cell keeps its state and says why', async ({
  page,
}) => {
  test.skip(!wide(page), 'Đổi trạng thái trên dòng chỉ từ 768px');
  const { workspaceId, task, run } = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  const row = page.locator('.collection-row').filter({ hasText: 'Gọi lại' });
  const cell = row.locator('[data-cell="status"]');
  await expect(cell).toHaveText(status('todo'));
  // Someone else moves the task meanwhile; the page still shows "todo".
  await run([
    {
      name: 'tasks.change_task_status',
      input: { taskId: task, status: 'doing' },
    },
  ]);
  const commands = watch(page);
  await cell.click();
  const menu = page.getByRole('menu', { name: vi['tasks.field.status'] });
  await menu.getByRole('menuitemradio', { name: status('cancelled') }).click();
  // The command refuses the source; the cell is back on the shown state with
  // the reason, in the menu that opens again.
  await expect(menu.getByRole('alert')).toHaveText(
    vi['admin.transition_denied'],
  );
  await expect(cell).toHaveText(status('todo'));
  await expect(cell).not.toHaveAttribute('aria-invalid', 'true');
  expect(commands.map((body) => body.commands[0]?.input)).toEqual([
    { taskId: task, status: 'cancelled', expectedStatus: 'todo' },
  ]);
  await expectNoOverflow(page);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
});

// Neutral fixture: the list moves with ticket_flow, whose open → sent edge
// opens the "send" action form (ADR-026 §6.3).
const workspaceId = '00000000-0000-4000-8000-000000000051';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'ticket_sample.ticket';
const views = ticketModule.admin.views as unknown as NonNullable<
  ModuleManifest['admin']
>['views'];
const moving: ModuleManifest = {
  ...ticketModule,
  admin: {
    views: views.map((view) =>
      view.kind === 'list'
        ? { ...view, moveWith: 'stateMachine:ticket_flow' }
        : view,
    ),
  },
};
const owner = [
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
];

async function fake(
  page: Page,
  module: ModuleManifest = moving,
  permissions = owner,
) {
  const registry = createModuleRegistry([...platformModules, module]);
  const metadata = workspaceSchema(
    registry.list().filter((entry) => entry.id === 'ticket_sample'),
    {
      kind: 'user',
      accountId: workspaceId,
      role: 'owner',
      permissions: new Set(permissions),
    },
  );
  const state = {
    tickets: [
      {
        id: id(1),
        title: 'PX0001',
        state: 'open',
        carrier: null as string | null,
      },
      { id: id(2), title: 'PX0002', state: 'sent', carrier: 'GHN' },
    ],
    commands: [] as { name: string; input: Record<string, unknown> }[],
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'rows@example.test' },
        session: { id: 'rows-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'rows@example.test',
        workspaces: [{ id: workspaceId, name: 'Phiếu thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Phiếu thử' },
        role: 'owner',
        permissions: [],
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
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name === 'platform.get_workspace_schema')
            return { ok: true, data: metadata };
          if (name !== 'ticket_sample.tickets')
            return { ok: false, code: 'query.not_found' };
          const ids = z.array(z.string()).optional().parse(input.ids);
          return {
            ok: true,
            data: {
              items: state.tickets
                .filter((ticket) => !ids || ids.includes(ticket.id))
                .map((ticket) => ({
                  ...ticket,
                  tracking: null,
                  void_reason: null,
                })),
              nextCursor: null,
            },
          };
        }),
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const call = z
      .object({
        commands: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON()).commands[0];
    if (!call) throw new Error('missing call');
    state.commands.push(call);
    const ticket = state.tickets.find((row) => row.id === call.input.ticketId);
    if (ticket && typeof call.input.to === 'string') {
      ticket.state = call.input.to;
      if (typeof call.input.carrier === 'string')
        ticket.carrier = call.input.carrier;
    }
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000710',
        outputs: [{ ticketId: call.input.ticketId }],
      },
    });
  });
  return state;
}

test('C05-S19 AC1, ADR-026 §6.3: an edge with a form opens it; closing it sends nothing', async ({
  page,
}) => {
  test.skip(!wide(page), 'Đổi trạng thái trên dòng chỉ từ 768px');
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const row = page.locator('.collection-row').filter({ hasText: 'PX0001' });
  const cell = row.locator('[data-cell="state"]');
  await expect(cell).toBeVisible();
  await cell.click();
  const menu = page.getByRole('menu', {
    name: vi['orders.field.status'],
  });
  // open has one edge, to sent.
  await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
  await menu.getByRole('menuitemradio').nth(1).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(vi['orders.cmd.ship']);
  await expect(dialog).toContainText('PX0001');
  // Closing the form leaves the row where it was; nothing is sent.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(state.commands).toEqual([]);
  await expect(cell).toBeFocused();

  await cell.press('Enter');
  await menu.getByRole('menuitemradio').nth(1).click();
  await dialog.locator('#record-field-carrier').fill('Tự giao');
  await dialog
    .getByRole('button', { name: vi['orders.cmd.ship'], exact: true })
    .click();
  await expect(dialog).toBeHidden();
  // Every form field, plus id, target and source filled by the admin.
  expect(state.commands).toEqual([
    {
      name: 'ticket_sample.send_ticket',
      input: {
        carrier: 'Tự giao',
        tracking: null,
        ticketId: id(1),
        to: 'sent',
        from: 'open',
      },
    },
  ]);
  await expect(toast(page)).toContainText(
    fill(vi['admin.cell_saved'], {
      field: vi['orders.field.status'],
      name: 'PX0001',
    }),
  );
  await expect(
    toast(page).getByRole('button', { name: vi['admin.undo'], exact: true }),
  ).toBeVisible();
  await expectNoOverflow(page);

  // An edge without a form runs at once: sent → done.
  const sent = page
    .locator('.collection-row')
    .filter({ hasText: 'PX0002' })
    .locator('[data-cell="state"]');
  await sent.click();
  await menu.getByRole('menuitemradio').nth(1).click();
  await expect.poll(() => state.commands.length).toBe(2);
  expect(state.commands[1]).toEqual({
    name: 'ticket_sample.move_ticket',
    input: { ticketId: id(2), to: 'done', from: 'sent' },
  });
});

test('C05-S19 AC6: the status cell is read-only without moveWith or for a reader', async ({
  page,
}) => {
  test.skip(!wide(page), 'Đổi trạng thái trên dòng chỉ từ 768px');
  // The fixture list as published: no moveWith, no edit form.
  await fake(page, ticketModule);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await expect(
    page.locator('.collection-row').filter({ hasText: 'PX0001' }),
  ).toBeVisible();
  await expect(page.locator('[data-cell="state"]')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  // A reader of the moving list gets no edge, so no menu either.
  await fake(page, moving, ['ticket_sample.view']);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await expect(
    page.locator('.collection-row').filter({ hasText: 'PX0001' }),
  ).toBeVisible();
  await expect(page.locator('[data-cell="state"]')).toHaveCount(0);
  await expectNoOverflow(page);
});
