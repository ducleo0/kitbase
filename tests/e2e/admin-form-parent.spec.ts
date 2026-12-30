// K01-P7 (PR a): state-gated parent create forms, one button per create
// form on the list, and quote-on-open of a create form (ADR-026 §6.9 A, C, D;
// components/K01.md §7). The metadata is the real platform projection of
// variants of the neutral ticket fixture; the HTTP data plane is a fake.
// Runs at 1280px and 360px.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { defineCommand, defineQuery } from '../../packages/sdk/src/index.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { expectNoOverflow } from './auth-helpers.js';
import { ticketModule } from '../contract/fixtures/ticket-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000071';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'ticket_sample.ticket';
const LONG =
  'PX-0001-Khách-sỉ-Nguyễn-Thị-Phương-Thảo-ten-email@example-company.test';
type View = NonNullable<ModuleManifest['admin']>['views'][number];
const variant = (
  edit: (views: View[]) => void,
  extra: Partial<ModuleManifest> = {},
): ModuleManifest => {
  const base: ModuleManifest = ticketModule;
  const views: View[] = structuredClone([...(base.admin?.views ?? [])]);
  edit(views);
  return {
    ...base,
    ...extra,
    admin: { ...base.admin, views },
  };
};
const paymentForm = (views: View[]) => {
  const form = views.find((entry) => entry.form?.key === 'pay')?.form;
  if (!form) throw new Error('missing payment form');
  return form;
};
const defaultCreate = (views: View[]) => {
  const view = views.find(
    (entry) =>
      entry.entity === entity &&
      entry.kind === 'form' &&
      entry.form?.mode === 'create' &&
      entry.form.key === undefined,
  );
  if (!view) throw new Error('missing create form');
  return view;
};

// A parent create form shown in the "…" menu while the ticket is open.
const menuManifest = variant((views) => {
  const form = paymentForm(views);
  form.availableWhen = { field: 'state', in: ['open'] };
  form.placement = 'menu';
});
// The same state gate without placement: the main command when it applies.
const mainManifest = variant((views) => {
  paymentForm(views).availableWhen = { field: 'state', in: ['done'] };
});

// A second named create form without a parent, under its own permission.
const createQuick = defineCommand({
  name: 'ticket_sample.create_quick',
  permission: 'ticket_sample.void',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  input: z.strictObject({ title: z.string().min(1).max(200) }),
  output: z.object({ ticketId: z.uuid() }),
  audit: { input: ['title'], output: ['ticketId'] },
  inverse: { kind: 'none', reason: 'fixture variant' },
  handler() {
    return Promise.resolve({ ticketId: id(999) });
  },
});
const twoCreateManifest = variant(
  (views) => {
    const base = defaultCreate(views);
    views.splice(views.indexOf(base) + 1, 0, {
      entity,
      kind: 'form',
      permission: 'ticket_sample.view',
      command: createQuick.name,
      fields: ['title'],
      form: {
        mode: 'create',
        key: 'quick',
        labelKey: 'orders.cmd.confirm',
        bindings: { title: 'title' },
        idOutput: 'ticketId',
      },
    });
  },
  { commands: [...ticketModule.commands, createQuick] },
);

// The payment form's quote: with header `defaults` it prices on open.
const quoteInput = z.strictObject({
  ticketId: z.uuid().optional(),
  amount: z.number().int().optional(),
  note: z.string().max(200).nullable().optional(),
});
const quoteBase = z.object({
  values: z.object({}),
  lines: z.array(z.object({ values: z.object({}) })),
  issues: z.array(z.object({ code: z.string(), field: z.string() })),
});
const quoteWithDefaults = defineQuery({
  name: 'ticket_sample.quote_payment',
  permission: 'ticket_sample.view',
  input: quoteInput,
  output: quoteBase.extend({
    defaults: z
      .object({
        amount: z.number().int().optional(),
        note: z.string().meta({ pii: true }).optional(),
      })
      .optional(),
  }),
  handler: () => Promise.resolve({ values: {}, lines: [], issues: [] }),
});
const quoteNoDefaults = defineQuery({
  name: 'ticket_sample.quote_payment',
  permission: 'ticket_sample.view',
  input: quoteInput,
  output: quoteBase,
  handler: () => Promise.resolve({ values: {}, lines: [], issues: [] }),
});
const withQuote = (quote: ModuleManifest['queries'][number]): ModuleManifest =>
  variant(
    (views) => {
      paymentForm(views).quote = quote.name;
    },
    { queries: [...ticketModule.queries, quote] },
  );

const registryOf = (manifest: ModuleManifest) =>
  createModuleRegistry([...platformModules, manifest]);
const owner = [
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
  'ticket_mark.edit',
];
const metadata = (
  modules: ReturnType<typeof registryOf>,
  permissions: string[],
) =>
  workspaceSchema(
    modules.list().filter((module) => module.id === 'ticket_sample'),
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
  quotes: Record<string, unknown>[];
  permissions: string[];
  /** Quote replies `query.failed` while set. */
  quoteFail: boolean;
  /** Quote reply carries header `defaults` while set. */
  quoteDefaults: boolean;
  /** Holds the quote reply until the test resolves it. */
  holdQuote?: Promise<void> | undefined;
}

async function fake(
  page: Page,
  manifest: ModuleManifest,
  permissions = owner,
): Promise<Fake> {
  const modules = registryOf(manifest);
  const state: Fake = {
    tickets: [
      { id: id(1), title: LONG, state: 'open', carrier: null },
      { id: id(2), title: 'PX0002', state: 'done', carrier: 'GHN' },
    ],
    commands: [],
    quotes: [],
    permissions,
    quoteFail: false,
    quoteDefaults: false,
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'parent@example.test' },
        session: { id: 'parent-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'parent@example.test',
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
    if (queries[0]?.name === 'ticket_sample.quote_payment') {
      const input = queries[0].input;
      state.quotes.push(input);
      if (state.holdQuote) await state.holdQuote;
      if (state.quoteFail)
        return route.fulfill({
          json: {
            results: [{ ok: false, code: 'query.failed' }],
          },
        });
      return route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                values: {},
                lines: [],
                issues: [],
                ...(state.quoteDefaults
                  ? {
                      defaults: { amount: 50_000, note: 'Khách quen' },
                    }
                  : {}),
              },
            },
          ],
        },
      });
    }
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name === 'platform.get_workspace_schema')
            return { ok: true, data: metadata(modules, state.permissions) };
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
    return route.fulfill({
      json: {
        status: 'applied',
        runId: id(700),
        outputs: [
          call.name === 'ticket_sample.add_payment'
            ? { paymentId: id(900) }
            : { ticketId: call.input.ticketId ?? id(999) },
        ],
      },
    });
  });
  return state;
}

const label = (key: keyof typeof vi) => vi[key];
const header = (page: Page) => page.locator('.record-commands');
const quickPanel = (page: Page) =>
  page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
async function expectTouch(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
}

test('K01-P7 AC2: a parent create form shows only inside its parent state, in the "…" menu when placed there', async ({
  page,
}) => {
  await fake(page, menuManifest);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  const commands = header(page);
  // Inside the parent state: offered, but in the "…" menu, not as primary.
  await expect(
    commands.getByRole('button', {
      name: label('orders.cmd.collect'),
      exact: true,
    }),
  ).toHaveCount(0);
  const more = commands.getByRole('button', { name: vi['admin.page_more'] });
  await expect(more).toBeVisible();
  await expectTouch(more);
  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    label('orders.cmd.cancel'),
    label('orders.cmd.collect'),
  ]);
  await menu
    .getByRole('menuitem', { name: label('orders.cmd.collect') })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    label('orders.cmd.collect'),
  );
  await expectNoOverflow(page);
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  await expect(dialog).toBeHidden();
  // Outside the parent state: no button on the detail page at all.
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PX0002');
  await expect(header(page)).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: label('orders.cmd.collect'),
      exact: true,
    }),
  ).toHaveCount(0);
  if (!wide(page)) return;
  // The quick-view panel follows the same rules.
  await page.goto(`/w/${workspaceId}/collections/${entity}?open=${id(1)}`);
  const panel = quickPanel(page);
  await expect(panel.getByRole('heading', { level: 2 }).first()).toHaveText(
    LONG,
  );
  const quick = panel.locator('.record-commands');
  await expect(
    quick.getByRole('button', {
      name: label('orders.cmd.collect'),
      exact: true,
    }),
  ).toHaveCount(0);
  const quickMore = quick.getByRole('button', { name: vi['admin.page_more'] });
  await expect(quickMore).toBeVisible();
  await quickMore.click();
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: label('orders.cmd.collect') }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto(`/w/${workspaceId}/collections/${entity}?open=${id(2)}`);
  const donePanel = quickPanel(page);
  await expect(donePanel.getByRole('heading', { level: 2 }).first()).toHaveText(
    'PX0002',
  );
  await expect(donePanel.locator('.record-commands')).toHaveCount(0);
});

test('K01-P7 AC2: a parent create form without placement is the main command when it applies', async ({
  page,
}) => {
  await fake(page, mainManifest);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PX0002');
  const commands = header(page);
  const collect = commands.getByRole('button', {
    name: label('orders.cmd.collect'),
    exact: true,
  });
  await expect(collect).toBeVisible();
  await expect(collect).toHaveClass(/\bprimary\b/);
  await expect(
    commands.getByRole('button', { name: vi['admin.page_more'] }),
  ).toHaveCount(0);
  await expectTouch(collect);
  await expectNoOverflow(page);
  // Outside its state the parent form is not offered.
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(
    header(page).getByRole('button', {
      name: label('orders.cmd.collect'),
      exact: true,
    }),
  ).toHaveCount(0);
  await header(page)
    .getByRole('button', { name: vi['admin.page_more'] })
    .click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText([
    label('orders.cmd.cancel'),
  ]);
  await page.keyboard.press('Escape');
  if (!wide(page)) return;
  await page.goto(`/w/${workspaceId}/collections/${entity}?open=${id(2)}`);
  const quick = quickPanel(page).locator('.record-commands');
  const quickCollect = quick.getByRole('button', {
    name: label('orders.cmd.collect'),
    exact: true,
  });
  await expect(quickCollect).toBeVisible();
  await expect(quickCollect).toHaveClass(/\bprimary\b/);
  await expect(
    quick.getByRole('button', { name: vi['admin.page_more'] }),
  ).toHaveCount(0);
});

test('K01-P7 AC8: a list has one button per create form, in order, unkeyed primary; each opens its form', async ({
  page,
}) => {
  await fake(page, twoCreateManifest);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const bar = page.locator('.page-bar');
  const buttons = bar.getByRole('button');
  await expect(buttons).toHaveCount(2);
  await expect(buttons.nth(0)).toHaveText(vi['admin.create']);
  await expect(buttons.nth(1)).toHaveText(label('orders.cmd.confirm'));
  await expect(buttons.nth(0)).toHaveClass(/\bprimary\b/);
  await expect(buttons.nth(1)).not.toHaveClass(/\bprimary\b/);
  await expectTouch(buttons.nth(0));
  await expectTouch(buttons.nth(1));
  await expectNoOverflow(page);
  // The keyed button opens the named create form, titled and saved by labelKey.
  await buttons.nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/new/quick$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    label('orders.cmd.confirm'),
  );
  const namedSave = page.getByRole('button', {
    name: label('orders.cmd.confirm'),
    exact: true,
  });
  await expect(namedSave).toBeVisible();
  await expectTouch(namedSave);
  await expectNoOverflow(page);
  // The unkeyed button opens the default create form with the common copy.
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await page.locator('.page-bar').getByRole('button').nth(0).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/new$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    vi['admin.create'],
  );
  await expect(
    page.getByRole('button', { name: vi['admin.save'], exact: true }),
  ).toBeVisible();
});

test('K01-P7 AC8: a missing command permission hides only its create button', async ({
  page,
}) => {
  const state = await fake(page, twoCreateManifest, [
    'ticket_sample.view',
    'ticket_sample.edit',
  ]);
  const buttons = page.locator('.page-bar').getByRole('button');
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await expect(buttons).toHaveCount(1);
  await expect(buttons.first()).toHaveText(vi['admin.create']);
  await expect(
    page.getByRole('button', {
      name: label('orders.cmd.confirm'),
      exact: true,
    }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  // Without the edit permission the unnamed button is the one that is gone.
  state.permissions = ['ticket_sample.view', 'ticket_sample.void'];
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const reverse = page.locator('.page-bar').getByRole('button');
  await expect(reverse).toHaveCount(1);
  await expect(reverse.first()).toHaveText(label('orders.cmd.confirm'));
  await expect(
    page.getByRole('button', { name: vi['admin.create'], exact: true }),
  ).toHaveCount(0);
});

test('K01-P7 AC9: a create form with quote defaults quotes once on open and fills empty inputs', async ({
  page,
}) => {
  const state = await fake(page, withQuote(quoteWithDefaults));
  state.quoteDefaults = true;
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await header(page)
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect.poll(() => state.quotes.length).toBe(1);
  const amount = dialog.locator('#record-field-amount');
  const note = dialog.locator('#record-field-note');
  await expect(amount).toHaveValue('50.000');
  await expect(note).toHaveValue('Khách quen');
  await expect(dialog).not.toContainText(vi['admin.quote_error']);
  // Applying its own defaults starts no second quote.
  await page.waitForTimeout(600);
  expect(state.quotes).toHaveLength(1);
  expect(state.quotes[0]).toEqual({ ticketId: id(2) });
  await expectNoOverflow(page);
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  await expect(dialog).toBeHidden();
  // Typing before the opening reply keeps the typed input; other empties fill.
  let release: () => void = () => undefined;
  state.holdQuote = new Promise<void>((resolve) => {
    release = resolve;
  });
  await header(page)
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  const reopened = page.getByRole('dialog');
  await expect.poll(() => state.quotes.length).toBe(2);
  await reopened.locator('#record-field-note').fill('Khách đã gõ');
  release();
  await expect(reopened.locator('#record-field-note')).toHaveValue(
    'Khách đã gõ',
  );
  await expect(reopened.locator('#record-field-amount')).toHaveValue('50.000');
  await expectNoOverflow(page);
  await reopened.getByRole('button', { name: vi['common.close'] }).click();
  await expect(reopened).toBeHidden();
});

test('K01-P7 AC9: a failed opening quote shows the error and the form still saves', async ({
  page,
}) => {
  const state = await fake(page, withQuote(quoteWithDefaults));
  state.quoteDefaults = true;
  state.quoteFail = true;
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await header(page)
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(vi['admin.quote_error']);
  await expect.poll(() => state.quotes.length).toBe(1);
  await expect(dialog.locator('#record-field-amount')).toHaveValue('');
  await expect(dialog.locator('#record-field-note')).toHaveValue('');
  await dialog.locator('#record-field-amount').fill('50.000');
  await dialog
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(state.commands).toEqual([
    {
      name: 'ticket_sample.add_payment',
      input: { amount: 50_000, ticketId: id(2) },
    },
  ]);
  await expectNoOverflow(page);
});

test('K01-P7 AC9: a quote without header defaults is not called on open', async ({
  page,
}) => {
  const state = await fake(page, withQuote(quoteNoDefaults));
  state.quoteDefaults = false;
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(2)}`);
  await header(page)
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#record-field-amount')).toBeVisible();
  await page.waitForTimeout(600);
  expect(state.quotes).toHaveLength(0);
  await expect(dialog).not.toContainText(vi['admin.quote_error']);
  // A change still quotes, as before.
  await dialog.locator('#record-field-amount').fill('50.000');
  await expect.poll(() => state.quotes.length).toBe(1);
  expect(state.quotes[0]).toEqual({ amount: 50_000, ticketId: id(2) });
  await expectNoOverflow(page);
});
