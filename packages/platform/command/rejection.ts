/**
 * A refusal with a public code (ADR-002 §11). The command bus turns it into a
 * `rejected` result; a query called through `ctx.query` may throw it too.
 */
export class Rejection extends Error {
  constructor(
    readonly code: string,
    readonly paths?: string[],
    readonly referencedBy?: string[],
    readonly field?: string,
    readonly reference?: { entity: string; id: string },
    readonly fieldCodes?: Record<string, string>,
  ) {
    super(code);
  }
}
