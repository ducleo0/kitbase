// K01-P4: which action and parent forms a detail page offers, and the inputs
// the admin fills for them (ADR-026 §6.3).
import { describe, expect, it } from 'vitest';
import {
  actionInput,
  detailActions,
  edgeInput,
  type FormView,
} from './form-actions.js';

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
