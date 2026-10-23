import { useState } from 'react';
import { vnd } from '../labels.ts';
import { useData, useShop } from '../state.tsx';

interface Product {
  id: string;
  sku: string | null;
  name: string;
  category: string | null;
  price: number;
  compare_at_price: number | null;
  stock: number;
  status: 'active' | 'hidden';
}

export function Products() {
  const { api, bump } = useShop();
  const { data } = useData((a) => a.query<Product[]>('catalog.list_products'));
  const [edit, setEdit] = useState<{ id: string; field: 'price' | 'stock'; value: string }>();
  const [form, setForm] = useState({ name: '', category: '', price: '', stock: '' });
  const [error, setError] = useState<string>();

  async function run(name: string, input: unknown) {
    setError(undefined);
    try {
      await api.run(name, input);
      bump();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  async function saveEdit() {
    if (!edit) return;
    const v = Number(edit.value.replace(/[^\d]/g, ''));
    if (await run('catalog.update_product', { productId: edit.id, patch: { [edit.field]: v } })) setEdit(undefined);
  }

  return (
    <div className="page">
      <h1>Sản phẩm</h1>
      {error && <div className="alert">{error}</div>}
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run('catalog.create_product', {
            name: form.name,
            category: form.category || undefined,
            price: Number(form.price.replace(/[^\d]/g, '')),
            stock: Number(form.stock || 0),
          });
          if (ok) setForm({ name: '', category: '', price: '', stock: '' });
        }}
      >
        <input placeholder="Tên sản phẩm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input placeholder="Nhóm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
        <input placeholder="Giá (đ)" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
        <input placeholder="Tồn kho" inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
        <button className="btn primary">Thêm</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th>Nhóm</th>
              <th className="num">Giá</th>
              <th className="num">Tồn</th>
              <th>Hiển thị</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <tr key={p.id} className={p.status === 'hidden' ? 'dim' : ''}>
                <td>
                  {p.name}
                  <div className="muted small">{p.sku}</div>
                </td>
                <td>{p.category}</td>
                {(['price', 'stock'] as const).map((f) => (
                  <td key={f} className="num editable" onClick={() => setEdit({ id: p.id, field: f, value: String(p[f]) })}>
                    {edit?.id === p.id && edit.field === f ? (
                      <input
                        autoFocus
                        value={edit.value}
                        onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                        onBlur={saveEdit}
                        onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : f === 'price' ? (
                      <>
                        {p.compare_at_price ? <s className="muted small">{vnd(p.compare_at_price)}</s> : null} {vnd(p.price)}
                      </>
                    ) : (
                      <span className={p.stock <= 5 ? 'low' : ''}>{p.stock}</span>
                    )}
                  </td>
                ))}
                <td>
                  <button className="btn tiny ghost" onClick={() => run('catalog.update_product', { productId: p.id, patch: { status: p.status === 'active' ? 'hidden' : 'active' } })}>
                    {p.status === 'active' ? 'Đang bán' : 'Đang ẩn'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Bấm vào giá hoặc tồn kho để sửa.</p>
    </div>
  );
}
