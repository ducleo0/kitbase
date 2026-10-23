import { useEffect, useMemo, useState } from 'react';
import { api, listWorkspaces, type Workspace } from './api.ts';
import { Chat } from './components/Chat.tsx';
import { Activity } from './pages/Activity.tsx';
import { Customers } from './pages/Customers.tsx';
import { Orders } from './pages/Orders.tsx';
import { Overview } from './pages/Overview.tsx';
import { Products } from './pages/Products.tsx';
import { ShopContext } from './state.tsx';

const PAGES = {
  overview: { title: 'Tổng quan', el: Overview },
  orders: { title: 'Đơn hàng', el: Orders },
  products: { title: 'Sản phẩm', el: Products },
  customers: { title: 'Khách hàng', el: Customers },
  activity: { title: 'Nhật ký', el: Activity },
} as const;
type PageKey = keyof typeof PAGES;

const pageFromHash = (): PageKey => {
  const k = location.hash.slice(1);
  return k in PAGES ? (k as PageKey) : 'overview';
};

export function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    listWorkspaces().then(setWorkspaces, (e: Error) => setError(e.message));
  }, []);
  if (error) return <div className="center">Không kết nối được API ({error}). Chạy <code>pnpm dev</code> ở thư mục repo.</div>;
  if (!workspaces) return <div className="center muted">Đang tải…</div>;
  if (!workspaces.length) return <div className="center">Chưa có shop nào. Chạy <code>pnpm db:seed</code> để tạo shop mẫu.</div>;
  return <Shop ws={workspaces[0]!} />;
}

function Shop({ ws }: { ws: Workspace }) {
  const client = useMemo(() => api(ws.id), [ws.id]);
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<PageKey>(pageFromHash);
  const [mode, setMode] = useState<'llm' | 'demo'>();
  const [showChat, setShowChat] = useState(false);
  const shop = useMemo(() => ({ api: client, version, bump: () => setVersion((v) => v + 1) }), [client, version]);

  useEffect(() => {
    client.registry().then((r) => setMode(r.agent));
    const onHash = () => setPage(pageFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [client]);

  const Page = PAGES[page].el;
  return (
    <ShopContext.Provider value={shop}>
      <div className={`layout ${showChat ? 'chat-open' : ''}`}>
        <nav className="nav">
          <div className="brand">
            <span className="logo">K</span>
            <div>
              <b>{ws.name}</b>
              <div className="muted small">Kit Bán lẻ · bản xem trước</div>
            </div>
          </div>
          {(Object.keys(PAGES) as PageKey[]).map((k) => (
            <a key={k} href={`#${k}`} className={k === page ? 'active' : ''} onClick={() => setShowChat(false)}>
              {PAGES[k].title}
            </a>
          ))}
          <button className="btn primary chat-toggle" onClick={() => setShowChat((s) => !s)}>
            {showChat ? 'Đóng chat' : 'Chat với agent'}
          </button>
        </nav>
        <main className="main">
          <Page />
        </main>
        <Chat ws={ws.id} mode={mode} />
      </div>
    </ShopContext.Provider>
  );
}
