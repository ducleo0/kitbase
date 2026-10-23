import { sql } from 'kysely';
import { z } from 'zod';
import { CommandError, defineCommand, defineModule, defineQuery } from '@kitbase/platform';
import { normalizePhone } from '@kitbase/mod-customers';

export const ORDER_STATUS = {
  new: 'Mới',
  confirmed: 'Đã xác nhận',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  returned: 'Hoàn hàng',
  cancelled: 'Đã huỷ',
} as const;
export type OrderStatus = keyof typeof ORDER_STATUS;

/** Máy trạng thái đơn của kit Bán lẻ. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['shipping', 'cancelled', 'new'],
  shipping: ['delivered', 'returned'],
  delivered: [],
  returned: [],
  cancelled: [],
};

interface ProductLite {
  id: string;
  name: string;
  price: number;
  status: string;
}

const createOrder = defineCommand({
  name: 'orders.create_order',
  title: 'Tạo đơn',
  description:
    'Tạo đơn hàng mới. Lưu/cập nhật khách theo SĐT, trừ tồn kho. productId lấy từ catalog.list_products. unitPrice bỏ trống thì lấy giá hiện tại.',
  input: z.object({
    customer: z.object({ name: z.string().min(1), phone: z.string().min(9), address: z.string().min(5) }),
    lines: z.array(z.object({ productId: z.uuid(), qty: z.number().int().positive(), unitPrice: z.number().int().min(0).optional() })).min(1),
    channel: z.enum(['chat', 'web', 'manual']).default('chat'),
    payment: z.enum(['cod', 'transfer']).default('cod'),
    shippingFee: z.number().int().min(0).default(0),
    discount: z.number().int().min(0).default(0),
    note: z.string().optional(),
  }),
  async handler(ctx, i) {
    const customer = await ctx.exec<{ id: string }>('customers.upsert_customer', i.customer);
    const id = ctx.newId();
    const lines = [];
    for (const l of i.lines) {
      const p = await ctx.query<ProductLite | null>('catalog.get_product', { id: l.productId });
      if (!p) throw new CommandError('not_found', `Không tìm thấy sản phẩm ${l.productId}`);
      if (p.status !== 'active') throw new CommandError('hidden', `${p.name} đang ẩn`);
      await ctx.exec('catalog.adjust_stock', { productId: p.id, delta: -l.qty });
      lines.push({ id: ctx.newId(), workspace_id: ctx.workspaceId, order_id: id, product_id: p.id, name: p.name, unit_price: l.unitPrice ?? p.price, qty: l.qty });
    }
    const subtotal = lines.reduce((s, l) => s + l.unit_price * l.qty, 0);
    const total = Math.max(0, subtotal + i.shippingFee - i.discount);
    const last = await ctx.tx.selectFrom('sales_order').select(sql<number>`coalesce(max(substring(code from 3)::int), 1000)`.as('n')).executeTakeFirstOrThrow();
    const code = `DH${last.n + 1}`;
    await ctx.tx
      .insertInto('sales_order')
      .values({
        id,
        workspace_id: ctx.workspaceId,
        code,
        customer_id: customer.id,
        channel: i.channel,
        status: 'new',
        payment: i.payment,
        subtotal,
        shipping_fee: i.shippingFee,
        discount: i.discount,
        total,
        ship_name: i.customer.name,
        ship_phone: normalizePhone(i.customer.phone),
        ship_address: i.customer.address,
        note: i.note,
      })
      .execute();
    await ctx.tx.insertInto('order_line').values(lines).execute();
    await ctx.emit('orders.order_created', { orderId: id, code, total });
    return { id, code, total };
  },
});

const changeStatus = defineCommand({
  name: 'orders.change_status',
  title: 'Đổi trạng thái đơn',
  description: `Chuyển trạng thái đơn. Trạng thái: ${Object.entries(ORDER_STATUS)
    .map(([k, v]) => `${k} (${v})`)
    .join(', ')}. Huỷ đơn thì trả lại tồn kho.`,
  input: z.object({ orderId: z.uuid(), to: z.enum(Object.keys(ORDER_STATUS) as [OrderStatus, ...OrderStatus[]]), reason: z.string().optional() }),
  async handler(ctx, i) {
    const o = await ctx.tx.selectFrom('sales_order').select(['id', 'code', 'status', 'payment']).where('id', '=', i.orderId).executeTakeFirst();
    if (!o) throw new CommandError('not_found', 'Không tìm thấy đơn');
    const from = o.status as OrderStatus;
    if (from === i.to) return { id: o.id, status: from };
    if (!TRANSITIONS[from].includes(i.to)) {
      throw new CommandError('invalid_transition', `Đơn ${o.code} đang "${ORDER_STATUS[from]}", không chuyển sang "${ORDER_STATUS[i.to]}" được`);
    }
    const paid = i.to === 'delivered' && o.payment === 'cod' ? true : undefined;
    await ctx.tx
      .updateTable('sales_order')
      .set({ status: i.to, ...(paid ? { paid } : {}), ...(i.reason ? { note: i.reason } : {}), updated_at: sql`now()` })
      .where('id', '=', o.id)
      .execute();
    if (i.to === 'cancelled') {
      const lines = await ctx.tx.selectFrom('order_line').select(['product_id', 'qty']).where('order_id', '=', o.id).execute();
      for (const l of lines) await ctx.exec('catalog.adjust_stock', { productId: l.product_id, delta: l.qty });
    }
    await ctx.emit('orders.status_changed', { orderId: o.id, code: o.code, from, to: i.to });
    return { id: o.id, status: i.to };
  },
});

const markPaid = defineCommand({
  name: 'orders.mark_paid',
  title: 'Ghi nhận đã thanh toán',
  description: 'Đánh dấu đơn đã nhận tiền (chuyển khoản hoặc COD đã đối soát).',
  input: z.object({ orderId: z.uuid() }),
  async handler(ctx, i) {
    const r = await ctx.tx.updateTable('sales_order').set({ paid: true, updated_at: sql`now()` }).where('id', '=', i.orderId).executeTakeFirst();
    if (!r.numUpdatedRows) throw new CommandError('not_found', 'Không tìm thấy đơn');
    return { id: i.orderId };
  },
});

const listOrders = defineQuery({
  name: 'orders.list_orders',
  description: 'Danh sách đơn mới nhất, lọc theo trạng thái hoặc từ khoá (mã đơn, tên, SĐT).',
  input: z.object({ status: z.string().optional(), search: z.string().optional(), limit: z.number().int().max(200).default(100) }),
  async handler(tx, i) {
    let q = tx
      .selectFrom('sales_order')
      .select(['id', 'code', 'status', 'channel', 'payment', 'paid', 'total', 'ship_name', 'ship_phone', 'ship_address', 'note', 'created_at'])
      .select((eb) =>
        eb
          .selectFrom('order_line')
          .select(sql<string>`string_agg(qty || ' × ' || name, ', ')`.as('x'))
          .whereRef('order_line.order_id', '=', 'sales_order.id')
          .as('items'),
      )
      .orderBy('created_at', 'desc')
      .limit(i.limit);
    if (i.status) q = q.where('status', '=', i.status);
    if (i.search) {
      const s = `%${i.search.toLowerCase()}%`;
      q = q.where((eb) => eb.or([eb(sql`lower(code)`, 'like', s), eb(sql`lower(ship_name)`, 'like', s), eb('ship_phone', 'like', s)]));
    }
    return q.execute();
  },
});

const getOrder = defineQuery({
  name: 'orders.get_order',
  description: 'Chi tiết một đơn kèm các dòng hàng.',
  input: z.object({ id: z.uuid() }),
  async handler(tx, i) {
    const o = await tx.selectFrom('sales_order').selectAll().where('id', '=', i.id).executeTakeFirst();
    if (!o) return null;
    const lines = await tx.selectFrom('order_line').selectAll().where('order_id', '=', i.id).execute();
    return { ...o, lines };
  },
});

const summary = defineQuery({
  name: 'orders.summary',
  description: 'Tổng quan: số đơn theo trạng thái, doanh thu hôm nay / 7 ngày / 30 ngày (không tính đơn huỷ, hoàn), tiền COD đang chờ thu.',
  input: z.object({}),
  async handler(tx) {
    const byStatus = await tx.selectFrom('sales_order').select(['status', (eb) => eb.fn.countAll<number>().as('n')]).groupBy('status').execute();
    const rev = await tx
      .selectFrom('sales_order')
      .select([
        sql<number>`coalesce(sum(total) filter (where created_at >= date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh'), 0)::bigint`.as('today'),
        sql<number>`coalesce(sum(total) filter (where created_at >= now() - interval '7 days'), 0)::bigint`.as('d7'),
        sql<number>`coalesce(sum(total) filter (where created_at >= now() - interval '30 days'), 0)::bigint`.as('d30'),
        sql<number>`coalesce(sum(total) filter (where payment = 'cod' and not paid and status in ('confirmed','shipping')), 0)::bigint`.as('cod_pending'),
      ])
      .where('status', 'not in', ['cancelled', 'returned'])
      .executeTakeFirstOrThrow();
    const top = await tx
      .selectFrom('order_line as l')
      .innerJoin('sales_order as o', 'o.id', 'l.order_id')
      .select(['l.name', sql<number>`sum(l.qty)::bigint`.as('qty')])
      .where('o.status', 'not in', ['cancelled', 'returned'])
      .where('o.created_at', '>=', sql<Date>`now() - interval '30 days'`)
      .groupBy('l.name')
      .orderBy('qty', 'desc')
      .limit(5)
      .execute();
    return { byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])), revenue: rev, topProducts: top };
  },
});

export const ordersModule = defineModule({
  id: 'orders',
  title: 'Đơn hàng',
  migrationsDir: new URL('../migrations', import.meta.url).pathname,
  commands: [createOrder, changeStatus, markPaid],
  queries: [listOrders, getOrder, summary],
  subscribers: {
    /** Trạng thái vận đơn đổi đơn hàng; shipping không biết gì về đơn ngoài sự kiện. */
    async 'shipping.status_changed'(ctx, p: { orderId: string; status: string }) {
      const to = ({ picked: 'shipping', delivering: 'shipping', delivered: 'delivered', returned: 'returned' } as Record<string, OrderStatus>)[p.status];
      if (!to) return;
      // Đơn có thể đang "Đã xác nhận" mà GHN báo "đã giao" luôn: đi qua "Đang giao" trước.
      if (to !== 'shipping') await ctx.run('orders.change_status', { orderId: p.orderId, to: 'shipping' }).catch(() => undefined);
      await ctx.run('orders.change_status', { orderId: p.orderId, to });
    },
  },
});
