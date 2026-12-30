// C05-S11 AC8 (epic success metric): a second neutral module added only at
// the test composition point gets list, detail, form and board from the same
// admin. Metadata is the real platform projection of its manifest; the HTTP
// data plane is an in-memory fake that follows the collection contract.
// Case 1–2 of S06, S08, S09 and S11 on this module.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { findTransition } from '../../packages/sdk/src/index.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  secondRegistry,
  ticketMachine,
  ticketModule,
} from './fixtures/second-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000021';
const memberId = '00000000-0000-4000-8000-0000000000a1';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const createdId = id(900);
const entity = 'ticket_sample.ticket';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
type Ticket = Record<string, unknown> & { id: string; stage: string };
interface Fake {
  reads: { name: string; input: Record<string, unknown> }[][];
  commands: { name: string; input: Record<string, unknown> }[];
  tickets: Ticket[];
  undo?: () => void;
}
// Only the module's manifest decides what the admin shows (AC8).
const metadata = workspaceSchema(
  secondRegistry.list().filter((module) => module.id === ticketModule.id),
  {
    kind: 'user',
    accountId: workspaceId,
    role: 'owner',
    permissions: new Set(['ticket_sample.view', 'ticket_sample.edit']),
  },
);

async function fake(page: Page): Promise<Fake> {
  const state: Fake = {
    reads: [],
    commands: [],
    tickets: Array.from({ length: 30 }, (_, index) => ({
      id: id(index + 1),
      subject: `Phiếu ${String(index + 1).padStart(2, '0')}`,
      phone: index === 0 ? '0901234567' : null,
      email: index === 0 ? 'phieu@example.test' : null,
      stage: index < 27 ? 'open' : 'waiting',
      due_date: index === 0 ? '2026-11-05' : null,
      note: null,
      owner_member_id: index === 0 ? memberId : null,
      parent_id: index === 0 ? id(2) : null,
    })),
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'second@example.test' },
        session: { id: 'second-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'second@example.test',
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
  const refs = (ticket: Ticket) => ({
    owner_member_id: ticket.owner_member_id
      ? {
          id: ticket.owner_member_id,
          title: 'Trần Minh Quân',
          hidden: false,
          inactive: true,
        }
      : null,
    parent_id: ticket.parent_id
      ? {
          id: ticket.parent_id,
          title: state.tickets.find((t) => t.id === ticket.parent_id)?.subject,
          hidden: false,
        }
      : null,
  });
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
        json: { results: [{ ok: true, data: metadata }] },
      });
    state.reads.push(queries);
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name !== 'ticket_sample.tickets')
            return { ok: false, code: 'query.not_found' };
          const filter = z
            .record(
              z.string(),
              z.object({ eq: z.string(), in: z.array(z.string()) }).partial(),
            )
            .parse(input.filter ?? {});
          const ids = z.array(z.string()).optional().parse(input.ids);
          const matching = state.tickets
            .filter(
              (ticket) =>
                (!ids || ids.includes(ticket.id)) &&
                Object.entries(filter).every(
                  ([field, ops]) =>
                    (!ops.eq || ticket[field] === ops.eq) &&
                    (!ops.in || ops.in.includes(String(ticket[field]))),
                ),
            )
            .sort((a, b) => String(a.subject).localeCompare(String(b.subject)));
          const limit = Number(input.limit ?? 25);
          const start = Number(input.cursor ?? 0);
          const include = z
            .object({
              countsBy: z.string().optional(),
              total: z.literal(true).optional(),
            })
            .parse(input.include ?? {});
          return {
            ok: true,
            data: {
              items: matching
                .slice(start, start + limit)
                .map((ticket) => ({ ...ticket, refs: refs(ticket) })),
              nextCursor:
                start + limit < matching.length ? String(start + limit) : null,
              ...(include.total
                ? { total: { value: matching.length, capped: false } }
                : {}),
              ...(include.countsBy
                ? {
                    counts: ['open', 'waiting', 'closed']
                      .map((value) => ({
                        value,
                        count: matching.filter((t) => t.stage === value).length,
                        capped: false,
                      }))
                      .filter((entry) => entry.count > 0),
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
    const applied = (output: Record<string, unknown>) =>
      route.fulfill({
        json: {
          status: 'applied',
          runId: '00000000-0000-4000-8000-000000000700',
          outputs: [output],
        },
      });
    if (call.name === 'ticket_sample.create_ticket') {
      const { dueDate, ...rest } = call.input;
      state.tickets.push({
        id: createdId,
        phone: null,
        email: null,
        note: null,
        owner_member_id: null,
        parent_id: null,
        ...rest,
        stage: String(rest.stage),
        due_date: dueDate ?? null,
      });
      state.undo = () => {
        state.tickets = state.tickets.filter((t) => t.id !== createdId);
      };
      return applied({ ticketId: createdId });
    }
    if (call.name === 'ticket_sample.move_ticket') {
      const ticket = state.tickets.find((t) => t.id === call.input.ticketId);
      const from = ticket?.stage ?? '';
      // The fake honours the same declared edges and stale check.
      if (
        !ticket ||
        call.input.expectedStage !== from ||
        !findTransition(
          ticketMachine,
          'stage',
          from,
          String(call.input.stage),
          {},
        )
      )
        return route.fulfill({
          status: 400,
          json: { status: 'rejected', code: 'ticket_sample.stale_stage' },
        });
      ticket.stage = String(call.input.stage);
      state.undo = () => {
        ticket.stage = from;
      };
      return applied({ ticketId: ticket.id });
    }
    return route.fulfill({
      status: 400,
      json: { status: 'rejected', code: 'command.invalid_input' },
    });
  });
  await page.route(`**/api/w/${workspaceId}/runs/*/undo`, (route) =>
    route.fulfill({
      json: { id: '00000000-0000-4000-8000-000000000800', status: 'draft' },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/changesets/*/apply`, (route) => {
    state.undo?.();
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000801',
        outputs: [],
      },
    });
  });
  return state;
}

test('C05-S11 AC8 second module: S06 list and S08 detail from its manifest', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}`);
  // Navigation comes from metadata only.
  await page
    .getByRole('button', { name: vi['admin.demo.items'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}$`));
  // S06.1: one row per record, values by kind.
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(25);
  await expect(rows.first()).toContainText('Phiếu 01');
  await expect(rows.first()).toContainText('05/11/2026');
  await expect(rows.nth(1)).toContainText('—');
  // S06.2: Xem thêm keeps rows and adds the rest; total is exact.
  await expect(
    page.getByText(fill(vi['admin.count'], { count: '30' }), { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect(rows).toHaveCount(30);
  await expectNoOverflow(page);
  // S08.1: title, field pairs, call/copy and mail/copy. From 768px the name
  // cell opens the quick view (C05-S17) and the other cells edit in place
  // (C05-S18): the full page is one step away in the panel.
  await rows.first().locator('.collection-title').click();
  if ((page.viewportSize()?.width ?? 0) >= 768)
    await page
      .getByRole('button', { name: vi['admin.open_full'], exact: true })
      .click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(1)}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phiếu 01');
  await expect(page.locator('a[href="tel:0901234567"]')).toBeVisible();
  await expect(
    page.locator('a[href="mailto:phieu@example.test"]'),
  ).toBeVisible();
  // S08.2: readable link opens its detail; a member who left is marked.
  await expect(
    page.getByText(fill(vi['admin.left'], { name: 'Trần Minh Quân' })),
  ).toBeVisible();
  await page.getByRole('link', { name: /Phiếu 02/ }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(2)}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phiếu 02');
  expect(state.reads.length).toBeGreaterThan(0);
});

test('C05-S11 AC8 second module: S09 create form and S11 board', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await page
    .getByRole('button', { name: vi['admin.create'], exact: true })
    .click();
  // S09.1: order and kinds from the manifest bindings; required marked.
  await expect(page.locator('.record-field > label')).toHaveText([
    fill(vi['admin.required'], { field: vi['admin.demo.name'] }),
    vi['admin.demo.phone'],
    vi['admin.demo.email'],
    fill(vi['admin.required'], { field: vi['admin.demo.status'] }),
    vi['admin.demo.date'],
    vi['admin.demo.note'],
  ]);
  await expect(page.locator('#record-field-phone')).toHaveAttribute(
    'type',
    'tel',
  );
  await expect(page.locator('#record-field-dueDate')).toHaveAttribute(
    'type',
    'date',
  );
  // S09.2: save applies at once, opens the new record, toast has undo.
  await page.locator('#record-field-subject').fill('Phiếu mới');
  await page.locator('#record-field-stage').selectOption('open');
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/${entity}/${createdId}$`),
  );
  expect(state.commands[0]).toMatchObject({
    name: 'ticket_sample.create_ticket',
    input: { subject: 'Phiếu mới', stage: 'open' },
  });
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.saved'] }),
  ).toBeVisible();

  // S11.1: board columns from the enum, counts, one read for the screen.
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await expect(page.locator('.collection-row')).toHaveCount(25);
  state.reads.length = 0;
  await page
    .getByRole('button', { name: vi['admin.board'], exact: true })
    .click();
  const column = (value: string) =>
    page.locator(`.board-column[data-state="${value}"]`);
  await expect(column('open').locator('.board-card')).toHaveCount(20);
  expect(
    await page
      .locator('.board-column')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-state'))),
  ).toEqual(['open', 'waiting', 'closed']);
  await expect(column('open').locator('.count')).toHaveText('28');
  await expect(column('waiting').locator('.count')).toHaveText('3');
  await expect(
    column('closed').getByText(vi['admin.column_empty']),
  ).toBeVisible();
  expect(state.reads).toHaveLength(1);
  expect(state.reads[0]).toHaveLength(4);
  // S11.2: an allowed move through the declared command, then undo.
  const card = column('waiting')
    .locator('.board-card')
    .filter({ hasText: 'Phiếu 28' });
  await card
    .getByRole('button', { name: `${vi['admin.change_state']}: Phiếu 28` })
    .click();
  // waiting → open and waiting → closed are declared; waiting itself is not.
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.getByRole('option').last().click();
  await expect(column('closed').locator('.count')).toHaveText('1');
  await expect(column('waiting').locator('.count')).toHaveText('2');
  expect(state.commands.at(-1)).toEqual({
    name: 'ticket_sample.move_ticket',
    input: {
      ticketId: id(28),
      stage: 'closed',
      expectedStage: 'waiting',
    },
  });
  const toast = page
    .getByRole('status')
    .filter({ hasText: vi['admin.changed'] });
  await toast.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(column('waiting').locator('.count')).toHaveText('3');
  await expect(column('closed').locator('.count')).toHaveText('0');
  await expectNoOverflow(page);
});
