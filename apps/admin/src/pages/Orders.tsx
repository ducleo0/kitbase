import { useState } from 'react';
import { ORDER_STATUS, SHIPMENT_STATUS, timeAgo, vnd } from '../labels.ts';
import { useData, useShop } from '../state.tsx';

interface Order {
  id: string;
  code: string;
  status: string;
  channel: string;
  payment: string;
  paid: boolean;
  total: number;
  ship_name: string;
  ship_phone: string;
  ship_address: string;
  items: string;
  note: string | null;
  created_at: string;
}

interface Shipment {
  id: string;
  order_id: string;
  status: string;
  tracking_code: string | null;
  cod_amount: number;
  fee: number | null;
}

const COLUMNS: { key: string; statuses: string[] }[] = [
  { key: 'new', statuses: ['new'] },
  { key: 'confirmed', statuses: ['confirmed'] },
  { key: 'shipping', statuses: ['shipping'] },
  { key: 'delivered', statuses: ['delivered'] },
  { key: 'closed', statuses: ['cancelled', 'returned'] },
];

const CHANNEL: Record<string, string> = { chat: 'Chat', web: 'Website', manual: 'Nhập tay' };

export function Orders() {
  const { api, bump } = useShop();
  const { data: orders } = useData((a) => a.query<Order[]>('orders.list_orders', { limit: 200 }), [], 3000);
  const { data: shipments } = useData((a) => a.query<Shipment[]>('shipping.list_shipments'), [], 3000);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
      bump();
    }
  }

  const ship = (o: Order) => shipments?.find((s) => s.order_id === o.id && s.status !== 'failed');

  return (
    <div className="page">
      <h1>Đơn hàng</h1>
      <p className="muted">Bấm thao tác trên thẻ là bạn tự làm, áp dụng ngay và có ghi nhật ký. Nhờ agent thì nhắn ở khung bên phải.</p>
      {error && <div className="alert">{error}</div>}
      <div className="kanban">
        {COLUMNS.map((col) => {
          const list = (orders ?? []).filter((o) => col.statuses.includes(o.status));
          return (
            <div key={col.key} className="col">
              <div className="col-head">
                {col.key === 'closed' ? 'Huỷ / Hoàn' : ORDER_STATUS[col.key]} <span className="count">{list.length}</span>
              </div>
              {list.map((o) => {
                const s = ship(o);
                return (
                  <div key={o.id} className="card">
                    <div className="card-top">
                      <b>{o.code}</b>
                      <span className="tag">{CHANNEL[o.channel]}</span>
                      {col.key === 'closed' && <span className="tag">{ORDER_STATUS[o.status]}</span>}
                    </div>
                    <div>{o.ship_name} · {o.ship_phone}</div>
                    <div className="muted small">{o.ship_address}</div>
                    <div className="small">{o.items}</div>
                    <div className="card-money">
                      <b>{vnd(o.total)}</b> {o.payment === 'cod' ? (o.paid ? <span className="tag ok">COD đã thu</span> : <span className="tag">COD</span>) : <span className="tag">Chuyển khoản{o.paid ? ' · đã nhận' : ''}</span>}
                    </div>
                    {s && (
                      <div className="ship">
                        GHN {s.tracking_code ?? '…'} · {SHIPMENT_STATUS[s.status]}
                      </div>
                    )}
                    <div className="muted small">{timeAgo(o.created_at)}</div>
                    <div className="card-actions">
                      {o.status === 'new' && (
                        <button className="btn small primary" disabled={!!busy} onClick={() => run(o.id, () => api.run('orders.change_status', { orderId: o.id, to: 'confirmed' }))}>
                          Xác nhận
                        </button>
                      )}
                      {(o.status === 'new' || o.status === 'confirmed') && !s && (
                        <button
                          className="btn small"
                          disabled={!!busy}
                          onClick={() => confirm(`Tạo vận đơn GHN cho ${o.code}? Thao tác tốn phí và không hoàn tác được.`) && run(o.id, () => api.run('shipping.create_shipment', { orderId: o.id }))}
                        >
                          Tạo vận đơn
                        </button>
                      )}
                      {(o.status === 'new' || o.status === 'confirmed') && !s && (
                        <button className="btn small ghost" disabled={!!busy} onClick={() => confirm(`Huỷ đơn ${o.code}?`) && run(o.id, () => api.run('orders.change_status', { orderId: o.id, to: 'cancelled' }))}>
                          Huỷ
                        </button>
                      )}
                      {o.payment === 'transfer' && !o.paid && o.status !== 'cancelled' && (
                        <button className="btn small ghost" disabled={!!busy} onClick={() => run(o.id, () => api.run('orders.mark_paid', { orderId: o.id }))}>
                          Đã nhận tiền
                        </button>
                      )}
                    </div>
                    {s?.tracking_code && !['delivered', 'returned'].includes(s.status) && (
                      <div className="sim">
                        <span className="muted small">Giả lập GHN báo:</span>
                        {s.status === 'created' && (
                          <button className="btn tiny" onClick={() => run(o.id, () => api.ghn(s.tracking_code!, 'picked'))}>
                            Đã lấy hàng
                          </button>
                        )}
                        <button className="btn tiny" onClick={() => run(o.id, () => api.ghn(s.tracking_code!, 'delivered'))}>
                          Đã giao
                        </button>
                        <button className="btn tiny" onClick={() => run(o.id, () => api.ghn(s.tracking_code!, 'returned'))}>
                          Hoàn
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
