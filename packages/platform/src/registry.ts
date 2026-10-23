import type { z } from 'zod';
import type { Tx } from './db.ts';

export type Source = 'user' | 'agent' | 'system' | 'webhook' | 'seed';

export interface CommandCtx {
  tx: Tx;
  workspaceId: string;
  runId: string;
  source: Source;
  dryRun: boolean;
  /** ID mới. Khi áp dụng bản nháp, ID được phát lại đúng như lúc chạy thử (ADR-002). */
  newId(): string;
  emit(type: string, payload: Record<string, unknown>): Promise<void>;
  /** Gọi lệnh khác trong cùng transaction (lệnh lồng). */
  exec<R = unknown>(name: string, input: unknown): Promise<R>;
  query<R = unknown>(name: string, input: unknown): Promise<R>;
}

export interface CommandDef<S extends z.ZodType = z.ZodType, R = unknown> {
  name: string;
  /** Tên hiển thị cho chủ shop. */
  title: string;
  /** Mô tả cho agent. */
  description: string;
  input: S;
  /** Gọi ra ngoài (GHN, ZNS…): không hoàn tác được. */
  external?: boolean;
  /** Agent được đề xuất lệnh này không. Mặc định có. */
  agent?: boolean;
  handler(ctx: CommandCtx, input: z.infer<S>): Promise<R>;
}

export interface QueryDef<S extends z.ZodType = z.ZodType, R = unknown> {
  name: string;
  description: string;
  input: S;
  agent?: boolean;
  handler(tx: Tx, input: z.infer<S>): Promise<R>;
}

export interface SubscriberCtx {
  workspaceId: string;
  /** Chạy lệnh với nguồn `system` trong transaction riêng. */
  run<R = unknown>(name: string, input: unknown): Promise<R>;
}

export interface ModuleDef {
  id: string;
  title: string;
  migrationsDir: string;
  commands: CommandDef<any, any>[];
  queries: QueryDef<any, any>[];
  subscribers?: Record<string, (ctx: SubscriberCtx, payload: any) => Promise<void>>;
}

export const defineCommand = <S extends z.ZodType, R>(d: CommandDef<S, R>) => d;
export const defineQuery = <S extends z.ZodType, R>(d: QueryDef<S, R>) => d;
export const defineModule = (d: ModuleDef) => d;

export class Registry {
  readonly modules: ModuleDef[] = [];
  private readonly commands = new Map<string, CommandDef<any, any>>();
  private readonly queries = new Map<string, QueryDef<any, any>>();

  constructor(modules: ModuleDef[]) {
    for (const m of modules) {
      this.modules.push(m);
      for (const c of m.commands) this.add(this.commands, c.name, c);
      for (const q of m.queries) this.add(this.queries, q.name, q);
    }
  }

  private add<T>(map: Map<string, T>, name: string, def: T) {
    if (map.has(name)) throw new Error(`Trùng tên ${name}`);
    map.set(name, def);
  }

  command(name: string) {
    return this.commands.get(name);
  }

  query(name: string) {
    return this.queries.get(name);
  }

  allCommands() {
    return [...this.commands.values()];
  }

  allQueries() {
    return [...this.queries.values()];
  }

  subscribers(eventType: string) {
    return this.modules.flatMap((m) => (m.subscribers?.[eventType] ? [m.subscribers[eventType]] : []));
  }
}
