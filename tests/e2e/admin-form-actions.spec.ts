// K01-P4: action forms on the detail page and the board, and create forms
// opened from the parent record (ADR-026 §6.3; components/K01.md §7). The
// metadata is the real platform projection of the neutral fixture; the HTTP
// data plane is a fake. Runs at 1280px and 360px.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  markModule,
  ticketModule,
} from '../contract/fixtures/ticket-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000041';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'ticket_sample.ticket';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
// A long code proves the title, subtitle and toast wrap at 360px.
const LONG =
  'PX-0001-Khách-sỉ-Nguyễn-Thị-Phương-Thảo-ten-email@example-company.test';
const registry = createModuleRegistry([
  ...platformModules,
  ticketModule,
  markModule,
]);
const owner = [
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
  'ticket_mark.edit',
];
const metadata = (permissions: string[]) =>
  workspaceSchema(
    registry
      .list()
      .filter((module) => ['ticket_sample', 'ticket_mark'].includes(module.id)),
    {
      kind: 'user',
      accountId: workspaceId,
      role: 'owner',
      permissions: new Set(permissions),
    },
  );
interface Ticket {
  id: string;
  title: string;
  state: string;
  carrier: string | null;
}
type Call = { name: string; input: Record<string, unknown> };
interface Fake {
  tickets: Ticket[];
  commands: Call[];
  /** Next command replies, in order; then applied. */
  replies: Record<string, unknown>[];
  /** State a stale page does not know about yet. */
  movedTo?: string | undefined;
  permissions: string[];
}

async function fake(page: Page, permissions = owner): Promise<Fake> {
  const state: Fake = {
    tickets: [
      { id: id(1), title: LONG, state: 'open', carrier: null },
      { id: id(2), title: 'PX0002', state: 'done', carrier: 'GHN' },
    ],
    commands: [],
    replies: [],
    permissions,
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'actions@example.test' },
        session: { id: 'actions-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'actions@example.test',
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
            return { ok: true, data: metadata(state.permissions) };
          if (name !== 'ticket_sample.tickets')
            return { ok: false, code: 'query.not_found' };
          const ids = z.array(z.string()).optional().parse(input.ids);
          const filter = z
            .object({ state: z.object({ in: z.array(z.string()) }).optional() })
            .optional()
            .parse(input.filter);
          const rows = state.tickets
            .filter(
              (ticket) =>
                (!ids || ids.includes(ticket.id)) &&
                (!filter?.state || filter.state.in.includes(ticket.state)),
            )
            .map((ticket) => ({
              ...ticket,
              // A stale page reads the moved state only after a rejection.
              state:
                ids &&
                state.movedTo &&
                ticket.id === id(1) &&
                state.commands.length
                  ? state.movedTo
                  : ticket.state,
              tracking: null,
              void_reason: null,
            }));
          const include = z
            .object({ countsBy: z.string().optional() })
            .parse(input.include ?? {});
          return {
            ok: true,
            data: {
              items: rows,
              nextCursor: null,
              ...(include.countsBy
                ? {
                    counts: ['open', 'sent', 'done', 'void'].map((value) => ({
                      value,
                      count: rows.filter((row) => row.state === value).length,
                      capped: false,
                    })),
                  }
                : {}),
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
    const reply = state.replies.shift();
    if (reply) return route.fulfill({ status: 400, json: reply });
    const ticket = state.tickets.find((row) => row.id === call.input.ticketId);
    if (ticket && call.name === 'ticket_sample.send_ticket') {
      ticket.state = 'sent';
      ticket.carrier = String(call.input.carrier);
    }
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000700',
        outputs: [
          call.name === 'ticket_sample.add_payment'
            ? { paymentId: id(900) }
            : { ticketId: call.input.ticketId },
        ],
      },
    });
  });
  return state;
}

const label = (key: keyof typeof vi) => vi[key];
const header = (page: Page) => page.locator('.record-commands');
async function expectTouch(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
}
async function expectInsideViewport(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width + 1);
}

test('K01-P4 AC1, AC2, AC8: the action button opens a form; required fields are checked; every field is sent', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  // The record is open: the edge open → sent offers "send" first.
  const primary = header(page).getByRole('button', {
    name: label('orders.cmd.ship'),
    exact: true,
  });
  await expect(primary).toBeVisible();
  await expectTouch(primary);
  const more = header(page).getByRole('button', {
    name: label('admin.page_more'),
  });
  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    label('orders.cmd.cancel'),
    label('orders.cmd.collect'),
    label('inventory.opening'),
  ]);
  await page.keyboard.press('Escape');

  await primary.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    label('orders.cmd.ship'),
  );
  await expect(dialog).toContainText(LONG);
  // AC1: required inputs are checked before anything is sent.
  await dialog
    .getByRole('button', { name: label('orders.cmd.ship'), exact: true })
    .click();
  await expect(dialog).toContainText(
    fill(vi['admin.required_error'], { field: label('orders.field.carrier') }),
  );
  expect(state.commands).toEqual([]);
  await expectNoOverflow(page);
  await expectInsideViewport(page, dialog);
  await page.screenshot({
    path: info.outputPath(`action-dialog-${info.project.name}.png`),
  });
  await dialog.locator('#record-field-carrier').fill('Tự giao');
  await dialog
    .getByRole('button', { name: label('orders.cmd.ship'), exact: true })
    .click();
  await expect(dialog).toBeHidden();
  // Every field, not a patch; id, target and source filled by the admin.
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
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.saved'] }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();
  // Now sent: no edge with a form leaves it, so "send" is gone.
  await expect(
    header(page).getByRole('button', {
      name: label('orders.cmd.ship'),
      exact: true,
    }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
});

test('K01-P4 AC2: availableWhen hides the action outside its states', async ({
  page,
}) => {
  await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PX0002');
  // Done: no send edge, void hidden; the parent forms remain.
  await expect(
    header(page).getByRole('button', {
      name: label('orders.cmd.collect'),
      exact: true,
    }),
  ).toBeVisible();
  await header(page)
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText([
    label('inventory.opening'),
  ]);
});

test('K01-P4 AC5: a rejection stays in the form with the typed values', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await header(page)
    .getByRole('button', { name: label('orders.cmd.ship'), exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const carrier = dialog.locator('#record-field-carrier');
  await carrier.fill('GHN');
  // Someone moved the ticket meanwhile: the form says where it went.
  state.movedTo = 'void';
  state.replies.push({
    status: 'rejected',
    code: 'ticket_sample.error.state_changed',
    details: { paths: ['from'] },
  });
  const submit = dialog.getByRole('button', {
    name: label('orders.cmd.ship'),
    exact: true,
  });
  await submit.click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText(
    fill(vi['admin.action_conflict'], { name: LONG, status: '' }).split(
      '.',
    )[0] ?? '',
  );
  await expect(carrier).toHaveValue('GHN');
  // A key the actor lost: said in the form, values kept.
  state.movedTo = undefined;
  state.replies.push({ status: 'rejected', code: 'workspace.forbidden' });
  await submit.click();
  await expect(alert).toHaveText(vi['admin.action_denied']);
  await expect(carrier).toHaveValue('GHN');
  await expect(dialog).toBeVisible();
  await expectNoOverflow(page);
});

test('K01-P4 AC3: a parent form fills the parent id, hides it and returns with undo', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await header(page)
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    label('orders.cmd.collect'),
  );
  // The parent input is never a field.
  await expect(dialog.locator('#record-field-ticketId')).toHaveCount(0);
  await dialog.locator('#record-field-amount').fill('150.000');
  await dialog
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(state.commands).toEqual([
    {
      name: 'ticket_sample.add_payment',
      // A create form leaves a blank optional field out (ADR-019 §3).
      input: { amount: 150_000, ticketId: id(2) },
    },
  ]);
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(2)}$`));
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: fill(vi['admin.parent_done'], { parent: 'PX0002' }) }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();

  // A form of a module that depends on this one (AC3, cross-module).
  await header(page)
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  await page
    .getByRole('menuitem', { name: label('inventory.opening') })
    .click();
  const mark = page.getByRole('dialog');
  await mark.locator('#record-field-count').fill('12');
  await mark
    .getByRole('button', { name: label('inventory.opening'), exact: true })
    .click();
  await expect(mark).toBeHidden();
  expect(state.commands.at(-1)).toEqual({
    name: 'ticket_mark.add_mark',
    input: { count: 12, ticketId: id(2) },
  });
  await expectNoOverflow(page);
  // Without its parent the form does not open as a plain create form.
  await page.goto(`/w/${workspaceId}/collections/ticket_sample.payment/new`);
  await expect(page.getByText(vi['admin.denied'])).toBeVisible();
  await expect(page.locator('#record-field-amount')).toHaveCount(0);
});

test('K01-P4 AC6: a reader gets no action or parent form', async ({ page }) => {
  await fake(page, ['ticket_sample.view']);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  await expect(header(page)).toHaveCount(0);
});

test('K01-P4 AC4: a board edge with a form opens it; closing keeps the card, saving moves it', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/board`);
  const column = (value: string) =>
    page.locator(`.board-column[data-state="${value}"]`);
  const card = column('open').locator('.board-card');
  await expect(card).toHaveCount(1);
  const move = async () => {
    if (info.project.name === 'mobile') {
      await card
        .getByRole('button', { name: new RegExp(vi['admin.change_state']) })
        .click();
      // Only open → sent leaves this state.
      await page.getByRole('option').first().click();
    } else await card.dragTo(column('sent'));
  };
  await move();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    label('orders.cmd.ship'),
  );
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  await expect(dialog).toBeHidden();
  // Closing sends nothing and the card stays where it was.
  expect(state.commands).toEqual([]);
  await expect(column('open').locator('.board-card')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText(
    fill(vi['admin.board_reverted'], { name: LONG, status: '' }).split(
      '.',
    )[0] ?? '',
  );

  await move();
  await page.getByRole('dialog').locator('#record-field-carrier').fill('GHN');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: label('orders.cmd.ship'), exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(state.commands).toEqual([
    {
      name: 'ticket_sample.send_ticket',
      input: {
        carrier: 'GHN',
        tracking: null,
        ticketId: id(1),
        to: 'sent',
        from: 'open',
      },
    },
  ]);
  await expect(column('sent').locator('.board-card')).toHaveCount(1);
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.changed'] }),
  ).toBeVisible();
  await expectNoOverflow(page);
});

test('K01-P4 AC1 + C05-S17: the quick-view panel offers the same actions as the page', async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'Xem nhanh chỉ từ 768px');
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}?open=${id(1)}`);
  const panel = page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });
  await expect(panel.getByRole('heading', { level: 2 }).first()).toHaveText(
    LONG,
  );
  const commands = panel.locator('.record-commands');
  const ship = commands.getByRole('button', {
    name: label('orders.cmd.ship'),
    exact: true,
  });
  await expect(ship).toBeVisible();
  await expect(
    commands.getByRole('button', { name: label('admin.page_more') }),
  ).toBeVisible();
  await ship.click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#record-field-carrier').fill('Tự giao');
  await dialog
    .getByRole('button', { name: label('orders.cmd.ship'), exact: true })
    .click();
  await expect(dialog).toBeHidden();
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
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();
  // The panel reads the record again: sent has no "send" edge any more.
  await expect(panel).toBeVisible();
  await expect(ship).toHaveCount(0);
  await expectNoOverflow(page);
});
