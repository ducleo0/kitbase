import type { ApplyResult, CommandBatch } from './command.js';

/** Subscriber handlers receive capabilities, never a writable database handle. */
export interface SubscriberContext {
  readonly event: Readonly<{
    eventId: string;
    workspaceId: string;
    type: string;
    version: number;
    aggregateType: string;
    aggregateId: string;
    seq: string;
    payload: unknown;
  }>;
  query(name: string, input: unknown): Promise<unknown>;
  execute(commands: CommandBatch['commands']): Promise<ApplyResult>;
}
