import type { z } from 'zod';

/**
 * Startup configuration error. The message lists variable names and a reason
 * only: values (database URLs with passwords, token secrets) are never echoed,
 * and the zod error is not attached as `cause` because its issues keep inputs.
 */
export class EnvironmentError extends Error {
  readonly variables: readonly string[];

  constructor(problems: readonly { variable: string; reason: string }[]) {
    super(
      [
        'Missing or invalid environment variables:',
        ...problems.map(({ variable, reason }) => `  ${variable}: ${reason}`),
        'See README "Chạy Kitbase trên máy" for the list of variables.',
      ].join('\n'),
    );
    this.name = 'EnvironmentError';
    this.variables = problems.map(({ variable }) => variable);
  }
}

type Source = Readonly<Record<string, string | undefined>>;

function reason(issue: z.core.$ZodIssue, value: string | undefined): string {
  if (value === undefined || value === '') return 'missing';
  if (issue.code === 'too_small' && issue.origin === 'string')
    return `must be at least ${String(issue.minimum)} characters`;
  if (issue.code === 'invalid_format' && issue.format === 'url')
    return 'must be a URL';
  return 'invalid value';
}

export function parseEnvironment<T extends z.ZodType>(
  schema: T,
  source: Source,
): z.output<T> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = new Map<string, string>();
  for (const issue of result.error.issues) {
    const variable = String(issue.path[0] ?? '(environment)');
    if (!problems.has(variable))
      problems.set(variable, reason(issue, source[variable]));
  }
  throw new EnvironmentError(
    [...problems].map(([variable, why]) => ({ variable, reason: why })),
  );
}

export interface EnvironmentErrorHost {
  error(message: string): void;
  exit(code: number): unknown;
}

const processHost: EnvironmentErrorHost = {
  error: (message) => {
    console.error(message);
  },
  exit: (code) => process.exit(code),
};

/**
 * Entry-point handler: a configuration error stops the process with a short
 * message instead of a stack trace. Anything else is rethrown untouched.
 */
export function exitOnEnvironmentError(
  error: unknown,
  host: EnvironmentErrorHost = processHost,
): never {
  if (error instanceof EnvironmentError) {
    host.error(error.message);
    host.exit(1);
  }
  throw error;
}
