// K01-P7 (PR a): state-gated parent create forms, labelKey of named create
// forms and quote-on-open metadata, on the neutral ticket fixture
// (ADR-026 §6.9 A, C, D; module-manifest.md §3.10).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineQuery } from '../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import type { CommandActor } from '../../packages/sdk/src/command.js';
import { markModule, ticketModule } from './fixtures/ticket-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
const CREATE_TICKET = 3;
const VOID = 5;
const PAY = 6;
const TICKET_FORM = 'admin.views.form.ticket_sample.ticket';
const PAY_FORM = 'admin.views.form.ticket_sample.payment.create.pay';

function variant(
  edit: (views: View[]) => void,
  base: ModuleManifest = ticketModule,
  extra: Partial<ModuleManifest> = {},
): ModuleManifest {
  const views = structuredClone([...(base.admin?.views ?? [])]);
  edit(views);
  return { ...base, ...extra, admin: { ...base.admin, views } };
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

const quoteInput = z.strictObject({
  ticketId: z.uuid().optional(),
  amount: z.number().int().optional(),
  note: z.string().nullable().optional(),
});
const quoteOutput = z.object({
  values: z.object({}),
  lines: z.array(z.object({ values: z.object({}) })),
  issues: z.array(z.object({ code: z.string(), field: z.string() })),
});
/** A quote of the payment form, with or without header `defaults`. */
const paymentQuote = (defaults?: z.ZodType) =>
  defineQuery({
    name: 'ticket_sample.quote_payment',
    permission: 'ticket_sample.view',
    input: quoteInput,
    output: quoteOutput.extend(defaults ? { defaults } : {}),
    handler: () => Promise.resolve({ values: {}, lines: [], issues: [] }),
  });
const withQuote = (defaults?: z.ZodType): ModuleManifest => {
  const quote = paymentQuote(defaults);
  return variant(
    (views) => {
      formAt(views, PAY).quote = quote.name;
    },
    ticketModule,
    { queries: [...ticketModule.queries, quote] },
  );
};

describe('parent create form validator (module-manifest.md §3.10)', () => {
  it('accepts availableWhen and placement on a create form with a parent', () => {
    const manifest = variant((views) => {
      formAt(views, PAY).availableWhen = {
        field: 'state',
        in: ['open', 'sent'],
      };
      formAt(views, PAY).placement = 'menu';
    });
    expect(validate(manifest)).not.toThrow();
  });

  it.each<[string, (views: View[]) => void, RegExp]>([
    [
      'availableWhen on a create form without a parent',
      (views) => {
        formAt(views, CREATE_TICKET).availableWhen = {
          field: 'state',
          in: ['open'],
        };
      },
      problem(
        `${TICKET_FORM}.create.availableWhen`,
        'requires an action, edit or parent form',
      ),
    ],
    [
      'a parent field that is not an enum column',
      (views) => {
        formAt(views, PAY).availableWhen = { field: 'carrier', in: ['sent'] };
      },
      problem(`${PAY_FORM}.availableWhen.in`, 'unknown enum value sent'),
    ],
    [
      'a value outside the enum of the parent column',
      (views) => {
        formAt(views, PAY).availableWhen = { field: 'state', in: ['lost'] };
      },
      problem(`${PAY_FORM}.availableWhen.in`, 'unknown enum value lost'),
    ],
    [
      'no detail view of the parent reading the column',
      (views) => {
        delete formAt(views, VOID).availableWhen;
        const detail = views.findIndex((view) => view.kind === 'detail');
        if (detail >= 0) views.splice(detail, 1);
        const pay = views.find((view) => view.form?.key === 'pay');
        if (pay?.form)
          pay.form.availableWhen = { field: 'state', in: ['open'] };
      },
      problem(
        `${PAY_FORM}.availableWhen.field`,
        'requires a detail view reading the field',
      ),
    ],
    [
      'placement on a create form without a parent',
      (views) => {
        formAt(views, CREATE_TICKET).placement = 'menu';
      },
      problem(
        `${TICKET_FORM}.create.placement`,
        'requires action, edit or parent form',
      ),
    ],
    [
      'placement with a danger tone',
      (views) => {
        formAt(views, VOID).placement = 'menu';
        formAt(views, VOID).tone = 'danger';
        formAt(views, VOID).bodyKey = 'orders.cancel.body';
      },
      problem(
        'admin.views.form.ticket_sample.ticket.action.void.placement',
        'not with tone',
      ),
    ],
    [
      'a named create form without a parent and without labelKey',
      (views) => {
        formAt(views, CREATE_TICKET).key = 'quick';
      },
      problem(`${TICKET_FORM}.create.quick.labelKey`, 'required'),
    ],
    [
      'a parent form without labelKey keeps the old error',
      (views) => {
        delete formAt(views, PAY).labelKey;
      },
      problem(`${PAY_FORM}.labelKey`, 'requires labelKey'),
    ],
  ])('rejects %s', (_name, edit, expected) => {
    expect(validate(variant(edit))).toThrow(expected);
  });

  it('rejects a parent text column even when it declares enumValues', () => {
    const table = ticketModule.tables.ticket;
    const manifest = variant(
      (views) => {
        formAt(views, PAY).availableWhen = { field: 'carrier', in: ['sent'] };
      },
      ticketModule,
      {
        tables: {
          ...ticketModule.tables,
          ticket: {
            ...table,
            columns: {
              ...table.columns,
              carrier: { kind: 'text', enumValues: ['sent'] },
            },
          },
        },
      },
    );
    expect(validate(manifest)).toThrow(
      problem(`${PAY_FORM}.availableWhen.in`, 'unknown enum value sent'),
    );
  });

  it('rejects availableWhen whose parent table is in another module', () => {
    const manifest: ModuleManifest = {
      ...markModule,
      admin: {
        ...markModule.admin,
        views: markModule.admin.views.map((view) => ({
          ...view,
          ...(view.form
            ? {
                form: {
                  ...view.form,
                  availableWhen: { field: 'state', in: ['open'] },
                },
              }
            : {}),
        })),
      },
    };
    expect(() =>
      validateModuleManifest(manifest, {
        tableReferences: new Set(['ticket_mark.mark', 'ticket_sample.ticket']),
      }),
    ).toThrow(
      problem(
        'admin.views.form.ticket_mark.mark.create.availableWhen',
        'parent must be in this module',
      ),
    );
  });
});

const actor = (permissions: string[]): CommandActor => ({
  kind: 'user',
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'staff',
  permissions: new Set(permissions),
});
const owner = [
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
];
const project = (manifest: ModuleManifest) =>
  workspaceSchemaOutput
    .parse(
      workspaceSchema(
        createModuleRegistry([...platformModules, manifest])
          .list()
          .filter((module) => module.id === manifest.id),
        actor(owner),
      ),
    )
    .modules.flatMap((module) => module.views);
const payForm = (manifest: ModuleManifest) =>
  project(manifest).find(
    (view) => view.kind === 'form' && view.form?.key === 'pay',
  )?.form;

describe('workspace metadata of parent create forms (§6.9 A, C, D)', () => {
  it('carries availableWhen, placement and quoteOnOpen for the parent form', () => {
    const defaults = z
      .object({ amount: z.number().int().optional() })
      .optional();
    const manifest = variant((views) => {
      formAt(views, PAY).availableWhen = { field: 'state', in: ['open'] };
      formAt(views, PAY).placement = 'menu';
    }, withQuote(defaults));
    expect(validate(manifest)).not.toThrow();
    expect(payForm(manifest)).toMatchObject({
      parent: { input: 'ticketId', entity: 'ticket_sample.ticket' },
      availableWhen: { field: 'state', in: ['open'] },
      placement: 'menu',
      quoteOnOpen: true,
    });
  });

  it('omits quoteOnOpen when the quote output declares no header defaults', () => {
    const manifest = withQuote(undefined);
    expect(validate(manifest)).not.toThrow();
    const form = payForm(manifest);
    expect(form).toBeDefined();
    expect(form).not.toHaveProperty('quoteOnOpen');
  });
});

describe('contract-check of parent create forms (ADR-026 §6.6)', () => {
  const snapshot = (edit: (views: View[]) => void) =>
    snapshotModule(variant(edit));
  const withWhen = (availableWhen?: { field: string; in: string[] }) =>
    snapshot((views) => {
      const form = formAt(views, PAY);
      if (availableWhen === undefined) delete form.availableWhen;
      else form.availableWhen = availableWhen;
    });

  it('adds, changes or removes availableWhen of a parent create form as minor', () => {
    const none = withWhen(undefined);
    const open = withWhen({ field: 'state', in: ['open'] });
    const sent = withWhen({ field: 'state', in: ['sent'] });
    expect(contractChange(none, open)).toBe('minor');
    expect(contractChange(open, sent)).toBe('minor');
    expect(contractChange(open, none)).toBe('minor');
  });

  it('adds, changes or removes placement of a parent create form as minor', () => {
    const none = snapshot((views) => {
      delete formAt(views, PAY).placement;
    });
    const menu = snapshot((views) => {
      formAt(views, PAY).placement = 'menu';
    });
    expect(contractChange(none, menu)).toBe('minor');
    expect(contractChange(menu, none)).toBe('minor');
  });

  it('keeps changing availableWhen of an action form major', () => {
    const before = snapshot((views) => {
      formAt(views, VOID).availableWhen = { field: 'state', in: ['open'] };
    });
    const after = snapshot((views) => {
      formAt(views, VOID).availableWhen = {
        field: 'state',
        in: ['open', 'sent'],
      };
    });
    expect(contractChange(before, after)).toBe('major');
  });
});
