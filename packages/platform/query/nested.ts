// ADR-018 A3, ADR-026 §6.2, §6.8 A (K01-P6): `query(name, input)` in the
// context of a module's own query (`defineQuery`). A pick query or a quote
// reads public queries of the modules it depends on, in the same read
// transaction and under the viewer's permissions (actor `system` passes),
// like `ctx.query` of a command.
import type { Transaction } from 'kysely';
import type { CommandActor } from '../../sdk/src/command.js';
import type { ModuleManifest, ModuleQuery } from '../../sdk/src/module.js';
import type { NestedQuery } from '../../sdk/src/query.js';
import type { CollectionContext } from '../../sdk/src/query.js';

/** Nested reads stop here: a query reading a query reading a query. */
export const nestedQueryDepth = 3;

type Executable = ModuleQuery & {
  execute(context: unknown, input: unknown): Promise<unknown>;
};

/**
 * The `query` member of a query context. Only queries of `modules` (the
 * modules active in this workspace) are found; an unknown or inactive name
 * throws `query.unavailable`, a query the actor may not run throws
 * `workspace.forbidden` (from `execute`), an invalid input a `ZodError`.
 */
export function nestedQuery<Database>(context: {
  actor: CommandActor;
  db: Transaction<Database>;
  workspaceId: string;
  modules: readonly ModuleManifest[];
  collection: CollectionContext['collection'];
  depth?: number;
}): NestedQuery {
  const depth = context.depth ?? 0;
  return async (name, input) => {
    const query = context.modules
      .flatMap((module) => module.queries)
      .find((candidate) => candidate.name === name) as Executable | undefined;
    if (!query || depth >= nestedQueryDepth)
      throw new Error('query.unavailable');
    return query.execute(
      {
        actor: context.actor,
        db: context.db,
        workspaceId: context.workspaceId,
        modules: context.modules,
        collection: context.collection,
        query: nestedQuery({ ...context, depth: depth + 1 }),
      },
      input,
    );
  };
}
