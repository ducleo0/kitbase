import type { PgBoss } from 'pg-boss';
import type pino from 'pino';
import type { ModuleRegistry } from '../registry/index.js';
import { createDirectSystemSession } from '../tenancy/index.js';
import { dispatchOutboxBatch, outboxDispatchLock } from './dispatch.js';

export async function startOutboxDispatcher(options: {
  databaseUrl: string;
  registry: ModuleRegistry;
  boss: PgBoss;
  logger: pino.Logger;
}) {
  let leader = false;
  let stopped = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let initialized = false;
  const session = await createDirectSystemSession(
    options.databaseUrl,
    {
      notification: () => {
        if (initialized) wake();
      },
      disconnected: () => {
        leader = false;
        if (initialized) wake();
      },
    },
    options.logger,
  );

  function wake() {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    if (running) {
      pending = true;
      return;
    }
    running = drain().finally(() => {
      running = undefined;
      if (stopped) return;
      if (pending) {
        pending = false;
        wake();
      } else timer = setTimeout(wake, leader ? 2_000 : 5_000);
    });
  }
  async function drain() {
    try {
      if (!leader) leader = await session.tryLock(outboxDispatchLock);
      if (!leader) return;
      while (!stopped) {
        const count = await session.withSystem('outbox.dispatch', (tx) => {
          if (!leader) throw new Error('outbox.leadership_lost');
          return dispatchOutboxBatch(tx, options.registry, options.boss);
        });
        if (!count) break;
      }
    } catch {
      // Database errors may contain SQL values. Keep all payloads out of logs.
      options.logger.error(
        { event: 'outbox.dispatch_failed' },
        'Outbox dispatch failed',
      );
    }
  }
  initialized = true;
  wake();
  return {
    isLeader: () => leader,
    async close() {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
      await session.close();
    },
  };
}
