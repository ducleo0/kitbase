import {
  defineModule,
  moduleAgentTools,
  validateModuleManifest,
  type ModuleManifest,
} from '../../sdk/src/module.js';
import { isPlatformModule } from './core.js';

/** Build atomically from the composition root's declarations; no I/O or consumers. */
export function createModuleRegistry(declarations: readonly unknown[]) {
  const modules = new Map<string, ModuleManifest>();
  for (const declaration of declarations) {
    const manifest = validateModuleManifest(declaration, {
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
