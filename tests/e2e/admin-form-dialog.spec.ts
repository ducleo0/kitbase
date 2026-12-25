// K01-P5 (#310, #316): the command dialog keys `titleKey`, `tone`, `bodyKey`
// and `prefill` (ADR-026 §6.3; components/K01.md §7.1, KO5, KP3, KD5). The
// metadata is the real platform projection of the neutral bill fixture; the
// HTTP data plane is a fake. Runs at 1280px and at 360px, where the dialog is
// a bottom sheet with the same content.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
} from '../../packages/sdk/src/index.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { billModule, collectForm } from '../contract/fixtures/bill-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000051';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'bill_sample.bill';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
// A long code proves the filled title wraps at 360px.
const LONG =
  'PT-0001-Khách-sỉ-Nguyễn-Thị-Phương-Thảo-ten-email@example-company.test';
const registryOf = (module: ModuleManifest) =>
  createModuleRegistry([...platformModules, module]);
const registry = registryOf(billModule);
const owner = [
  'bill_sample.view',
  'bill_sample.edit',
  'bill_sample.cancel',
  'bill_sample.collect',
];
const metadata = (permissions: string[], modules = registry) =>
  workspaceSchema(
    modules.list().filter((module) => module.id === 'bill_sample'),
    {
      kind: 'user',
      accountId: workspaceId,
      role: 'owner',
      permissions: new Set(permissions),
    },
  );
type Bill = Record<string, unknown> & { id: string; state: string };
type Call = { name: string; input: Record<string, unknown> };
interface Fake {
  bills: Bill[];
  commands: Call[];
  /** Next command replies, in order; then applied. */
  replies: Record<string, unknown>[];
  /** Data reads after the page loaded (`queries` other than metadata). */
  reads: number;
}

async function fake(
  page: Page,
  permissions = owner,
  modules = registry,
): Promise<Fake> {
  const state: Fake = {
    bills: [
      {
        id: id(1),
        code: LONG,
        state: 'open',
        total: 500_000,
        paid: 120_000,
        due: 380_000,
        memo: null,
        refunded: null,
      },
      // A row without the prefill columns: the inputs stay blank.
      { id: id(3), code: 'PT0003', state: 'open', total: 90_000 },
    ],
    commands: [],
    replies: [],
    reads: 0,
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'dialog@example.test' },
        session: { id: 'dialog-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'dialog@example.test',
        workspaces: [{ id: workspaceId, name: 'Phiếu thu thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Phiếu thu thử' },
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
            return { ok: true, data: metadata(permissions, modules) };
          if (name === 'bill_sample.payment_lines')
            return { ok: true, data: { items: [], nextCursor: null } };
          if (name !== 'bill_sample.bills')
            return { ok: false, code: 'query.not_found' };
          state.reads += 1;
          const ids = z.array(z.string()).optional().parse(input.ids);
          const filter = z
            .object({ state: z.object({ in: z.array(z.string()) }).optional() })
            .optional()
            .parse(input.filter);
          const rows = state.bills.filter(
            (bill) =>
              (!ids || ids.includes(bill.id)) &&
              (!filter?.state || filter.state.in.includes(bill.state)),
          );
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
                    counts: ['open', 'done', 'void'].map((value) => ({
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
    const bill = state.bills.find((row) => row.id === call.input.billId);
    if (bill && call.name === 'bill_sample.cancel_bill') bill.state = 'void';
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000710',
        outputs: [
          call.name === 'bill_sample.collect_bill'
            ? { paymentId: id(900) }
            : { billId: call.input.billId },
        ],
      },
    });
  });
  return state;
}

const label = (key: keyof typeof vi) => vi[key];
const header = (page: Page) => page.locator('.record-commands');
/** Whether `a` comes before `b` in the document. */
async function before(a: Locator, b: Locator) {
  const other = await b.elementHandle();
  return a.evaluate(
    (first, second) =>
      !!(
        first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING
      ),
    other,
  );
}
/** Whether the element's text is drawn in --kb-danger. */
const inDanger = (locator: Locator) =>
  locator.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--kb-danger)';
    document.body.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(element).color === danger;
  });
async function expectSheet(page: Page, dialog: Locator, mobile: boolean) {
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('no box');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  // Below 768px the dialog is a bottom sheet (components/K01.md §7).
  if (mobile)
    expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThan(2);
}

test('K01-P5 AC7–AC11: a danger action opens from "…" with the filled title, the sentence and the prefilled refund', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  // AC7: the danger form is never the primary action.
  await expect(
    header(page).getByRole('button', {
      name: label('orders.cmd.edit'),
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    header(page).getByRole('button', {
      name: label('orders.cmd.cancel'),
      exact: true,
    }),
  ).toHaveCount(0);
  await header(page)
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  const menu = page.getByRole('menu');
  // Last, after a separator, in --kb-danger.
  await expect(menu.getByRole('menuitem')).toHaveText([
    label('orders.cmd.collect'),
    label('orders.cmd.cancel'),
  ]);
  const separator = menu.getByRole('separator');
  await expect(separator).toHaveCount(1);
  const cancel = menu.getByRole('menuitem', {
    name: label('orders.cmd.cancel'),
  });
  expect(await before(separator, cancel)).toBe(true);
  expect(
    await before(
      menu.getByRole('menuitem', { name: label('orders.cmd.collect') }),
      separator,
    ),
  ).toBe(true);
  await expect.poll(() => inDanger(cancel)).toBe(true);

  // AC9: opening reads nothing more; the row already read fills the refund.
  const reads = state.reads;
  await cancel.click();
  const dialog = page.getByRole('dialog');
  // AC6: the title is the copy with the code; no subtitle.
  await expect(dialog.getByRole('heading')).toHaveText(
    fill(vi['orders.cancel.title'], { code: LONG }),
  );
  await expect(dialog.locator('.record-dialog-subtitle')).toHaveCount(0);
  // AC8: the consequence sentence, before the fields.
  const sentence = dialog.getByText(vi['orders.cancel.body'], { exact: true });
  await expect(sentence).toBeVisible();
  const refund = dialog.locator('#record-field-refund');
  const reason = dialog.locator('#record-field-reason');
  expect(await before(sentence, reason)).toBe(true);
  await expect(refund).toHaveValue('120.000');
  await expect(reason).toHaveValue('');
  expect(state.reads).toBe(reads);
  // AC7: the primary button is the danger kind (KD5) with the label (AC10).
  const submit = dialog.getByRole('button', {
    name: label('orders.cmd.cancel'),
    exact: true,
  });
  await expect(submit).toHaveClass(/\bdanger\b/);
  // AC10: no unfilled placeholder anywhere.
  await expect(dialog).not.toContainText('{');
  await expectSheet(page, dialog, info.project.name === 'mobile');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`danger-dialog-${info.project.name}.png`),
  });

  // AC9: the user edits the value past the limit; the command refuses it
  // and the admin marks that input.
  await reason.fill('Khách đổi ý');
  await refund.fill('999.999');
  state.replies.push({
    status: 'rejected',
    code: 'bill_sample.error.over',
    details: { paths: ['refund'] },
  });
  await submit.click();
  await expect(refund).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('#record-field-refund-error')).not.toBeEmpty();
  // AC8: a command error with no input goes above the sentence.
  state.replies.push({ status: 'rejected', code: 'bill_sample.error.over' });
  await refund.fill('120.000');
  await submit.click();
  const alert = dialog.getByRole('alert').filter({ hasText: /\S/ });
  await expect(alert).toBeVisible();
  expect(await before(alert, sentence)).toBe(true);

  // AC11: sent with the prefilled value and the edge the admin fills.
  await submit.click();
  await expect(dialog).toBeHidden();
  expect(state.commands.at(-1)).toEqual({
    name: 'bill_sample.cancel_bill',
    input: {
      reason: 'Khách đổi ý',
      refund: 120_000,
      billId: id(1),
      to: 'void',
      from: 'open',
    },
  });
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.saved'] }),
  ).toBeVisible();
  await expectNoOverflow(page);
});

test('K01-P5 AC7: a danger action alone is still not primary', async ({
  page,
}) => {
  await fake(page, ['bill_sample.view', 'bill_sample.cancel']);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  await expect(header(page).getByRole('button')).toHaveText([
    label('admin.page_more'),
  ]);
  await header(page)
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: label('orders.cmd.cancel') });
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveCount(1);
  await expect.poll(() => inDanger(item)).toBe(true);
  await expectNoOverflow(page);
});

test('K01-P5 AC6, AC9: a parent form gets the filled title and what is due; closing unedited asks nothing', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG);
  const open = async () => {
    await header(page)
      .getByRole('button', { name: label('admin.page_more') })
      .click();
    await page
      .getByRole('menuitem', { name: label('orders.cmd.collect') })
      .click();
    return page.getByRole('dialog');
  };
  let dialog = await open();
  await expect(dialog.getByRole('heading')).toHaveText(
    fill(vi['orders.collect.title'], { code: LONG }),
  );
  await expect(dialog.locator('.record-dialog-subtitle')).toHaveCount(0);
  const amount = dialog.locator('#record-field-amount');
  await expect(amount).toHaveValue('380.000');
  // Closing without an edit just closes: the prefill is not a change.
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(state.commands).toEqual([]);

  dialog = await open();
  await dialog
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(state.commands).toEqual([
    {
      name: 'bill_sample.collect_bill',
      input: { amount: 380_000, billId: id(1) },
    },
  ]);
  await expectNoOverflow(page);
});

test('K01-P5 AC6, AC9: without titleKey the K01-P4 title stays; a row without the column leaves the input blank', async ({
  page,
}) => {
  await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(3)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PT0003');
  // The memo action declares no new key: label as title, code as subtitle.
  await header(page)
    .getByRole('button', { name: label('orders.cmd.edit'), exact: true })
    .click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    label('orders.cmd.edit'),
  );
  await expect(dialog.locator('.record-dialog-subtitle')).toHaveText('PT0003');
  await expect(dialog.locator('.record-dialog-body')).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: label('orders.cmd.edit'), exact: true }),
  ).toHaveClass(/\bprimary\b/);
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  await expect(dialog).toBeHidden();

  await header(page)
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  await page
    .getByRole('menuitem', { name: label('orders.cmd.cancel') })
    .click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    fill(vi['orders.cancel.title'], { code: 'PT0003' }),
  );
  // No `paid` on this row: blank, and no error.
  await expect(dialog.locator('#record-field-refund')).toHaveValue('');
  await expect(dialog.locator('#record-field-refund-error')).toBeEmpty();
  await expect(dialog.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(
    0,
  );
});

test('K01-P5 AC7, AC9: a board edge opens the danger form with the same tone, title and prefill', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/board`);
  const column = (value: string) =>
    page.locator(`.board-column[data-state="${value}"]`);
  const card = column('open').locator('.board-card', { hasText: LONG });
  await expect(card).toHaveCount(1);
  if (info.project.name === 'mobile') {
    await card
      .getByRole('button', { name: new RegExp(vi['admin.change_state']) })
      .click();
    // Edges in manifest order: open → void comes first.
    await page.getByRole('option').first().click();
  } else await card.dragTo(column('void'));
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText(
    fill(vi['orders.cancel.title'], { code: LONG }),
  );
  await expect(
    dialog.getByText(vi['orders.cancel.body'], { exact: true }),
  ).toBeVisible();
  await expect(dialog.locator('#record-field-refund')).toHaveValue('120.000');
  const submit = dialog.getByRole('button', {
    name: label('orders.cmd.cancel'),
    exact: true,
  });
  await expect(submit).toHaveClass(/\bdanger\b/);
  await expectSheet(page, dialog, info.project.name === 'mobile');
  await dialog.locator('#record-field-reason').fill('Hết hàng');
  await submit.click();
  await expect(dialog).toBeHidden();
  expect(state.commands).toEqual([
    {
      name: 'bill_sample.cancel_bill',
      input: {
        reason: 'Hết hàng',
        refund: 120_000,
        billId: id(1),
        to: 'void',
        from: 'open',
      },
    },
  ]);
  await expect(column('void').locator('.board-card')).toHaveCount(1);
  await expectNoOverflow(page);
});

// The same parent form with `lines`: it opens as a page (components/K01 §1),
// here from the quick-view panel (C05-S17), keeping `titleKey` and `prefill`.
const collectLines = defineCommand({
  name: 'bill_sample.collect_bill_lines',
  permission: 'bill_sample.collect',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  input: z.strictObject({
    billId: z.uuid(),
    amount: z.number().int().min(1),
    lines: z
      .array(
        z.strictObject({
          lineId: z.uuid().optional(),
          note: z.string().min(1).max(200),
        }),
      )
      .min(1)
      .max(5),
  }),
  output: z.object({ paymentId: z.uuid() }),
  audit: { input: ['billId', 'amount'], output: ['paymentId'] },
  inverse: { kind: 'none', reason: 'e2e fixture, fake data plane' },
  handler() {
    return Promise.resolve({ paymentId: id(901) });
  },
});
const listPaymentLines = defineCollectionQuery({
  name: 'bill_sample.payment_lines',
  entity: 'bill_sample.payment_line',
  permission: 'bill_sample.view',
  fields: ['payment_id', 'note'],
  filters: ['payment_id'],
  sorts: ['note'],
  defaultSort: { field: 'note', dir: 'asc' },
});
const billLinesModule = defineModule({
  ...billModule,
  tables: {
    ...billModule.tables,
    payment_line: {
      labelKey: 'orders.block.lines',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        payment_id: { kind: 'ref', ref: 'bill_sample.payment' },
        note: { kind: 'text', labelKey: 'orders.field.note' },
      },
    },
  },
  commands: [...billModule.commands, collectLines],
  queries: [...billModule.queries, listPaymentLines],
  admin: {
    views: [
      ...billModule.admin.views.filter((view) => view !== collectForm),
      {
        ...collectForm,
        command: 'bill_sample.collect_bill_lines',
        form: {
          ...collectForm.form,
          mode: 'create',
          bindings: { amount: 'amount' },
          idOutput: 'paymentId',
          lines: {
            input: 'lines',
            entity: 'bill_sample.payment_line',
            parentColumn: 'payment_id',
            query: 'bill_sample.payment_lines',
            lineIdInput: 'lineId',
            fields: ['note'],
            bindings: { note: 'note' },
            min: 1,
            max: 5,
          },
        },
      },
    ],
  },
});

test('K01-P5 AC6, AC9 + C05-S17: a parent form with lines opened from the quick-view panel keeps the filled title and the prefill', async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'Xem nhanh chỉ từ 768px');
  const state = await fake(page, owner, registryOf(billLinesModule));
  await page.goto(`/w/${workspaceId}/collections/${entity}?open=${id(1)}`);
  const panel = page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });
  await expect(panel.getByRole('heading', { level: 2 }).first()).toHaveText(
    LONG,
  );
  await panel
    .locator('.record-commands')
    .getByRole('button', { name: label('admin.page_more') })
    .click();
  const reads = state.reads;
  await page
    .getByRole('menuitem', { name: label('orders.cmd.collect') })
    .click();
  // A page, not a dialog: `/add/<child entity>/<key>` under the bill.
  await expect(page).toHaveURL(
    new RegExp(`/${entity}/${id(1)}/add/bill_sample\\.payment/collect$`),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    fill(vi['orders.collect.title'], { code: LONG }),
  );
  await expect(page.locator('#record-field-amount')).toHaveValue('380.000');
  // The title and the first value come from the row the panel read.
  expect(state.reads).toBe(reads);
  expect(state.commands).toEqual([]);
  await expectNoOverflow(page);
});
