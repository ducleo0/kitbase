// K01-P5 (#310, #316): the command dialog keys `titleKey`, `tone`, `bodyKey`
// and `prefill` of a form (ADR-026 §6, §6.3, §6.6; module-manifest.md §3.7),
// on neutral fixtures: SDK schema, validator, workspace metadata and
// contract-check.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { adminDialogProblems } from '../../packages/sdk/src/admin-form.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import type { CommandActor } from '../../packages/sdk/src/command.js';
import { billFlow, billModule } from './fixtures/bill-module.js';
import { markModule, ticketModule } from './fixtures/ticket-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
// Index of the forms in the bill fixture's admin.views.
const CREATE = 3;
const MEMO = 4;
const CANCEL = 5;
const COLLECT = 6;
const BILL = 'admin.views.form.bill_sample.bill';
const PAYMENT = 'admin.views.form.bill_sample.payment';

function variant(
  edit: (views: View[]) => void,
  base: ModuleManifest = billModule,
): ModuleManifest {
  const views = structuredClone([...(base.admin?.views ?? [])]);
  edit(views);
  return { ...base, admin: { ...base.admin, views } };
}
const formAt = (views: View[], index: number): Form => {
  const form = views[index]?.form;
  if (!form) throw new Error(`no form at ${String(index)}`);
  return form;
};
const validate = (manifest: ModuleManifest) => () =>
  validateModuleManifest(manifest);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const problem = (path: string, detail: string) =>
  new RegExp(`${escape(path)}: ${escape(detail)}$`);

describe('SDK schema of the dialog keys (AC1)', () => {
  it('accepts titleKey, bodyKey, tone danger and prefill', () => {
    expect(moduleManifestSchema.safeParse(billModule).success).toBe(true);
  });

  it.each([['warning'], ['DANGER'], [''], [true]])(
    'rejects tone %j',
    (tone) => {
      const manifest = variant((views) => {
        (formAt(views, CANCEL) as Record<string, unknown>).tone = tone;
      });
      expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
    },
  );

  it.each([
    ['an empty titleKey', { titleKey: '' }],
    ['an empty bodyKey', { bodyKey: '' }],
    [
      'a prefill column that is not a column name',
      { prefill: { refund: 'Paid' } },
    ],
    [
      'a prefill input that is not an input name',
      { prefill: { '1x': 'paid' } },
    ],
  ])('rejects %s', (_name, extra) => {
    const manifest = variant((views) => {
      Object.assign(formAt(views, CANCEL), extra);
    });
    expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
  });

  it('keeps the metadata and contract hash of a module declaring none of them', () => {
    // Hashes of the K01-P4 fixtures before K01-P5, read on d3fcfdc.
    expect(snapshotModule(ticketModule).contractHash).toBe(
      '72edb3a0b29dff2b8bc3bb9aec85d1477b825f817b1d49952a22aaa3617a2697',
    );
    expect(snapshotModule(markModule).contractHash).toBe(
      '4db68e1db6e02a11ee6bd8cbe066b6078740bae6b10aa074b0f10d49680eef3a',
    );
    const forms = project(
      [ticketModule, markModule],
      [
        'ticket_sample.view',
        'ticket_sample.edit',
        'ticket_sample.void',
        'ticket_mark.edit',
      ],
    ).flatMap((view) => (view.form ? [view.form] : []));
    expect(forms.length).toBeGreaterThan(0);
    for (const form of forms)
      for (const key of ['titleKey', 'bodyKey', 'tone', 'prefill'])
        expect(form).not.toHaveProperty(key);
  });
});

describe('validator of the dialog keys (AC2, module-manifest.md §3.7)', () => {
  it('accepts an action form and a parent form of this module with every key', () => {
    expect(validate(billModule)).not.toThrow();
    // The parent form takes every key but tone, which is action only.
    expect(
      validate(
        variant((views) => {
          formAt(views, COLLECT).bodyKey = 'orders.cancel.body';
        }),
      ),
    ).not.toThrow();
    expect(() =>
      createModuleRegistry([...platformModules, billModule]),
    ).not.toThrow();
  });

  it.each([
    [
      'titleKey on a create form without parent',
      (views: View[]) => {
        formAt(views, CREATE).titleKey = 'orders.cancel.title';
      },
      problem(`${BILL}.create.titleKey`, 'requires action or parent form'),
    ],
    [
      'bodyKey on a create form without parent',
      (views: View[]) => {
        formAt(views, CREATE).bodyKey = 'orders.cancel.body';
      },
      problem(`${BILL}.create.bodyKey`, 'requires action or parent form'),
    ],
    [
      'prefill on a create form without parent',
      (views: View[]) => {
        formAt(views, CREATE).prefill = { total: 'total' };
      },
      problem(`${BILL}.create.prefill`, 'requires action or parent form'),
    ],
    [
      'tone on a parent form',
      (views: View[]) => {
        formAt(views, COLLECT).tone = 'danger';
        formAt(views, COLLECT).bodyKey = 'orders.cancel.body';
      },
      problem(`${PAYMENT}.create.collect.tone`, 'requires action form'),
    ],
    [
      'tone on a create form without parent',
      (views: View[]) => {
        formAt(views, CREATE).tone = 'danger';
      },
      problem(`${BILL}.create.tone`, 'requires action form'),
    ],
    [
      'a danger tone without bodyKey',
      (views: View[]) => {
        delete formAt(views, CANCEL).bodyKey;
      },
      problem(`${BILL}.action.cancel.bodyKey`, 'danger tone requires bodyKey'),
    ],
    [
      'a prefill input that is not a form field',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { memo: 'memo' };
      },
      problem(
        `${BILL}.action.cancel.prefill.memo`,
        'requires a shown form field',
      ),
    ],
    [
      'a prefill on the idInput',
      (views: View[]) => {
        formAt(views, MEMO).prefill = { billId: 'code' };
      },
      problem(
        `${BILL}.action.memo.prefill.billId`,
        'requires a shown form field',
      ),
    ],
    [
      'a prefill on the parent input',
      (views: View[]) => {
        formAt(views, COLLECT).prefill = { billId: 'code' };
      },
      problem(
        `${PAYMENT}.create.collect.prefill.billId`,
        'requires a shown form field',
      ),
    ],
    [
      'a prefill on the target input of the edge opening the form',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { to: 'state' };
      },
      problem(
        `${BILL}.action.cancel.prefill.to`,
        'requires a shown form field',
      ),
    ],
    [
      'a prefill on the source input of the edge opening the form',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { from: 'state' };
      },
      problem(
        `${BILL}.action.cancel.prefill.from`,
        'requires a shown form field',
      ),
    ],
    [
      'a prefill column unknown on the open record',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { refund: 'balance' };
      },
      problem(`${BILL}.action.cancel.prefill.refund`, 'unknown column balance'),
    ],
    [
      'a prefill column unknown on the parent record',
      (views: View[]) => {
        // `amount` is a payment column, not one of the parent bill.
        formAt(views, COLLECT).prefill = { amount: 'amount' };
      },
      problem(
        `${PAYMENT}.create.collect.prefill.amount`,
        'unknown column amount',
      ),
    ],
    [
      'a text column into a whole-number input',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { refund: 'code' };
      },
      problem(
        `${BILL}.action.cancel.prefill.refund`,
        'input type incompatible with text',
      ),
    ],
    [
      'a money column into a text input',
      (views: View[]) => {
        formAt(views, CANCEL).prefill = { reason: 'paid' };
      },
      problem(
        `${BILL}.action.cancel.prefill.reason`,
        'input type incompatible with money',
      ),
    ],
    [
      'a column no detail view reads',
      (views: View[]) => {
        // The detail query does not read `cancel_reason`.
        formAt(views, CANCEL).prefill = { reason: 'cancel_reason' };
      },
      problem(
        `${BILL}.action.cancel.prefill.reason`,
        'requires a detail view reading the field',
      ),
    ],
    [
      'a column of the parent no detail view reads',
      (views: View[]) => {
        delete formAt(views, CANCEL).prefill;
        // Without the bill detail view, nothing on the page has read `due`.
        views.splice(1, 1);
      },
      problem(
        `${PAYMENT}.create.collect.prefill.amount`,
        'requires a detail view reading the field',
      ),
    ],
  ])('rejects %s', (_name, edit, expected) => {
    expect(validate(variant(edit))).toThrow(expected);
  });

  it('rejects prefill on a parent of another module', () => {
    const stray = variant((views) => {
      const form = views[0]?.form;
      if (form) form.prefill = { count: 'title' };
    }, markModule);
    expect(() =>
      createModuleRegistry([...platformModules, ticketModule, stray]),
    ).toThrow(
      problem(
        'admin.views.form.ticket_mark.mark.create.prefill',
        'requires parent in this module',
      ),
    );
  });

  it('rejects a prefill on the lines input of a document form', () => {
    // No fixture has a parent form with lines; the rule is checked directly.
    const view = {
      entity: 'doc_sample.slip',
      command: 'doc_sample.add_slip',
      fields: ['note'],
      form: {
        mode: 'create' as const,
        bindings: { note: 'note' },
        idOutput: 'slipId',
        parent: { input: 'orderId', entity: 'doc_sample.order' },
        lines: {
          input: 'lines',
          entity: 'doc_sample.slip_line',
          parentColumn: 'slip_id',
          query: 'doc_sample.slip_lines',
          lineIdInput: 'lineId',
          fields: ['qty'],
          bindings: { qty: 'qty' },
          min: 1,
          max: 20,
        },
        prefill: { lines: 'items' },
      },
    };
    const command = {
      input: z.strictObject({
        orderId: z.uuid(),
        note: z.string().optional(),
        lines: z.array(z.strictObject({ qty: z.number().int() })),
      }),
    };
    expect(
      adminDialogProblems(view, command, {
        source: { items: { kind: 'int' } },
        readByDetail: () => true,
      }),
    ).toEqual([
      [
        'admin.views.form.doc_sample.slip.create.prefill.lines',
        'requires a shown form field',
      ],
    ]);
  });
});

const actor = (permissions: string[]): CommandActor => ({
  kind: 'user',
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'staff',
  permissions: new Set(permissions),
});
function project(modules: ModuleManifest[], permissions: string[]) {
  const registry = createModuleRegistry([...platformModules, ...modules]);
  const ids = new Set(modules.map((module) => module.id));
  return workspaceSchemaOutput
    .parse(
      workspaceSchema(
        registry.list().filter((module) => ids.has(module.id)),
        actor(permissions),
      ),
    )
    .modules.flatMap((module) => module.views);
}
const billOwner = [
  'bill_sample.view',
  'bill_sample.edit',
  'bill_sample.cancel',
  'bill_sample.collect',
];

describe('workspace metadata of the dialog keys (AC4)', () => {
  it('carries the four keys when declared and none when not', () => {
    const forms = project([billModule], billOwner).flatMap((view) =>
      view.kind === 'form' && view.form ? [view] : [],
    );
    const byKey = (key: string | undefined) =>
      forms.find((view) => view.form?.key === key)?.form;
    expect(byKey('cancel')).toMatchObject({
      labelKey: 'orders.cmd.cancel',
      titleKey: 'orders.cancel.title',
      bodyKey: 'orders.cancel.body',
      tone: 'danger',
      prefill: { refund: 'paid' },
      transitions: [{ from: 'open', to: 'void' }],
    });
    expect(byKey('collect')).toMatchObject({
      titleKey: 'orders.collect.title',
      prefill: { amount: 'due' },
      parent: { input: 'billId', entity: 'bill_sample.bill' },
    });
    expect(byKey('collect')).not.toHaveProperty('tone');
    expect(byKey('collect')).not.toHaveProperty('bodyKey');
    for (const form of [byKey('memo'), byKey(undefined)])
      for (const key of ['titleKey', 'bodyKey', 'tone', 'prefill'])
        expect(form).not.toHaveProperty(key);
  });
});

describe('contract-check of the dialog keys (AC5, ADR-026 §6.6)', () => {
  // Form each key is tried on, and two values of it.
  const cases: Record<string, [number, unknown, unknown]> = {
    titleKey: [CANCEL, 'orders.cancel.title', 'orders.refund.title'],
    bodyKey: [COLLECT, 'orders.cancel.body', 'orders.carrier_fee_hint'],
    // One tone exists: added or removed, never changed.
    tone: [CANCEL, 'danger', 'danger'],
    prefill: [CANCEL, { refund: 'paid' }, { refund: 'due' }],
  };
  /** The fixture with `key` of one form set to `value`, or without it. */
  const withKey = (index: number, key: string, value: unknown) =>
    snapshotModule(
      variant((views) => {
        const form = formAt(views, index) as Record<string, unknown>;
        if (value === undefined) Reflect.deleteProperty(form, key);
        else form[key] = value;
      }),
    );

  it.each(Object.keys(cases))(
    'adding, changing or removing %s is minor',
    (key) => {
      const [index = CANCEL, first, second] = cases[key] ?? [];
      const without = withKey(index, key, undefined);
      const one = withKey(index, key, first);
      expect(contractChange(without, one)).toBe('minor');
      expect(contractChange(one, without)).toBe('minor');
      // The admin part of the hash moves with the key.
      expect(one.contractHash).not.toBe(without.contractHash);
      if (first !== second) {
        const two = withKey(index, key, second);
        expect(two.contractHash).not.toBe(one.contractHash);
        expect(contractChange(one, two)).toBe('minor');
      }
    },
  );

  it('keeps the board edge of a danger form unchanged', () => {
    // The tone is on the form, never on the edge (ADR-026 §6.3).
    expect(billFlow.transitions.map((edge) => edge.form)).toEqual([
      'cancel',
      undefined,
    ]);
  });
});
