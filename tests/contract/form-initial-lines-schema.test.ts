// K01-P7 (PR b): `lines.initial` of a parent create form on neutral fixtures
// (ADR-026 §6.9 B, §6.6; module-manifest.md §3.10). SDK schema, validator
// strings, workspace metadata and contract-check.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import {
  defineCommand,
  defineQuery,
  type AdminFormDefinition,
} from '../../packages/sdk/src/index.js';
import { adminInitialProblems } from '../../packages/sdk/src/admin-form.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import {
  auxModule,
  cartLineMax,
  cartModule,
  cartPicker,
} from './fixtures/cart-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
type Lines = NonNullable<Form['lines']>;
type Initial = NonNullable<Lines['initial']>;

const CREATE = 3;
const EDIT = 4;
const PREFILL = 'prefill';
const CART_CREATE = 'admin.views.form.cart_sample.cart.create';
const CART_EDIT = 'admin.views.form.cart_sample.cart.edit';
const FORM = `${CART_CREATE}.${PREFILL}`;
const LINES = `${FORM}.lines`;
const INITIAL = `${LINES}.initial`;
const PREFILL_NAME = 'cart_sample.initial_lines';

const initialInput = z.strictObject({ parentCartId: z.uuid() });
const initialOutput = z.object({
  lines: z.array(
    z.object({
      title: z.string(),
      values: z.object({
        itemId: z.uuid(),
        quantity: z.number().int(),
        unitPrice: z.number().int().nullable(),
      }),
    }),
  ),
});

const prefillQuery = (
  overrides: {
    name?: string;
    permission?: string;
    input?: z.ZodType;
    output?: z.ZodType;
  } = {},
) =>
  defineQuery({
    name: overrides.name ?? PREFILL_NAME,
    permission: overrides.permission ?? 'cart_sample.view',
    input: overrides.input ?? initialInput,
    output: overrides.output ?? initialOutput,
    handler: () => Promise.resolve(undefined as never),
  });

const initialCreateInput = z.strictObject({
  parentCartId: z.uuid(),
  title: z.string().min(1).max(200),
  lines: z
    .array(
      z.strictObject({
        lineId: z.uuid().optional(),
        itemId: z.uuid(),
        // Zero is a valid line element when the form prefills lines: the
        // command drops those rows itself (ADR-026 §6.9 B).
        quantity: z.number().int().min(0).max(9999),
        unitPrice: z.number().int().min(0).optional(),
      }),
    )
    .max(cartLineMax),
});
const initialCreate = defineCommand({
  name: 'cart_sample.create_cart_initial',
  permission: 'cart_sample.edit',
  input: initialCreateInput,
  output: z.object({ cartId: z.uuid() }),
  sources: ['admin'],
  visibility: 'public',
  agent: 'propose',
  risk: 'write',
  emits: [],
  inverse: { kind: 'none', reason: 'fixture' },
  audit: { input: ['parentCartId'], output: ['cartId'] },
  handler: () =>
    Promise.resolve({ cartId: '00000000-0000-4000-8000-000000000000' }),
});

const initialLines: Lines = {
  input: 'lines',
  entity: 'cart_sample.cart_line',
  parentColumn: 'cart_id',
  query: 'cart_sample.cart_lines',
  lineIdInput: 'lineId',
  fields: ['itemId', 'quantity', 'unitPrice'],
  bindings: {
    itemId: 'item_id',
    quantity: 'quantity',
    unitPrice: 'unit_price',
  },
  min: 1,
  max: cartLineMax,
  initial: {
    query: PREFILL_NAME,
    input: 'itemId',
    quantityInput: 'quantity',
  },
};
const prefillForm: View = {
  entity: 'cart_sample.cart',
  kind: 'form',
  permission: 'cart_sample.view',
  command: initialCreate.name,
  fields: ['title'],
  form: {
    mode: 'create',
    key: PREFILL,
    labelKey: 'orders.cmd.collect',
    bindings: { title: 'title' },
    idOutput: 'cartId',
    parent: { input: 'parentCartId', entity: 'cart_sample.cart' },
    lines: initialLines,
  },
};

const prefill = prefillQuery();
const baseManifest: ModuleManifest = (() => {
  const views = cartModule.admin.views.map((view) => structuredClone(view));
  views.push(structuredClone(prefillForm));
  return {
    ...cartModule,
    commands: [...cartModule.commands, initialCreate],
    queries: [...cartModule.queries, prefill],
    admin: { ...cartModule.admin, views },
  };
})();

function variant(
  edit: (views: View[]) => void,
  extra: Partial<Pick<ModuleManifest, 'queries' | 'commands'>> = {},
): ModuleManifest {
  const views = (baseManifest.admin?.views ?? []).map((view) =>
    structuredClone(view),
  );
  edit(views);
  return { ...baseManifest, ...extra, admin: { ...baseManifest.admin, views } };
}
const formAt = (views: View[], index: number): Form => {
  const form = views[index]?.form;
  if (!form) throw new Error(`no form at ${String(index)}`);
  return form;
};
const prefillAt = (views: View[]): Form => {
  const form = views.find(
    (view) => view.form?.key === PREFILL && view.form.mode === 'create',
  )?.form;
  if (!form) throw new Error('no prefill form');
  return form;
};
const linesAt = (views: View[], form: Form = prefillAt(views)): Lines => {
  if (!form.lines) throw new Error('no lines');
  return form.lines;
};
const initialAt = (form: Form): Initial => {
  if (!form.lines?.initial) throw new Error('no initial');
  return form.lines.initial;
};
const withInitial = (
  edit: (initial: Initial, lines: Lines, views: View[]) => void,
  extra: Partial<Pick<ModuleManifest, 'queries' | 'commands'>> = {},
) =>
  variant((views) => {
    const form = prefillAt(views);
    edit(initialAt(form), linesAt(views, form), views);
  }, extra);
const validate = (manifest: ModuleManifest) => () =>
  validateModuleManifest(manifest);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const problem = (path: string, detail: string) =>
  new RegExp(`${escape(path)}: ${escape(detail)}$`);
/** Base manifest with one extra query of the module and the initial pointing to it. */
const withQuery = (query: ReturnType<typeof prefillQuery>) =>
  withInitial(
    (initial) => {
      initial.query = query.name;
    },
    {
      queries: [
        ...baseManifest.queries.filter((entry) => entry.name !== PREFILL_NAME),
        query,
      ],
    },
  );

describe('SDK schema of lines.initial (ca 3)', () => {
  it('accepts a parent create form prefilled from a query', () => {
    expect(moduleManifestSchema.safeParse(baseManifest).success).toBe(true);
    expect(validate(baseManifest)).not.toThrow();
    expect(() =>
      createModuleRegistry([...platformModules, auxModule, baseManifest]),
    ).not.toThrow();
  });

  it('rejects an unknown initial key', () => {
    const manifest = withInitial((initial) => {
      Object.assign(initial, { extra: true });
    });
    expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
  });
});

describe('validator of lines.initial (module-manifest.md §3.10)', () => {
  it('rejects initial on a create form without a parent', () => {
    const manifest = variant((views) => {
      const lines = linesAt(views, formAt(views, CREATE));
      delete lines.picker;
      lines.initial = structuredClone(initialLines.initial);
    });
    expect(validate(manifest)).toThrow(
      problem(`${CART_CREATE}.lines.initial`, 'requires a parent create form'),
    );
  });

  it('rejects initial on an edit form', () => {
    const manifest = variant((views) => {
      const lines = linesAt(views, formAt(views, EDIT));
      delete lines.picker;
      lines.initial = structuredClone(initialLines.initial);
    });
    expect(validate(manifest)).toThrow(
      problem(`${CART_EDIT}.lines.initial`, 'requires a parent create form'),
    );
  });

  it('rejects initial together with picker', () => {
    const manifest = withInitial((_initial, lines) => {
      lines.picker = structuredClone(cartPicker);
    });
    expect(validate(manifest)).toThrow(problem(INITIAL, 'not with picker'));
  });

  it('rejects initial on value lines', () => {
    const valueView: AdminFormDefinition & { permission: string } = {
      entity: 'cart_sample.cart',
      permission: 'cart_sample.view',
      form: {
        mode: 'action',
        key: 'tags',
        bindings: {},
        idInput: 'cartId',
        idOutput: 'cartId',
        lines: {
          input: 'tags',
          query: 'cart_sample.tags',
          fields: ['name'],
          min: 0,
          max: 2,
          initial: {
            query: PREFILL_NAME,
            input: 'name',
            quantityInput: 'count',
          },
        },
      },
    };
    expect(
      adminInitialProblems(
        valueView,
        { input: z.object({ cartId: z.uuid() }) },
        { columns: undefined, query: undefined },
      ),
    ).toEqual([
      [
        'admin.views.form.cart_sample.cart.action.tags.lines.initial',
        'requires table lines',
      ],
    ]);
  });

  it.each<[string, (initial: Initial) => void, RegExp]>([
    [
      'an input outside the line fields',
      (initial) => {
        initial.input = 'missing';
      },
      problem(`${INITIAL}.input`, 'requires a ref field of the line'),
    ],
    [
      'an input bound to a column that is not a ref',
      (initial) => {
        initial.input = 'unitPrice';
      },
      problem(`${INITIAL}.input`, 'requires a ref field of the line'),
    ],
    [
      'a quantity outside the line fields',
      (initial) => {
        initial.quantityInput = 'missing';
      },
      problem(`${INITIAL}.quantityInput`, 'requires an int field of the line'),
    ],
    [
      'a quantity bound to a money column',
      (initial) => {
        initial.quantityInput = 'unitPrice';
      },
      problem(`${INITIAL}.quantityInput`, 'requires an int field of the line'),
    ],
    [
      'a quantity that is the input',
      (initial) => {
        initial.quantityInput = 'itemId';
      },
      problem(`${INITIAL}.quantityInput`, 'requires an int field of the line'),
    ],
  ])('rejects %s', (_name, change, expected) => {
    expect(validate(withInitial(change))).toThrow(expected);
  });

  it.each<[string, (initial: Initial) => void]>([
    [
      'a query of another module',
      (initial) => {
        initial.query = 'aux_sample.levels';
      },
    ],
    [
      'a list query',
      (initial) => {
        initial.query = 'cart_sample.cart_lines';
      },
    ],
  ])('rejects %s', (_name, change) => {
    expect(validate(withInitial(change))).toThrow(
      problem(`${INITIAL}.query`, 'requires a query of the module'),
    );
  });

  it('rejects a query under another permission', () => {
    const query = prefillQuery({
      name: 'cart_sample.initial_private',
      permission: 'cart_sample.edit',
    });
    expect(validate(withQuery(query))).toThrow(
      problem(`${INITIAL}.query`, 'requires permission cart_sample.view'),
    );
  });

  it.each<[string, z.ZodType]>([
    [
      'an input with another property',
      initialInput.extend({ extra: z.boolean().optional() }),
    ],
    [
      'an input whose parent id is optional',
      z.strictObject({ parentCartId: z.uuid().optional() }),
    ],
    ['an input named differently', z.strictObject({ cartId: z.uuid() })],
    [
      'an input whose parent id is not a uuid',
      z.strictObject({ parentCartId: z.string() }),
    ],
  ])('rejects %s', (_name, input) => {
    expect(validate(withQuery(prefillQuery({ input })))).toThrow(
      problem(`${INITIAL}.query`, 'input must be { parentCartId }'),
    );
  });

  it.each<[string, z.ZodType]>([
    ['an output without lines', z.object({ rows: z.array(z.string()) })],
    [
      'an output whose lines are not objects',
      z.object({ lines: z.array(z.string()) }),
    ],
    [
      'an output whose line lacks title',
      z.object({
        lines: z.array(
          z.object({
            values: z.object({ itemId: z.uuid() }),
          }),
        ),
      }),
    ],
    [
      'an output whose values are a string',
      z.object({
        lines: z.array(z.object({ title: z.string(), values: z.string() })),
      }),
    ],
    [
      'an output whose values declare no initial.input',
      z.object({
        lines: z.array(
          z.object({
            title: z.string(),
            values: z.object({ quantity: z.number().int() }),
          }),
        ),
      }),
    ],
  ])('rejects %s', (_name, output) => {
    expect(validate(withQuery(prefillQuery({ output })))).toThrow(
      problem(
        `${INITIAL}.query`,
        'output must be { lines: { title, values }[] }',
      ),
    );
  });

  it('accepts values as a record (no declared property to check)', () => {
    const output = z.object({
      lines: z.array(
        z.object({
          title: z.string(),
          values: z.record(z.string(), z.union([z.string(), z.number()])),
        }),
      ),
    });
    expect(validate(withQuery(prefillQuery({ output })))).not.toThrow();
  });
});

const owner = {
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'owner' as const,
  permissions: new Set(['cart_sample.view', 'cart_sample.edit']),
};
const project = (manifest: ModuleManifest = baseManifest) => {
  const registry = createModuleRegistry([
    ...platformModules,
    auxModule,
    manifest,
  ]);
  return workspaceSchemaOutput
    .parse(
      workspaceSchema(
        registry.list().filter((module) => module.id === 'cart_sample'),
        owner,
      ),
    )
    .modules.flatMap((module) => module.views);
};

describe('workspace metadata of lines.initial', () => {
  it('carries the initial block as declared on the prefill form', () => {
    const form = project().find(
      (view) => view.kind === 'form' && view.form?.key === PREFILL,
    );
    expect(form?.form?.lines?.initial).toEqual({
      query: PREFILL_NAME,
      input: 'itemId',
      quantityInput: 'quantity',
    });
  });

  it('has no initial key on lines declared without one', () => {
    const forms = project().filter((view) => view.kind === 'form');
    const create = forms.find(
      (view) => view.formMode === 'create' && view.form?.key === undefined,
    );
    expect(create?.form?.lines).not.toHaveProperty('initial');
  });
});

describe('contract-check of lines.initial (ADR-026 §6.6)', () => {
  const base = snapshotModule(baseManifest);
  const withoutInitial = snapshotModule(
    variant((views) => {
      const lines = linesAt(views, prefillAt(views));
      delete lines.initial;
    }),
  );
  const withoutForm = (() => {
    const views = (baseManifest.admin?.views ?? []).filter(
      (view) => view.form?.key !== PREFILL,
    );
    return snapshotModule({
      ...baseManifest,
      admin: { ...baseManifest.admin, views },
    });
  })();

  it('adding initial to an existing form is minor', () => {
    expect(contractChange(withoutInitial, base)).toBe('minor');
  });

  it('adding a new form with initial is minor', () => {
    expect(contractChange(withoutForm, base)).toBe('minor');
  });

  it('removing initial is major', () => {
    expect(contractChange(base, withoutInitial)).toBe('major');
  });

  it.each<[string, (initial: Initial) => void]>([
    [
      'query',
      (initial) => {
        initial.query = 'cart_sample.initial_other';
      },
    ],
    [
      'input',
      (initial) => {
        initial.input = 'other';
      },
    ],
    [
      'quantityInput',
      (initial) => {
        initial.quantityInput = 'unitPrice';
      },
    ],
  ])('changing initial.%s is major', (_key, change) => {
    const changed = snapshotModule(withInitial(change));
    expect(changed.contractHash).not.toBe(base.contractHash);
    expect(contractChange(base, changed)).toBe('major');
  });
});
