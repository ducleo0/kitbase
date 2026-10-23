import type { DiffEntry } from '../api.ts';
import { FIELDS, TABLES, fieldValue, vnd } from '../labels.ts';

const HIDDEN = new Set(['id', 'workspace_id', 'created_at', 'updated_at', 'order_id', 'product_id', 'customer_id']);

function title(d: DiffEntry): string {
  const r = d.after ?? d.before ?? {};
  if (d.table === 'sales_order') return `${r.code} · ${r.ship_name}`;
  if (d.table === 'order_line') return `${r.qty} × ${r.name} (${vnd(r.unit_price)})`;
  if (d.table === 'shipment') return r.tracking_code ? `GHN ${r.tracking_code}` : 'GHN (đang gửi)';
  return r.name ?? r.code ?? '';
}

/** Hiện thay đổi theo ngôn ngữ của chủ shop: thêm gì, sửa trường nào từ đâu sang đâu. */
export function Diff({ diff }: { diff: DiffEntry[] }) {
  return (
    <ul className="diff">
      {diff.map((d, i) => {
        const changed =
          d.op === 'UPDATE' && d.before && d.after
            ? Object.keys(d.after).filter((k) => !HIDDEN.has(k) && JSON.stringify(d.after![k]) !== JSON.stringify(d.before![k]))
            : [];
        return (
          <li key={i} className={`diff-${d.op.toLowerCase()}`}>
            <span className="diff-op">{d.op === 'INSERT' ? 'Thêm' : d.op === 'UPDATE' ? 'Sửa' : 'Xoá'}</span> {TABLES[d.table] ?? d.table}: <b>{title(d)}</b>
            {d.op === 'INSERT' && d.table === 'sales_order' && (
              <div className="diff-detail">
                {d.after!.ship_phone} · {d.after!.ship_address} · Tổng {vnd(d.after!.total)}
                {d.after!.payment === 'cod' ? ' · thu COD' : ''}
              </div>
            )}
            {changed.length > 0 && (
              <div className="diff-detail">
                {changed.map((k) => (
                  <span key={k} className="diff-field">
                    {FIELDS[k] ?? k}: <s>{fieldValue(k, d.before![k], d.table)}</s> → {fieldValue(k, d.after![k], d.table)}
                  </span>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
