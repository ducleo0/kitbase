// K01-S04-T04 (ADR-026 §2.5): refresh the display copy kept on existing stock
// rows from catalog.resolve_variants. The copy exists only for the stock
// screen, never for business decisions, and never creates a stock row.
import { sql } from 'kysely';
import type { SyncVariantOutput } from './contract.js';
import { resolveStockVariants, type InventoryContext } from './stock.js';

export async function syncVariantCopy(
  ctx: InventoryContext,
  variantIds: readonly string[],
): Promise<SyncVariantOutput> {
  const items = await resolveStockVariants(ctx, variantIds);
  if (!items.length) return { updated: 0 };
  const now = ctx.now();
  // `search_text` is a generated column: Postgres refreshes it from
  // display_name/sku/barcode whenever those columns change.
  const result = await sql<{ variant_id: string }>`
    update inventory.stock_level as s
    set display_name = v.display_name,
        sku = v.sku,
        barcode = v.barcode,
        sale_status = v.sale_status,
        track_stock = v.track_stock,
        product_id = v.product_id,
        revision = s.revision + 1,
        updated_at = ${now}
    from (values ${sql.join(
      items.map(
        (item) =>
          sql`(${item.id}::uuid, ${item.displayName}::text, ${item.sku}::text, ${item.barcode}::text, ${item.status}::text, ${item.trackStock}::boolean, ${item.productId}::uuid)`,
      ),
    )}) as v(
      variant_id,
      display_name,
      sku,
      barcode,
      sale_status,
      track_stock,
      product_id
    )
    where s.workspace_id = ${ctx.workspaceId}
      and s.variant_id = v.variant_id
      and (
        s.display_name is distinct from v.display_name
        or s.sku is distinct from v.sku
        or s.barcode is distinct from v.barcode
        or s.sale_status is distinct from v.sale_status
        or s.track_stock is distinct from v.track_stock
        or s.product_id is distinct from v.product_id
      )
    returning s.variant_id`.execute(ctx.db);
  return { updated: result.rows.length };
}
