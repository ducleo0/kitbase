import { errorMessage, runQuery, type Changeset, type CommandCall, type Registry } from '@kitbase/platform';

/**
 * Chế độ mẫu khi chưa có ANTHROPIC_API_KEY: hiểu vài kiểu câu cố định để xem được luồng nháp → duyệt.
 * Không thay cho agent thật.
 */

interface Product {
  id: string;
  name: string;
  category: string | null;
  price: number;
  stock: number;
}

interface DemoInput {
  reg: Registry;
  workspaceId: string;
  text: string;
  propose: (summary: string, commands: CommandCall[]) => Promise<Changeset>;
}

const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

const GENERIC = new Set(['giay', 'chay', 'ao', 'quan', 'bo', 'cho', 'hop', 'doi', 'co', 'thap', 'lop', 'inch', 'dung', 'dien', 'thoai', 'nang', 'luong', 'thi', 'dau', 'trail', 'thoang', 'khi', 'luoi', 'trai']);

function keywords(name: string): string[] {
  return fold(name)
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length >= 3 && !GENERIC.has(w) && !/^\d+$/.test(w));
}

export const DEMO_HELP = `Mình đang chạy ở **chế độ mẫu** (chưa cấu hình ANTHROPIC_API_KEY), nên chỉ hiểu vài kiểu câu:
- Dán đoạn chat chốt đơn có tên, SĐT, địa chỉ và tên sản phẩm → mình soạn đơn nháp.
- "Giảm 10% nhóm Giày" / "Tăng 5% nhóm Áo" → mình soạn bản nháp đổi giá.
- "Doanh thu" → tổng quan doanh thu.
- "Đơn mới" → các đơn chờ xác nhận.
- "Sắp hết hàng" → sản phẩm tồn ít.
- "Tạo vận đơn cho DH1002" → nháp tạo vận đơn GHN.`;

export async function demoTurn({ reg, workspaceId, text, propose }: DemoInput): Promise<string> {
  const t = fold(text);
  const q = <T>(name: string, input: unknown = {}) => runQuery(reg, workspaceId, name, input) as Promise<T>;
  try {
    const price = t.match(/(giam|tang)\s+(\d{1,2})\s*%\s*(?:gia\s*)?(?:cho\s*)?(?:nhom\s*|tat ca\s*)?([a-z0-9 ]+)?/);
    if (price) {
      const percent = Number(price[2]) * (price[1] === 'giam' ? -1 : 1);
      const products = await q<Product[]>('catalog.list_products');
      const cats = [...new Set(products.map((p) => p.category).filter(Boolean))] as string[];
      const cat = cats.find((c) => price[3] && fold(price[3]).includes(fold(c)));
      if (!cat) return `Bạn muốn ${percent < 0 ? 'giảm' : 'tăng'} giá nhóm nào? Shop đang có: ${cats.join(', ')}.`;
      const cs = await propose(`${percent < 0 ? 'Giảm' : 'Tăng'} ${Math.abs(percent)}% giá nhóm ${cat}`, [{ name: 'catalog.adjust_prices', input: { percent, category: cat } }]);
      return `Mình đã soạn bản nháp đổi giá ${cs.diff.length} sản phẩm nhóm ${cat}, làm tròn tới 1.000đ. Bạn xem và bấm Duyệt nhé.`;
    }

    const ship = t.match(/van don.*?(dh\d+)/);
    if (ship) {
      const code = ship[1]!.toUpperCase();
      const [o] = await q<{ id: string; code: string }[]>('orders.list_orders', { search: code });
      if (!o) return `Không thấy đơn ${code}.`;
      await propose(`Tạo vận đơn GHN cho đơn ${o.code}`, [{ name: 'shipping.create_shipment', input: { orderId: o.id } }]);
      return `Đã soạn nháp tạo vận đơn GHN cho ${o.code}. Lưu ý: tạo vận đơn tốn phí và không hoàn tác được.`;
    }

    const phone = text.match(/(?:\+84|0)[\d .]{8,12}\d/);
    if (phone) return await orderFromChat(text, phone[0], await q<Product[]>('catalog.list_products', { includeHidden: false }), propose);

    if (t.includes('doanh thu')) {
      const s = await q<{ revenue: Record<string, number>; byStatus: Record<string, number>; topProducts: { name: string; qty: number }[] }>('orders.summary');
      return `Doanh thu hôm nay ${vnd(s.revenue.today ?? 0)}, 7 ngày ${vnd(s.revenue.d7 ?? 0)}, 30 ngày ${vnd(s.revenue.d30 ?? 0)}. COD đang chờ thu ${vnd(s.revenue.cod_pending ?? 0)}.${
        s.topProducts.length ? ` Bán chạy: ${s.topProducts.map((p) => `${p.name} (${p.qty})`).join(', ')}.` : ''
      }`;
    }
    if (t.includes('don moi') || t.includes('cho xac nhan')) {
      const os = await q<{ code: string; ship_name: string; total: number; items: string }[]>('orders.list_orders', { status: 'new' });
      if (!os.length) return 'Không có đơn mới nào chờ xác nhận.';
      return `Có ${os.length} đơn mới:\n${os.map((o) => `- ${o.code} · ${o.ship_name} · ${o.items} · ${vnd(o.total)}`).join('\n')}`;
    }
    if (t.includes('het hang') || t.includes('ton kho') || t.includes('ton it')) {
      const low = (await q<Product[]>('catalog.list_products')).filter((p) => p.stock <= 5);
      return low.length ? `Sắp hết hàng:\n${low.map((p) => `- ${p.name}: còn ${p.stock}`).join('\n')}` : 'Chưa có sản phẩm nào sắp hết (≤ 5).';
    }
    return DEMO_HELP;
  } catch (err) {
    return `Không soạn được: ${errorMessage(err)}`;
  }
}

async function orderFromChat(text: string, phone: string, products: Product[], propose: DemoInput['propose']): Promise<string> {
  const t = fold(text);
  const lines: { productId: string; qty: number; name: string; price: number }[] = [];
  for (const p of products) {
    const kw = keywords(p.name).find((k) => t.includes(k));
    if (!kw) continue;
    const at = t.indexOf(kw);
    const before = t.slice(Math.max(0, at - 25), at);
    const after = t.slice(at, at + kw.length + 25);
    const qty = Number(before.match(/(\d+)\s*(?:doi|cai|hop|chiec|bo|x)?\s*[^\d]*$/)?.[1] ?? after.match(/x\s*(\d+)/)?.[1] ?? 1);
    lines.push({ productId: p.id, qty: qty > 0 && qty < 50 ? qty : 1, name: p.name, price: p.price });
  }
  const pick = (re: RegExp) => text.match(re)?.[1]?.trim();
  const name = pick(/(?:tên|người nhận|ten)\s*[:：]?\s*([^\n,]+)/i) ?? pick(/(?:chị|anh|em|cô|chú)\s+([A-ZÀ-Ỹ][^\n,.0-9]{1,30})/);
  const address = pick(/(?:địa chỉ|đc|dia chi|giao (?:về|tới|đến))\s*[:：]?\s*([^\n]+)/i);

  const missing = [!lines.length && 'sản phẩm', !name && 'tên người nhận', !address && 'địa chỉ'].filter(Boolean);
  if (missing.length) return `Mình thấy SĐT ${phone} nhưng chưa rõ ${missing.join(', ')}. Bạn bổ sung giúp mình nhé.`;

  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const shippingFee = subtotal >= 500_000 ? 0 : 30_000;
  await propose(`Tạo đơn cho ${name}: ${lines.map((l) => `${l.qty} ${l.name}`).join(', ')} · COD ${vnd(subtotal + shippingFee)}`, [
    {
      name: 'orders.create_order',
      input: { customer: { name, phone, address }, lines: lines.map(({ productId, qty }) => ({ productId, qty })), channel: 'chat', payment: 'cod', shippingFee },
    },
  ]);
  return `Mình đã soạn đơn nháp cho ${name} (${phone}), giao tới ${address}: ${lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}. Phí ship ${vnd(shippingFee)}, thu COD ${vnd(
    subtotal + shippingFee,
  )}. Bạn kiểm lại rồi bấm Duyệt nhé.`;
}
