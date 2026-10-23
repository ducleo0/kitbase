import { sql } from 'kysely';
import { z } from 'zod';
import { defineCommand, defineModule, defineQuery } from '@kitbase/platform';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  note: string | null;
}

/** Chuẩn hoá SĐT Việt Nam: bỏ khoảng trắng, dấu chấm; +84 → 0. */
export function normalizePhone(raw: string): string {
  let p = raw.replace(/[^\d+]/g, '');
  if (p.startsWith('+84')) p = '0' + p.slice(3);
  else if (p.startsWith('84') && p.length === 11) p = '0' + p.slice(2);
  return p;
}

const phone = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^0\d{9}$/, 'SĐT phải có 10 số, bắt đầu bằng 0'));

const upsertCustomer = defineCommand({
  name: 'customers.upsert_customer',
  title: 'Lưu khách hàng',
  description: 'Thêm khách mới hoặc cập nhật khách cũ theo SĐT.',
  input: z.object({ name: z.string().min(1), phone, address: z.string().optional(), note: z.string().optional() }),
  async handler(ctx, i) {
    const existing = await ctx.tx.selectFrom('customer').select(['id', 'name', 'address']).where('phone', '=', i.phone).executeTakeFirst();
    if (existing) {
      if (existing.name !== i.name || (i.address && existing.address !== i.address)) {
        await ctx.tx
          .updateTable('customer')
          .set({ name: i.name, address: i.address ?? existing.address, updated_at: sql`now()` })
          .where('id', '=', existing.id)
          .execute();
      }
      return { id: existing.id as string, created: false };
    }
    const id = ctx.newId();
    await ctx.tx.insertInto('customer').values({ id, workspace_id: ctx.workspaceId, name: i.name, phone: i.phone, address: i.address, note: i.note }).execute();
    return { id, created: true };
  },
});

const listCustomers = defineQuery({
  name: 'customers.list_customers',
  description: 'Danh sách khách, tìm theo tên hoặc SĐT. Kèm số đơn và tổng chi tiêu.',
  input: z.object({ search: z.string().optional() }),
  async handler(tx, i) {
    let q = tx
      .selectFrom('customer as c')
      .leftJoin('sales_order as o', (j) => j.onRef('o.customer_id', '=', 'c.id').on('o.status', '!=', 'cancelled'))
      .select(['c.id', 'c.name', 'c.phone', 'c.address', 'c.note', 'c.created_at'])
      .select((eb) => [eb.fn.count('o.id').as('order_count'), sql<number>`coalesce(sum(o.total), 0)::bigint`.as('total_spent')])
      .groupBy('c.id')
      .orderBy('c.created_at', 'desc');
    if (i.search) {
      const s = `%${i.search.toLowerCase()}%`;
      q = q.where((eb) => eb.or([eb(sql`lower(c.name)`, 'like', s), eb('c.phone', 'like', s)]));
    }
    return q.execute();
  },
});

export const customersModule = defineModule({
  id: 'customers',
  title: 'Khách hàng',
  migrationsDir: new URL('../migrations', import.meta.url).pathname,
  commands: [upsertCustomer],
  queries: [listCustomers],
});
