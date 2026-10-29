import { z } from 'zod';

export const permissionKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
export const permissionSchema = z.union([
  permissionKeySchema,
  z.enum(['account', 'public']),
]);
export const permissionDeclarationSchema = z.object({
  key: permissionKeySchema,
  labelKey: z.string().min(1),
  grant: z.enum(['kit', 'owner_only', 'all_members']).optional(),
});
export type PermissionGrant = 'kit' | 'owner_only' | 'all_members';
export type PermissionDeclaration = z.infer<typeof permissionDeclarationSchema>;

const operationSchema = z.object({
  name: permissionKeySchema,
  permission: permissionSchema,
  agent: z.string().optional(),
});
const manifestSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  platform: z.boolean().default(false),
  permissions: z.array(permissionDeclarationSchema),
  commands: z.array(operationSchema),
  queries: z.array(operationSchema),
});

/** Validate declarations before registering a platform/module manifest or kit. */
export function validatePermissionManifest(
  manifest: unknown,
  options: {
    platformPermissions?: readonly PermissionDeclaration[];
    staffGrants?: readonly string[];
  } = {},
): void {
  const parsed = manifestSchema.parse(manifest);
  const platformPermissions = z
    .array(permissionDeclarationSchema)
    .parse(options.platformPermissions ?? []);
  const declared = new Map(
    [...platformPermissions, ...parsed.permissions].map((p) => [p.key, p]),
  );
  const invalid = (field: string) => {
    throw new Error(`Invalid permission manifest ${parsed.id}: ${field}`);
  };
  const seen = new Set<string>();
  for (const permission of parsed.permissions) {
    if (
      !permission.key.startsWith(`${parsed.id}.`) ||
      seen.has(permission.key) ||
      (!parsed.platform && permission.grant === 'all_members')
    )
      invalid(`permissions.${permission.key}`);
    seen.add(permission.key);
  }
  for (const [kind, operations] of [
    ['command', parsed.commands],
    ['query', parsed.queries],
  ] as const) {
    for (const operation of operations) {
      if (!operation.name.startsWith(`${parsed.id}.`))
        invalid(`${kind}.${operation.name}.name`);
      if (operation.permission === 'account') {
        const allowed =
          kind === 'command'
            ? ['identity.create_workspace', 'identity.accept_invitation']
            : ['identity.get_account_overview'];
        if (!parsed.platform || !allowed.includes(operation.name))
          invalid(`${kind}.${operation.name}.permission.account`);
      } else if (
        operation.permission !== 'public' &&
        !declared.has(operation.permission)
      )
        invalid(`${kind}.${operation.name}.permission.${operation.permission}`);
      if (
        kind === 'command' &&
        parsed.id === 'identity' &&
        operation.agent !== 'forbidden'
      )
        invalid(`${kind}.${operation.name}.agent`);
    }
  }
  for (const key of options.staffGrants ?? []) {
    const permission = declared.get(key);
    if (!permission || permission.grant === 'owner_only')
      invalid(`staffGrants.${key}`);
  }
}
