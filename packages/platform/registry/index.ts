import {
  defineModule,
  moduleAgentTools,
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../sdk/src/module.js';
import { isPlatformModule } from './core.js';

/** Build atomically from the composition root's declarations; no I/O or consumers. */
export function createModuleRegistry(declarations: readonly unknown[]) {
  const modules = new Map<string, ModuleManifest>();
  // Collect targets before validation so cross-module references are order independent.
  // Invalid declarations are diagnosed by validateModuleManifest below, atomically.
  const tableReferences = new Set(
    declarations.flatMap((declaration) => {
      const parsed = moduleManifestSchema.safeParse(declaration);
      return parsed.success
        ? Object.keys(parsed.data.tables).map(
            (key) => `${parsed.data.id}.${key}`,
          )
        : [];
    }),
  );
  for (const declaration of declarations) {
    const manifest = validateModuleManifest(declaration, {
      tableReferences,
      platform:
        typeof declaration === 'object' &&
        declaration !== null &&
        isPlatformModule(declaration),
    });
    if (modules.has(manifest.id))
      throw new Error(`Module ${manifest.id}: id: duplicate module`);
    modules.set(manifest.id, defineModule(manifest));
  }
  return Object.freeze({
    get: (id: string) => modules.get(id),
    list: () => [...modules.values()],
    tools: (id: string) => {
      const manifest = modules.get(id);
      if (!manifest) throw new Error(`Module ${id}: id: not registered`);
      return moduleAgentTools(manifest);
    },
  });
}
