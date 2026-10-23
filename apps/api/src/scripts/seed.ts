import { randomUUID } from 'node:crypto';
import { closeDb, createWorkspace, listWorkspaces, runCommands, runQuery } from '@kitbase/platform';
import { retailKit, retailSample } from '@kitbase/kit-retail';
import { registry } from '../app.ts';

/** Tạo shop mẫu: sản phẩm, vài đơn ở các trạng thái khác nhau. Chạy lại không tạo trùng. */
const existing = (await listWorkspaces()).find((w) => w.name === retailSample.workspaceName);
if (existing) {
  console.log(`Đã có shop mẫu: ${existing.id}`);
} else {
  const ws = randomUUID();
  await createWorkspace(ws, retailSample.workspaceName, retailKit.id);
  await runCommands(registry, ws, retailSample.products, { source: 'seed' });
  const products = (await runQuery(registry, ws, 'catalog.list_products', {})) as { id: string; sku: string }[];
  const bySku = (sku: string) => products.find((p) => p.sku === sku)!.id;
  const orders = [
    { customer: { name: 'Nguyễn Thị Lan', phone: '0903123456', address: '12 Nguyễn Trãi, P. Bến Thành, Q.1, TP.HCM' }, lines: [{ productId: bySku('GIAY-PEG41'), qty: 1 }, { productId: bySku('TAT-3'), qty: 2 }] },
    { customer: { name: 'Trần Minh Khoa', phone: '0912888777', address: '45 Lê Văn Sỹ, P.13, Q.3, TP.HCM' }, lines: [{ productId: bySku('AO-DRI'), qty: 2 }], shippingFee: 30000 },
    { customer: { name: 'Phạm Hoàng Yến', phone: '0987654321', address: '8 Phan Xích Long, P.2, Phú Nhuận, TP.HCM' }, lines: [{ productId: bySku('GEL-6'), qty: 2 }, { productId: bySku('DAI-DT'), qty: 1 }] },
  ];
  const ids: string[] = [];
  for (const o of orders) {
    const r = await runCommands(registry, ws, [{ name: 'orders.create_order', input: { ...o, channel: 'chat' } }], { source: 'seed' });
    ids.push((r.results[0] as { id: string }).id);
  }
  await runCommands(registry, ws, [{ name: 'orders.change_status', input: { orderId: ids[1], to: 'confirmed' } }], { source: 'seed' });
  console.log(`Đã tạo shop mẫu "${retailSample.workspaceName}": ${ws}`);
}
await closeDb();
