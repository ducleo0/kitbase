import type { z } from 'zod';

/**
 * Fixed reason codes printed next to a variable name (ADR-022 §4). The install
 * guide (C15-S05, "Khi gặp lỗi") explains each code in Vietnamese, so a code is
 * never renamed once released; add a new one instead.
 */
export const environmentErrorCodes = [
  'missing',
  'invalid_format',
  'invalid_value',
  'too_short',
  'too_long',
  'out_of_range',
  'not_allowed_in_production',
  'must_differ',
  'e2e_only',
] as const;
export type EnvironmentErrorCode = (typeof environmentErrorCodes)[number];

/** `production` when NODE_ENV is `production`; everything else is dev. */
export type EnvironmentMode = 'dev' | 'production';

export interface EnvironmentProblem {
  variable: string;
  reason: EnvironmentErrorCode;
}

type Source = Readonly<Record<string, string | undefined>>;

const footers: Record<EnvironmentMode, string> = {
  dev: 'See README "Chạy Kitbase trên máy" for the list of variables.',
  production:
    'See HUONG-DAN-CAI.md, section "Khi gặp lỗi", for what each code means.',
};

/**
 * Startup configuration error. The message lists variable names and a fixed
 * code only: values (database URLs with passwords, secrets, even an email) are
 * never echoed, and the zod error is not attached as `cause` because its
 * issues keep inputs.
 */
export class EnvironmentError extends Error {
  readonly variables: readonly string[];
  readonly problems: readonly EnvironmentProblem[];

  constructor(
    problems: readonly EnvironmentProblem[],
    mode: EnvironmentMode = 'dev',
  ) {
    super(
      [
        'Missing or invalid environment variables:',
        ...problems.map(({ variable, reason }) => `  ${variable}: ${reason}`),
        footers[mode],
      ].join('\n'),
    );
    this.name = 'EnvironmentError';
    this.problems = problems.map(({ variable, reason }) => ({
      variable,
      reason,
    }));
    this.variables = problems.map(({ variable }) => variable);
  }
}

export function environmentMode(source: Source): EnvironmentMode {
  return source.NODE_ENV === 'production' ? 'production' : 'dev';
}

/**
 * Attach to a zod refinement (`{ params: problemCode('must_differ') }`) so the
 * failed check is reported with that code instead of `invalid_value`.
 */
export function problemCode(code: EnvironmentErrorCode): {
  code: EnvironmentErrorCode;
} {
  return { code };
}

function isErrorCode(value: unknown): value is EnvironmentErrorCode {
  return environmentErrorCodes.some((code) => code === value);
}

function reason(
  issue: z.core.$ZodIssue,
  value: string | undefined,
): EnvironmentErrorCode {
  if (value === undefined || value === '') return 'missing';
  switch (issue.code) {
    case 'custom':
      return isErrorCode(issue.params?.code)
        ? issue.params.code
        : 'invalid_value';
    case 'too_small':
      return issue.origin === 'string' ? 'too_short' : 'out_of_range';
    case 'too_big':
      return issue.origin === 'string' ? 'too_long' : 'out_of_range';
    case 'invalid_format':
    case 'invalid_type':
      return 'invalid_format';
    default:
      return 'invalid_value';
  }
}

/** Every problem in `source`, first one per variable, in schema order. */
export function environmentProblems(
  schema: z.ZodType,
  source: Source,
): EnvironmentProblem[] {
  const result = schema.safeParse(source);
  if (result.success) return [];
  const problems = new Map<string, EnvironmentErrorCode>();
  for (const issue of result.error.issues) {
    const variable = String(issue.path[0] ?? '(environment)');
    if (!problems.has(variable))
      problems.set(variable, reason(issue, source[variable]));
  }
  return [...problems].map(([variable, why]) => ({ variable, reason: why }));
}

/** Merge problem lists, keeping the first reason reported for a variable. */
export function mergeProblems(
  ...lists: readonly (readonly EnvironmentProblem[])[]
): EnvironmentProblem[] {
  const merged = new Map<string, EnvironmentErrorCode>();
  for (const list of lists)
    for (const { variable, reason: why } of list)
      if (!merged.has(variable)) merged.set(variable, why);
  return [...merged].map(([variable, why]) => ({ variable, reason: why }));
}

/**
 * Parse `source` with `schema`, or throw one `EnvironmentError` listing every
 * field problem plus the cross-field `checks` (evaluated on the raw strings so
 * they are reported in the same pass).
 */
export function parseEnvironment<T extends z.ZodType>(
  schema: T,
  source: Source,
  options: {
    mode?: EnvironmentMode;
    checks?: (source: Source) => readonly EnvironmentProblem[];
  } = {},
): z.output<T> {
  const problems = mergeProblems(
    environmentProblems(schema, source),
    options.checks?.(source) ?? [],
  );
  if (problems.length)
    throw new EnvironmentError(
      problems,
      options.mode ?? environmentMode(source),
    );
  return schema.parse(source);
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
