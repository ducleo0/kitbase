import { describe, expect, it } from 'vitest';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { customFieldCodes } from '../../../packages/platform/fields/definition.js';
import { vi } from './i18n/vi.js';
import {
  blankOption,
  customColumn,
  decimalExample,
  defineBody,
  fieldKinds,
  filterKinds,
  initialState,
  moveField,
  placeRejection,
  relationTargets,
  updateBody,
  validate,
  type CustomFieldMeta,
  type FormState,
} from './custom-field.js';

const state = (patch: Partial<FormState> = {}): FormState => ({
  label: 'Ngày sinh',
  pii: false,
  options: [],
  scale: 0,
  target: '',
  multiple: false,
  ...patch,
});

describe('kind list (flow C05 T20)', () => {
  it('has the 14 kinds in the approved order', () => {
    expect(fieldKinds.map((item) => item.kind)).toEqual([
      'text',
      'longtext',
      'number',
      'money',
      'bool',
      'date',
      'datetime',
      'enum',
      'multi_select',
      'phone',
      'email',
      'url',
      'rating',
      'relation',
    ]);
  });
  it('filters by the English name in any case, blank shows all', () => {
    expect(filterKinds('').length).toBe(14);
    expect(filterKinds('  DATE ').map((item) => item.kind)).toEqual([
      'date',
      'datetime',
    ]);
    expect(filterKinds('zzz')).toEqual([]);
  });
  it('shows the decimal example next to each count (T21)', () => {
    expect(decimalExample(0)).toBe('1.235');
    expect(decimalExample(1)).toBe('1.234,6');
    expect(decimalExample(4)).toBe('1.234,5679');
  });
});

describe('form state and validation (flow "Nhánh lỗi")', () => {
  it('defaults personal data to yes for Phone and Email only', () => {
    expect(initialState('phone', undefined, []).pii).toBe(true);
    expect(initialState('email', undefined, []).pii).toBe(true);
    expect(initialState('text', undefined, []).pii).toBe(false);
  });
  it('starts Select and Multi-select with one empty option', () => {
    expect(initialState('enum', undefined, []).options).toHaveLength(1);
    expect(initialState('text', undefined, []).options).toHaveLength(0);
  });
  it('requires a name of at most 80 characters', () => {
    expect(validate('text', state({ label: '  ' })).name).toBe(
      'admin.field_name_required',
    );
    expect(validate('text', state({ label: 'a'.repeat(81) })).name).toBe(
      'admin.field_name_too_long',
    );
    expect(validate('text', state({ label: 'a'.repeat(80) })).name).toBe(
      undefined,
    );
  });
  it('requires a named option for Select and Multi-select', () => {
    expect(validate('enum', state({ options: [blankOption()] })).options).toBe(
      'admin.options_required',
    );
    const named = { ...blankOption(), label: 'Vàng' };
    expect(validate('enum', state({ options: [named] })).options).toBe(
      undefined,
    );
    expect(
      validate('multi_select', state({ options: [named, blankOption()] }))
        .options,
    ).toBeUndefined();
  });
  it('ignores empty extra option rows and rejects an unnamed saved one', () => {
    const saved = { ...blankOption(), value: 'v1', label: '' };
    expect(validate('enum', state({ options: [saved] })).options).toBe(
      'admin.options_required',
    );
  });
});

describe('command inputs', () => {
  it('builds define_custom_field per kind', () => {
    expect(defineBody('contacts.contact', 'text', state())).toEqual({
      entity: 'contacts.contact',
      kind: 'text',
      label: 'Ngày sinh',
      pii: false,
    });
    expect(
      defineBody('contacts.contact', 'number', state({ scale: 2 })),
    ).toMatchObject({ scale: 2 });
    expect(
      defineBody(
        'contacts.contact',
        'relation',
        state({ target: 'tasks.task', multiple: true }),
      ),
    ).toMatchObject({ target: 'tasks.task', multiple: true });
    const body = defineBody(
      'contacts.contact',
      'enum',
      state({
        options: [
          { ...blankOption(), label: ' Vàng ', color: 3 },
          blankOption(),
        ],
      }),
    );
    expect(body).toMatchObject({
      enumValues: [{ label: 'Vàng', color: 3 }],
    });
  });
  const field: CustomFieldMeta = {
    id: 'f1',
    key: 'hang',
    kind: 'enum',
    label: 'Hạng',
    pii: false,
    position: 0,
    sortable: true,
    enumValues: [{ value: 'v1', label: 'Vàng', archived: false, color: 1 }],
  };
  it('sends update_custom_field only for what changed', () => {
    expect(updateBody(field, 'f1', initialState('enum', field, []))).toBe(
      undefined,
    );
    expect(
      updateBody(field, 'f1', {
        ...initialState('enum', field, []),
        label: 'Hạng khách',
      }),
    ).toEqual({ fieldId: 'f1', label: 'Hạng khách' });
  });
  it('keeps option values and hides rather than removes', () => {
    const start = initialState('enum', field, []);
    const first = start.options[0];
    if (!first) throw new Error('option');
    const body = updateBody(field, 'f1', {
      ...start,
      options: [
        { ...first, archived: true },
        { ...blankOption(), label: 'Bạc' },
      ],
    });
    expect(body?.enumValues).toEqual([
      { value: 'v1', label: 'Vàng', color: 1, archived: true },
      { label: 'Bạc', color: 0, archived: false },
    ]);
  });
});

describe('moving a field (C16-S09 T03)', () => {
  const order = ['a', 'b', 'c'];
  it('moves the first field down', () => {
    expect(moveField(order, 'a', 'down')).toEqual(['b', 'a', 'c']);
  });
  it('moves the last field up', () => {
    expect(moveField(order, 'c', 'up')).toEqual(['a', 'c', 'b']);
  });
  it('moves a middle field up and down', () => {
    expect(moveField(order, 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveField(order, 'b', 'down')).toEqual(['a', 'c', 'b']);
  });
  it('has no move at the ends or for an unknown field, and keeps the input', () => {
    expect(moveField(order, 'a', 'up')).toBeUndefined();
    expect(moveField(order, 'c', 'down')).toBeUndefined();
    expect(moveField(order, 'z', 'down')).toBeUndefined();
    expect(moveField(['a'], 'a', 'down')).toBeUndefined();
    expect(order).toEqual(['a', 'b', 'c']);
  });
});

describe('where a refusal shows', () => {
  it('maps the codes of the flow table to copy', () => {
    expect(placeRejection([customFieldCodes.limitReached]).text).toBe(
      vi['admin.field_limit'].replace('{max}', '30'),
    );
    expect(placeRejection([customFieldCodes.labelRequired]).at).toBe('name');
    expect(placeRejection([customFieldCodes.labelTooLong]).at).toBe('name');
    expect(placeRejection([customFieldCodes.optionsRequired]).at).toBe(
      'options',
    );
    expect(placeRejection(['workspace.forbidden']).text).toBe(
      vi['admin.field_owner_only'],
    );
    expect(placeRejection(['x']).text).toBe(vi['admin.field_save_error']);
  });
});

describe('list columns', () => {
  it('names the column by the owner label, editable, under custom.<key>', () => {
    const field = {
      id: '0198a000-0000-7000-8000-000000000001',
      key: 'hang',
      kind: 'enum',
      label: 'Hạng',
      pii: false,
      position: 0,
      sortable: true,
    };
    expect(customColumn(field)).toEqual({
      field: 'custom.hang',
      kind: 'enum',
      label: 'Hạng',
      custom: field,
    });
  });
  it('keeps relation read-only and edits multi-select (C16-S06)', () => {
    const base = {
      id: '0198a000-0000-7000-8000-000000000002',
      key: 'x',
      label: 'X',
      pii: false,
      position: 0,
      sortable: false,
    };
    const relation = { ...base, kind: 'relation' };
    expect(customColumn(relation)).toEqual({
      field: 'custom.x',
      kind: 'relation',
      label: 'X',
      readOnly: true,
      custom: relation,
    });
    const multi = { ...base, kind: 'multi_select' };
    expect(customColumn(multi)).toEqual({
      field: 'custom.x',
      kind: 'multi_select',
      label: 'X',
      custom: multi,
    });
  });
  it('reads Relation targets from the module relationTargets metadata', () => {
    const schema = {
      schemaHash: 'h',
      modules: [
        {
          id: 'contacts',
          labelKey: 'contacts.module',
          views: [
            { entity: 'contacts.contact', kind: 'list', titleField: 'name' },
            { entity: 'contacts.contact', kind: 'detail' },
          ],
          relationTargets: [
            { entity: 'contacts.contact', labelKey: 'contacts.module' },
          ],
        },
        {
          id: 'empty',
          labelKey: 'x',
          views: [{ entity: 'x.y', kind: 'list' }],
        },
      ],
    } as unknown as WorkspaceSchema;
    expect(relationTargets(schema)).toEqual([
      { entity: 'contacts.contact', labelKey: 'contacts.module' },
    ]);
  });
});
