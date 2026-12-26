// K01-P4: which action and parent forms a detail page offers, and the inputs
// the admin fills for them (ADR-026 §6.3).
import { describe, expect, it } from 'vitest';
import {
  actionInput,
  arrangeActions,
  detailActions,
  dialogHeading,
  edgeInput,
  prefillValues,
  type FormView,
} from './form-actions.js';
import { toInput } from './record-form.js';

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
