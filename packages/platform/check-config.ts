import { parseEnv } from 'node:util';
import { checkInstallerConfig } from './config.js';
import { EnvironmentError } from './env.js';

export interface CheckConfigResult {
  ok: boolean;
  /** Variable names and codes only, never a value (ADR-022 §4). */
  message: string;
}

/**
 * `check-config` of the self-host image: validates the text of `kitbase.env`
 * (read from stdin by the CLI, so the file can stay mode 600 on the host).
 */
export function checkConfigText(text: string): CheckConfigResult {
  let source: Record<string, string | undefined>;
  try {
    source = parseEnv(text);
  } catch {
    return { ok: false, message: 'kitbase.env: invalid_format' };
  }
  try {
    checkInstallerConfig(source);
    return { ok: true, message: 'kitbase.env: ok' };
  } catch (error) {
    if (error instanceof EnvironmentError)
      return { ok: false, message: error.message };
    throw error;
  }
}
