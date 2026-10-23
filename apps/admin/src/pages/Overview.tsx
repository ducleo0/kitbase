import { ChangesetCard } from '../components/ChangesetCard.tsx';
import { ORDER_STATUS, vnd } from '../labels.ts';
import { useData } from '../state.tsx';

interface Summary {
  byStatus: Record<string, number>;
  revenue: { today: number; d7: number; d30: number; cod_pending: number };
  topProducts: { name: string; qty: number }[];
}

export function Overview() {
  const { data: s } = useData((api) => api.query<Summary>('orders.summary'), [], 5000);
  const { data: drafts } = useData((api) => api.changesets('draft'), [], 5000);
  if (!s) return <div className="muted">Đang tải…</div>;
  return (
    <div className="page">
      <h1>Tổng quan</h1>
      <div className="stats">
        <Stat label="Doanh thu hôm nay" value={vnd(s.revenue.today)} />
        <Stat label="7 ngày" value={vnd(s.revenue.d7)} />
        <Stat label="COD chờ thu" value={vnd(s.revenue.cod_pending)} />
        <Stat label="Đơn mới chờ xác nhận" value={String(s.byStatus.new ?? 0)} />
      </div>
      <div className="grid2">
        <section className="panel">
          <h2>Đơn theo trạng thái</h2>
          <ul className="kv">
            {Object.entries(ORDER_STATUS).map(([k, v]) => (
              <li key={k}>
                <span>{v}</span>
                <b>{s.byStatus[k] ?? 0}</b>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <h2>Bán chạy 30 ngày</h2>
          {s.topProducts.length ? (
            <ul className="kv">
              {s.topProducts.map((p) => (
                <li key={p.name}>
                  <span>{p.name}</span>
                  <b>{p.qty}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Chưa có đơn.</p>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>Bản nháp chờ duyệt</h2>
        {drafts?.length ? drafts.map((c) => <ChangesetCard key={c.id + c.status} cs={c} />) : <p className="muted">Không có bản nháp nào.</p>}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
