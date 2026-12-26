// K01-P6 ca 1, 11 (picker part): `lines.picker` on neutral fixtures
// (ADR-026 §6.8 A, §6.6; module-manifest.md §3.9). SDK schema, validator
// with the exact §3.9 strings, workspace metadata, copy check and
// contract-check. The pick query itself runs on Postgres in
// form-picker-query.test.ts.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineQuery } from '../../packages/sdk/src/index.js';
import { adminPickerProblems } from '../../packages/sdk/src/admin-form.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { vi } from '../../packages/platform/i18n/vi.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import {
  auxModule,
  cartModule,
  pickInput,
  pickOutput,
} from './fixtures/cart-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Lines = NonNullable<NonNullable<View['form']>['lines']>;
type Picker = NonNullable<Lines['picker']>;
const CREATE = 3;
const EDIT = 4;
const LINES = 'admin.views.form.cart_sample.cart.create.lines';
const PICKER = `${LINES}.picker`;

function variant(
  edit: (views: View[]) => void,
  extra: Partial<ModuleManifest> = {},
): ModuleManifest {
  // The create and edit forms share one lines object: clone each form alone.
  const views = (cartModule.admin?.views ?? []).map((view) =>
    structuredClone(view),
  );
  edit(views);
  return {
    ...cartModule,
    ...extra,
    admin: { ...cartModule.admin, views },
  };
}
const pickerAt = (views: View[], index = CREATE): Picker => {
  const picker = views[index]?.form?.lines?.picker;
  if (!picker) throw new Error(`no picker at ${String(index)}`);
  return picker;
};
/** Only the create form changes; the edit form drops its picker. */
const withPicker = (
  edit: (picker: Picker, lines: Lines) => void,
  extra: Partial<ModuleManifest> = {},
) =>
  variant((views) => {
    delete views[EDIT]?.form?.lines?.picker;
    const lines = views[CREATE]?.form?.lines;
    if (!lines) throw new Error('no lines');
    edit(pickerAt(views), lines);
  }, extra);
const validate = (manifest: ModuleManifest) => () =>
  validateModuleManifest(manifest);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const problem = (path: string, detail: string) =>
  new RegExp(`${escape(path)}: ${escape(detail)}$`);
/** A query of the module named like the pick query, with other shapes. */
const pickQuery = (
  overrides: {
    permission?: string;
    input?: z.ZodType;
    output?: z.ZodType;
  } = {},
) =>
  defineQuery({
    name: 'cart_sample.pick_other',
    permission: overrides.permission ?? 'cart_sample.view',
    input: overrides.input ?? pickInput,
    output: overrides.output ?? pickOutput,
    handler: () => Promise.resolve({ items: [], nextCursor: null }),
  });
const withQuery = (query: ReturnType<typeof pickQuery>) =>
  withPicker(
    (picker) => {
      picker.query = query.name;
    },
    { queries: [...cartModule.queries, query] },
  );
const item = (values: z.ZodType = z.object({})) =>
  z.object({ id: z.uuid(), title: z.string(), values });

describe('SDK schema of lines.picker (ca 1)', () => {
  it('accepts the fixture: create and edit forms with a picker', () => {
    expect(moduleManifestSchema.safeParse(cartModule).success).toBe(true);
    expect(() => validateModuleManifest(cartModule)).not.toThrow();
    expect(() =>
      createModuleRegistry([...platformModules, auxModule, cartModule]),
    ).not.toThrow();
  });

  it.each([
    ['an unknown picker key', { extra: true }],
    ['a column without field', { columns: [{ kind: 'text' }] }],
    ['an empty query name', { query: '' }],
    [
      'a status value without tone',
      { status: { field: 'stock', values: { low: { key: 'inventory.low' } } } },
    ],
  ])('rejects %s', (_name, change) => {
    const manifest = withPicker((picker) => {
      Object.assign(picker, change);
    });
    expect(moduleManifestSchema.safeParse(manifest).success).toBe(false);
  });
});

describe('validator of lines.picker (ca 1, module-manifest.md §3.9)', () => {
  it.each<[string, (picker: Picker, lines: Lines) => void, RegExp]>([
    [
      'an input outside the line fields',
      (picker) => {
        picker.input = 'missing';
      },
      problem(`${PICKER}.input`, 'requires a ref field of the line'),
    ],
    [
      'an input bound to a column that is not a ref',
      (picker) => {
        picker.input = 'unitPrice';
        picker.quantityInput = 'quantity';
      },
      problem(`${PICKER}.input`, 'requires a ref field of the line'),
    ],
    [
      'a quantity outside the line fields',
      (picker) => {
        picker.quantityInput = 'missing';
      },
      problem(`${PICKER}.quantityInput`, 'requires an int field of the line'),
    ],
    [
      'a quantity bound to a money column',
      (picker) => {
        picker.quantityInput = 'unitPrice';
      },
      problem(`${PICKER}.quantityInput`, 'requires an int field of the line'),
    ],
    [
      'a quantity that is the picked input',
      (picker) => {
        picker.quantityInput = 'itemId';
      },
      problem(`${PICKER}.quantityInput`, 'requires an int field of the line'),
    ],
    [
      'a query of another module',
      (picker) => {
        picker.query = 'aux_sample.levels';
      },
      problem(`${PICKER}.query`, 'requires a query of the module'),
    ],
    [
      'a list query',
      (picker) => {
        picker.query = 'cart_sample.items';
      },
      problem(`${PICKER}.query`, 'requires a query of the module'),
    ],
    [
      'four columns',
      (picker) => {
        picker.columns = [...picker.columns, { field: 'stock', kind: 'text' }];
      },
      problem(`${PICKER}.columns`, 'at most 3'),
    ],
    [
      'a column shown twice',
      (picker) => {
        picker.columns = [
          { field: 'sku', kind: 'code' },
          { field: 'sku', kind: 'text' },
        ];
      },
      problem(`${PICKER}.columns.sku`, 'duplicate field'),
    ],
    [
      'a column kind outside text, code, int, money',
      (picker) => {
        picker.columns = [{ field: 'sku', kind: 'date' }];
      },
      problem(`${PICKER}.columns.sku`, 'unknown kind date'),
    ],
    [
      'a column the output values lack',
      (picker) => {
        picker.columns = [{ field: 'cost', kind: 'money' }];
      },
      problem(`${PICKER}.columns.cost`, 'output values lack cost'),
    ],
    [
      'a status field the output values lack',
      (picker) => {
        if (picker.status) picker.status.field = 'level';
      },
      problem(`${PICKER}.status.field`, 'output values lack level'),
    ],
    [
      'a status without values',
      (picker) => {
        if (picker.status) picker.status.values = {};
      },
      problem(`${PICKER}.status.values`, 'required'),
    ],
    [
      'a status tone outside warning and danger',
      (picker) => {
        if (picker.status)
          picker.status.values = {
            low: { key: 'inventory.low', tone: 'info' },
          };
      },
      problem(`${PICKER}.status.values.low`, 'unknown tone info'),
    ],
    ...(['title', 'hint', 'picked', 'submit'] as const).map(
      (key): [string, (picker: Picker) => void, RegExp] => [
        `keys without ${key}`,
        (picker) => {
          Reflect.deleteProperty(picker.keys, key);
        },
        problem(`${PICKER}.keys.${key}`, 'required'),
      ],
    ),
    [
      'keys with emptyBody and no empty',
      (picker) => {
        delete picker.keys.empty;
      },
      problem(`${PICKER}.keys.emptyBody`, 'requires empty'),
    ],
  ])('rejects %s', (_name, change, expected) => {
    expect(validate(withPicker(change))).toThrow(expected);
  });

  it.each<[string, Parameters<typeof pickQuery>[0], string]>([
    [
      'a query under another permission',
      { permission: 'cart_sample.edit' },
      'requires permission cart_sample.view',
    ],
    [
      'an input with another property',
      { input: pickInput.extend({ all: z.boolean().optional() }) },
      'input must be { q?, cursor?, limit? }',
    ],
    [
      'an input with a required q',
      { input: z.strictObject({ q: z.string() }) },
      'input must be { q?, cursor?, limit? }',
    ],
    [
      'an input whose limit is a string',
      { input: z.strictObject({ limit: z.string().optional() }) },
      'input must be { q?, cursor?, limit? }',
    ],
    [
      'an output without nextCursor',
      { output: z.object({ items: z.array(item()) }) },
      'output must be { items: { id, title, values }[], nextCursor }',
    ],
    [
      'an output whose items lack a title',
      {
        output: z.object({
          items: z.array(z.object({ id: z.uuid(), values: z.object({}) })),
          nextCursor: z.string().nullable(),
        }),
      },
      'output must be { items: { id, title, values }[], nextCursor }',
    ],
    [
      'an output whose id is not a uuid',
      {
        output: z.object({
          items: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              values: z.object({}),
            }),
          ),
          nextCursor: z.string().nullable(),
        }),
      },
      'output must be { items: { id, title, values }[], nextCursor }',
    ],
    [
      'an output whose values are a string',
      {
        output: z.object({
          items: z.array(item(z.string())),
          nextCursor: z.string().nullable(),
        }),
      },
      'output must be { items: { id, title, values }[], nextCursor }',
    ],
  ])('rejects %s', (_name, overrides, detail) => {
    expect(validate(withQuery(pickQuery(overrides)))).toThrow(
      problem(`${PICKER}.query`, detail),
    );
  });

  it('accepts values as a record (no declared property to check)', () => {
    const query = pickQuery({
      output: z.object({
        items: z.array(
          item(
            z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
          ),
        ),
        nextCursor: z.string().nullable(),
      }),
    });
    expect(validate(withQuery(query))).not.toThrow();
  });

  it('accepts no column, no status and the four required keys only', () => {
    const manifest = withPicker((picker) => {
      picker.columns = [];
      delete picker.status;
      delete picker.keys.empty;
      delete picker.keys.emptyBody;
    });
    expect(validate(manifest)).not.toThrow();
  });

  it('rejects a picker on value lines (§6.7)', () => {
    const view = {
      entity: 'cart_sample.cart',
      permission: 'cart_sample.view',
      form: {
        mode: 'action' as const,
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
          picker: {
            input: 'name',
            quantityInput: 'count',
            query: 'cart_sample.pick_items',
            columns: [],
            keys: {},
          },
        },
      },
    };
    expect(
      adminPickerProblems(
        view,
        { input: z.object({ cartId: z.uuid() }) },
        { columns: undefined, query: undefined },
      ),
    ).toEqual([
      [
        'admin.views.form.cart_sample.cart.action.tags.lines.picker',
        'requires table lines',
      ],
    ]);
  });
});

const owner = {
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'owner' as const,
  permissions: new Set(['cart_sample.view', 'cart_sample.edit']),
};
const project = (manifest: ModuleManifest = cartModule) => {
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

describe('workspace metadata of lines.picker (ca 1)', () => {
  it('carries the picker as declared on table lines', () => {
    const forms = project().filter((view) => view.kind === 'form');
    const create = forms.find((view) => view.formMode === 'create');
    expect(create?.form?.lines?.picker).toEqual({
      input: 'itemId',
      quantityInput: 'quantity',
      query: 'cart_sample.pick_items',
      columns: [
        { field: 'sku', kind: 'code' },
        { field: 'price', kind: 'money' },
        {
          field: 'available',
          kind: 'int',
          labelKey: 'inventory.available_short',
        },
      ],
      status: {
        field: 'stock',
        values: {
          low: { key: 'inventory.low', tone: 'warning' },
          out: { key: 'inventory.out', tone: 'danger' },
        },
      },
      keys: {
        title: 'orders.pick_items',
        hint: 'orders.pick_none',
        picked: 'orders.picked',
        submit: 'orders.pick_submit',
        empty: 'catalog.empty',
        emptyBody: 'catalog.empty_body',
      },
    });
  });

  it('has no picker key on lines declared without one', () => {
    const forms = project(withPicker(() => undefined, {})).filter(
      (view) => view.kind === 'form',
    );
    expect(
      forms.find((view) => view.formMode === 'edit')?.form?.lines,
    ).not.toHaveProperty('picker');
  });
});

describe('copy of lines.picker (ca 1, module-manifest.md §3.9)', () => {
  const copy = {
    'p.title': 'Chọn hàng',
    'p.hint': 'Chạm để chọn',
    'p.picked': 'Đã chọn {n}',
    'p.submit': 'Thêm {n} món',
    'p.empty': 'Chưa có hàng',
    'p.slot': 'Còn {n}',
    'p.amount': 'Thêm {amount}',
    'p.label': 'có thể bán',
  };
  const keyed = (keys: Partial<Picker['keys']>, extra: Partial<Picker> = {}) =>
    withPicker((picker) => {
      picker.keys = {
        title: 'p.title',
        hint: 'p.hint',
        picked: 'p.picked',
        submit: 'p.submit',
        ...keys,
      };
      picker.columns = [{ field: 'sku', kind: 'code' }];
      delete picker.status;
      Object.assign(picker, extra);
    });
  const problems = (manifest: ModuleManifest) =>
    formCopyProblems(manifest, copy).filter(([path]) =>
      path.startsWith(PICKER),
    );

  it('accepts {n} in picked and submit and no placeholder elsewhere', () => {
    expect(problems(keyed({ empty: 'p.empty' }))).toEqual([]);
  });

  it.each([
    ['title', { title: 'p.slot' }],
    ['hint', { hint: 'p.slot' }],
    ['empty', { empty: 'p.slot' }],
  ])('rejects a placeholder in keys.%s', (key, keys) => {
    expect(problems(keyed(keys))).toEqual([
      [`${PICKER}.keys.${key}`, 'placeholder {n} not allowed'],
    ]);
  });

  it('rejects another placeholder in keys.submit', () => {
    expect(problems(keyed({ submit: 'p.amount' }))).toEqual([
      [`${PICKER}.keys.submit`, 'placeholder {amount} not allowed'],
    ]);
  });

  it('rejects a key missing from copy, a column label and a status label', () => {
    expect(
      problems(
        keyed(
          { emptyBody: 'p.gone' },
          {
            columns: [{ field: 'sku', kind: 'code', labelKey: 'p.slot' }],
            status: {
              field: 'stock',
              values: { out: { key: 'p.none', tone: 'danger' } },
            },
          },
        ),
      ),
    ).toEqual([
      [`${PICKER}.keys.emptyBody`, 'unknown copy key p.gone'],
      [`${PICKER}.columns.sku.labelKey`, 'placeholder {n} not allowed'],
      [`${PICKER}.status.values.out.key`, 'unknown copy key p.none'],
    ]);
  });

  it('accepts the fixture against the approved copy (copy/vi.md)', () => {
    expect(formCopyProblems(cartModule, vi)).toEqual([]);
  });
});

describe('contract-check of lines.picker (ca 11, ADR-026 §6.6 "Chọn hàng")', () => {
  const snapshot = (edit: (picker: Picker, lines: Lines) => void) =>
    snapshotModule(withPicker(edit));
  const base = snapshot(() => undefined);
  const without = snapshotModule(
    variant((views) => {
      delete views[EDIT]?.form?.lines?.picker;
      delete views[CREATE]?.form?.lines?.picker;
    }),
  );

  it('adding a picker is minor, removing it is major', () => {
    expect(contractChange(without, base)).toBe('minor');
    expect(contractChange(base, without)).toBe('major');
  });

  it.each<[string, (picker: Picker) => void]>([
    [
      'columns',
      (picker) => {
        picker.columns = [{ field: 'sku', kind: 'text' }];
      },
    ],
    [
      'status',
      (picker) => {
        delete picker.status;
      },
    ],
    [
      'keys',
      (picker) => {
        picker.keys.title = 'orders.add_item';
      },
    ],
  ])('changing picker.%s is minor', (_key, change) => {
    const changed = snapshot(change);
    expect(changed.contractHash).not.toBe(base.contractHash);
    expect(contractChange(base, changed)).toBe('minor');
  });

  it.each<[string, (picker: Picker) => void]>([
    [
      'input',
      (picker) => {
        picker.input = 'other';
      },
    ],
    [
      'quantityInput',
      (picker) => {
        picker.quantityInput = 'unitPrice';
      },
    ],
    [
      'query',
      (picker) => {
        picker.query = 'cart_sample.pick_other';
      },
    ],
  ])('changing picker.%s is major', (_key, change) => {
    expect(contractChange(base, snapshot(change))).toBe('major');
  });
});
