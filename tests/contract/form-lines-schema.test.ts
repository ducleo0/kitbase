// K01-P3: form lines, quote and form key metadata on a neutral fixture
// (ADR-026 §6.1, §6.2, §6.4, §6.5, §6.6; ADR-019 §2–§4, §6.1).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand } from '../../packages/sdk/src/command.js';
import {
  moduleAgentTools,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import {
  defineCollectionQuery,
  defineQuery,
} from '../../packages/sdk/src/query.js';
import { adminLinesProblems } from '../../packages/sdk/src/admin-form.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import {
  adminContract,
  snapshotModule,
} from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import {
  rejectionFieldDetails,
  schemaFieldCodes,
} from '../../packages/platform/command/index.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { quoteInput, quoteOutput, slipModule } from './fixtures/slip-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
type Lines = NonNullable<Form['lines']>;
const clone = (): View[] => structuredClone([...slipModule.admin.views]);
const formAt = (views: View[], index: number): Form => {
  const form = views[index]?.form;
  if (!form) throw new Error(`no form at ${String(index)}`);
  return form;
};
const linesOf = (form: Form): Lines => {
  if (!form.lines) throw new Error('no lines');
  return form.lines;
};
// Index of the forms in the fixture's admin.views.
const CREATE = 2;
const QUICK = 3;
const EDIT = 4;
function variant(
  edit: (views: View[]) => void,
  extra: Partial<
    Pick<ModuleManifest, 'commands' | 'queries' | 'permissions'>
  > = {},
): ModuleManifest {
  const views = clone();
  edit(views);
  return {
    ...slipModule,
    ...extra,
    admin: { ...slipModule.admin, views },
  };
}
const validate = (manifest: ModuleManifest) => () =>
  validateModuleManifest(manifest);
const command = (name: string, input: z.ZodType) =>
  defineCommand({
    name,
    permission: 'slip_sample.edit',
    input,
    output: z.object({ slipId: z.uuid() }),
    sources: ['admin'],
    visibility: 'public',
    agent: 'propose',
    risk: 'write',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler: () => Promise.resolve({ slipId: crypto.randomUUID() }),
  });

describe('form.lines validator (AC1)', () => {
  it('accepts the fixture: lines, quote, a keyed second form', () => {
    expect(() => validateModuleManifest(slipModule)).not.toThrow();
  });

  it.each([
    [
      'unknown column',
      (lines: Lines) => {
        lines.bindings = { ...lines.bindings, note: 'missing' };
      },
      /bindings\.note: unknown column missing/,
    ],
    [
      'read-only column',
      (lines: Lines) => {
        lines.bindings = { ...lines.bindings, note: 'item_title' };
      },
      /bindings\.note: read-only column item_title/,
    ],
    [
      'incompatible type',
      (lines: Lines) => {
        lines.bindings = { ...lines.bindings, note: 'slip_id' };
      },
      /bindings\.note: /,
    ],
    [
      'parent column not a ref to the form entity',
      (lines: Lines) => {
        lines.parentColumn = 'item_id';
      },
      /lines\.parentColumn: requires ref to slip_sample\.slip/,
    ],
    [
      'line id required or bound',
      (lines: Lines) => {
        lines.lineIdInput = 'itemId';
      },
      /lines\.lineIdInput: requires optional uuid element/,
    ],
    [
      'min above max',
      (lines: Lines) => {
        lines.min = 4;
      },
      /lines\.min: exceeds max/,
    ],
    [
      'max above the 100-line limit',
      (lines: Lines) => {
        lines.max = 101;
      },
      /max/,
    ],
    [
      'max above the input array limit',
      (lines: Lines) => {
        lines.max = 30;
      },
      /lines\.max: exceeds input maxItems/,
    ],
    [
      'entity outside the module',
      (lines: Lines) => {
        lines.entity = 'slip_sample.missing';
      },
      /unknown reference/,
    ],
    [
      'line query on another entity',
      (lines: Lines) => {
        lines.query = 'slip_sample.slips';
      },
      /lines\.query: requires list collection on entity/,
    ],
    [
      'binding without field',
      (lines: Lines) => {
        lines.fields = ['itemId', 'quantity'];
      },
      /bindings\.note: binding without field/,
    ],
  ])('rejects %s', (_case, change, message) => {
    expect(
      validate(
        variant((views) => {
          change(linesOf(formAt(views, CREATE)));
        }),
      ),
    ).toThrow(message);
  });

  it('rejects a parent column the line query cannot filter on, and unread bound columns', () => {
    const plain = defineCollectionQuery({
      name: 'slip_sample.slip_lines_plain',
      entity: 'slip_sample.slip_line',
      permission: 'slip_sample.view',
      fields: ['slip_id', 'item_id', 'quantity', 'position'],
      sorts: ['position'],
    });
    expect(
      validate(
        variant(
          (views) => {
            linesOf(formAt(views, CREATE)).query = plain.name;
          },
          { queries: [...slipModule.queries, plain] },
        ),
      ),
    ).toThrow(/lines\.query: filters lack slip_id/);
    const short = defineCollectionQuery({
      name: 'slip_sample.slip_lines_short',
      entity: 'slip_sample.slip_line',
      permission: 'slip_sample.view',
      fields: ['slip_id', 'item_id', 'quantity', 'position'],
      filters: ['slip_id'],
      sorts: ['position'],
    });
    expect(
      validate(
        variant(
          (views) => {
            linesOf(formAt(views, CREATE)).query = short.name;
          },
          { queries: [...slipModule.queries, short] },
        ),
      ),
    ).toThrow(/bindings\.note: query fields lack note/);
  });

  it('rejects an element with a nested object or array (two levels)', () => {
    const nested = command(
      'slip_sample.create_nested',
      z.strictObject({
        title: z.string(),
        lines: z
          .array(
            z.strictObject({
              lineId: z.uuid().optional(),
              itemId: z.uuid(),
              quantity: z.string(),
              note: z.string().nullable().optional(),
              parts: z.array(z.strictObject({ itemId: z.uuid() })),
            }),
          )
          .max(20),
      }),
    );
    expect(
      validate(
        variant(
          (views) => {
            const view = views[QUICK];
            if (!view) throw new Error('no view');
            view.command = nested.name;
          },
          { commands: [...slipModule.commands, nested] },
        ),
      ),
    ).toThrow(/lines\.fields\.parts: nested line input/);
  });

  it('keeps the line array out of header fields and optional on edit', () => {
    expect(
      validate(
        variant((views) => {
          const view = views[CREATE];
          if (!view) throw new Error('no view');
          view.fields = ['title', 'rush', 'lines'];
        }),
      ),
    ).toThrow(
      /form\.slip_sample\.slip\.create\.(?:bindings\.lines|lines\.input)/,
    );
    const strict = command(
      'slip_sample.update_strict',
      z.strictObject({
        slipId: z.uuid(),
        title: z.string().optional(),
        rush: z.enum(['no', 'yes']).optional(),
        lines: z
          .array(
            z.strictObject({
              lineId: z.uuid().optional(),
              itemId: z.uuid(),
              quantity: z.string(),
              note: z.string().nullable().optional(),
            }),
          )
          .max(20),
      }),
    );
    expect(
      validate(
        variant(
          (views) => {
            const view = views[EDIT];
            if (!view?.form) throw new Error('no view');
            view.command = strict.name;
            delete view.form.quote;
          },
          { commands: [...slipModule.commands, strict] },
        ),
      ),
    ).toThrow(/lines\.input: edit line input must be optional/);
  });

  it('rejects a derived or auto-number line binding (ADR-026 §3.1, §4)', () => {
    const view = clone()[CREATE];
    if (!view) throw new Error('no view');
    const columns = {
      ...slipModule.tables.slip_line.columns,
      note: { kind: 'text', derived: true as const },
      quantity: { kind: 'text', autoNumber: true as const },
    };
    const create = slipModule.commands.find(
      (candidate) => candidate.name === 'slip_sample.create_slip',
    );
    if (!create) throw new Error('no command');
    expect(
      adminLinesProblems(view, create, {
        columns,
        query: {
          entity: 'slip_sample.slip_line',
          fields: ['slip_id', 'item_id', 'quantity', 'note'],
          filters: ['slip_id'],
          list: true,
        },
      }),
    ).toEqual(
      expect.arrayContaining([
        [
          'admin.views.form.slip_sample.slip.create.lines.bindings.note',
          'derived column note',
        ],
        [
          'admin.views.form.slip_sample.slip.create.lines.bindings.quantity',
          'auto-number column quantity',
        ],
      ]),
    );
  });
});

describe('form.quote validator (ADR-026 §6.2)', () => {
  const quote = (
    name: string,
    output: z.ZodType,
    permission = 'slip_sample.view',
  ) =>
    defineQuery({
      name,
      permission,
      input: quoteInput,
      output,
      handler: () => Promise.reject(new Error('unused')),
    });
  it.each([
    [
      'another permission',
      quote('slip_sample.quote_edit', quoteOutput, 'slip_sample.edit'),
      /quote: requires permission slip_sample\.view/,
    ],
    [
      'an output without issues',
      quote(
        'slip_sample.quote_short',
        z
          .object({
            values: z.object({ total: z.number() }),
            lines: z.array(z.object({ values: z.object({}) })),
          })
          .meta({ pii: true }),
      ),
      /quote: output requires issues/,
    ],
    [
      'a value that is not a column',
      quote(
        'slip_sample.quote_unknown',
        z
          .object({
            values: z.object({ grand: z.number() }),
            lines: z.array(z.object({ values: z.object({}) })),
            issues: z.array(z.object({ code: z.string(), field: z.string() })),
          })
          .meta({ pii: true }),
      ),
      /quote\.values\.grand: unknown column/,
    ],
    [
      'a default for an input that is not a line field',
      quote(
        'slip_sample.quote_defaults',
        z
          .object({
            values: z.object({}),
            lines: z.array(
              z.object({
                values: z.object({}),
                defaults: z.object({ price: z.string() }),
              }),
            ),
            issues: z.array(z.object({ code: z.string(), field: z.string() })),
          })
          .meta({ pii: true }),
      ),
      /quote\.lines\.defaults\.price: unknown line field/,
    ],
  ])('rejects %s', (_case, query, message) => {
    expect(
      validate(
        variant(
          (views) => {
            formAt(views, CREATE).quote = query.name;
          },
          { queries: [...slipModule.queries, query] },
        ),
      ),
    ).toThrow(message);
  });

  it('rejects an unknown query and a collection query', () => {
    for (const name of ['slip_sample.nothing', 'slip_sample.slips'])
      expect(
        validate(
          variant((views) => {
            formAt(views, CREATE).quote = name;
          }),
        ),
      ).toThrow(/quote: /);
  });

  it('is a read tool for the agent when the module lists it', () => {
    expect(moduleAgentTools(slipModule)).toEqual([
      { use: 'slip_sample.quote_slip', risk: 'read' },
    ]);
  });
});

describe('form key (AC7, ADR-026 §6.4)', () => {
  it('rejects two forms of one entity and mode without a key, or with the same key', () => {
    expect(
      validate(
        variant((views) => {
          delete formAt(views, QUICK).key;
        }),
      ),
    ).toThrow(/admin\.views\.form\.slip_sample\.slip\.create: duplicate form/);
    expect(
      validate(
        variant((views) => {
          formAt(views, CREATE).key = 'quick';
          formAt(views, CREATE).labelKey = 'admin.demo.items';
        }),
      ),
    ).toThrow(
      /admin\.views\.form\.slip_sample\.slip\.create\.quick: duplicate form/,
    );
  });

  it('projects the key; forms without a key keep their metadata', () => {
    const schema = workspaceSchemaOutput.parse(
      workspaceSchema([slipModule, contactsManifest, tasksManifest], owner),
    );
    const forms = schema.modules
      .find((module) => module.id === 'slip_sample')
      ?.views.filter((view) => view.kind === 'form');
    expect(forms?.map((view) => [view.formMode, view.form?.key])).toEqual([
      ['create', undefined],
      ['create', 'quick'],
      ['edit', undefined],
    ]);
    for (const module of schema.modules.filter(
      (candidate) => candidate.id !== 'slip_sample',
    ))
      for (const view of module.views) {
        expect(view.form?.key).toBeUndefined();
        expect(view.form?.lines).toBeUndefined();
        expect(view.form?.quote).toBeUndefined();
      }
  });
});

const owner = {
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'owner' as const,
  permissions: new Set([
    'slip_sample.view',
    'slip_sample.edit',
    'contacts.view',
    'contacts.edit',
    'tasks.view',
    'tasks.edit',
  ]),
};

describe('form lines metadata (ADR-026 §6.1, §6.2)', () => {
  it('projects line fields, limits and quote columns for the admin', () => {
    const schema = workspaceSchemaOutput.parse(
      workspaceSchema([slipModule], owner),
    );
    const create = schema.modules[0]?.views.find(
      (view) => view.formMode === 'create' && !view.form?.key,
    );
    expect(create?.form?.lines).toEqual({
      input: 'lines',
      entity: 'slip_sample.slip_line',
      labelKey: 'orders.block.lines',
      query: 'slip_sample.slip_lines',
      parentColumn: 'slip_id',
      lineIdInput: 'lineId',
      min: 1,
      max: 3,
      fields: [
        {
          input: 'itemId',
          field: 'item_id',
          kind: 'ref',
          labelKey: 'admin.demo.retail.products.name',
          required: true,
          nullable: false,
          ref: 'slip_sample.item',
        },
        {
          input: 'quantity',
          field: 'quantity',
          kind: 'text',
          labelKey: 'orders.line.qty',
          required: true,
          nullable: false,
        },
        {
          input: 'note',
          field: 'note',
          kind: 'text',
          labelKey: 'admin.demo.note',
          required: false,
          nullable: true,
          maxLength: 200,
        },
      ],
    });
    expect(create?.form?.quote).toEqual({
      query: 'slip_sample.quote_slip',
      inputs: ['slipId', 'title', 'rush', 'lines'],
      values: [
        { field: 'subtotal', kind: 'money', labelKey: 'orders.field.subtotal' },
        {
          field: 'total',
          kind: 'money',
          labelKey: 'admin.demo.retail.orders.total',
        },
      ],
      lineValues: [
        { field: 'amount', kind: 'money', labelKey: 'orders.line.amount' },
        {
          field: 'item_title',
          kind: 'text',
          labelKey: 'admin.demo.retail.products.name',
        },
      ],
    });
    // The fixture references items, so the line picker has a source.
    expect(schema.modules[0]?.references).toEqual({
      'slip_sample.item': { query: 'slip_sample.items', titleField: 'title' },
    });
  });

  it('hides an edit form whose line query the actor cannot read', () => {
    const audit = defineCollectionQuery({
      name: 'slip_sample.slip_lines_audit',
      entity: 'slip_sample.slip_line',
      permission: 'slip_sample.audit',
      fields: ['slip_id', 'item_id', 'quantity', 'note', 'position'],
      filters: ['slip_id'],
      sorts: ['position'],
    });
    const manifest = variant(
      (views) => {
        linesOf(formAt(views, EDIT)).query = audit.name;
      },
      {
        queries: [...slipModule.queries, audit],
        permissions: [
          ...slipModule.permissions,
          { key: 'slip_sample.audit', labelKey: 'admin.demo.reader' },
        ],
      },
    );
    validateModuleManifest(manifest);
    const modes = workspaceSchema([manifest], owner)
      .modules[0]?.views.filter((view) => view.kind === 'form')
      .map((view) => view.formMode);
    expect(modes).toEqual(['create', 'create']);
  });
});

describe('contract-check for document forms (AC8, ADR-026 §6.6)', () => {
  const base = variant((views) => {
    delete formAt(views, CREATE).quote;
  });
  const change = (edit: (views: View[]) => void) => {
    const next = variant((views) => {
      delete formAt(views, CREATE).quote;
      edit(views);
    });
    return contractChange(snapshotModule(base), snapshotModule(next));
  };

  it.each([
    [
      'a new form with a new key',
      (views: View[]) => {
        const quick = views[QUICK];
        if (!quick?.form) throw new Error('no view');
        views.push({ ...quick, form: { ...quick.form, key: 'counter' } });
      },
    ],
    [
      'a quote on a form without one',
      (views: View[]) => {
        formAt(views, CREATE).quote = 'slip_sample.quote_slip';
      },
    ],
    [
      'a line field with its binding',
      (views: View[]) => {
        const lines = linesOf(formAt(views, QUICK));
        lines.fields = [...lines.fields, 'note'];
        lines.bindings = { ...lines.bindings, note: 'note' };
      },
    ],
    [
      'a larger max',
      (views: View[]) => {
        linesOf(formAt(views, CREATE)).max = 5;
      },
    ],
  ])('adding %s is minor', (_case, edit) => {
    expect(change(edit)).toBe('minor');
  });

  it.each([
    [
      'lines.input',
      (lines: Lines) => {
        lines.input = 'items';
      },
    ],
    [
      'lines.entity',
      (lines: Lines) => {
        lines.entity = 'slip_sample.item';
      },
    ],
    [
      'parentColumn',
      (lines: Lines) => {
        lines.parentColumn = 'item_id';
      },
    ],
    [
      'lineIdInput',
      (lines: Lines) => {
        lines.lineIdInput = 'id';
      },
    ],
    [
      'a line binding',
      (lines: Lines) => {
        lines.bindings = { ...lines.bindings, note: 'item_title' };
      },
    ],
    [
      'a removed line field',
      (lines: Lines) => {
        lines.fields = ['itemId', 'quantity'];
        lines.bindings = { itemId: 'item_id', quantity: 'quantity' };
      },
    ],
    [
      'a smaller max',
      (lines: Lines) => {
        lines.max = 2;
      },
    ],
  ])('changing %s is major', (_case, edit) => {
    expect(
      change((views) => {
        edit(linesOf(formAt(views, CREATE)));
      }),
    ).toBe('major');
  });

  it('removing or changing an existing quote, or a key, is major', () => {
    const withQuote = snapshotModule(slipModule);
    const without = variant((views) => {
      delete formAt(views, EDIT).quote;
    });
    expect(contractChange(withQuote, snapshotModule(without))).toBe('major');
    const other = variant((views) => {
      formAt(views, EDIT).quote = 'slip_sample.slip_lines';
    });
    expect(contractChange(withQuote, snapshotModule(other))).toBe('major');
    const renamed = variant((views) => {
      formAt(views, QUICK).key = 'fast';
    });
    expect(contractChange(withQuote, snapshotModule(renamed))).toBe('major');
    expect(contractChange(withQuote, snapshotModule(slipModule))).toBe('none');
  });

  it('keeps the contract hash of modules whose forms have no key, lines or quote', () => {
    for (const manifest of [contactsManifest, tasksManifest]) {
      const forms = manifest.admin.views.filter((view) => view.kind === 'form');
      expect(forms.length).toBeGreaterThan(0);
      const contract = adminContract(snapshotModule(manifest).manifest);
      expect(Array.isArray(contract.forms)).toBe(true);
      for (const form of Array.isArray(contract.forms) ? contract.forms : [])
        for (const key of ['key', 'lines', 'quote'])
          expect(form).not.toHaveProperty(key);
    }
  });
});

describe('line paths in rejections (AC6, ADR-026 §6.5)', () => {
  const issue = (path: (string | number)[], message: string) =>
    ({ code: 'custom', path, message, input: undefined }) as const;
  it('adds line keys at line and element level, never deeper', () => {
    expect(
      schemaFieldCodes('slip_sample.create_slip', [
        issue(['lines', 2, 'quantity'], 'slip_sample.error.quantity'),
        issue(['lines', 1], 'slip_sample.error.line'),
        issue(['lines', 0, 'parts', 1, 'itemId'], 'slip_sample.error.deep'),
        issue(['lines', 3, 'quantity'], 'Invalid input'),
      ]),
    ).toEqual({
      lines: 'slip_sample.error.quantity',
      'lines.2.quantity': 'slip_sample.error.quantity',
      'lines.1': 'slip_sample.error.line',
      'lines.0.parts': 'slip_sample.error.deep',
    });
  });

  it('accepts a line path as the typed field of a module rejection', () => {
    for (const field of ['lines.2.quantity', 'lines.2'])
      expect(
        rejectionFieldDetails('slip_sample.create_slip', [slipModule], [], {
          field,
        }),
      ).toEqual({ field });
    for (const field of ['lines.02', 'lines.2.a.b', 'lines..2', '2.lines'])
      expect(
        rejectionFieldDetails('slip_sample.create_slip', [slipModule], [], {
          field,
        }),
      ).toEqual({});
  });
});
