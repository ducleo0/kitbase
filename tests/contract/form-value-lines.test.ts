// K01-S02: value lines, `text_list`, `quote.notices` and `placement` on a
// neutral fixture (ADR-026 §6.6, §6.7; module-manifest.md §3.8).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
  defineQuery,
} from '../../packages/sdk/src/index.js';
import {
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { adminFormProblems } from '../../packages/sdk/src/admin-form.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
type Lines = NonNullable<Form['lines']>;

const group = z.strictObject({
  name: z.string().max(200),
  values: z.array(z.string().max(200)).min(1),
});
const setInput = z.strictObject({
  itemId: z.uuid(),
  groups: z.array(group).max(2),
});
const command = (name: string, input: z.ZodType) =>
  defineCommand({
    name,
    permission: 'tag_sample.edit',
    input,
    output: z.object({ itemId: z.uuid() }),
    sources: ['admin'],
    visibility: 'public',
    agent: 'propose',
    risk: 'write',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler: () => Promise.resolve({ itemId: crypto.randomUUID() }),
  });
const setTags = command('tag_sample.set_tags', setInput);
const listItems = defineCollectionQuery({
  name: 'tag_sample.list_items',
  entity: 'tag_sample.item',
  permission: 'tag_sample.view',
  fields: ['name', 'mode'],
  search: true,
});
const read = (
  name: string,
  input: z.ZodType,
  output: z.ZodType,
  permission = 'tag_sample.edit',
) =>
  defineQuery({
    name,
    permission,
    input,
    output,
    handler: () => Promise.reject(new Error('fixture')),
  });
const groupsOutput = z.object({
  groups: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
});
const getTags = read(
  'tag_sample.get_tags',
  z.object({ itemId: z.uuid() }),
  groupsOutput,
);
const quoteOutput = z.object({
  values: z.object({}),
  lines: z.array(z.object({ values: z.object({}) })),
  issues: z.array(z.object({ code: z.string(), field: z.string() })),
  notices: z.array(
    z.object({
      key: z.string(),
      params: z
        .record(z.string(), z.union([z.string(), z.number()]))
        .optional(),
    }),
  ),
});
const quoteTags = read(
  'tag_sample.quote_tags',
  z.object({
    itemId: z.uuid(),
    groups: z.array(
      z.object({ name: z.string(), values: z.array(z.string()) }),
    ),
  }),
  quoteOutput,
);
const lines: Lines = {
  input: 'groups',
  fields: ['name', 'values'],
  min: 0,
  max: 2,
  labels: { name: 'tag.name', values: 'tag.values' },
  hints: { name: 'tag.name_hint', values: 'tag.values_hint' },
  keys: {
    line: 'tag.legend',
    add: 'tag.add',
    remove: 'tag.remove',
    value: 'tag.value',
    addValue: 'tag.add_value',
    removeValue: 'tag.remove_value',
    savedHint: 'tag.saved_hint',
  },
  query: 'tag_sample.get_tags',
};
const FORM = 2;
const baseViews: View[] = [
  {
    entity: 'tag_sample.item',
    permission: 'tag_sample.view',
    query: listItems.name,
    kind: 'list',
    columns: ['name'],
  },
  {
    entity: 'tag_sample.item',
    permission: 'tag_sample.view',
    query: listItems.name,
    kind: 'detail',
    columns: ['name', 'mode'],
  },
  {
    entity: 'tag_sample.item',
    permission: 'tag_sample.edit',
    kind: 'form',
    command: setTags.name,
    fields: [],
    form: {
      mode: 'action',
      key: 'tags',
      labelKey: 'tag.edit',
      placement: 'menu',
      availableWhen: { field: 'mode', in: ['tagged'] },
      bindings: {},
      idInput: 'itemId',
      idOutput: 'itemId',
      lines,
      quote: quoteTags.name,
    },
  },
];
const fixture = (
  edit: (views: View[]) => void = () => undefined,
  extra: Partial<Pick<ModuleManifest, 'commands' | 'queries'>> = {},
): ModuleManifest => {
  const views = structuredClone(baseViews);
  edit(views);
  return defineModule({
    id: 'tag_sample',
    version: '1.0.0',
    labelKey: 'tag.module',
    dependsOn: {},
    permissions: [
      { key: 'tag_sample.view', labelKey: 'tag.view' },
      { key: 'tag_sample.edit', labelKey: 'tag.edit' },
    ],
    tables: {
      item: {
        labelKey: 'tag.item',
        titleField: 'name',
        columns: {
          workspace_id: { kind: 'id' },
          id: { kind: 'id' },
          name: { kind: 'text', labelKey: 'tag.name', searchable: true },
          mode: {
            kind: 'enum',
            enumValues: ['plain', 'tagged'],
            readOnly: true,
            derived: true,
          },
        },
      },
    },
    commands: [setTags],
    queries: [listItems, getTags, quoteTags],
    events: [],
    migrations: '../migrations',
    ...extra,
    admin: { views },
  });
};
const formOf = (views: View[]): Form => {
  const form = views[FORM]?.form;
  if (!form) throw new Error('no form');
  return form;
};
const linesOf = (views: View[]): Lines => {
  const declared = formOf(views).lines;
  if (!declared) throw new Error('no lines');
  return declared;
};

describe('value lines validator (module-manifest.md §3.8)', () => {
  it('accepts the fixture and the catalog Thuộc tính form shape', () => {
    expect(() => validateModuleManifest(fixture())).not.toThrow();
  });

  it.each<[string, (views: View[]) => void, RegExp]>([
    [
      'a table key on value lines',
      (views) => {
        linesOf(views).parentColumn = 'id';
      },
      /lines\.parentColumn: not allowed on value lines/,
    ],
    [
      'value lines on an edit form',
      (views) => {
        const form = formOf(views);
        form.mode = 'edit';
        delete form.availableWhen;
        delete form.placement;
        delete form.key;
        delete form.labelKey;
        views[FORM] = { ...views[FORM], query: listItems.name } as View;
      },
      /lines: value lines require action form/,
    ],
    [
      'an empty field list',
      (views) => {
        linesOf(views).fields = [];
        linesOf(views).labels = {};
        linesOf(views).hints = {};
      },
      /lines\.fields: required/,
    ],
    [
      'a repeated field',
      (views) => {
        linesOf(views).fields = ['name', 'values', 'name'];
      },
      /lines\.fields\.name: duplicate field/,
    ],
    [
      'a field outside the element',
      (views) => {
        linesOf(views).fields = ['name', 'values', 'colour'];
      },
      /lines\.fields\.colour: unknown element property/,
    ],
    [
      'labels missing a field',
      (views) => {
        linesOf(views).labels = { name: 'tag.name' };
      },
      /lines\.labels\.values: required/,
    ],
    [
      'a hint outside fields',
      (views) => {
        linesOf(views).hints = { colour: 'tag.name_hint' };
      },
      /lines\.hints\.colour: unknown field/,
    ],
    [
      'no line title',
      (views) => {
        const declared = linesOf(views);
        declared.keys = { ...declared.keys, line: undefined };
      },
      /lines\.keys\.line: required/,
    ],
    [
      'a text_list without its keys',
      (views) => {
        const declared = linesOf(views);
        declared.keys = { ...declared.keys, savedHint: undefined };
      },
      /lines\.keys\.savedHint: required/,
    ],
    [
      'a list query',
      (views) => {
        linesOf(views).query = listItems.name;
      },
      /lines\.query: requires a query of the module/,
    ],
    [
      'max above the input maxItems',
      (views) => {
        linesOf(views).max = 3;
      },
      /lines\.max: exceeds input maxItems/,
    ],
    [
      'placement with tone',
      (views) => {
        const form = formOf(views);
        form.tone = 'danger';
        form.bodyKey = 'tag.body';
      },
      /placement: not with tone/,
    ],
  ])('rejects %s', (_case, edit, error) => {
    expect(() => validateModuleManifest(fixture(edit))).toThrow(error);
  });

  it.each<
    [string, Partial<Pick<ModuleManifest, 'commands' | 'queries'>>, RegExp]
  >([
    [
      'a number in the element',
      {
        commands: [
          command(
            'tag_sample.set_tags',
            z.strictObject({
              itemId: z.uuid(),
              groups: z
                .array(
                  z.strictObject({
                    name: z.number().int(),
                    values: z.array(z.string()),
                  }),
                )
                .max(2),
            }),
          ),
        ],
      },
      /lines\.fields\.name: value lines take text or text_list/,
    ],
    [
      'two text lists',
      {
        commands: [
          command(
            'tag_sample.set_tags',
            z.strictObject({
              itemId: z.uuid(),
              groups: z
                .array(
                  z.strictObject({
                    name: z.array(z.string()),
                    values: z.array(z.string()),
                  }),
                )
                .max(2),
            }),
          ),
        ],
      },
      /lines\.fields\.values: one text_list per line/,
    ],
    [
      'a required element input not bound',
      {
        commands: [
          command(
            'tag_sample.set_tags',
            z.strictObject({
              itemId: z.uuid(),
              groups: z.array(group.extend({ note: z.string() })).max(2),
            }),
          ),
        ],
      },
      /lines\.fields\.note: required input not bound/,
    ],
    [
      'a query under another key',
      {
        queries: [
          listItems,
          read(
            'tag_sample.get_tags',
            z.object({ itemId: z.uuid() }),
            groupsOutput,
            'tag_sample.view',
          ),
          quoteTags,
        ],
      },
      /lines\.query: requires permission tag_sample\.edit/,
    ],
    [
      'a query without the id input',
      {
        queries: [
          listItems,
          read('tag_sample.get_tags', z.object({}), groupsOutput),
          quoteTags,
        ],
      },
      /lines\.query: input lacks itemId/,
    ],
    [
      'a query without the array',
      {
        queries: [
          listItems,
          read(
            'tag_sample.get_tags',
            z.object({ itemId: z.uuid() }),
            z.object({ items: z.array(z.string()) }),
          ),
          quoteTags,
        ],
      },
      /lines\.query: output lacks groups/,
    ],
    [
      'a query field of another type',
      {
        queries: [
          listItems,
          read(
            'tag_sample.get_tags',
            z.object({ itemId: z.uuid() }),
            z.object({
              groups: z.array(
                z.object({ name: z.string(), values: z.string() }),
              ),
            }),
          ),
          quoteTags,
        ],
      },
      /lines\.query\.values: type differs from command/,
    ],
    [
      'a quote without the id input (action forms too)',
      {
        queries: [
          listItems,
          getTags,
          read(
            'tag_sample.quote_tags',
            z.object({ groups: z.array(group) }),
            quoteOutput,
          ),
        ],
      },
      /action\.tags\.quote: input lacks itemId/,
    ],
    [
      'notices of another shape',
      {
        queries: [
          listItems,
          getTags,
          read(
            'tag_sample.quote_tags',
            z.object({ itemId: z.uuid(), groups: z.array(group) }),
            quoteOutput.extend({ notices: z.array(z.string()) }),
          ),
        ],
      },
      /quote: output notices must be \{ key, params\? \}\[\]/,
    ],
  ])('rejects %s', (_case, extra, error) => {
    expect(() =>
      validateModuleManifest(fixture(() => undefined, extra)),
    ).toThrow(error);
  });
});

describe('placement (ADR-026 §6.7, §6.8 D)', () => {
  // module-manifest.md §3.9 opens placement to edit forms and replaces the
  // §3.8 string `requires action form` (K01-P6).
  it('requires an action, edit or parent form', () => {
    const view = {
      entity: 'tag_sample.item',
      form: {
        mode: 'create' as const,
        placement: 'menu' as const,
        bindings: {},
        idOutput: 'itemId',
      },
    };
    expect(adminFormProblems(view, {}, setTags, undefined)).toContainEqual([
      'admin.views.form.tag_sample.item.create.placement',
      'requires action, edit or parent form',
    ]);
  });
});

describe('value lines copy (module-manifest.md §3.8)', () => {
  const copy: Record<string, string> = {
    'tag.name': 'Tên',
    'tag.values': 'Giá trị',
    'tag.name_hint': 'Ví dụ Màu.',
    'tag.values_hint': 'Gõ dấu phẩy để tách.',
    'tag.legend': 'Nhóm {n}',
    'tag.add': 'Thêm nhóm',
    'tag.remove': 'Bỏ nhóm {n}',
    'tag.value': 'Giá trị {n}',
    'tag.add_value': 'Thêm giá trị',
    'tag.remove_value': 'Bỏ giá trị {value}',
    'tag.saved_hint': 'Giá trị đã lưu chỉ bỏ được.',
  };
  const PATH = 'admin.views.form.tag_sample.item.action.tags.lines';
  it('accepts keys with the allowed placeholders', () => {
    expect(formCopyProblems(fixture(), copy)).toEqual([]);
  });

  it('rejects a missing key and a placeholder in the wrong key', () => {
    expect(
      formCopyProblems(fixture(), {
        ...copy,
        'tag.add': 'Thêm nhóm {n}',
        'tag.remove_value': 'Bỏ giá trị {n}',
        'tag.saved_hint': undefined as unknown as string,
      }).sort(),
    ).toEqual(
      [
        [`${PATH}.keys.add`, 'placeholder {n} not allowed'],
        [`${PATH}.keys.removeValue`, 'placeholder {n} not allowed'],
        [`${PATH}.keys.savedHint`, 'unknown copy key tag.saved_hint'],
      ].sort(),
    );
  });
});

const owner = {
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'owner' as const,
  permissions: new Set(['tag_sample.view', 'tag_sample.edit']),
};
const staff = { ...owner, permissions: new Set(['tag_sample.view']) };

describe('value lines metadata (ADR-026 §6.7)', () => {
  it('projects text and text_list fields, keys and placement', () => {
    const schema = workspaceSchemaOutput.parse(
      workspaceSchema([fixture()], owner),
    );
    const form = schema.modules[0]?.views.find(
      (view) => view.formMode === 'action',
    )?.form;
    expect(form?.placement).toBe('menu');
    expect(form?.lines).toBeUndefined();
    expect(form?.fields).toEqual([]);
    expect(form?.valueLines).toEqual({
      input: 'groups',
      query: 'tag_sample.get_tags',
      min: 0,
      max: 2,
      fields: [
        {
          input: 'name',
          kind: 'text',
          labelKey: 'tag.name',
          hintKey: 'tag.name_hint',
          required: true,
          maxLength: 200,
        },
        {
          input: 'values',
          kind: 'text_list',
          labelKey: 'tag.values',
          hintKey: 'tag.values_hint',
          required: true,
          maxLength: 200,
        },
      ],
      keys: lines.keys,
    });
    expect(form?.quote?.query).toBe('tag_sample.quote_tags');
  });

  it('hides the form from a member without the edit key', () => {
    const schema = workspaceSchemaOutput.parse(
      workspaceSchema([fixture()], staff),
    );
    expect(
      schema.modules[0]?.views.some((view) => view.formMode === 'action'),
    ).toBe(false);
  });
});

describe('contract-check for value lines (ADR-026 §6.6)', () => {
  const change = (edit: (views: View[]) => void) =>
    contractChange(snapshotModule(fixture()), snapshotModule(fixture(edit)));

  it.each<[string, (views: View[]) => void]>([
    [
      'labels, hints and keys',
      (views) => {
        const declared = linesOf(views);
        declared.labels = { name: 'tag.other', values: 'tag.values' };
        delete declared.hints;
        declared.keys = { ...declared.keys, add: 'tag.add_other' };
      },
    ],
    [
      'placement removed',
      (views) => {
        delete formOf(views).placement;
      },
    ],
  ])('changing %s is minor', (_case, edit) => {
    expect(change(edit)).toBe('minor');
  });

  it('a larger max is minor', () => {
    const smaller = fixture((views) => {
      linesOf(views).max = 1;
    });
    expect(
      contractChange(snapshotModule(smaller), snapshotModule(fixture())),
    ).toBe('minor');
  });

  it('a new field in fields is minor', () => {
    const withNote = command(
      'tag_sample.set_tags',
      z.strictObject({
        itemId: z.uuid(),
        groups: z.array(group.extend({ note: z.string().optional() })).max(2),
      }),
    );
    const before = fixture(() => undefined, { commands: [withNote] });
    const after = fixture(
      (views) => {
        const declared = linesOf(views);
        declared.fields = [...declared.fields, 'note'];
        declared.labels = { ...declared.labels, note: 'tag.name' };
      },
      { commands: [withNote] },
    );
    expect(contractChange(snapshotModule(before), snapshotModule(after))).toBe(
      'minor',
    );
  });

  it('notices added to the quote output are minor', () => {
    // ADR-026 §6.2: `notices?` is optional in the quote output shape.
    const quote = (output: z.ZodType) =>
      read(
        'tag_sample.quote_tags',
        z.object({
          itemId: z.uuid(),
          groups: z.array(
            z.object({ name: z.string(), values: z.array(z.string()) }),
          ),
        }),
        output,
      );
    const before = fixture(() => undefined, {
      queries: [listItems, getTags, quote(quoteOutput.omit({ notices: true }))],
    });
    const after = fixture(() => undefined, {
      queries: [
        listItems,
        getTags,
        quote(
          quoteOutput.extend({ notices: quoteOutput.shape.notices.optional() }),
        ),
      ],
    });
    expect(contractChange(snapshotModule(before), snapshotModule(after))).toBe(
      'minor',
    );
  });

  it('a new value lines form with a new key is minor', () => {
    expect(
      change((views) => {
        const copy = structuredClone(views[FORM]);
        if (!copy?.form) throw new Error('no form');
        copy.form.key = 'add_tags';
        copy.form.availableWhen = { field: 'mode', in: ['plain'] };
        views.push(copy);
      }),
    ).toBe('minor');
  });

  it.each<[string, (views: View[]) => void]>([
    [
      'lines.input',
      (views) => {
        linesOf(views).input = 'tags';
      },
    ],
    [
      'lines.query',
      (views) => {
        linesOf(views).query = 'tag_sample.other';
      },
    ],
    [
      'a removed field',
      (views) => {
        linesOf(views).fields = ['values'];
      },
    ],
    [
      'a smaller max',
      (views) => {
        linesOf(views).max = 1;
      },
    ],
  ])('changing %s is major', (_case, edit) => {
    expect(change(edit)).toBe('major');
  });
});
