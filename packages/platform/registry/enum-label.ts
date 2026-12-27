import { vi } from '../i18n/vi.js';

type Copy = Readonly<Partial<Record<string, string>>>;
const copy = vi as Copy;

/**
 * Label key of an enum value: `<entity>.<column>.<value>`, or the module-wide
 * `<module>.<column>.<value>` when only that one is in copy/vi.md (K01:
 * `catalog.status.selling` names the status of every catalog table).
 * Pure (no Node or database dependency) so the admin can share the rule.
 */
export function enumLabelKey(entity: string, field: string, value: string) {
  const key = `${entity}.${field}.${value}`;
  const shared = `${entity.split('.')[0] ?? ''}.${field}.${value}`;
  return copy[key] === undefined && copy[shared] !== undefined ? shared : key;
}
