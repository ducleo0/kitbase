// Shared helpers of the orders module: money conversion (bigint arrives as a
// string from pg) and the one variant read of commands and the quote.
import type { OrderVariant } from './compute.js';

/** bigint columns arrive as strings from pg; money stays a safe integer. */
export function money(value: string | number | bigint): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new Error('Unsafe money value');
  return amount;
}

type QueryRunner = (name: string, input: unknown) => Promise<unknown>;

/**
 * ADR-026 §2.6: one read per batch of up to 100 ids (catalog's limit), so a
 * create, edit or quote resolves every variant of the document together.
 */
export async function resolveVariants(
  query: QueryRunner,
  ids: Iterable<string>,
): Promise<Map<string, OrderVariant>> {
  const wanted = [...new Set(ids)];
  const variants = new Map<string, OrderVariant>();
  for (let start = 0; start < wanted.length; start += 100) {
    const result = (await query('catalog.resolve_variants', {
      ids: wanted.slice(start, start + 100),
    })) as { items: OrderVariant[] };
    for (const item of result.items) variants.set(item.id, item);
  }
  return variants;
}
