// `platform.list_custom_fields` (ADR-021 "Làm rõ" 25/12/2026, #269): the
// owner reads every field of one entity, archived ones included, to manage
// and restore them. Metadata (§5) keeps only active fields.
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { defineQuery, type CollectionContext } from '../../sdk/src/query.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { customFieldListOutput } from '../../sdk/src/workspace-schema.js';
import { Rejection } from '../command/rejection.js';
import { customFieldPermission, readAllCustomFields } from './commands.js';
import { entityName } from './definition.js';
import { customFieldMetadataItem } from './metadata.js';

const invalidEntity = () =>
  Object.assign(new Error('query.invalid_input'), { paths: ['entity'] });

/** True when `entity` is a table declaring `custom` of an active module. */
export function acceptsCustomFields(
  modules: readonly {
    id: string;
    tables: Readonly<
      Record<string, { custom?: boolean | undefined } | undefined>
    >;
  }[],
  entity: string,
): boolean {
  const [moduleId, name] = entity.split('.');
  const module = modules.find((candidate) => candidate.id === moduleId);
  return (
    module !== undefined &&
    Object.hasOwn(module.tables, name ?? '') &&
    module.tables[name ?? '']?.custom === true
  );
}

export const listCustomFieldsQuery = defineQuery({
  name: 'platform.list_custom_fields',
  permission: customFieldPermission,
  input: z.strictObject({ entity: entityName }),
  output: customFieldListOutput,
  async handler(
    context: CollectionContext & {
      // Supplied by the workspace query runner: modules active now.
      modules?: readonly ModuleManifest[];
      db?: Transaction<unknown>;
      workspaceId?: string;
    },
    { entity },
  ) {
    const { modules, db, workspaceId } = context;
    // Without the active modules the rule of ADR-021 §6 cannot be checked:
    // refuse with a public code (e.g. `ctx.query` from a command).
    if (!modules || !db || !workspaceId)
      throw new Rejection('query.unavailable');
    if (!acceptsCustomFields(modules, entity)) throw invalidEntity();
    const fields = await readAllCustomFields(db, workspaceId, entity);
    return {
      fields: fields.map((field) => ({
        ...customFieldMetadataItem(field),
        status: field.status,
      })),
    };
  },
});
