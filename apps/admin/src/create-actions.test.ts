// K01-P7: one create button per create form without a parent, in manifest order.
import { describe, expect, it } from 'vitest';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { buildCreateActions } from './collection-list.js';
import { vi } from './i18n/vi.js';

type View = WorkspaceSchema['modules'][number]['views'][number];

const view = (
  form: Partial<NonNullable<View['form']>>,
  patch: Partial<View> = {},
): View => ({
  entity: 'sample.doc',
  kind: 'form',
  labelKey: 'sample.doc',
  formMode: 'create',
  form: { idOutput: 'id', fields: [], ...form },
  ...patch,
});

describe('buildCreateActions', () => {
  it('lists create forms without a parent in manifest order', () => {
    const keyed = view({ key: 'return', labelKey: 'admin.edit' });
    const unkeyed = view({});
    const noLabel = view({ key: 'quick' });
    const views = [
      keyed,
      view({}, { formMode: 'edit' }),
      view({ key: 'act' }, { formMode: 'action' }),
      unkeyed,
      view({ parent: { input: 'parentId', entity: 'sample.doc' } }),
      noLabel,
    ];
    const opened: (string | undefined)[] = [];
    const actions = buildCreateActions(views, (key) => {
      opened.push(key);
    });
    expect(
      actions.map((action) => ({
        key: action.key,
        label: action.label,
        primary: action.primary,
      })),
    ).toEqual([
      { key: 'return', label: vi['admin.edit'], primary: false },
      { key: undefined, label: vi['admin.create'], primary: true },
      { key: 'quick', label: vi['admin.create'], primary: false },
    ]);
    for (const action of actions) action.onClick();
    expect(opened).toEqual(['return', undefined, 'quick']);
  });

  it('returns nothing when there is no create form', () => {
    expect(
      buildCreateActions([view({}, { formMode: 'edit' })], () => undefined),
    ).toEqual([]);
  });
});
