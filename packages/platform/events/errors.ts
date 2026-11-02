export class PermanentJobError extends Error {
  constructor(readonly code: string) {
    super('Permanent job failure');
    this.name = 'PermanentJobError';
  }
}
