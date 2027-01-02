// K01-P5 (#310, module-manifest.md §3.7): the copy behind a command dialog.
// The SDK has no copy table, so the check takes the manifest and a copy
// table: tested on fixtures, then run on every module of the repo against
// the approved copy (copy/vi.md).
import { describe, expect, it } from 'vitest';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { vi } from '../../packages/platform/i18n/vi.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { productModules } from '../../apps/api/src/composition.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { billModule } from './fixtures/bill-module.js';
import { markModule, ticketModule } from './fixtures/ticket-module.js';
import { slipModule } from './fixtures/slip-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
const CANCEL = 5;
const PATH = 'admin.views.form.bill_sample.bill.action.cancel';
const copy = {
  'sample.title': 'Huỷ phiếu {code}?',
  'sample.title_name': 'Điều chỉnh {name}',
  'sample.title_plain': 'Huỷ phiếu',
  'sample.title_other': 'Hoàn {amount} cho phiếu {code}',
  'sample.body': 'Phiếu chuyển sang Đã huỷ.',
  'sample.body_slot': 'Tồn giảm lại {n} món.',
  'sample.code_hint': 'Mã in trên phiếu.',
  'sample.hint_slot': 'Có {n} món.',
  // The fixture's parent form keeps its own title.
  'orders.collect.title': 'Thu tiền phiếu {code}',
  'orders.cancel.title': 'Huỷ phiếu {code}',
  'orders.cancel.body': 'Phiếu chuyển sang Đã huỷ.',
};
const withCancel = (titleKey: string, bodyKey: string): ModuleManifest => {
  const views = structuredClone([...billModule.admin.views]);
  const view: View | undefined = views[CANCEL];
  if (!view?.form) throw new Error('no cancel form');
  view.form = { ...view.form, titleKey, bodyKey };
  return { ...billModule, admin: { ...billModule.admin, views } };
};

const CREATE_PATH = 'admin.views.form.bill_sample.bill.create';
const withCreateHint = (field: string, key: string): ModuleManifest => {
  const views = structuredClone([...billModule.admin.views]);
  const index = views.findIndex(
    (candidate) => 'form' in candidate && candidate.form?.mode === 'create',
  );
  const view: View | undefined = views[index];
  if (!view?.form) throw new Error('no create form');
  view.form = { ...view.form, hints: { [field]: key } };
  return { ...billModule, admin: { ...billModule.admin, views } };
};

describe('formCopyProblems (AC3)', () => {
  it.each([['sample.title'], ['sample.title_name'], ['sample.title_plain']])(
    'accepts the title %s and a body without placeholder',
    (title) => {
      expect(formCopyProblems(withCancel(title, 'sample.body'), copy)).toEqual(
        [],
      );
    },
  );

  it('rejects a titleKey missing from copy', () => {
    expect(
      formCopyProblems(withCancel('sample.missing', 'sample.body'), copy),
    ).toEqual([[`${PATH}.titleKey`, 'unknown copy key sample.missing']]);
  });

  it('rejects a bodyKey missing from copy', () => {
    expect(
      formCopyProblems(withCancel('sample.title', 'sample.gone'), copy),
    ).toEqual([[`${PATH}.bodyKey`, 'unknown copy key sample.gone']]);
  });

  it('rejects a title placeholder other than {code} and {name}', () => {
    expect(
      formCopyProblems(withCancel('sample.title_other', 'sample.body'), copy),
    ).toEqual([
      [`${PATH}.titleKey`, 'placeholder {amount} is not {code} or {name}'],
    ]);
  });

  it('rejects any placeholder in the body', () => {
    expect(
      formCopyProblems(withCancel('sample.title', 'sample.body_slot'), copy),
    ).toEqual([[`${PATH}.bodyKey`, 'placeholder {n} not allowed']]);
  });

  it('does not read a key from the copy object prototype', () => {
    expect(
      formCopyProblems(withCancel('toString', 'sample.body'), copy),
    ).toEqual([[`${PATH}.titleKey`, 'unknown copy key toString']]);
  });

  it('K01-S07: checks header hint copy keys like lines.hints', () => {
    expect(
      formCopyProblems(withCreateHint('code', 'sample.code_hint'), copy),
    ).toEqual([]);
    expect(
      formCopyProblems(withCreateHint('code', 'sample.gone'), copy),
    ).toEqual([[`${CREATE_PATH}.hints.code`, 'unknown copy key sample.gone']]);
    expect(
      formCopyProblems(withCreateHint('code', 'sample.hint_slot'), copy),
    ).toEqual([[`${CREATE_PATH}.hints.code`, 'placeholder {n} not allowed']]);
  });
});

describe('dialog copy of every module in the repo (AC3)', () => {
  const modules: ModuleManifest[] = [
    ...platformModules,
    ...productModules,
    ticketModule,
    markModule,
    slipModule,
    billModule,
  ];
  it.each(modules.map((module) => [module.id, module] as const))(
    '%s uses approved dialog copy',
    (_id, module) => {
      expect(formCopyProblems(module, vi)).toEqual([]);
    },
  );

  it('form labels of every module in the repo exist in approved copy', () => {
    for (const module of modules)
      for (const view of module.admin?.views ?? [])
        for (const [field, key] of Object.entries(view.form?.labels ?? {}))
          expect(
            Object.hasOwn(vi, key),
            `${module.id} ${view.entity} ${field}: ${key}`,
          ).toBe(true);
  });

  it('form hints of every module in the repo exist in approved copy', () => {
    for (const module of modules)
      for (const view of module.admin?.views ?? [])
        for (const [field, key] of Object.entries(view.form?.hints ?? {}))
          expect(
            Object.hasOwn(vi, key),
            `${module.id} ${view.entity} ${field}: ${key}`,
          ).toBe(true);
  });

  it('checks the fixture keys against copy/vi.md', () => {
    // The bill fixture declares both keys, so the run above is not vacuous.
    expect(vi['orders.cancel.title']).toContain('{code}');
    expect(vi['orders.cancel.body']).not.toMatch(/\{/);
  });
});
