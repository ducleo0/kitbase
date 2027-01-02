// C05-S09: form metadata contract (ADR-019 §3, §4, §5) on a neutral fixture.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineCommand } from '../../packages/sdk/src/command.js';
import {
  defineModule,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../packages/sdk/src/query.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
const command = (
  name: string,
  input: z.ZodType,
  output: z.ZodType = z.object({ recordId: z.uuid() }),
) =>
  defineCommand({
    name,
    permission: 'sample.edit',
    input,
    output,
    sources: ['admin', 'agent'],
    visibility: 'public',
    agent: 'propose',
    risk: 'write',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler: () => Promise.resolve({ recordId: crypto.randomUUID() }),
  });
const values = {
  name: z.string().max(80),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  status: z.enum(['open', 'done']).optional(),
  dueDate: z.iso.date().nullable().optional(),
  remindAt: z.iso.datetime().nullable().optional(),
};
const createRecord = command('sample.create_record', z.strictObject(values));
const updateRecord = command(
  'sample.update_record',
  z.strictObject({
    recordId: z.uuid(),
    ...values,
    name: values.name.optional(),
    linkId: z.uuid().nullable().optional(),
    count: z.number().optional(),
  }),
);
const bindings = {
  name: 'name',
  phone: 'phone',
  email: 'email',
  note: 'note',
  status: 'status',
  dueDate: 'due_date',
  remindAt: 'remind_at',
};
const createView: View = {
  entity: 'sample.record',
  kind: 'form',
  permission: 'sample.view',
  command: 'sample.create_record',
  fields: Object.keys(bindings),
  form: { mode: 'create', bindings, idOutput: 'recordId' },
};
const editView: View = {
  entity: 'sample.record',
  kind: 'form',
  permission: 'sample.view',
  command: 'sample.update_record',
  query: 'sample.records',
  fields: Object.keys(bindings),
  form: { mode: 'edit', bindings, idInput: 'recordId', idOutput: 'recordId' },
};
const fixture = (
  views: View[] = [createView, editView],
  extra: Partial<ModuleManifest> = {},
  queryFields = [
    'name',
    'phone',
    'email',
    'note',
    'status',
    'due_date',
    'remind_at',
    'link',
  ],
) =>
  ({
    id: 'sample',
    version: '1.0.0',
    labelKey: 'admin.list',
    dependsOn: {},
    permissions: ['view', 'edit'].map((key) => ({
      key: `sample.${key}`,
      labelKey: 'admin.list',
    })),
    tables: {
      record: {
        labelKey: 'admin.demo.records',
        titleField: 'name',
        columns: {
          id: { kind: 'id' },
          name: { kind: 'text', labelKey: 'admin.demo.name', pii: true },
          phone: { kind: 'phone', labelKey: 'admin.demo.phone', pii: true },
          email: { kind: 'email', labelKey: 'admin.demo.email', pii: true },
          note: { kind: 'longtext', labelKey: 'admin.demo.note' },
          status: {
            kind: 'enum',
            labelKey: 'admin.demo.status',
            enumValues: ['open', 'done'],
          },
          due_date: { kind: 'date', labelKey: 'admin.demo.date' },
          remind_at: { kind: 'datetime', labelKey: 'admin.demo.datetime' },
          link: { kind: 'ref', ref: 'sample.record' },
          count: { kind: 'int' },
          revision: { kind: 'int', readOnly: true },
          place: { kind: 'address' },
        },
      },
    },
    queries: [
      defineCollectionQuery({
        name: 'sample.records',
        entity: 'sample.record',
        permission: 'sample.view',
        fields: queryFields,
        filters: [],
      }),
      defineCollectionQuery({
        name: 'sample.notes',
        entity: 'sample.record',
        permission: 'sample.view',
        fields: ['note'],
        filters: [],
      }),
    ],
    commands: [createRecord, updateRecord],
    events: [],
    migrations: './migrations',
    admin: { views },
    ...extra,
  }) satisfies ModuleManifest;
const withEdit = (
  patch: Partial<View>,
  form?: Partial<NonNullable<View['form']>>,
) =>
  fixture([
    createView,
    {
      ...editView,
      ...patch,
      ...(form ? { form: { ...editView.form, ...form } as View['form'] } : {}),
    },
  ]);
const rejects = (manifest: unknown, pattern: RegExp) => {
  expect(() => validateModuleManifest(manifest)).toThrow(pattern);
};

describe('form manifest validator (ADR-019 §3, §5)', () => {
  it('accepts camelCase→snake_case bindings, optional properties of the right type and every C05 field kind', () => {
    expect(() => validateModuleManifest(fixture())).not.toThrow();
    // contactId?: UUID | null bound to a ref column is valid.
    expect(() =>
      validateModuleManifest(
        withEdit(
          { fields: [...Object.keys(bindings), 'linkId'] },
          { bindings: { ...bindings, linkId: 'link' } },
        ),
      ),
    ).not.toThrow();
  });

  it('rejects an edit query that lacks a bound column, at that binding', () => {
    rejects(
      fixture(undefined, {}, [
        'name',
        'phone',
        'email',
        'note',
        'status',
        'due_date',
      ]),
      /admin\.views\.form\.sample\.record\.edit\.bindings\.remindAt: query fields lack remind_at/,
    );
  });

  it('rejects idInput that is missing, not a uuid, nested or also a field/binding', () => {
    rejects(
      withEdit({}, { idInput: undefined }),
      /edit\.idInput: edit requires idInput/,
    );
    rejects(
      withEdit({}, { idInput: 'name' }),
      /edit\.idInput: requires top-level uuid/,
    );
    rejects(withEdit({}, { idInput: 'record.id' }), /idInput/);
    rejects(
      withEdit(
        { fields: [...Object.keys(bindings), 'recordId'] },
        { bindings: { ...bindings, recordId: 'link' } },
      ),
      /edit\.idInput: requires top-level uuid/,
    );
  });

  it('rejects optional properties of the wrong type, required edit fields and unbound required create inputs', () => {
    rejects(
      withEdit(
        { fields: [...Object.keys(bindings), 'count'] },
        { bindings: { ...bindings, count: 'link' } },
      ),
      /edit\.bindings\.count: input type incompatible with ref/,
    );
    rejects(
      fixture([
        {
          ...editView,
          command: 'sample.create_record',
          form: { ...editView.form, idInput: 'recordId' } as View['form'],
        },
      ]),
      /edit\.(bindings\.name: edit fields must be optional|idInput)/,
    );
    rejects(
      fixture([
        {
          ...createView,
          fields: ['phone'],
          form: {
            mode: 'create',
            bindings: { phone: 'phone' },
            idOutput: 'recordId',
          },
        },
      ]),
      /create\.fields\.name: required input not bound/,
    );
  });

  it('names view/field/kind for unsupported kinds, read-only, duplicate and extra bindings', () => {
    rejects(
      withEdit(
        { fields: [...Object.keys(bindings), 'count'] },
        { bindings: { ...bindings, count: 'place' } },
      ),
      /edit\.bindings\.count: unsupported admin kind address/,
    );
    // K01-P1 AC1 (ADR-026 §7): int is an admin kind now; a non-integer
    // input still cannot carry it.
    rejects(
      withEdit(
        { fields: [...Object.keys(bindings), 'count'] },
        { bindings: { ...bindings, count: 'count' } },
      ),
      /edit\.bindings\.count: input type incompatible with int/,
    );
    rejects(
      withEdit(
        { fields: [...Object.keys(bindings), 'count'] },
        { bindings: { ...bindings, count: 'revision' } },
      ),
      /bindings\.count: read-only column revision/,
    );
    rejects(
      withEdit({}, { bindings: { ...bindings, email: 'phone' } }),
      /bindings\.email: duplicate binding to phone/,
    );
    rejects(
      withEdit({ fields: ['name'] }, {}),
      /bindings\.phone: binding without field/,
    );
  });

  it('requires a uuid idOutput, at most one form per mode and entity', () => {
    rejects(withEdit({}, { idOutput: 'missing' }), /edit\.idOutput/);
    rejects(fixture([createView, createView]), /create: duplicate form/);
  });

  it('rejects form labels that name a field outside view.fields', () => {
    rejects(
      fixture([
        {
          ...createView,
          form: {
            ...createView.form,
            labels: { missing: 'admin.demo.name' },
          } as View['form'],
        },
        editView,
      ]),
      /admin\.views\.form\.sample\.record\.create\.labels\.missing: unknown field/,
    );
  });

  it('rejects form hints that name a field outside view.fields', () => {
    rejects(
      fixture([
        {
          ...createView,
          form: {
            ...createView.form,
            hints: { missing: 'admin.demo.name_hint' },
          } as View['form'],
        },
        editView,
      ]),
      /admin\.views\.form\.sample\.record\.create\.hints\.missing: unknown field/,
    );
  });

  it('keeps legacy forms without ADR-019 metadata registrable', () => {
    expect(() =>
      validateModuleManifest(
        fixture([
          {
            entity: 'sample.record',
            kind: 'form',
            permission: 'sample.view',
            command: 'sample.create_record',
            fields: ['name'],
          },
        ]),
      ),
    ).not.toThrow();
  });

  it('accepts referenceQueries only for own collection queries that select titleField', () => {
    expect(() =>
      validateModuleManifest(
        fixture(undefined, {
          admin: {
            views: [createView, editView],
            referenceQueries: { 'sample.record': 'sample.records' },
          },
        }),
      ),
    ).not.toThrow();
    for (const referenceQueries of [
      { 'sample.record': 'sample.notes' },
      { 'other.record': 'sample.records' },
      { 'sample.record': 'sample.create_record' },
    ])
      rejects(
        fixture(undefined, {
          admin: { views: [createView, editView], referenceQueries },
        }),
        /admin\.referenceQueries/,
      );
  });
});

describe('workspace schema projection', () => {
  const actor = {
    kind: 'user' as const,
    accountId: crypto.randomUUID(),
    role: 'staff' as const,
    permissions: new Set(['sample.view', 'sample.edit']),
  };
  const module = defineModule(
    fixture(undefined, {
      admin: {
        views: [createView, editView],
        referenceQueries: { 'sample.record': 'sample.records' },
      },
    }),
  );
  const project = () =>
    workspaceSchemaOutput.parse(workspaceSchema([module], actor)).modules[0];

  it('orders fields as declared with label, kind, required, nullable, limits and enum labels', () => {
    const create = project()?.views.find((view) => view.formMode === 'create');
    expect(create?.form).toEqual({
      idOutput: 'recordId',
      fields: [
        {
          input: 'name',
          field: 'name',
          kind: 'text',
          labelKey: 'admin.demo.name',
          required: true,
          nullable: false,
          maxLength: 80,
        },
        {
          input: 'phone',
          field: 'phone',
          kind: 'phone',
          labelKey: 'admin.demo.phone',
          required: false,
          nullable: true,
        },
        {
          input: 'email',
          field: 'email',
          kind: 'email',
          labelKey: 'admin.demo.email',
          required: false,
          nullable: true,
        },
        {
          input: 'note',
          field: 'note',
          kind: 'longtext',
          labelKey: 'admin.demo.note',
          required: false,
          nullable: true,
          maxLength: 500,
        },
        {
          input: 'status',
          field: 'status',
          kind: 'enum',
          labelKey: 'admin.demo.status',
          required: false,
          nullable: false,
          enumLabels: {
            open: 'sample.record.status.open',
            done: 'sample.record.status.done',
          },
        },
        {
          input: 'dueDate',
          field: 'due_date',
          kind: 'date',
          labelKey: 'admin.demo.date',
          required: false,
          nullable: true,
        },
        {
          input: 'remindAt',
          field: 'remind_at',
          kind: 'datetime',
          labelKey: 'admin.demo.datetime',
          required: false,
          nullable: true,
        },
      ],
    });
    const edit = project()?.views.find((view) => view.formMode === 'edit');
    expect(edit).toMatchObject({
      query: 'sample.records',
      form: { idInput: 'recordId', idOutput: 'recordId' },
    });
    expect(edit?.form?.fields.every((field) => !field.required)).toBe(true);
    expect(project()?.references).toEqual({
      'sample.record': { query: 'sample.records', titleField: 'name' },
    });
  });

  it('K01-S05: form.labels overrides the column label of a named field only', () => {
    const labelled = defineModule(
      fixture([
        {
          ...createView,
          form: {
            ...createView.form,
            labels: { name: 'admin.demo.name_override' },
          } as View['form'],
        },
        editView,
      ]),
    );
    const create = workspaceSchemaOutput
      .parse(workspaceSchema([labelled], actor))
      .modules[0]?.views.find((view) => view.formMode === 'create');
    const fields = create?.form?.fields ?? [];
    expect(fields.find((field) => field.input === 'name')?.labelKey).toBe(
      'admin.demo.name_override',
    );
    expect(fields.find((field) => field.input === 'phone')?.labelKey).toBe(
      'admin.demo.phone',
    );
  });

  it('K01-S07: form.hints projects hintKey for a named field only', () => {
    const hinted = defineModule(
      fixture([
        {
          ...createView,
          form: {
            ...createView.form,
            hints: { name: 'admin.demo.name_hint' },
          } as View['form'],
        },
        editView,
      ]),
    );
    const create = workspaceSchemaOutput
      .parse(workspaceSchema([hinted], actor))
      .modules[0]?.views.find((view) => view.formMode === 'create');
    const fields = create?.form?.fields ?? [];
    expect(fields.find((field) => field.input === 'name')?.hintKey).toBe(
      'admin.demo.name_hint',
    );
    expect(
      fields.find((field) => field.input === 'phone')?.hintKey,
    ).toBeUndefined();
  });

  it('C05-S10 projects the target entity of a ref field, and only of a ref field', () => {
    const linked = defineModule(
      fixture(
        [
          createView,
          {
            ...editView,
            fields: [...Object.keys(bindings), 'linkId'],
            form: {
              ...editView.form,
              bindings: { ...bindings, linkId: 'link' },
            } as View['form'],
          },
        ],
        {
          admin: {
            views: [
              createView,
              {
                ...editView,
                fields: [...Object.keys(bindings), 'linkId'],
                form: {
                  ...editView.form,
                  bindings: { ...bindings, linkId: 'link' },
                } as View['form'],
              },
            ],
            referenceQueries: { 'sample.record': 'sample.records' },
          },
        },
      ),
    );
    const edit = workspaceSchemaOutput
      .parse(workspaceSchema([linked], actor))
      .modules[0]?.views.find((view) => view.formMode === 'edit');
    const fields = edit?.form?.fields ?? [];
    expect(fields.find((field) => field.input === 'linkId')).toMatchObject({
      kind: 'ref',
      ref: 'sample.record',
    });
    expect(fields.filter((field) => field.ref !== undefined)).toHaveLength(1);
  });

  it('hides forms without the command permission and reference mapping without the query permission', () => {
    actor.permissions.delete('sample.edit');
    expect(project()?.views.some((view) => view.kind === 'form')).toBe(false);
    actor.permissions.add('sample.edit');
    actor.permissions.delete('sample.view');
    expect(project()?.views).toEqual([]);
    expect(project()).not.toHaveProperty('references');
    actor.permissions.add('sample.view');
  });

  it('puts bindings and reference queries into the contract hash', () => {
    const base = snapshotModule(module).contractHash;
    const renamed = snapshotModule(
      defineModule(
        fixture([
          createView,
          {
            ...editView,
            fields: ['name'],
            form: {
              ...editView.form,
              bindings: { name: 'name' },
            } as View['form'],
          },
        ]),
      ),
    ).contractHash;
    expect(renamed).not.toBe(base);
    expect(snapshotModule(defineModule(fixture())).contractHash).not.toBe(base);
  });
});
