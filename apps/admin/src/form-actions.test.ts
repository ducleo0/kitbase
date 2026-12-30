// K01-P4: which action and parent forms a detail page offers, and the inputs
// the admin fills for them (ADR-026 §6.3).
import { describe, expect, it } from 'vitest';
import {
  actionInput,
  arrangeActions,
  availableFor,
  detailActions,
  dialogHeading,
  doneMessage,
  edgeInput,
  prefillValues,
  runsNow,
  withMenuEdit,
  withRunNowEdges,
  type FormView,
} from './form-actions.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { quoteDue, toInput } from './record-form.js';

const id = '00000000-0000-4000-8000-0000000000a1';
const form = (
  extra: Partial<NonNullable<FormView['form']>>,
  view: Partial<FormView> = {},
): FormView => ({
  entity: 'sample.doc',
  kind: 'form',
  labelKey: 'sample.doc',
  command: 'sample.act',
  formMode: 'action',
  ...view,
  form: { idInput: 'docId', idOutput: 'docId', fields: [], ...extra },
});

describe('detailActions', () => {
  const record = { id, state: 'open' };
  it('offers an action whose availableWhen holds and hides it otherwise', () => {
    const ship = form({
      key: 'ship',
      availableWhen: { field: 'state', in: ['open', 'late'] },
    });
    expect(detailActions(record, [ship], []).map((a) => a.view)).toEqual([
      ship,
    ]);
    expect(detailActions({ ...record, state: 'done' }, [ship], [])).toEqual([]);
  });

  it('fills id, target and source from the edge leaving the record state', () => {
    const ship = form({
      key: 'ship',
      transitions: [
        {
          field: 'state',
          from: 'open',
          to: 'sent',
          toInput: 'to',
          expectedFromInput: 'from',
        },
        {
          field: 'state',
          from: 'late',
          to: 'sent',
          toInput: 'to',
          expectedFromInput: 'from',
        },
      ],
    });
    expect(detailActions(record, [ship], [])[0]?.fixed).toEqual({
      docId: id,
      to: 'sent',
      from: 'open',
    });
    // No edge leaves this state: the admin cannot fill the inputs.
    expect(detailActions({ ...record, state: 'sent' }, [ship], [])).toEqual([]);
    // Every edge switched off: never offered.
    expect(
      detailActions(record, [form({ key: 'ship', transitions: [] })], []),
    ).toEqual([]);
  });

  it('lists actions first, then parent forms filled with the parent id', () => {
    const cancel = form({ key: 'cancel' });
    const pay = form(
      { key: 'pay', parent: { input: 'docId', entity: 'sample.doc' } },
      { entity: 'sample.payment', formMode: 'create' },
    );
    expect(
      detailActions(record, [cancel], [pay]).map((a) => [
        a.view.form?.key,
        a.fixed,
      ]),
    ).toEqual([
      ['cancel', { docId: id }],
      ['pay', { docId: id }],
    ]);
  });

  it('offers nothing without a record id', () => {
    expect(detailActions({}, [form({ key: 'x' })], [])).toEqual([]);
  });

  it('offers a parent form only in the states of availableWhen', () => {
    const pay = form(
      {
        key: 'pay',
        parent: { input: 'docId', entity: 'sample.doc' },
        availableWhen: { field: 'state', in: ['open', 'late'] },
      },
      { entity: 'sample.payment', formMode: 'create' },
    );
    expect(detailActions(record, [], [pay])).toEqual([
      { view: pay, fixed: { docId: id } },
    ]);
    expect(
      detailActions({ ...record, state: 'late' }, [], [pay])[0]?.view,
    ).toBe(pay);
    expect(detailActions({ ...record, state: 'done' }, [], [pay])).toEqual([]);
    expect(detailActions({ id }, [], [pay])).toEqual([]);
  });

  it('keeps a parent form without availableWhen in every state', () => {
    const pay = form(
      { key: 'pay', parent: { input: 'docId', entity: 'sample.doc' } },
      { entity: 'sample.payment', formMode: 'create' },
    );
    expect(
      detailActions({ ...record, state: 'done' }, [], [pay])[0]?.view,
    ).toBe(pay);
  });

  it('keeps a parent form with placement menu out of the primary slot', () => {
    const pay = form(
      {
        key: 'pay',
        parent: { input: 'docId', entity: 'sample.doc' },
        placement: 'menu',
      },
      { entity: 'sample.payment', formMode: 'create' },
    );
    const offered = detailActions(record, [form({ key: 'ship' })], [pay]);
    const arranged = arrangeActions(offered);
    expect(arranged.primary?.view.form?.key).toBe('ship');
    expect(arranged.more.map((a) => a.view.form?.key)).toEqual(['pay']);
    expect(arranged.danger).toEqual([]);
  });
});

describe('edgeInput', () => {
  it('sends id, target and source of the moved card', () => {
    expect(
      edgeInput(
        { idInput: 'docId', toInput: 'to', expectedFromInput: 'from' },
        id,
        'open',
        'sent',
      ),
    ).toEqual({ docId: id, to: 'sent', from: 'open' });
  });
});

describe('actionInput', () => {
  const fields = [
    { input: 'carrier', required: true, nullable: false },
    { input: 'note', required: false, nullable: true },
    { input: 'code', required: false, nullable: false },
    { input: 'urgent', required: false, nullable: false, kind: 'bool' },
  ];
  it('sends every field: blank nullable as null, blank optional left out', () => {
    expect(
      actionInput(
        fields,
        { carrier: 'ghn', note: ' ', code: '' },
        (f, v) => (f.kind === 'bool' ? v === 'true' : v),
        { docId: id },
      ),
    ).toEqual({ carrier: 'ghn', note: null, urgent: false, docId: id });
  });
  it('fixed inputs win over a field of the same name', () => {
    expect(
      actionInput(fields.slice(0, 1), { carrier: 'x' }, (_f, v) => v, {
        carrier: 'y',
      }),
    ).toEqual({ carrier: 'y' });
  });
});

describe('arrangeActions (K01-P5, #310)', () => {
  const ship = form({ key: 'ship' });
  const pay = form({ key: 'pay' });
  const cancel = form({ key: 'cancel', tone: 'danger' });
  const close = form({ key: 'close', tone: 'danger' });
  const of = (...views: FormView[]) => views.map((view) => ({ view }));
  const keys = (actions: { view: FormView }[]) =>
    actions.map((action) => action.view.form?.key);

  it('never makes a danger form primary, even alone', () => {
    const alone = arrangeActions(of(cancel));
    expect(alone.primary).toBeUndefined();
    expect(keys(alone.more)).toEqual([]);
    expect(keys(alone.danger)).toEqual(['cancel']);
  });

  it('puts danger forms last, after the calm ones, in manifest order', () => {
    const arranged = arrangeActions(of(cancel, ship, close, pay));
    expect(arranged.primary?.view).toBe(ship);
    expect(keys(arranged.more)).toEqual(['pay']);
    expect(keys(arranged.danger)).toEqual(['cancel', 'close']);
  });

  it('keeps placement menu forms in "…", after the others, before danger (ADR-026 §6.7)', () => {
    const options = form({ key: 'options', placement: 'menu' });
    const alone = arrangeActions(of(options));
    expect(alone.primary).toBeUndefined();
    expect(keys(alone.more)).toEqual(['options']);
    const arranged = arrangeActions(of(options, cancel, pay, ship));
    expect(arranged.primary?.view).toBe(pay);
    expect(keys(arranged.more)).toEqual(['ship', 'options']);
    expect(keys(arranged.danger)).toEqual(['cancel']);
  });

  it('keeps the K01-P4 order when no form has a tone', () => {
    const arranged = arrangeActions(of(pay, ship));
    expect(arranged.primary?.view).toBe(pay);
    expect(keys(arranged.more)).toEqual(['ship']);
    expect(arranged.danger).toEqual([]);
  });
});

describe('dialogHeading (K01-P5, #310)', () => {
  const copy = (key: string | undefined) =>
    ({
      'orders.cmd.cancel': 'Huỷ đơn',
      'orders.cancel.title': 'Huỷ đơn {code}?',
      'inventory.adjust.title': 'Điều chỉnh tồn {name}',
    })[key ?? ''] ?? 'Danh sách';

  it('fills {code} with the source title and drops the subtitle', () => {
    expect(
      dialogHeading(
        { labelKey: 'orders.cmd.cancel', titleKey: 'orders.cancel.title' },
        copy,
        'DH-0042',
      ),
    ).toEqual({ title: 'Huỷ đơn DH-0042?', subtitle: undefined });
  });

  it('fills {name} the same way', () => {
    expect(
      dialogHeading(
        { labelKey: 'orders.cmd.cancel', titleKey: 'inventory.adjust.title' },
        copy,
        'Áo thun',
      ).title,
    ).toBe('Điều chỉnh tồn Áo thun');
  });

  it('keeps a code with replacement patterns as typed', () => {
    expect(
      dialogHeading(
        { labelKey: 'orders.cmd.cancel', titleKey: 'orders.cancel.title' },
        copy,
        'A$&B',
      ).title,
    ).toBe('Huỷ đơn A$&B?');
  });

  it('keeps the K01-P4 title and subtitle without titleKey', () => {
    expect(
      dialogHeading({ labelKey: 'orders.cmd.cancel' }, copy, 'DH-0042'),
    ).toEqual({ title: 'Huỷ đơn', subtitle: 'DH-0042' });
  });

  it('falls back to the label when the source is unknown', () => {
    expect(
      dialogHeading(
        { labelKey: 'orders.cmd.cancel', titleKey: 'orders.cancel.title' },
        copy,
        undefined,
      ),
    ).toEqual({ title: 'Huỷ đơn', subtitle: undefined });
  });
});

describe('prefillValues (K01-P5, #310)', () => {
  const fields = [
    {
      input: 'refund',
      field: 'refunded',
      kind: 'money' as const,
      required: true,
      nullable: false,
    },
    {
      input: 'reason',
      field: 'cancel_reason',
      kind: 'text' as const,
      required: true,
      nullable: false,
    },
  ];

  it('fills money as whole đồng in the field format', () => {
    expect(
      prefillValues(fields, { refund: 'paid' }, { paid: 1250000 }, toInput),
    ).toEqual({ refund: '1.250.000' });
  });

  it('fills zero, which is a value', () => {
    expect(
      prefillValues(fields, { refund: 'paid' }, { paid: 0 }, toInput),
    ).toEqual({ refund: '0' });
  });

  it('leaves the input blank when the column is missing, null or empty', () => {
    for (const row of [{}, { paid: null }, { paid: '' }])
      expect(prefillValues(fields, { refund: 'paid' }, row, toInput)).toEqual(
        {},
      );
  });

  it('ignores an input that is not a field of the form', () => {
    expect(
      prefillValues(fields, { other: 'paid' }, { paid: 5 }, toInput),
    ).toEqual({});
  });

  it('gives nothing without prefill or row', () => {
    expect(prefillValues(fields, undefined, { paid: 5 }, toInput)).toEqual({});
    expect(
      prefillValues(fields, { refund: 'paid' }, undefined, toInput),
    ).toEqual({});
  });
});

describe('runsNow (K01-P6, ADR-026 §6.8 E)', () => {
  it('runs an action form with no field, lines, sentence or tone at once', () => {
    expect(runsNow(form({}))).toBe(true);
  });
  it('opens a dialog when the form has a field, lines, a sentence or a tone', () => {
    const line = {
      input: 'lines',
      entity: 'sample.line',
      labelKey: 'sample.lines',
      query: 'sample.lines',
      parentColumn: 'doc_id',
      lineIdInput: 'lineId',
      min: 0,
      max: 5,
      fields: [],
    };
    expect(
      runsNow(
        form({
          fields: [
            {
              input: 'note',
              field: 'note',
              kind: 'text',
              required: false,
              nullable: true,
            },
          ],
        }),
      ),
    ).toBe(false);
    expect(runsNow(form({ lines: line }))).toBe(false);
    expect(runsNow(form({ bodyKey: 'sample.body' }))).toBe(false);
    expect(runsNow(form({ tone: 'danger' }))).toBe(false);
  });
  it('never runs a create or edit form at once', () => {
    expect(runsNow(form({}, { formMode: 'edit' }))).toBe(false);
    expect(runsNow(form({}, { formMode: 'create' }))).toBe(false);
    expect(runsNow(undefined)).toBe(false);
  });
});

describe('withRunNowEdges (K01-P6, ADR-026 §6.8 E)', () => {
  const edge = (to: string, key?: string) => ({
    from: 'open',
    to,
    command: 'sample.move',
    idInput: 'docId',
    toInput: 'to',
    expectedFromInput: 'from',
    ...(key ? { form: key } : {}),
  });
  const schema = (views: FormView[]): WorkspaceSchema => ({
    schemaHash: 'h',
    modules: [{ id: 'sample', labelKey: 'sample.title', views, screens: [] }],
  });
  const board: FormView = {
    entity: 'sample.doc',
    kind: 'kanban',
    labelKey: 'sample.doc',
    board: {
      field: 'state',
      columns: [],
      transitions: [edge('locked', 'lock'), edge('void', 'void'), edge('done')],
    },
  };
  it('drops `form` from an edge whose form runs at once, keeps the others', () => {
    const lock = form({ key: 'lock', doneKey: 'sample.done' });
    const voided = form({ key: 'void', tone: 'danger' });
    const next = withRunNowEdges(schema([board, lock, voided]));
    expect(next.modules[0]?.views[0]?.board?.transitions).toEqual([
      { ...edge('locked'), doneKey: 'sample.done' },
      edge('void', 'void'),
      edge('done'),
    ]);
    expect(next.modules[0]?.views.slice(1)).toEqual([lock, voided]);
  });
  it('leaves `doneKey` undefined when the run-now form declares none', () => {
    const lock = form({ key: 'lock' });
    const next = withRunNowEdges(schema([board, lock]));
    const transitions = next.modules[0]?.views[0]?.board?.transitions;
    expect(transitions?.[0]?.doneKey).toBeUndefined();
    expect(transitions?.[0]).not.toHaveProperty('form');
  });
  it('returns the views unchanged when no edge form runs at once', () => {
    const views = [board, form({ key: 'lock', bodyKey: 'sample.body' })];
    expect(withRunNowEdges(schema(views)).modules[0]?.views).toEqual(views);
  });
});

describe('doneMessage (K01-P6, ADR-026 §6.8 C)', () => {
  const copy = {
    'sample.done': 'Đã khoá {code}',
    'sample.named': 'Đã lưu {name}, mã {code}',
    'sample.other': 'Đã thu {amount}',
  };
  it('fills {code} and {name} with the title', () => {
    expect(doneMessage('sample.done', 'DH-001', copy)).toBe('Đã khoá DH-001');
    expect(doneMessage('sample.named', 'A', copy)).toBe('Đã lưu A, mã A');
  });
  it('keeps a title holding replacement patterns as typed', () => {
    expect(doneMessage('sample.done', '$&-1', copy)).toBe('Đã khoá $&-1');
  });
  it('gives the generic toast without key, copy, title, or with another placeholder', () => {
    expect(doneMessage(undefined, 'DH-001', copy)).toBeUndefined();
    expect(doneMessage('sample.missing', 'DH-001', copy)).toBeUndefined();
    expect(doneMessage('sample.done', undefined, copy)).toBeUndefined();
    expect(doneMessage('sample.done', '  ', copy)).toBeUndefined();
    expect(doneMessage('sample.done', '—', copy)).toBeUndefined();
    expect(doneMessage('sample.other', 'DH-001', copy)).toBeUndefined();
  });
});

describe('edit form by state (K01-P6, ADR-026 §6.8 D)', () => {
  const edit = form(
    {
      key: 'edit',
      placement: 'menu',
      availableWhen: { field: 'state', in: ['open'] },
    },
    { formMode: 'edit', command: 'sample.update' },
  );
  it('offers the edit form only in the states of availableWhen', () => {
    expect(availableFor(edit.form, { state: 'open' })).toBe(true);
    expect(availableFor(edit.form, { state: 'locked' })).toBe(false);
    expect(availableFor(edit.form, {})).toBe(false);
    expect(availableFor(form({}).form, { state: 'locked' })).toBe(true);
    expect(detailActions({ id, state: 'open' }, [edit], [])).toEqual([
      { view: edit, fixed: {} },
    ]);
    expect(detailActions({ id, state: 'locked' }, [edit], [])).toEqual([]);
  });
  it('puts a menu edit form among the actions in admin.views order, before danger', () => {
    const lock = form({ key: 'lock' });
    const voided = form({ key: 'void', tone: 'danger' });
    const order = [edit, lock, voided];
    const views = withMenuEdit([lock, voided], edit, order);
    expect(views).toEqual([edit, lock, voided]);
    const arranged = arrangeActions(
      detailActions({ id, state: 'open' }, views, []),
    );
    expect(arranged.primary?.view).toBe(lock);
    expect(arranged.more.map((a) => a.view)).toEqual([edit]);
    expect(arranged.danger.map((a) => a.view)).toEqual([voided]);
  });
  it('keeps an edit form without placement out of the menu', () => {
    const plain = form({}, { formMode: 'edit' });
    expect(withMenuEdit([form({ key: 'lock' })], plain, [plain])).toHaveLength(
      1,
    );
    expect(withMenuEdit([], undefined, [])).toEqual([]);
  });
});

describe('quoteDue (K01-P7, ADR-026 §6.9 D)', () => {
  it('does not price a new form on open without quoteOnOpen', () => {
    expect(
      quoteDue({
        first: true,
        quoteOnOpen: false,
        quiet: undefined,
        signature: '{}',
      }),
    ).toBe(false);
  });
  it('quotes once on open when quoteOnOpen is declared', () => {
    expect(
      quoteDue({
        first: true,
        quoteOnOpen: true,
        quiet: undefined,
        signature: '{}',
      }),
    ).toBe(true);
  });
  it('does not quote the defaults the open quote itself applied', () => {
    expect(
      quoteDue({
        first: false,
        quoteOnOpen: true,
        quiet: '{"ref":"a"}',
        signature: '{"ref":"a"}',
      }),
    ).toBe(false);
  });
  it('quotes again once the user changes something after the open quote', () => {
    expect(
      quoteDue({
        first: false,
        quoteOnOpen: true,
        quiet: '{"ref":"a"}',
        signature: '{"ref":"a","qty":2}',
      }),
    ).toBe(true);
    expect(
      quoteDue({
        first: false,
        quoteOnOpen: false,
        quiet: undefined,
        signature: '{"ref":"a","qty":2}',
      }),
    ).toBe(true);
  });
});
