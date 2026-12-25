// K01-P5 (#310, module-manifest.md §3.7): the copy behind a command dialog.
// The SDK has no copy table, so this check takes one: `titleKey` and
// `bodyKey` exist in copy; a title only has `{code}` and `{name}`, which the
// admin fills from the source record; a consequence sentence has none.
import { adminFormPath } from '../../sdk/src/admin-form.js';
import type { ModuleManifest } from '../../sdk/src/module.js';

const titleSlots = new Set(['code', 'name']);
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
  }
  return problems;
}
