import { describe, expect, it } from 'vitest';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import {
  cellCheck,
  cellEditing,
  cellInput,
  cellRejection,
  cellText,
  cellValue,
  customCellField,
  moveDenied,
  movesFrom,
  nextAttempt,
  outOfOrder,
  rowFields,
  rowMoves,
  rowQueries,
} from './cell-edit.js';
import { customColumn, type CustomFieldMeta } from './custom-field.js';
import { vi } from './i18n/vi.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
type FormField = NonNullable<NonNullable<View['form']>['fields']>[number];
const field = (patch: Partial<FormField> & { input: string }): FormField => ({
  field: patch.input,
  kind: 'text',
  required: false,
  nullable: true,
  ...patch,
});
const name = field({ input: 'name', nullable: false, maxLength: 200 });
const phone = field({ input: 'phone', kind: 'phone' });
const email = field({ input: 'email', kind: 'email' });
const due = field({ input: 'dueDate', field: 'due_date', kind: 'date' });
const at = field({ input: 'remindAt', field: 'remind_at', kind: 'datetime' });
const price = field({ input: 'price', kind: 'money' });
const count = field({ input: 'count', kind: 'int' });
const done = field({ input: 'done', kind: 'bool', nullable: false });
const assignee = field({
  input: 'assigneeMemberId',
  field: 'assignee_member_id',
  kind: 'member',
});
const list: View = {
  entity: 'contacts.contact',
  kind: 'list',
  labelKey: 'contacts.module.label',
  query: 'contacts.search_contacts',
  columns: [
    { field: 'name', kind: 'text' },
    { field: 'phone', kind: 'phone' },
    { field: 'email', kind: 'email' },
    { field: 'revision', kind: 'int', readOnly: true },
    { field: 'status', kind: 'enum' },
  ],
};
const form: View = {
  entity: 'contacts.contact',
  kind: 'form',
  labelKey: 'contacts.module.label',
  query: 'contacts.search_contacts',
  command: 'contacts.update_contact',
  formMode: 'edit',
  form: {
    idInput: 'contactId',
    idOutput: 'contactId',
    undoable: true,
    fields: [
      name,
      phone,
      email,
      field({ input: 'revision', kind: 'int' }),
      field({ input: 'note', kind: 'longtext' }),
    ],
  },
};
const editable = (editForm: View | undefined, wide = true) =>
  cellEditing(list, list.columns ?? [], editForm, wide);

describe('which cells edit (ADR-024 §1, five conditions, AC1)', () => {
  it('opens bound, writable columns of the same query from 768px', () => {
    const result = editable(form);
    expect(result?.command).toBe('contacts.update_contact');
    expect(result?.idInput).toBe('contactId');
    // revision is readOnly; status has no binding.
    expect([...(result?.fields.keys() ?? [])]).toEqual([
      'name',
      'phone',
      'email',
    ]);
  });

  it('is read-only when any condition is missing', () => {
    // 1. Below 768px.
    expect(editable(form, false)).toBeUndefined();
    // 2. No edit form: the metadata dropped it for lack of the command key.
    expect(editable(undefined)).toBeUndefined();
    expect(editable({ ...form, formMode: 'create' })).toBeUndefined();
    // 3. Another query.
    expect(
      editable({ ...form, query: 'contacts.other_query' }),
    ).toBeUndefined();
    // 5. Command without a command inverse.
    const withoutUndo = { ...form.form, idOutput: 'contactId', fields: [] };
    delete withoutUndo.undoable;
    expect(editable({ ...form, form: withoutUndo })).toBeUndefined();
    // Another entity.
    expect(editable({ ...form, entity: 'tasks.task' })).toBeUndefined();
  });
});

describe('what a cell sends (T7, AC2, AC3)', () => {
  it('sends nothing when the value did not change', () => {
    expect(cellValue(name, 'Lan', 'Lan')).toBeUndefined();
    expect(cellValue(phone, '', null)).toBeUndefined();
    expect(cellValue(phone, '   ', null)).toBeUndefined();
    expect(cellValue(price, '1.250.000', 1250000)).toBeUndefined();
    expect(cellValue(price, '1250000', 1250000)).toBeUndefined();
    expect(cellValue(due, '2026-12-25', '2026-12-25')).toBeUndefined();
    // Only spaces at the start or end: the trimmed value is the same (T7).
    expect(cellValue(name, ' Lan ', 'Lan')).toBeUndefined();
    expect(cellValue(name, 'Lan\n', 'Lan')).toBeUndefined();
    expect(cellValue(phone, ' 0901234567', '0901234567')).toBeUndefined();
  });

  it('sends the new value, null when a nullable value is cleared', () => {
    expect(cellValue(name, 'Lan Anh', 'Lan')).toEqual({ value: 'Lan Anh' });
    expect(cellValue(name, ' Lan Anh ', 'Lan')).toEqual({ value: 'Lan Anh' });
    expect(cellValue(phone, '', '0901234567')).toEqual({ value: null });
    expect(cellValue(name, '', 'Lan')).toEqual({ value: '' });
    expect(cellValue(price, '1.500.000', 1250000)).toEqual({
      value: 1500000,
    });
    expect(cellValue(done, 'true', false)).toEqual({ value: true });
    expect(cellValue(assignee, 'b', 'a')).toEqual({ value: 'b' });
    expect(cellValue(assignee, '', 'a')).toEqual({ value: null });
  });

  it('keeps dates as typed and date-times in UTC (rule 7)', () => {
    expect(cellText(at, '2026-12-25T03:30:00.000Z')).toBe('2026-12-25T10:30');
    expect(
      cellValue(at, '2026-12-25T11:00', '2026-12-25T03:30:00.000Z'),
    ).toEqual({ value: '2026-12-25T04:00:00.000Z' });
    expect(cellText(due, '2026-12-25')).toBe('2026-12-25');
    expect(cellText(count, 1096)).toBe('1.096');
  });

  it('builds exactly the id and the one input', () => {
    const editing = editable(form);
    if (!editing) throw new Error('editable');
    expect(cellInput(editing, email, 'id-1', 'lan@example.test')).toEqual({
      contactId: 'id-1',
      email: 'lan@example.test',
    });
  });
});

describe('local checks before sending (flow C05 "Sai định dạng")', () => {
  it('marks a missing name, a too-long text, a bad email and a bad number', () => {
    expect(cellCheck(name, ' ', 'Tên')).toBe(
      vi['admin.required_error'].replace('{field}', 'Tên'),
    );
    expect(cellCheck(name, 'a'.repeat(201), 'Tên')).toBe(
      vi['admin.invalid_long'].replace('{max}', '200'),
    );
    expect(cellCheck(email, 'lan@', 'Email')).toBe(vi['admin.invalid_email']);
    expect(cellCheck(price, '12,5', 'Giá')).toBe(vi['admin.invalid_money']);
    expect(cellCheck(count, 'abc', 'Số')).toBe(vi['admin.invalid_int']);
    expect(cellCheck(phone, '', 'SĐT')).toBeUndefined();
    expect(cellCheck(name, 'Lan', 'Tên')).toBeUndefined();
    expect(cellCheck(done, '', 'Xong')).toBeUndefined();
  });
});

describe('retry key (C03, AC3)', () => {
  let n = 0;
  const key = () => `k${String((n += 1))}`;
  it('keeps the key only while the same payload has an unknown outcome', () => {
    const first = nextAttempt(undefined, 'a', key);
    const lost = { ...first, unknown: true };
    expect(nextAttempt(lost, 'a', key).key).toBe(first.key);
    expect(nextAttempt(lost, 'b', key).key).not.toBe(first.key);
    // A known outcome (applied or rejected) never reuses the key.
    expect(nextAttempt(first, 'a', key).key).not.toBe(first.key);
  });
});

describe('rejection at the cell (ADR-019 §8.1, AC5)', () => {
  it('puts a business code with a reference on the cell', () => {
    const result = cellRejection(
      {
        code: 'contacts.phone_taken',
        details: {
          paths: ['phone', 'contacts.contact/x'],
          field: 'phone',
          reference: { entity: 'contacts.contact', id: 'x' },
        },
      },
      phone,
      'SĐT',
      '0901234567',
    );
    expect(result).toEqual({
      at: 'cell',
      text: vi['contacts.error.phone_taken'],
      reference: { entity: 'contacts.contact', id: 'x' },
    });
  });

  it('uses fieldCodes, then the generic sentence', () => {
    expect(
      cellRejection(
        {
          code: 'command.invalid_input',
          details: {
            paths: ['phone'],
            fieldCodes: { phone: 'contacts.invalid_phone' },
          },
        },
        phone,
        'SĐT',
        '123',
      ),
    ).toEqual({ at: 'cell', text: vi['contacts.error.invalid_phone'] });
    expect(
      cellRejection(
        { code: 'command.invalid_input', details: { paths: ['email'] } },
        email,
        'Email',
        'x',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.invalid_email'] });
  });

  it('sends what the cell cannot hold to the banner', () => {
    expect(
      cellRejection(
        { code: 'command.invalid_input', details: { paths: ['other'] } },
        phone,
        'SĐT',
        '1',
      ),
    ).toEqual({ at: 'banner', text: vi['admin.save_error'] });
  });
});

describe('re-reading the saved row (ADR-024 §1, T8, AC4, AC9)', () => {
  it('reads one row by id, plus the same row under the list conditions', () => {
    expect(rowQueries(list, 'id-1', { filter: {} })).toEqual([
      {
        name: 'contacts.search_contacts',
        input: { ids: ['id-1'], include: { refs: true } },
      },
    ]);
    const queries = rowQueries(
      { ...list, namedFilters: { mine: { labelKey: 'x', filter: {} } } },
      'id-1',
      { q: 'lan', filter: { status: { eq: 'open' } }, namedFilter: 'mine' },
    );
    expect(queries).toHaveLength(2);
    for (const query of queries) expect(query.input.ids).toEqual(['id-1']);
    expect(queries[1]?.input).toEqual({
      ids: ['id-1'],
      select: ['id'],
      q: 'lan',
      filter: { status: { eq: 'open' } },
      namedFilter: 'mine',
    });
    // A one-letter search is not sent by the list either.
    expect(rowQueries(list, 'id-1', { q: 'l' })).toHaveLength(1);
  });

  it('tells when the saved row left the list order (T8)', () => {
    const rows = [
      { id: 'a', name: 'Anh', updated_at: '2026-12-25T03:00:00.000000Z' },
      { id: 'b', name: 'Ánh', updated_at: '2026-12-24T03:00:00.000000Z' },
      { id: 'c', name: 'Đặng', updated_at: null },
    ];
    const byName = { field: 'name', dir: 'asc' } as const;
    // Vietnamese order: Anh < Ánh < Đặng; nulls last in both directions.
    expect(outOfOrder(list, byName, rows, 'b')).toBe(false);
    const renamed = rows.map((row) =>
      row.id === 'a' ? { ...row, name: 'Duy' } : row,
    );
    expect(outOfOrder(list, byName, renamed, 'a')).toBe(true);
    // Default sort of the query: a contact edited now moves to the top.
    const view = {
      ...list,
      defaultSort: { field: 'updated_at', dir: 'desc' as const },
    };
    expect(outOfOrder(view, undefined, rows, 'b')).toBe(false);
    const touched = rows.map((row) =>
      row.id === 'b'
        ? { ...row, updated_at: '2026-12-25T04:00:00.000000Z' }
        : row,
    );
    expect(outOfOrder(view, undefined, touched, 'b')).toBe(true);
    // No sort: id order never changes on a save.
    expect(outOfOrder(list, undefined, renamed, 'a')).toBe(false);
    expect(outOfOrder(list, byName, rows, 'missing')).toBe(false);
  });
});

// C05-S19: the status cell of a list that moves with a machine (ADR-024 §2).
const edge = (from: string, to: string) => ({
  from,
  to,
  command: 'tasks.change_task_status',
  idInput: 'taskId',
  toInput: 'status',
  expectedFromInput: 'expectedStatus',
});
const tasks: View = {
  entity: 'tasks.task',
  kind: 'list',
  labelKey: 'tasks.module.label',
  query: 'tasks.list_tasks',
  columns: [
    { field: 'title', kind: 'text' },
    {
      field: 'status',
      kind: 'enum',
      enumLabels: {
        todo: 'tasks.task.status.todo',
        doing: 'tasks.task.status.doing',
        done: 'tasks.task.status.done',
      },
    },
  ],
  board: {
    field: 'status',
    columns: [],
    transitions: [
      edge('todo', 'doing'),
      edge('todo', 'done'),
      edge('doing', 'done'),
    ],
  },
};

describe('status cell on a list (C05-S19, ADR-024 §2)', () => {
  it('moves from 768px when the list carries edges (AC1)', () => {
    expect(rowMoves(tasks, true)).toEqual({
      field: 'status',
      transitions: tasks.board?.transitions,
    });
    // Below 768px the phone keeps C05: no in-row change.
    expect(rowMoves(tasks, false)).toBeUndefined();
  });
  it('is read-only on a list without moveWith (AC6) or for a reader', () => {
    expect(rowMoves({ ...tasks, board: undefined }, true)).toBeUndefined();
    expect(
      rowMoves(
        { ...tasks, board: { field: 'status', columns: [], transitions: [] } },
        true,
      ),
    ).toBeUndefined();
    // A board view is not a list: the board has its own menu.
    expect(rowMoves({ ...tasks, kind: 'kanban' }, true)).toBeUndefined();
  });
  it('offers only the edges leaving the current state (AC1)', () => {
    const moves = rowMoves(tasks, true);
    if (!moves) throw new Error('moves');
    expect(movesFrom(moves, 'todo').map((move) => move.to)).toEqual([
      'doing',
      'done',
    ]);
    expect(movesFrom(moves, 'doing').map((move) => move.to)).toEqual(['done']);
    expect(movesFrom(moves, 'done')).toEqual([]);
    expect(movesFrom(moves, null)).toEqual([]);
  });
  it('treats a refusal of the target or source as a denied move (AC3)', () => {
    const move = edge('todo', 'doing');
    const code = 'tasks.transition_not_allowed';
    // Stale source, then an edge the machine does not allow.
    expect(
      moveDenied({ code, details: { paths: ['expectedStatus'] } }, move),
    ).toBe(true);
    expect(moveDenied({ code, details: { paths: ['status'] } }, move)).toBe(
      true,
    );
    expect(moveDenied({ code, details: { field: 'status' } }, move)).toBe(true);
    expect(
      moveDenied(
        { code, details: { fieldCodes: { expectedStatus: code } } },
        move,
      ),
    ).toBe(true);
    // A missing record or any other refusal is not about the edge.
    expect(
      moveDenied(
        { code: 'tasks.task_not_found', details: { paths: ['taskId'] } },
        move,
      ),
    ).toBe(false);
    expect(moveDenied({ code: 'workspace.forbidden' }, move)).toBe(false);
  });
});

// K01-P6: grid cells of a row outside the edit form's `availableWhen` are
// read-only (ADR-026 §6.8 D); the command still decides.
const p6List: View = {
  entity: 'sample.doc',
  kind: 'list',
  labelKey: 'sample.doc',
  query: 'sample.docs',
  columns: [
    { field: 'title', kind: 'text', labelKey: 'sample.title' },
    { field: 'state', kind: 'enum', labelKey: 'sample.state', readOnly: true },
  ],
};
const p6Edit = (extra: Partial<NonNullable<View['form']>>): View => ({
  entity: 'sample.doc',
  kind: 'form',
  labelKey: 'sample.doc',
  query: 'sample.docs',
  command: 'sample.update',
  formMode: 'edit',
  form: {
    idInput: 'docId',
    idOutput: 'docId',
    undoable: true,
    fields: [
      {
        input: 'title',
        field: 'title',
        kind: 'text',
        required: true,
        nullable: false,
      },
    ],
    ...extra,
  },
});

describe('rowFields (K01-P6, ADR-026 §6.8 D)', () => {
  it('keeps the bound fields of a row in the states of availableWhen', () => {
    const editing = cellEditing(
      p6List,
      p6List.columns ?? [],
      p6Edit({ availableWhen: { field: 'state', in: ['open'] } }),
      true,
    );
    expect(editing?.availableWhen).toEqual({ field: 'state', in: ['open'] });
    expect([...(rowFields(editing, { state: 'open' })?.keys() ?? [])]).toEqual([
      'title',
    ]);
    expect(rowFields(editing, { state: 'locked' })).toBeUndefined();
    expect(rowFields(editing, {})).toBeUndefined();
  });
  it('keeps every row editable without availableWhen, none without editing', () => {
    const editing = cellEditing(p6List, p6List.columns ?? [], p6Edit({}), true);
    expect(editing?.availableWhen).toBeUndefined();
    expect(rowFields(editing, { state: 'locked' })?.has('title')).toBe(true);
    expect(rowFields(undefined, { state: 'open' })).toBeUndefined();
  });
});

// C16-S06, C16-S07 (ADR-025 §4): custom fields edit on the cell by kind,
// Relation (one or many) included.
const meta = (
  patch: Partial<CustomFieldMeta> & { key: string; kind: string },
): CustomFieldMeta => ({
  id: '0198a000-0000-7000-8000-000000000000',
  label: 'Trường',
  pii: false,
  position: 0,
  sortable: false,
  ...patch,
});
const customMeta = {
  number: meta({ key: 'k', kind: 'number', label: 'Số lượng' }),
  enum: meta({ key: 'tag', kind: 'enum', label: 'Nhãn' }),
  rating: meta({ key: 'stars', kind: 'rating', label: 'Sao' }),
  bool: meta({ key: 'ok', kind: 'bool', label: 'Đồng ý' }),
  url: meta({ key: 'web', kind: 'url', label: 'Web' }),
  relation: meta({
    key: 'rel',
    kind: 'relation',
    label: 'Liên kết',
    target: 'contacts.contact',
    multiple: false,
  }),
  relMany: meta({
    key: 'rels',
    kind: 'relation',
    label: 'Liên kết nhiều',
    target: 'contacts.contact',
    multiple: true,
  }),
  multi: meta({ key: 'many', kind: 'multi_select', label: 'Nhiều' }),
};
const customList: View = {
  ...list,
  columns: [
    ...(list.columns ?? []),
    customColumn(customMeta.number),
    customColumn(customMeta.enum),
    customColumn(customMeta.rating),
    customColumn(customMeta.bool),
    customColumn(customMeta.url),
    customColumn(customMeta.relation),
    customColumn(customMeta.relMany),
    customColumn(customMeta.multi),
  ],
};

describe('custom field cells (C16-S06, C16-S07, ADR-025 §4)', () => {
  it('binds edit forms to custom columns by kind, relation included', () => {
    const editing = cellEditing(
      customList,
      customList.columns ?? [],
      form,
      true,
    );
    for (const key of [
      'custom.k',
      'custom.tag',
      'custom.stars',
      'custom.ok',
      'custom.web',
      'custom.rel',
      'custom.rels',
      'custom.many',
    ])
      expect(editing?.fields.has(key)).toBe(true);
    expect(editing?.fields.get('custom.rel')).toEqual(
      customCellField(customMeta.relation),
    );
    expect(editing?.fields.get('custom.k')).toEqual(
      customCellField(customMeta.number),
    );
    expect(editing?.fields.get('custom.k')).toMatchObject({
      input: 'custom.k',
      field: 'custom.k',
      kind: 'number',
      required: false,
      nullable: true,
    });
  });

  it('adds none when narrow or the form has no undo', () => {
    expect(
      cellEditing(customList, customList.columns ?? [], form, false),
    ).toBeUndefined();
    const withoutUndo = { ...form.form, idOutput: 'contactId', fields: [] };
    delete withoutUndo.undoable;
    expect(
      cellEditing(
        customList,
        customList.columns ?? [],
        { ...form, form: withoutUndo },
        true,
      ),
    ).toBeUndefined();
  });

  it('sends the custom object with the id and one key (AC5)', () => {
    const editing = cellEditing(
      customList,
      customList.columns ?? [],
      form,
      true,
    );
    if (!editing) throw new Error('editing');
    const field = editing.fields.get('custom.k');
    if (!field) throw new Error('field');
    expect(cellInput(editing, field, 'id-1', 12)).toEqual({
      contactId: 'id-1',
      custom: { k: 12 },
    });
  });

  it('turns text into the stored value and sees unchanged values', () => {
    const money = customCellField(
      meta({ key: 'price', kind: 'money', label: 'Giá' }),
    );
    const number = customCellField(customMeta.number);
    expect(cellText(money, 1250000)).toBe('1.250.000');
    expect(cellValue(money, '1.250.000', null)).toEqual({ value: 1250000 });
    expect(cellValue(number, '12', 12)).toBeUndefined();
    expect(cellValue(number, '', 12)).toEqual({ value: null });
    expect(cellValue(number, ' ', null)).toBeUndefined();
  });

  it('keeps multi-select values as arrays and clears to null (T22)', () => {
    const many = customCellField(customMeta.multi);
    expect(
      cellValue(many, JSON.stringify(['a', 'b']), ['a', 'b']),
    ).toBeUndefined();
    expect(cellValue(many, ['a', 'b'], ['a', 'b'])).toBeUndefined();
    expect(cellValue(many, ['b', 'a'], ['a', 'b'])).toEqual({
      value: ['b', 'a'],
    });
    expect(cellValue(many, JSON.stringify([]), ['a', 'b'])).toEqual({
      value: null,
    });
    expect(cellValue(many, '', ['a', 'b'])).toEqual({ value: null });
    expect(cellValue(many, ['a'], null)).toEqual({ value: ['a'] });
    expect(
      cellValue(many, JSON.stringify(['a', 'b', 'c']), ['a', 'b']),
    ).toEqual({ value: ['a', 'b', 'c'] });
  });

  it('sends a multi-select array in the custom object (AC5)', () => {
    const editing = cellEditing(
      customList,
      customList.columns ?? [],
      form,
      true,
    );
    if (!editing) throw new Error('editing');
    const field = editing.fields.get('custom.many');
    if (!field) throw new Error('field');
    expect(cellInput(editing, field, 'id-1', ['a', 'b'])).toEqual({
      contactId: 'id-1',
      custom: { many: ['a', 'b'] },
    });
  });

  it('turns one relation id into the stored value, blank to null (C16-S07)', () => {
    const one = customCellField(customMeta.relation);
    expect(cellValue(one, 'c2', 'c1')).toEqual({ value: 'c2' });
    expect(cellValue(one, 'c1', 'c1')).toBeUndefined();
    expect(cellValue(one, '', 'c1')).toEqual({ value: null });
    expect(cellValue(one, '  ', 'c1')).toEqual({ value: null });
    expect(cellValue(one, '', null)).toBeUndefined();
    expect(cellValue(one, 'c1', null)).toEqual({ value: 'c1' });
  });

  it('keeps a multiple relation as id arrays and clears to null (C16-S07)', () => {
    const many = customCellField(customMeta.relMany);
    expect(
      cellValue(many, JSON.stringify(['a', 'b']), ['a', 'b']),
    ).toBeUndefined();
    expect(cellValue(many, JSON.stringify(['b', 'a']), ['a', 'b'])).toEqual({
      value: ['b', 'a'],
    });
    expect(cellValue(many, JSON.stringify(['a']), ['a', 'b'])).toEqual({
      value: ['a'],
    });
    expect(cellValue(many, JSON.stringify([]), ['a'])).toEqual({ value: null });
    expect(cellValue(many, '', ['a'])).toEqual({ value: null });
    expect(cellValue(many, JSON.stringify(['a']), null)).toEqual({
      value: ['a'],
    });
    expect(cellValue(many, JSON.stringify([]), null)).toBeUndefined();
  });

  it('sends a relation id or list in the custom object (C16-S07)', () => {
    const editing = cellEditing(
      customList,
      customList.columns ?? [],
      form,
      true,
    );
    if (!editing) throw new Error('editing');
    const one = editing.fields.get('custom.rel');
    if (!one) throw new Error('field');
    expect(cellInput(editing, one, 'id-1', 'c9')).toEqual({
      contactId: 'id-1',
      custom: { rel: 'c9' },
    });
    expect(cellInput(editing, one, 'id-1', null)).toEqual({
      contactId: 'id-1',
      custom: { rel: null },
    });
    const many = editing.fields.get('custom.rels');
    if (!many) throw new Error('field');
    expect(cellInput(editing, many, 'id-1', ['a', 'b'])).toEqual({
      contactId: 'id-1',
      custom: { rels: ['a', 'b'] },
    });
  });

  it('shows relation_unavailable at the relation cell as choice_gone (C16-S07)', () => {
    const one = customCellField(customMeta.relation);
    expect(
      cellRejection(
        {
          code: 'command.invalid_input',
          details: {
            paths: ['custom.rel'],
            fieldCodes: {
              'custom.rel': 'platform.custom_field.relation_unavailable',
            },
          },
        },
        one,
        'Liên kết',
        'c9',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.choice_gone'] });
    expect(
      cellRejection(
        {
          code: 'platform.custom_field.relation_unavailable',
          details: { paths: ['custom.rel'] },
        },
        one,
        'Liên kết',
        'c9',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.choice_gone'] });
  });

  it('clears a typed custom value to null, never an empty string (ADR-025, #327)', () => {
    const note = customCellField(
      meta({ key: 'k', kind: 'text', label: 'Ghi chú' }),
    );
    expect(cellValue(note, '   ', 'abc')).toEqual({ value: null });
    const editing = cellEditing(
      customList,
      customList.columns ?? [],
      form,
      true,
    );
    if (!editing) throw new Error('editing');
    expect(cellInput(editing, note, 'id-1', null)).toEqual({
      contactId: 'id-1',
      custom: { k: null },
    });
  });

  it('checks format locally with custom copy (AC3)', () => {
    const number = customCellField(customMeta.number);
    const url = customCellField(customMeta.url);
    expect(cellCheck(number, 'abc', 'Số lượng')).toBe(
      vi['admin.invalid_number'],
    );
    expect(cellCheck(url, 'ftp://x', 'Web')).toBe(vi['admin.invalid_link']);
    expect(cellCheck(number, '', 'Số lượng')).toBeUndefined();
  });

  it('shows custom refusals at the cell, generic ones at the banner', () => {
    const field = customCellField(customMeta.number);
    expect(
      cellRejection(
        {
          code: 'platform.custom_field.invalid_number',
          details: { field: 'custom.k' },
        },
        field,
        'Số lượng',
        'abc',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.invalid_number'] });
    expect(
      cellRejection(
        {
          code: 'platform.custom_field.too_large',
          details: { field: 'custom.k' },
        },
        field,
        'Số lượng',
        '1',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.custom_too_large'] });
    expect(
      cellRejection(
        {
          code: 'command.invalid_input',
          details: {
            paths: ['custom.k'],
            fieldCodes: { 'custom.k': 'platform.custom_field.invalid_url' },
          },
        },
        field,
        'Số lượng',
        'x',
      ),
    ).toEqual({ at: 'cell', text: vi['admin.invalid_link'] });
    // A refusal about no custom value cannot sit on this cell.
    expect(
      cellRejection(
        { code: 'command.invalid_input', details: { paths: ['phone'] } },
        field,
        'Số lượng',
        '1',
      ),
    ).toEqual({ at: 'banner', text: vi['admin.save_error'] });
  });
});
