import { platformManifest } from './manifest.js';
import { identityManifest } from '../identity/manifest.js';
import { commandManifest } from '../command/manifest.js';

// Only these composition-owned objects carry platform trust. `core` is not a credential.
export const platformModules = Object.freeze([
  identityManifest,
  commandManifest,
  platformManifest,
]);
const trusted = new WeakSet<object>(platformModules);
export const isPlatformModule = (value: object): boolean => trusted.has(value);
