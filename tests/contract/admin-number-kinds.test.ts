// K01-P1: money, whole numbers and Có/Không on the generated admin
// (ADR-026 §7, ADR-019 §5) on a neutral fixture. Pure: validator, metadata
// projection, query input schema and the shared number/money formatter.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { describeJsonProperty } from '../../packages/sdk/src/admin-form.js';
import { defineCommand } from '../../packages/sdk/src/command.js';
import {
  defineModule,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { collectionInputSchema } from '../../packages/sdk/src/collection-schema.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import {
  formatMoney,
  formatWholeNumber,
  parseWholeNumber,
} from '../../packages/ui/src/whole-number.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Columns = ModuleManifest['tables'][string]['columns'];
const command = (name: string, input: z.ZodType) =>
  defineCommand({
    name,
    permission: 'stock_sample.edit',
    input,
    output: z.object({ itemId: z.uuid() }),
    sources: ['admin', 'agent'],
    visibility: 'public',
    agent: 'propose',
    risk: 'write',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler: () => Promise.resolve({ itemId: crypto.randomUUID() }),
  });
const values = {
  name: z.string().min(1).max(80),
  price: z.number().int().min(0),
  stock: z.number().int().nullable().optional(),
  tracked: z.boolean().optional(),
};
const createItem = command('stock_sample.create_item', z.strictObject(values));
const updateItem = command(
  'stock_sample.update_item',
  z.strictObject({
    itemId: z.uuid(),
    ...values,
    name: values.name.optional(),
    price: values.price.optional(),
    // Wrong wire types for the negative cases below.
    priceText: z.string().optional(),
    stockDecimal: z.number().optional(),
    trackedText: z.string().optional(),
    availableCount: z.number().int().optional(),
  }),
);
const columns: Columns = {
  id: { kind: 'id' },
  name: { kind: 'text', labelKey: 'admin.demo.retail.products.name' },
  price: { kind: 'money', labelKey: 'admin.demo.retail.products.price' },
  stock: { kind: 'int', labelKey: 'admin.demo.retail.products.stock' },
  tracked: { kind: 'bool', labelKey: 'admin.demo.retail.products.selling' },
  available: {
    kind: 'int',
    labelKey: 'inventory.field.available',
    derived: true,
  },
  place: { kind: 'address' },
  extra: { kind: 'json' },
};
const fields = ['name', 'price', 'stock', 'tracked', 'available'];
const bindings = {
  name: 'name',
  price: 'price',
  stock: 'stock',
  tracked: 'tracked',
};
const list: View = {
  entity: 'stock_sample.item',
  kind: 'list',
  permission: 'stock_sample.view',
  query: 'stock_sample.items',
  columns: fields,
  filters: ['price', 'stock', 'tracked', 'available'],
  namedFilters: ['out'],
};
const detail: View = { ...list, kind: 'detail', filters: [] };
delete detail.namedFilters;
const createView: View = {
  entity: 'stock_sample.item',
  kind: 'form',
  permission: 'stock_sample.view',
  command: 'stock_sample.create_item',
  fields: Object.keys(bindings),
  form: { mode: 'create', bindings, idOutput: 'itemId' },
};
const editView: View = {
  entity: 'stock_sample.item',
  kind: 'form',
  permission: 'stock_sample.view',
  command: 'stock_sample.update_item',
  query: 'stock_sample.items',
  fields: Object.keys(bindings),
  form: { mode: 'edit', bindings, idInput: 'itemId', idOutput: 'itemId' },
};
const items = defineCollectionQuery({
  name: 'stock_sample.items',
  entity: 'stock_sample.item',
  permission: 'stock_sample.view',
  fields: [...fields, 'place', 'extra'],
  filters: ['price', 'stock', 'tracked', 'available'],
  sorts: ['name', 'price', 'stock', 'available'],
  defaultSort: { field: 'name', dir: 'asc' },
  namedFilters: {
    // ADR-026 §7: a derived column is compared to a constant like any column.
    out: {
      labelKey: 'inventory.out',
      filter: { available: { lte: 0 }, tracked: { eq: true } },
      markRows: true,
    },
  },
});
const fixture = (
  views: View[] = [list, detail, createView, editView],
  tableColumns: Columns = columns,
  commands: (typeof createItem)[] = [createItem, updateItem],
) =>
  ({
    id: 'stock_sample',
    version: '1.0.0',
    labelKey: 'admin.demo.retail.products',
    dependsOn: {},
    permissions: ['view', 'edit'].map((key) => ({
      key: `stock_sample.${key}`,
      labelKey: 'admin.list',
    })),
    tables: {
      item: {
        labelKey: 'admin.demo.retail.products',
        titleField: 'name',
        columns: tableColumns,
      },
    },
    queries: [items],
    commands,
    events: [],
    migrations: './migrations',
    admin: { views },
  }) satisfies ModuleManifest;
const rejects = (manifest: unknown, pattern: RegExp) => {
  expect(() => validateModuleManifest(manifest)).toThrow(pattern);
};
const owner = {
  kind: 'user' as const,
  accountId: crypto.randomUUID(),
  role: 'owner' as const,
  permissions: new Set(['stock_sample.view', 'stock_sample.edit']),
};

describe('K01-P1 AC1 · allowlist ADR-019 §5 plus int, money, bool', () => {
  it('accepts int, money and bool in list, detail, create and edit forms', () => {
    expect(() => validateModuleManifest(fixture())).not.toThrow();
  });

  it.each(['address', 'json'] as const)(
    'still rejects %s shown on list, detail and form, naming view, field and kind',
    (kind) => {
      const field = kind === 'address' ? 'place' : 'extra';
      rejects(
        fixture([{ ...list, columns: [...fields, field] }]),
        new RegExp(
          `admin\\.views\\.list\\.${field}: unsupported admin kind ${kind}`,
        ),
      );
      rejects(
        fixture([{ ...detail, columns: [...fields, field] }]),
        new RegExp(
          `admin\\.views\\.detail\\.${field}: unsupported admin kind ${kind}`,
        ),
      );
      rejects(
        fixture([
          {
            ...editView,
            fields: [...Object.keys(bindings), 'priceText'],
            form: {
              ...editView.form,
              bindings: { ...bindings, priceText: field },
            } as View['form'],
          },
        ]),
        new RegExp(`bindings\\.priceText: unsupported admin kind ${kind}`),
      );
    },
  );

  it('requires an integer input for int and money and a boolean for bool', () => {
    // The wrong-typed input takes the column's place in the form.
    const edit = (input: string, column: string) => {
      const rest = Object.fromEntries(
        Object.entries(bindings).filter(([, target]) => target !== column),
      );
      return fixture([
        {
          ...editView,
          fields: [...Object.keys(rest), input],
          form: {
            ...editView.form,
            bindings: { ...rest, [input]: column },
          } as View['form'],
        },
      ]);
    };
    rejects(
      edit('priceText', 'price'),
      /bindings\.priceText: input type incompatible with money/,
    );
    rejects(
      edit('stockDecimal', 'stock'),
      /bindings\.stockDecimal: input type incompatible with int/,
    );
    rejects(
      edit('trackedText', 'tracked'),
      /bindings\.trackedText: input type incompatible with bool/,
    );
  });
});

describe('K01-P1 AC6 · derived columns are read-only everywhere (ADR-026 §3.1, §7)', () => {
  it('rejects a derived column as a form target', () => {
    rejects(
      fixture([
        {
          ...editView,
          fields: [...Object.keys(bindings), 'availableCount'],
          form: {
            ...editView.form,
            bindings: { ...bindings, availableCount: 'available' },
          } as View['form'],
        },
      ]),
      /bindings\.availableCount: derived column available/,
    );
  });

  it('marks derived and readOnly columns read-only in metadata, keeps them filterable', () => {
    const schema = workspaceSchema([fixture()], owner);
    workspaceSchemaOutput.parse(schema);
    const views = schema.modules[0]?.views ?? [];
    const listMeta = views.find((view) => view.kind === 'list');
    expect(listMeta?.columns).toEqual([
      expect.objectContaining({ field: 'name', kind: 'text' }),
      expect.objectContaining({ field: 'price', kind: 'money' }),
      expect.objectContaining({ field: 'stock', kind: 'int' }),
      expect.objectContaining({ field: 'tracked', kind: 'bool' }),
      {
        field: 'available',
        kind: 'int',
        labelKey: 'inventory.field.available',
        readOnly: true,
      },
    ]);
    expect(
      listMeta?.columns
        ?.filter((column) => column.readOnly)
        .map((c) => c.field),
    ).toEqual(['available']);
    expect(listMeta?.filters?.map(({ field, kind }) => [field, kind])).toEqual([
      ['price', 'money'],
      ['stock', 'int'],
      ['tracked', 'bool'],
      ['available', 'int'],
    ]);
    expect(Object.keys(listMeta?.namedFilters ?? {})).toEqual(['out']);
    // Forms carry int, money and bool fields; the derived column is absent.
    for (const mode of ['create', 'edit'])
      expect(
        views
          .find((view) => view.kind === 'form' && view.formMode === mode)
          ?.form?.fields.map(({ input, kind }) => [input, kind]),
      ).toEqual([
        ['name', 'text'],
        ['price', 'money'],
        ['stock', 'int'],
        ['tracked', 'bool'],
      ]);
  });
});

describe('K01-S05 · signed whole-number inputs', () => {
  const signedInput = z.strictObject({
    delta: z.number().int().min(-1000).max(1000).optional(),
    count: z.number().int().min(0).optional(),
    note: z.number().int().optional(),
  });
  const signedCommand = command('stock_sample.set_delta', signedInput);
  const signedCreate: View = {
    entity: 'stock_sample.item',
    kind: 'form',
    permission: 'stock_sample.view',
    command: 'stock_sample.set_delta',
    fields: ['delta', 'count', 'note'],
    form: {
      mode: 'create',
      bindings: { delta: 'delta', count: 'count', note: 'note' },
      idOutput: 'itemId',
    },
  };
  const signedColumns: Columns = {
    ...columns,
    delta: { kind: 'int', labelKey: 'inventory.ledger.change' },
    count: { kind: 'int' },
    note: { kind: 'int' },
  };
  const signedManifest = fixture(
    [list, detail, signedCreate, editView],
    signedColumns,
    [createItem, updateItem, signedCommand],
  );

  it('reports minimum across anyOf branches', () => {
    expect(
      describeJsonProperty({
        anyOf: [
          { type: 'number', minimum: 2 },
          { type: 'number', minimum: -5 },
        ],
      }).minimum,
    ).toBe(-5);
  });

  it('marks signed only for an int with an explicit negative minimum', () => {
    const schema = workspaceSchema([defineModule(signedManifest)], owner);
    const create = workspaceSchemaOutput
      .parse(schema)
      .modules[0]?.views.find((view) => view.formMode === 'create');
    expect(
      create?.form?.fields.map(({ input, signed }) => [input, signed]),
    ).toEqual([
      ['delta', true],
      ['count', undefined],
      ['note', undefined],
    ]);
  });
});

describe('K01-P1 AC5 · query input for int, money and bool filters and sorts', () => {
  const definition = items.collection;
  if (!definition) throw new Error('fixture query has no collection');
  const schema = collectionInputSchema(definition, columns);
  it('accepts eq, gt, gte, lt, lte, isNull on int/money and eq on bool', () => {
    for (const operator of ['eq', 'gt', 'gte', 'lt', 'lte'])
      for (const field of ['price', 'stock', 'available'])
        expect(
          schema.safeParse({ filter: { [field]: { [operator]: 1250000 } } })
            .success,
        ).toBe(true);
    expect(
      schema.safeParse({ filter: { stock: { isNull: true } } }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ filter: { tracked: { eq: false } } }).success,
    ).toBe(true);
    for (const field of ['price', 'stock', 'available'])
      expect(schema.safeParse({ sort: { field, dir: 'desc' } }).success).toBe(
        true,
      );
  });
  it('rejects decimals, text values and range operators on bool', () => {
    expect(schema.safeParse({ filter: { price: { eq: 12.5 } } }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ filter: { price: { eq: '1250000' } } }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ filter: { tracked: { gt: true } } }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ filter: { tracked: { isNull: true } } }).success,
    ).toBe(false);
  });
});

describe('K01-P1 AC2, AC3 · shared number and money format (flow C05 KP0)', () => {
  it('formats whole numbers with dots and money with a no-break space and ₫', () => {
    expect(formatWholeNumber(1096)).toBe('1.096');
    expect(formatWholeNumber(0)).toBe('0');
    expect(formatWholeNumber(999)).toBe('999');
    expect(formatWholeNumber(-1250000)).toBe('-1.250.000');
    expect(formatMoney(1250000)).toBe('1.250.000\u00a0₫');
    expect(formatMoney(Number.MAX_SAFE_INTEGER)).toBe(
      '9.007.199.254.740.991\u00a0₫',
    );
  });
  it.each([
    ['1250000', 1250000],
    ['1.250.000', 1250000],
    [' 1 250 000 ', 1250000],
    ['0', 0],
    ['096', 96],
    ['', null],
    ['   ', null],
  ])('reads %j as %j', (text, value) => {
    expect(parseWholeNumber(text)).toEqual({ ok: true, value });
    expect(parseWholeNumber(text, { money: true })).toEqual({
      ok: true,
      value,
    });
  });
  it('accepts a trailing ₫ only for money', () => {
    expect(parseWholeNumber('1.250.000 ₫', { money: true })).toEqual({
      ok: true,
      value: 1250000,
    });
    expect(parseWholeNumber('1.250.000 ₫')).toEqual({ ok: false });
  });
  it('reads a leading minus only with allowNegative; -0 is 0', () => {
    expect(parseWholeNumber('-2', { allowNegative: true })).toEqual({
      ok: true,
      value: -2,
    });
    expect(parseWholeNumber('−2', { allowNegative: true })).toEqual({
      ok: true,
      value: -2,
    });
    expect(parseWholeNumber('-1.000', { allowNegative: true })).toEqual({
      ok: true,
      value: -1000,
    });
    expect(parseWholeNumber('-2')).toEqual({ ok: false });
    expect(parseWholeNumber('-0', { allowNegative: true })).toEqual({
      ok: true,
      value: 0,
    });
  });
  it.each([
    'abc',
    '12a',
    '1,5',
    '1.5',
    '1.25.000',
    '1250.000.0',
    '-5',
    '+5',
    '1e6',
    '0x10',
    '12.500,50',
    '9.007.199.254.740.992',
  ])('rejects %j', (text) => {
    expect(parseWholeNumber(text)).toEqual({ ok: false });
    expect(parseWholeNumber(text, { money: true })).toEqual({ ok: false });
  });
});
