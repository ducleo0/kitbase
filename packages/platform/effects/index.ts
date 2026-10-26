import { AsyncLocalStorage } from 'node:async_hooks';

const commandScope = new AsyncLocalStorage<boolean>();
export function assertExternalEffectsAllowed(): void {
  if (commandScope.getStore())
    throw new Error('External effects are forbidden in command handlers');
}
// The guard is async-local: an unrelated login/email request remains available
// while a command transaction is open. Import restrictions cover other clients.
const originalFetch = globalThis.fetch;
globalThis.fetch = (...args: Parameters<typeof fetch>) => {
  assertExternalEffectsAllowed();
  return originalFetch(...args);
};
export function runCommandHandler<Result>(
  handler: () => Promise<Result>,
): Promise<Result> {
  return commandScope.run(true, handler);
}
