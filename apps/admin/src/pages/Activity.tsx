import { Diff } from '../components/Diff.tsx';
import { SOURCE, timeAgo } from '../labels.ts';
import { useData } from '../state.tsx';

export function Activity() {
  const { data } = useData((a) => a.activity(), [], 5000);
  const { data: reg } = useData((a) => a.registry());
  const title = (name: string) => reg?.commands.find((c) => c.name === name)?.title ?? name;
  return (
    <div className="page">
      <h1>Nhật ký</h1>
      <p className="muted">Mọi thay đổi đều đi qua đây: ai làm, từ đâu, đổi gì.</p>
      <ul className="log">
        {data?.map((r) => (
          <li key={r.id} className={`log-${r.status}`}>
            <div className="log-head">
              <b>{(r.commands as { name: string }[]).map((c) => title(c.name)).join(', ')}</b>
              <span className={`tag src-${r.source}`}>{SOURCE[r.source] ?? r.source}</span>
              {r.status !== 'applied' && <span className="tag warn">Bị từ chối</span>}
              <span className="muted small">{timeAgo(r.created_at)}</span>
            </div>
            {r.error && <div className="cs-error">{r.error}</div>}
            {r.changes.length > 0 && (
              <Diff diff={r.changes.map((c: any) => ({ table: c.table_name, rowId: c.row_id, op: c.op, before: c.before, after: c.after }))} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
