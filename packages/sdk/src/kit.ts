import { z } from 'zod';
import { moduleVersionRangeSchema, moduleVersionSchema } from './module.js';
import {
  permissionKeySchema,
  validatePermissionManifest,
} from './permission.js';
import type { PermissionDeclaration } from './permission.js';
import type { ModuleCommand } from './module.js';

const text = z.string().min(1);
const id = z.string().regex(/^[a-z][a-z0-9_]*$/);
const reference = permissionKeySchema;
const data = z.json();
const record = z.record(text, data);
const action = z.strictObject({ command: reference, input: data });
const condition = z.strictObject({
  field: text,
  operator: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'exists']),
  value: data.optional(),
});

/** Metadata only. Runtime consumers for these presets belong to later epics. */
export const kitManifestSchema = z.strictObject({
  id,
  version: moduleVersionSchema,
  modules: z.record(id, moduleVersionRangeSchema),
  config: z.record(id, record).optional(),
  roles: z.strictObject({ staff: z.array(reference) }).optional(),
  seed: z.array(action).optional(),
  automations: z
    .array(
      z.strictObject({
        id,
        when: reference,
        if: z.array(condition).optional(),
        then: z.array(action),
        enabled: z.boolean().optional(),
        parameters: record.optional(),
      }),
    )
    .optional(),
  storefront: z
    .strictObject({
      mood: text.optional(),
      fonts: z.array(text).optional(),
      accentColors: z.array(text).optional(),
      locked: z.array(reference).optional(),
      pages: z
        .array(
          z.strictObject({
            id,
            sections: z.array(
              z.strictObject({
                section: reference,
                settings: data.optional(),
                queries: z.array(reference).optional(),
              }),
            ),
          }),
        )
        .optional(),
    })
    .optional(),
  onboarding: z
    .strictObject({
      questions: z
        .array(
          z.strictObject({
            id,
            labelKey: text.optional(),
            config: z.strictObject({ module: id, path: text }),
          }),
        )
        .optional(),
    })
    .optional(),
  agent: z
    .strictObject({
      vocabulary: z.record(text, text).optional(),
      playbooks: z
        .array(z.strictObject({ id, steps: z.array(text) }))
        .optional(),
    })
    .optional(),
});
export type KitManifest = z.infer<typeof kitManifestSchema>;

/** Supplied by the composition root from validated public module contracts. */
export interface KitModuleContract {
  readonly id: string;
  readonly permissions: readonly PermissionDeclaration[];
  readonly commands: readonly Pick<
    ModuleCommand,
    'name' | 'visibility' | 'input' | 'emits'
  >[];
  readonly queries: readonly { readonly name: string }[];
  readonly events: readonly { readonly type: string }[];
  readonly rules?: {
    readonly triggers: readonly string[];
    readonly conditionFields: readonly string[];
    readonly actions: readonly string[];
  };
  readonly storefront?: {
    readonly sections?: readonly {
      readonly id: string;
      readonly settings: z.ZodType;
      readonly queries: readonly string[];
    }[];
  };
}

/** Reject lossy values before schema parsing can erase keys or invoke accessors. */
function assertJson(
  value: unknown,
  path = '$',
  ancestors = new Set<object>(),
): void {
  const fail = (): never => {
    throw new Error(`Kit ${path}: expected lossless JSON data`);
  };
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) fail();
    return;
  }
  if (typeof value !== 'object') return fail();
  if (ancestors.has(value)) fail();
  const array = Array.isArray(value);
  if (
    Object.getPrototypeOf(value) !==
    (array ? Array.prototype : Object.prototype)
  )
    fail();
  ancestors.add(value);
  if (array) {
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i))
        throw new Error(`Kit ${path}.${String(i)}: sparse array`);
    }
  }
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === 'length') continue;
    const childPath = `${path}.${String(key)}`;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      !descriptor ||
      typeof key !== 'string' ||
      !descriptor.enumerable ||
      !('value' in descriptor) ||
      (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
    ) {
      throw new Error(`Kit ${childPath}: expected JSON property`);
    }
    assertJson(descriptor.value, childPath, ancestors);
  }
  ancestors.delete(value);
}

/** Keep kit declarations serializable at their definition site as well as registry input. */
export function defineKit<const T extends KitManifest>(definition: T): T {
  assertJson(definition);
  kitManifestSchema.parse(definition);
  return definition;
}

export function validateKitManifest(
  value: unknown,
  contracts: readonly KitModuleContract[],
): KitManifest {
  assertJson(value);
  const result = kitManifestSchema.safeParse(value);
  if (!result.success)
    throw new Error(
      `Kit ${result.error.issues.map((i) => i.path.join('.')).join(', ')}: invalid declaration`,
    );
  const kit = result.data;
  const fail = (path: string, detail: string): never => {
    throw new Error(`Kit ${kit.id}: ${path}: ${detail}`);
  };
  const available = new Map(contracts.map((c) => [c.id, c]));
  const selected: KitModuleContract[] = [];
  for (const moduleId of Object.keys(kit.modules)) {
    const contract = available.get(moduleId);
    if (!contract) fail(`modules.${moduleId}`, 'unknown module');
    else selected.push(contract);
  }
  const requireModule = (moduleId: string, path: string) => {
    if (!selected.some((c) => c.id === moduleId))
      fail(path, `module ${moduleId} is not selected`);
  };
  for (const moduleId of Object.keys(kit.config ?? {}))
    requireModule(moduleId, `config.${moduleId}`);
  const permissions = selected.flatMap((c) => c.permissions);
  for (const [index, key] of (kit.roles?.staff ?? []).entries()) {
    if (permissions.find((p) => p.key === key)?.grant === 'all_members')
      fail(`roles.staff.${String(index)}`, `platform-only grant ${key}`);
  }
  try {
    // Reuse C01-S07's shared policy validator; kit supplies grants, never declarations.
    validatePermissionManifest(
      { id: kit.id, permissions: [], commands: [], queries: [] },
      {
        platformPermissions: permissions,
        staffGrants: kit.roles?.staff ?? [],
      },
    );
  } catch (error) {
    fail(
      'roles.staff',
      error instanceof Error ? error.message : 'invalid permission',
    );
  }
  const commands = new Map(
    selected.flatMap((c) =>
      c.commands
        .filter((cmd) => cmd.visibility === 'public')
        .map((cmd) => [cmd.name, cmd] as const),
    ),
  );
  const events = new Set(selected.flatMap((c) => c.events.map((e) => e.type)));
  const triggers = new Set(selected.flatMap((c) => c.rules?.triggers ?? []));
  const actions = new Set(selected.flatMap((c) => c.rules?.actions ?? []));
  const fields = new Set(
    selected.flatMap((c) => c.rules?.conditionFields ?? []),
  );
  const checkAction = (item: z.infer<typeof action>, path: string) => {
    const command = commands.get(item.command);
    if (!command)
      return fail(`${path}.command`, `unknown public command ${item.command}`);
    if (!command.input.safeParse(item.input).success)
      fail(`${path}.input`, `does not match ${item.command}`);
    return command;
  };
  kit.seed?.forEach((item, index) => {
    checkAction(item, `seed.${String(index)}`);
  });
  const graph = new Map<string, Set<string>>();
  const edge = (from: string, to: string) => {
    const targets = graph.get(from) ?? new Set<string>();
    targets.add(to);
    graph.set(from, targets);
  };
  const automationIds = new Set<string>();
  kit.automations?.forEach((automation, index) => {
    const path = `automations.${String(index)}`;
    if (automationIds.has(automation.id))
      fail(`${path}.id`, 'duplicate automation');
    automationIds.add(automation.id);
    if (!events.has(automation.when) || !triggers.has(automation.when))
      fail(`${path}.when`, `unknown rule event ${automation.when}`);
    automation.if?.forEach((condition, i) => {
      if (!fields.has(condition.field))
        fail(
          `${path}.if.${String(i)}.field`,
          `unknown rule field ${condition.field}`,
        );
    });
    automation.then.forEach((item, i) => {
      const command = checkAction(item, `${path}.then.${String(i)}`);
      if (!actions.has(item.command))
        fail(
          `${path}.then.${String(i)}.command`,
          `unknown rule action ${item.command}`,
        );
      edge(automation.when, item.command);
      command.emits.forEach((event) => {
        edge(item.command, event);
      });
    });
  });
  const visited = new Set<string>();
  const stack: string[] = [];
  const visit = (node: string) => {
    const index = stack.indexOf(node);
    if (index !== -1)
      fail(
        'automations',
        `cycle ${[...stack.slice(index), node].join(' -> ')}`,
      );
    if (visited.has(node)) return;
    stack.push(node);
    for (const target of graph.get(node) ?? []) visit(target);
    stack.pop();
    visited.add(node);
  };
  for (const node of graph.keys()) visit(node);
  const sections = new Map(
    selected.flatMap((c) =>
      (c.storefront?.sections ?? []).map((s) => [s.id, s] as const),
    ),
  );
  const queries = new Set(
    selected.flatMap((c) => c.queries.map((q) => q.name)),
  );
  kit.storefront?.locked?.forEach((section, i) => {
    if (!sections.has(section))
      fail(`storefront.locked.${String(i)}`, `unknown section ${section}`);
  });
  kit.storefront?.pages?.forEach((page, p) => {
    page.sections.forEach((item, s) => {
      const path = `storefront.pages.${String(p)}.sections.${String(s)}`;
      const section = sections.get(item.section);
      if (!section)
        return fail(`${path}.section`, `unknown section ${item.section}`);
      if (
        item.settings !== undefined &&
        !section.settings.safeParse(item.settings).success
      )
        fail(`${path}.settings`, 'invalid section settings');
      item.queries?.forEach((query, i) => {
        if (!queries.has(query) || !section.queries.includes(query))
          fail(
            `${path}.queries.${String(i)}`,
            `unknown section query ${query}`,
          );
      });
    });
  });
  kit.onboarding?.questions?.forEach((question, i) => {
    requireModule(
      question.config.module,
      `onboarding.questions.${String(i)}.config.module`,
    );
  });
  return kit;
}
