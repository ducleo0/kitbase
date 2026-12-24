import {
  loadApiConfig,
  type ApiConfig,
} from '../../../packages/platform/config.js';

export type ApiEnvironment = ApiConfig;

/**
 * Throws `EnvironmentError` naming bad variables; values are never echoed.
 * The schema is shared with the worker, migration and `check-config`
 * (`packages/platform/config.ts`, ADR-022 §4).
 */
export function loadApiEnvironment(
  source: Readonly<Record<string, string | undefined>>,
): ApiEnvironment {
  return loadApiConfig(source);
}
