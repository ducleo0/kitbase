// Relation targets (ADR-025 §3.1, §3.2): which tables Relation fields may
// point at, read from module metadata only. No I/O.
import type { ModuleManifest, ModuleQuery } from '../../sdk/src/module.js';

export interface RelationTarget {
  module: ModuleManifest;
  /** `<module>.<table>` */
  entity: string;
  titleField: string;
  resolve: ModuleQuery;
}

/**
 * The table `target` (`<module>.<table>`) as a Relation target among
 * `modules`, or `undefined` when its module is not there (off for the
 * workspace) or the table does not declare `relationTarget`.
 */
export function relationTargetOf(
  modules: readonly ModuleManifest[],
  target: string | undefined,
): RelationTarget | undefined {
  if (!target) return undefined;
  const [moduleId, table] = target.split('.');
  const module = modules.find((candidate) => candidate.id === moduleId);
  const meta = module?.tables[table ?? ''];
  const declared = meta?.relationTarget;
  const resolve = declared
    ? module?.queries.find((query) => query.name === declared.resolve)
    : undefined;
  if (!module || !meta?.titleField || !resolve) return undefined;
  return { module, entity: target, titleField: meta.titleField, resolve };
}

/**
 * ADR-025 §3.2: a Relation field whose target module is off is hidden like an
 * archived field (not read, not written); its definition and values stay.
 */
export function visibleCustomFields<
  Field extends { kind: string; target?: string | undefined },
>(fields: readonly Field[], modules: readonly ModuleManifest[]): Field[] {
  return fields.filter(
    (field) =>
      field.kind !== 'relation' || !!relationTargetOf(modules, field.target),
  );
}
