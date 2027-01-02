// K01-P6 ca 6–11, 13: header `defaults` of a quote, `form.doneKey`, the edit
// form by state (`availableWhen`, `placement`) and the action form that runs
// at once (ADR-026 §6.8 B–E, §6.6; module-manifest.md §3.9), on neutral
// fixtures: validator strings, workspace metadata, copy check, contract-check
// and unchanged hashes of modules declaring none of the new keys.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import {
  defineCollectionQuery,
  defineQuery,
} from '../../packages/sdk/src/index.js';
import { adminQuoteProblems } from '../../packages/sdk/src/admin-form.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import {
  canonical,
  snapshotModule,
} from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { productModules as allProductModules } from '../../apps/api/src/composition.js';
import {
  auxModule,
  cartModule,
  quoteInput,
  quoteOutput,
} from './fixtures/cart-module.js';
import { billModule } from './fixtures/bill-module.js';
import { slipModule } from './fixtures/slip-module.js';
import { markModule, ticketModule } from './fixtures/ticket-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
const CREATE = 3;
const EDIT = 4;
const LOCK = 5;
const VOID = 6;
const CART = 'admin.views.form.cart_sample.cart';

function variant(
  edit: (views: View[]) => void,
  base: ModuleManifest = cartModule,
  extra: Partial<ModuleManifest> = {},
): ModuleManifest {
  const views = (base.admin?.views ?? []).map((view) => structuredClone(view));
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
/** The cart fixture with its quote output's `defaults` replaced. */
const withDefaults = (defaults: z.ZodType | undefined) => {
  const output =
    defaults === undefined
      ? quoteOutput.omit({ defaults: true })
      : quoteOutput.extend({ defaults });
  const quote = defineQuery({
    name: 'cart_sample.quote_cart',
    permission: 'cart_sample.view',
    input: quoteInput,
    output: output.meta({ pii: true }),
    handler: () =>
      Promise.resolve({ values: { total: 0 }, lines: [], issues: [] }),
  });
  return {
    ...cartModule,
    queries: cartModule.queries.map((query) =>
      query.name === quote.name ? quote : query,
    ),
  } as ModuleManifest;
};

describe('header defaults of the quote (ca 6, 7, §6.8 B)', () => {
  it('accepts defaults for shown header fields of the create form', () => {
    expect(validate(cartModule)).not.toThrow();
  });

  it.each<[string, z.ZodType, string, string]>([
    [
      'defaults that are not an object',
      z.string().optional(),
      `${CART}.create.quote`,
      'output defaults must be an object',
    ],
    [
      'a default for an input that is not a field',
      z.object({ note: z.string() }).optional(),
      `${CART}.create.quote.defaults.note`,
      'unknown field',
    ],
    [
      'a default for the line input',
      z.object({ lines: z.array(z.object({})) }).optional(),
      `${CART}.create.quote.defaults.lines`,
      'unknown field',
    ],
    [
      'a default of another type than the command input',
      z.object({ buyer: z.number().int().meta({ pii: true }) }).optional(),
      `${CART}.create.quote.defaults.buyer`,
      'type differs from command',
    ],
    [
      'a free text default for an enum input',
      z.object({ channel: z.string() }).optional(),
      `${CART}.create.quote.defaults.channel`,
      'type differs from command',
    ],
  ])('rejects %s', (_name, defaults, path, detail) => {
    expect(validate(withDefaults(defaults))).toThrow(problem(path, detail));
  });

  it('lets edit and action forms ignore header defaults (one quote for both)', () => {
    const edit = cartModule.admin.views[EDIT];
    const quote = defineQuery({
      name: 'cart_sample.quote_cart',
      permission: 'cart_sample.view',
      input: quoteInput,
      output: quoteOutput.extend({
        defaults: z.object({ note: z.number() }).optional(),
      }),
      handler: () =>
        Promise.resolve({ values: { total: 0 }, lines: [], issues: [] }),
    });
    expect(
      adminQuoteProblems(
        edit,
        { input: z.object({ cartId: z.uuid() }) },
        quote,
        {
          form: cartModule.tables.cart.columns,
          lines: cartModule.tables.cart_line.columns,
        },
      ),
    ).toEqual([]);
  });

  it('keeps the quote output marked pii (ADR-026 §6.2)', () => {
    expect(z.toJSONSchema(quoteOutput)).toMatchObject({ pii: true });
  });
});

describe('form.doneKey (ca 8, §6.8 C)', () => {
  it('is accepted on every mode and rejected empty', () => {
    expect(moduleManifestSchema.safeParse(cartModule).success).toBe(true);
    const empty = variant((views) => {
      formAt(views, LOCK).doneKey = '';
    });
    expect(moduleManifestSchema.safeParse(empty).success).toBe(false);
  });

  const copy = {
    done: 'Đã xác nhận {code}',
    named: 'Đã lưu {name}',
    plain: 'Đã lưu',
    amount: 'Đã thu {amount} cho {code}',
  };
  const done = (key: string) =>
    formCopyProblems(
      variant((views) => {
        for (const index of [CREATE, EDIT, VOID])
          delete formAt(views, index).doneKey;
        delete formAt(views, VOID).bodyKey;
        formAt(views, LOCK).doneKey = key;
      }),
      copy,
    ).filter(([path]) => path.endsWith('.doneKey'));

  it.each([['done'], ['named'], ['plain']])('accepts %s', (key) => {
    expect(done(key)).toEqual([]);
  });

  it('rejects a key missing from copy', () => {
    expect(done('gone')).toEqual([
      [`${CART}.action.lock.doneKey`, 'unknown copy key gone'],
    ]);
  });

  it('rejects a placeholder other than {code} and {name}', () => {
    expect(done('amount')).toEqual([
      [
        `${CART}.action.lock.doneKey`,
        'placeholder {amount} is not {code} or {name}',
      ],
    ]);
  });
});

describe('edit form by state (ca 9, §6.8 D)', () => {
  it('accepts availableWhen, placement and labelKey on an edit form', () => {
    expect(cartModule.admin.views[EDIT].form).toMatchObject({
      mode: 'edit',
      labelKey: 'orders.cmd.edit',
      placement: 'menu',
      availableWhen: { field: 'state', in: ['open'] },
    });
    expect(validate(cartModule)).not.toThrow();
  });

  it('rejects an edit form whose query does not read the state', () => {
    const lite = defineCollectionQuery({
      name: 'cart_sample.carts_lite',
      entity: 'cart_sample.cart',
      permission: 'cart_sample.view',
      fields: ['title', 'buyer', 'phone', 'channel'],
    });
    const manifest = variant(
      (views) => {
        const view = views[EDIT];
        if (view) view.query = lite.name;
      },
      cartModule,
      { queries: [...cartModule.queries, lite] },
    );
    expect(validate(manifest)).toThrow(
      problem(`${CART}.edit.availableWhen.field`, 'edit query lacks state'),
    );
  });

  it.each<[string, (views: View[]) => void, RegExp]>([
    [
      'availableWhen on a create form',
      (views) => {
        formAt(views, CREATE).availableWhen = { field: 'state', in: ['open'] };
      },
      problem(
        `${CART}.create.availableWhen`,
        'requires an action, edit or parent form',
      ),
    ],
    [
      'placement on a create form',
      (views) => {
        formAt(views, CREATE).placement = 'menu';
      },
      problem(
        `${CART}.create.placement`,
        'requires action, edit or parent form',
      ),
    ],
    [
      'placement with a danger tone',
      (views) => {
        formAt(views, VOID).placement = 'menu';
      },
      problem(`${CART}.action.void.placement`, 'not with tone'),
    ],
    [
      'an unknown state in availableWhen of the edit form',
      (views) => {
        formAt(views, EDIT).availableWhen = { field: 'state', in: ['gone'] };
      },
      problem(`${CART}.edit.availableWhen.in`, 'unknown enum value gone'),
    ],
  ])('rejects %s', (_name, change, expected) => {
    expect(validate(variant(change))).toThrow(expected);
  });
});

describe('action form that runs at once (ca 10, §6.8 E)', () => {
  it('accepts an action form with no field, with or without a dialog', () => {
    expect(cartModule.admin.views[LOCK].fields).toEqual([]);
    expect(cartModule.admin.views[VOID].fields).toEqual([]);
    expect(validate(cartModule)).not.toThrow();
  });

  it.each<[string, number, string]>([
    ['a create form', CREATE, `${CART}.create.fields`],
    ['an edit form', EDIT, `${CART}.edit.fields`],
  ])('rejects %s without fields', (_name, index, path) => {
    const manifest = variant((views) => {
      const view = views[index];
      if (!view?.form) throw new Error('no form');
      view.fields = [];
      view.form.bindings = {};
    });
    expect(validate(manifest)).toThrow(problem(path, 'form requires fields'));
  });
});

// inventory (K01-S04) declares `form.doneKey` on its opening form and orders
// (K01-S06) declares it on its create/edit forms, so neither is one of the
// modules "declaring none of the new keys" checked in ca 13.
const productModules = allProductModules.filter(
  (module) => module.id !== 'inventory' && module.id !== 'orders',
);

const actor = (permissions: string[]) => ({
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'owner' as const,
  permissions: new Set(permissions),
});
const project = (manifest: ModuleManifest = cartModule) =>
  workspaceSchemaOutput
    .parse(
      workspaceSchema(
        createModuleRegistry([...platformModules, auxModule, manifest])
          .list()
          .filter((module) => module.id === manifest.id),
        actor(['cart_sample.view', 'cart_sample.edit']),
      ),
    )
    .modules.flatMap((module) => module.views);

describe('workspace metadata of the new keys (ca 8–10)', () => {
  it('carries doneKey on every mode, availableWhen and placement on edit', () => {
    const forms = project().filter((view) => view.kind === 'form');
    const of = (mode: string, key?: string) =>
      forms.find((view) => view.formMode === mode && view.form?.key === key)
        ?.form;
    expect(of('create')?.doneKey).toBe('orders.done.created');
    expect(of('edit')).toMatchObject({
      doneKey: 'orders.done.saved',
      labelKey: 'orders.cmd.edit',
      placement: 'menu',
      availableWhen: { field: 'state', in: ['open'] },
    });
    // No flag: the admin reads "runs at once" from fields, lines, body, tone.
    expect(of('action', 'lock')).toMatchObject({
      doneKey: 'orders.done.confirm',
      fields: [],
    });
    expect(of('action', 'lock')).not.toHaveProperty('bodyKey');
    expect(of('action', 'void')).toMatchObject({
      bodyKey: 'orders.cancel.body',
      tone: 'danger',
      fields: [],
    });
  });

  it('has no doneKey when the form declares none', () => {
    const forms = project(
      variant((views) => {
        delete formAt(views, CREATE).doneKey;
      }),
    );
    expect(
      forms.find((view) => view.formMode === 'create')?.form,
    ).not.toHaveProperty('doneKey');
  });
});

describe('contract-check of the new keys (ca 11, ADR-026 §6.6)', () => {
  const withKey = (
    index: number,
    key: keyof Form,
    value: unknown,
    base: ModuleManifest = cartModule,
  ) =>
    snapshotModule(
      variant((views) => {
        const form = formAt(views, index) as Record<string, unknown>;
        if (value === undefined) Reflect.deleteProperty(form, key);
        else form[key] = value;
      }, base),
    );
  it.each<[string, number, keyof Form, unknown, unknown]>([
    [
      'doneKey of a create form',
      CREATE,
      'doneKey',
      'orders.done.created',
      'orders.done.counter',
    ],
    [
      'doneKey of an action form',
      LOCK,
      'doneKey',
      'orders.done.confirm',
      'orders.done.saved',
    ],
    [
      'availableWhen of an edit form',
      EDIT,
      'availableWhen',
      { field: 'state', in: ['open'] },
      { field: 'state', in: ['open', 'locked'] },
    ],
    ['placement of an edit form', EDIT, 'placement', 'menu', 'menu'],
  ])(
    'adding, changing or removing %s is minor',
    (_name, index, key, one, two) => {
      const without = withKey(index, key, undefined);
      const first = withKey(index, key, one);
      expect(first.contractHash).not.toBe(without.contractHash);
      expect(contractChange(without, first)).toBe('minor');
      expect(contractChange(first, without)).toBe('minor');
      if (canonical(one) !== canonical(two))
        expect(contractChange(first, withKey(index, key, two))).toBe('minor');
    },
  );

  it('keeps changing availableWhen of an action form major (§6.6 "Form")', () => {
    const before = withKey(LOCK, 'availableWhen', {
      field: 'state',
      in: ['open'],
    });
    const after = withKey(LOCK, 'availableWhen', {
      field: 'state',
      in: ['open', 'locked'],
    });
    expect(contractChange(before, after)).toBe('major');
  });

  it('adding an action form with a new key and no field is minor', () => {
    const without = snapshotModule(
      variant((views) => {
        views.splice(LOCK, 1);
      }),
    );
    expect(contractChange(without, snapshotModule(cartModule))).toBe('minor');
  });

  it('moving an action form between dialog and running at once is minor', () => {
    // bill_sample's memo form: one field; without it, it runs at once.
    const MEMO = 4;
    const dialog = snapshotModule(billModule);
    const atOnce = snapshotModule(
      variant((views) => {
        const view = views[MEMO];
        if (!view?.form) throw new Error('no memo form');
        view.fields = [];
        view.form.bindings = {};
      }, billModule),
    );
    expect(contractChange(dialog, atOnce)).toBe('minor');
    expect(contractChange(atOnce, dialog)).toBe('minor');
    const withBody = withKey(MEMO, 'bodyKey', 'orders.cancel.body', billModule);
    expect(contractChange(dialog, withBody)).toBe('minor');
  });

  it('adding or removing header defaults of the quote is minor', () => {
    const without = snapshotModule(withDefaults(undefined));
    const one = snapshotModule(cartModule);
    expect(one.contractHash).not.toBe(without.contractHash);
    expect(contractChange(without, one)).toBe('minor');
    expect(contractChange(one, without)).toBe('minor');
    const other = snapshotModule(
      withDefaults(
        z
          .object({ channel: z.enum(['counter', 'website']).optional() })
          .optional(),
      ),
    );
    expect(contractChange(one, other)).toBe('minor');
  });

  it('keeps removing another output property of the quote major', () => {
    const quote = defineQuery({
      name: 'cart_sample.quote_cart',
      permission: 'cart_sample.view',
      input: quoteInput,
      output: quoteOutput.omit({ issues: true }).meta({ pii: true }),
      handler: () => Promise.resolve({ values: { total: 0 }, lines: [] }),
    });
    const changed = {
      ...cartModule,
      queries: cartModule.queries.map((query) =>
        query.name === quote.name ? quote : query,
      ),
    } as ModuleManifest;
    expect(
      contractChange(snapshotModule(cartModule), snapshotModule(changed)),
    ).toBe('major');
  });
});

describe('modules declaring none of the new keys (ca 13)', () => {
  // Read on origin/main 5f1e5e8 (after C16-S04 relationTarget), before K01-P6.
  // catalog 1.2.0: K01-S04 added `catalog.resolve_variants` (ADR-026 §2.6), a
  // change of its own, not a K01-P6 key.
  // catalog 1.3.0: K01-S06 added optional `price` to that output (minor,
  // ADR-016 §5) and `catalog.pick_variants`.
  // contacts 1.9.0 and tasks 4.8.0: #307 widened `customValuesInput` (minor),
  // a change of their own, not a K01-P6 key.
  // contacts 1.10.0: K01-S07 added internal `contacts.ensure_contact` and
  // optional `name`/`phone` to `contacts.resolve_contacts` (minor).
  // slip_sample: K01-P7 gave the keyed create form its required labelKey
  // (ADR-026 §6.9 C); no K01-P6 key.
  const before: Record<string, string> = {
    bill_sample:
      '94093dc6de4f354c9c8d846d523837cf7201ffac87a6b7eb7226cb1cec6142d4',
    slip_sample:
      '72e1ae92c5970ad019dfd7babe461954693d304a4e5a2f4e150a230819711be0',
    ticket_sample:
      '72edb3a0b29dff2b8bc3bb9aec85d1477b825f817b1d49952a22aaa3617a2697',
    ticket_mark:
      '4db68e1db6e02a11ee6bd8cbe066b6078740bae6b10aa074b0f10d49680eef3a',
    contacts:
      '75ca7aad42f5915d7b36888c393e51fe5d9475f122a7664f2c5ce15216eba99d',
    tasks: '72b4fa27709a30eef4db2f3f7a9eecd027e05de6aea68eb262430386646a0857',
    catalog: '043a52764f6ca5be3256c4ae80ece65dadd3613377eb7bd26f8aa7c8fcc502cc',
  };

  it('keep their contract hash', () => {
    const now = Object.fromEntries(
      [billModule, slipModule, ticketModule, markModule, ...productModules].map(
        (module) => [module.id, snapshotModule(module).contractHash],
      ),
    );
    expect(now).toEqual(before);
  });

  it('keep the workspace metadata of the product modules', () => {
    const modules = createModuleRegistry([
      ...platformModules,
      ...productModules,
    ]).list();
    const metadata = workspaceSchema(
      modules,
      actor(modules.flatMap((module) => module.permissions.map((p) => p.key))),
    );
    // related[].columns thêm ở K01-P7 ca 10, kiểm ở admin-detail-schema.test.ts.
    const stripped = structuredClone(metadata.modules);
    for (const module of stripped) {
      for (const view of module.views) {
        for (const block of view.related ?? []) delete block.columns;
      }
    }
    expect(
      metadata.modules.some((module) =>
        module.views.some((view) =>
          view.related?.some((block) => (block.columns ?? []).length > 0),
        ),
      ),
    ).toBe(true);
    expect(createHash('sha256').update(canonical(stripped)).digest('hex')).toBe(
      'ba1d31dd699d82657b7e07526558115b05d178e213fe0c55b05eb3243f001071',
    );
  });
});
