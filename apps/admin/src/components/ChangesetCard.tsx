import { useState } from 'react';
import type { Changeset } from '../api.ts';
import { useShop } from '../state.tsx';
import { Diff } from './Diff.tsx';

const STATUS: Record<Changeset['status'], string> = {
  draft: 'Chờ duyệt',
  applied: 'Đã áp dụng',
  discarded: 'Đã bỏ',
  stale: 'Dữ liệu đã đổi',
  failed: 'Lỗi',
};

export function ChangesetCard({ cs: initial }: { cs: Changeset }) {
  const { api, bump } = useShop();
  const [cs, setCs] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function act(kind: 'apply' | 'discard') {
    setBusy(true);
    setError(undefined);
    try {
      if (kind === 'apply') setCs(await api.apply(cs.id));
      else {
        await api.discard(cs.id);
        setCs({ ...cs, status: 'discarded' });
      }
    } catch (e) {
      setError((e as Error).message);
      const latest = (await api.changesets()).find((c) => c.id === cs.id);
      if (latest) setCs(latest);
    } finally {
      setBusy(false);
      bump();
    }
  }

  return (
    <div className={`cs cs-${cs.status}`}>
      <div className="cs-head">
        <span className="cs-badge">Bản nháp · {STATUS[cs.status]}</span>
      </div>
      <div className="cs-summary">{cs.summary}</div>
      <Diff diff={cs.diff} />
      {cs.has_external && cs.status === 'draft' && <div className="cs-warn">Có thao tác gọi GHN: tốn phí và không hoàn tác được.</div>}
      {(error || cs.error) && <div className="cs-error">{error ?? cs.error}</div>}
      {cs.status === 'draft' && (
        <div className="cs-actions">
          <button className="btn primary" disabled={busy} onClick={() => act('apply')}>
            Duyệt
          </button>
          <button className="btn" disabled={busy} onClick={() => act('discard')}>
            Bỏ
          </button>
        </div>
      )}
    </div>
  );
}
