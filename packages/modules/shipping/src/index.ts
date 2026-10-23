import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { z } from 'zod';
import { CommandError, defineCommand, defineModule, defineQuery } from '@kitbase/platform';

export const SHIPMENT_STATUS = {
  requested: 'Đang gửi GHN',
  created: 'Chờ lấy hàng',
  picked: 'Đã lấy hàng',
  delivering: 'Đang giao',
  delivered: 'Đã giao',
  returned: 'Hoàn hàng',
  failed: 'Lỗi tạo vận đơn',
} as const;

const RANK: Record<string, number> = { requested: 0, created: 1, picked: 2, delivering: 3, delivered: 4, returned: 4, failed: 9 };

interface OrderLite {
  id: string;
  code: string;
  status: string;
  payment: string;
  paid: boolean;
  total: number;
}

const createShipment = defineCommand({
  name: 'shipping.create_shipment',
  title: 'Tạo vận đơn GHN',
  description: 'Tạo vận đơn GHN cho một đơn (tốn phí, không hoàn tác được). Đơn "Mới" sẽ được xác nhận luôn. COD = tổng đơn nếu chưa thanh toán.',
  external: true,
  input: z.object({ orderId: z.uuid() }),
  async handler(ctx, i) {
    const o = await ctx.query<OrderLite | null>('orders.get_order', { id: i.orderId });
    if (!o) throw new CommandError('not_found', 'Không tìm thấy đơn');
    if (o.status === 'new') await ctx.exec('orders.change_status', { orderId: o.id, to: 'confirmed' });
    else if (o.status !== 'confirmed') throw new CommandError('invalid_state', `Đơn ${o.code} không ở trạng thái chờ giao`);
    const dup = await ctx.tx.selectFrom('shipment').select('id').where('order_id', '=', o.id).where('status', '<>', 'failed').executeTakeFirst();
    if (dup) throw new CommandError('duplicate', `Đơn ${o.code} đã có vận đơn`);
    const id = ctx.newId();
    const cod = o.payment === 'cod' && !o.paid ? o.total : 0;
    await ctx.tx.insertInto('shipment').values({ id, workspace_id: ctx.workspaceId, order_id: o.id, status: 'requested', cod_amount: cod }).execute();
    // Gọi GHN diễn ra sau khi lưu, qua outbox (ADR-004).
    await ctx.emit('shipping.shipment_requested', { shipmentId: id, orderId: o.id, code: o.code, cod });
    return { id };
  },
});

const markCreated = defineCommand({
  name: 'shipping.mark_created',
  title: 'GHN đã nhận vận đơn',
  description: 'Nội bộ: ghi mã vận đơn GHN trả về.',
  agent: false,
  input: z.object({ shipmentId: z.uuid(), trackingCode: z.string(), fee: z.number().int() }),
  async handler(ctx, i) {
    await ctx.tx
      .updateTable('shipment')
      .set({ status: 'created', tracking_code: i.trackingCode, fee: i.fee, updated_at: sql`now()` })
      .where('id', '=', i.shipmentId)
      .where('status', '=', 'requested')
      .execute();
    return { id: i.shipmentId };
  },
});

const applyCarrierStatus = defineCommand({
  name: 'shipping.apply_carrier_status',
  title: 'Cập nhật trạng thái từ GHN',
  description: 'Nội bộ: webhook GHN báo trạng thái. Báo trùng hoặc sai thứ tự thì bỏ qua.',
  agent: false,
  input: z.object({ trackingCode: z.string(), status: z.enum(['picked', 'delivering', 'delivered', 'returned']) }),
  async handler(ctx, i) {
    const s = await ctx.tx.selectFrom('shipment').select(['id', 'order_id', 'status']).where('tracking_code', '=', i.trackingCode).executeTakeFirst();
    if (!s) throw new CommandError('not_found', `Không có vận đơn ${i.trackingCode}`);
    if ((RANK[i.status] ?? 0) <= (RANK[s.status] ?? 0)) return { id: s.id, ignored: true };
    await ctx.tx.updateTable('shipment').set({ status: i.status, updated_at: sql`now()` }).where('id', '=', s.id).execute();
    await ctx.emit('shipping.status_changed', { shipmentId: s.id, orderId: s.order_id, status: i.status });
    return { id: s.id, ignored: false };
  },
});

const listShipments = defineQuery({
  name: 'shipping.list_shipments',
  description: 'Danh sách vận đơn, lọc theo đơn.',
  input: z.object({ orderId: z.uuid().optional() }),
  async handler(tx, i) {
    let q = tx.selectFrom('shipment').selectAll().orderBy('created_at', 'desc').limit(200);
    if (i.orderId) q = q.where('order_id', '=', i.orderId);
    return q.execute();
  },
});

/** GHN giả lập cho bản xem trước: trả mã vận đơn và phí. */
async function fakeGhnCreateOrder(): Promise<{ trackingCode: string; fee: number }> {
  await new Promise((r) => setTimeout(r, 300));
  return { trackingCode: 'GHN' + randomBytes(4).toString('hex').toUpperCase(), fee: 30000 };
}

export const shippingModule = defineModule({
  id: 'shipping',
  title: 'Giao hàng',
  migrationsDir: new URL('../migrations', import.meta.url).pathname,
  commands: [createShipment, markCreated, applyCarrierStatus],
  queries: [listShipments],
  subscribers: {
    async 'shipping.shipment_requested'(ctx, p: { shipmentId: string }) {
      const r = await fakeGhnCreateOrder();
      await ctx.run('shipping.mark_created', { shipmentId: p.shipmentId, ...r });
    },
  },
});
