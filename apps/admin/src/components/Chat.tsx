import { useEffect, useRef, useState } from 'react';
import type { Changeset } from '../api.ts';
import { useShop } from '../state.tsx';
import { ChangesetCard } from './ChangesetCard.tsx';

interface Msg {
  role: 'user' | 'assistant';
  text: string;
  changesets?: Changeset[];
}

const SUGGESTIONS = [
  'Khách chốt đơn nè:\nTên: Lê Thu Hà\nSĐT: 0938 111 222\nĐịa chỉ: 99 Võ Văn Tần, P.6, Q.3, TP.HCM\nLấy 1 đôi Novablast với 2 tất nha shop',
  'Giảm 10% nhóm Giày',
  'Doanh thu thế nào?',
  'Đơn mới',
  'Sắp hết hàng',
];

const convKey = (ws: string) => `kitbase.conv.${ws}`;

function Text({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <p key={i}>{line.split(/(\*\*[^*]+\*\*)/).map((part, j) => (part.startsWith('**') ? <b key={j}>{part.slice(2, -2)}</b> : part))}</p>
      ))}
    </>
  );
}

export function Chat({ ws, mode }: { ws: string; mode?: 'llm' | 'demo' }) {
  const { api, bump } = useShop();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [conv, setConv] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem(convKey(ws)) ?? undefined;
    } catch {
      return undefined;
    }
  });
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!conv) return;
    Promise.all([api.messages(conv), api.changesets()]).then(([m, all]) =>
      setMsgs(m.map((x) => ({ role: x.role, text: x.content.text, changesets: all.filter((c) => x.content.changesetIds?.includes(c.id)) }))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, busy]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput('');
    setMsgs((m) => [...m, { role: 'user', text }]);
    setBusy(true);
    try {
      const r = await api.chat(text, conv);
      setConv(r.conversationId);
      try {
        localStorage.setItem(convKey(ws), r.conversationId);
      } catch {
        /* trình duyệt chặn lưu cũng không sao */
      }
      setMsgs((m) => [...m, { role: 'assistant', text: r.text, changesets: r.changesets }]);
      if (r.changesets.length) bump();
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: `Lỗi: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setConv(undefined);
    setMsgs([]);
    try {
      localStorage.removeItem(convKey(ws));
    } catch {
      /* bỏ qua */
    }
  }

  return (
    <aside className="chat">
      <div className="chat-head">
        <div>
          <b>Agent</b>
          {mode === 'demo' && <span className="tag warn" title="Chưa có ANTHROPIC_API_KEY: agent chỉ hiểu vài câu mẫu">chế độ mẫu</span>}
          {mode === 'llm' && <span className="tag ok">Claude</span>}
        </div>
        <button className="btn ghost small" onClick={reset}>
          Cuộc trò chuyện mới
        </button>
      </div>
      <div className="chat-body">
        {msgs.length === 0 && (
          <div className="chat-empty">
            <p>Nhắn việc cần làm. Mọi thay đổi agent soạn đều là bản nháp, bạn duyệt mới áp dụng.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)}>
                  {s.split('\n')[0]}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg msg-${m.role}`}>
            <div className="bubble">
              <Text text={m.text} />
            </div>
            {m.changesets?.map((c) => <ChangesetCard key={c.id} cs={c} />)}
          </div>
        ))}
        {busy && <div className="msg msg-assistant"><div className="bubble typing">Đang xử lý…</div></div>}
        <div ref={end} />
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          value={input}
          rows={3}
          placeholder="Ví dụ: dán đoạn chat chốt đơn, hoặc “giảm 10% nhóm Giày”"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <button className="btn primary" disabled={busy || !input.trim()}>
          Gửi
        </button>
      </form>
    </aside>
  );
}
