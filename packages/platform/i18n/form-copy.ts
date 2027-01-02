// K01-P5 (#310, module-manifest.md §3.7): the copy behind a command dialog.
// The SDK has no copy table, so this check takes one: `titleKey` and
// `bodyKey` exist in copy; a title only has `{code}` and `{name}`, which the
// admin fills from the source record; a consequence sentence has none.
// ADR-026 §6.7 (module-manifest.md §3.8): every `labels`, `hints` and `keys`
// key of value lines exists; only `keys.line`, `keys.remove` and `keys.value`
// take `{n}`, only `keys.removeValue` takes `{value}`, the rest take none.
// ADR-026 §6.8 (module-manifest.md §3.9): `doneKey` exists and has only
// `{code}`/`{name}`; picker keys, column and status labels exist, only
// `keys.picked` and `keys.submit` take `{n}`.
import { adminFormPath } from '../../sdk/src/admin-form.js';
import type { ModuleManifest } from '../../sdk/src/module.js';

const titleSlots = new Set(['code', 'name']);
const lineSlots: Readonly<Partial<Record<string, string>>> = {
  line: 'n',
  remove: 'n',
  value: 'n',
  removeValue: 'value',
};
const slots = (text: string) =>
  [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1] ?? '');

/** `[path, detail]` problems of the dialog copy keys of every form of a module. */
export function formCopyProblems(
  manifest: Pick<ModuleManifest, 'admin'>,
  copy: Readonly<Record<string, string>>,
): [string, string][] {
  const problems: [string, string][] = [];
  const text = (key: string) =>
    Object.hasOwn(copy, key) ? copy[key] : undefined;
  for (const view of manifest.admin?.views ?? []) {
    const form = view.form;
    if (view.kind !== 'form' || !form) continue;
    const base = adminFormPath(view);
    if (form.titleKey !== undefined) {
      const title = text(form.titleKey);
      if (title === undefined)
        problems.push([
          `${base}.titleKey`,
          `unknown copy key ${form.titleKey}`,
        ]);
      else
        for (const slot of slots(title))
          if (!titleSlots.has(slot))
            problems.push([
              `${base}.titleKey`,
              `placeholder {${slot}} is not {code} or {name}`,
            ]);
    }
    if (form.bodyKey !== undefined) {
      const body = text(form.bodyKey);
      if (body === undefined)
        problems.push([`${base}.bodyKey`, `unknown copy key ${form.bodyKey}`]);
      else
        for (const slot of slots(body))
          problems.push([
            `${base}.bodyKey`,
            `placeholder {${slot}} not allowed`,
          ]);
    }
    // ADR-026 §6.8 C: the toast fills only {code} and {name}.
    if (form.doneKey !== undefined) {
      const done = text(form.doneKey);
      if (done === undefined)
        problems.push([`${base}.doneKey`, `unknown copy key ${form.doneKey}`]);
      else
        for (const slot of slots(done))
          if (!titleSlots.has(slot))
            problems.push([
              `${base}.doneKey`,
              `placeholder {${slot}} is not {code} or {name}`,
            ]);
    }
    // K01-S07: header field hints are copy, checked like lines.hints.
    for (const [field, key] of Object.entries(form.hints ?? {})) {
      const hint = text(key);
      if (hint === undefined)
        problems.push([`${base}.hints.${field}`, `unknown copy key ${key}`]);
      else
        for (const slot of slots(hint))
          problems.push([
            `${base}.hints.${field}`,
            `placeholder {${slot}} not allowed`,
          ]);
    }
    const lines = form.lines;
    // ADR-026 §6.8 A: `picked` and `submit` take only {n}; every other key of
    // the picker, column label and status label takes none.
    const picker = lines?.picker;
    if (picker) {
      const pickPath = `${base}.lines.picker`;
      const keys: [string, string, string | undefined][] = [
        ...Object.entries(picker.keys).flatMap(
          ([name, key]): [string, string, string | undefined][] =>
            key === undefined
              ? []
              : [
                  [
                    `keys.${name}`,
                    key,
                    name === 'picked' || name === 'submit' ? 'n' : undefined,
                  ],
                ],
        ),
        ...picker.columns.flatMap((column): [string, string, undefined][] =>
          column.labelKey === undefined
            ? []
            : [
                [
                  `columns.${column.field}.labelKey`,
                  column.labelKey,
                  undefined,
                ],
              ],
        ),
        ...Object.entries(picker.status?.values ?? {}).map(
          ([value, label]): [string, string, undefined] => [
            `status.values.${value}.key`,
            label.key,
            undefined,
          ],
        ),
      ];
      for (const [path, key, allowed] of keys) {
        const value = text(key);
        if (value === undefined) {
          problems.push([`${pickPath}.${path}`, `unknown copy key ${key}`]);
          continue;
        }
        for (const slot of slots(value))
          if (slot !== allowed)
            problems.push([
              `${pickPath}.${path}`,
              `placeholder {${slot}} not allowed`,
            ]);
      }
    }
    if (!lines || lines.entity !== undefined) continue;
    const declared: [string, string, string | undefined][] = [
      ...Object.entries(lines.labels ?? {}).map(
        ([field, key]): [string, string, undefined] => [
          `labels.${field}`,
          key,
          undefined,
        ],
      ),
      ...Object.entries(lines.hints ?? {}).map(
        ([field, key]): [string, string, undefined] => [
          `hints.${field}`,
          key,
          undefined,
        ],
      ),
      ...Object.entries(lines.keys ?? {}).flatMap(
        ([name, key]): [string, string, string | undefined][] =>
          key === undefined ? [] : [[`keys.${name}`, key, lineSlots[name]]],
      ),
    ];
    for (const [path, key, allowed] of declared) {
      const value = text(key);
      if (value === undefined) {
        problems.push([`${base}.lines.${path}`, `unknown copy key ${key}`]);
        continue;
      }
      for (const slot of slots(value))
        if (slot !== allowed)
          problems.push([
            `${base}.lines.${path}`,
            `placeholder {${slot}} not allowed`,
          ]);
    }
  }
  return problems;
}
