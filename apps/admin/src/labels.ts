export const vnd = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('vi-VN') + 'đ');

export const ORDER_STATUS: Record<string, string> = {
  new: 'Mới',
  confirmed: 'Đã xác nhận',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  returned: 'Hoàn hàng',
  cancelled: 'Đã huỷ',
};

export const SHIPMENT_STATUS: Record<string, string> = {
  requested: 'Đang gửi GHN',
  created: 'Chờ lấy hàng',
  picked: 'Đã lấy hàng',
  delivering: 'Đang giao',
  delivered: 'Đã giao',
  returned: 'Hoàn hàng',
  failed: 'Lỗi tạo vận đơn',
};

export const TABLES: Record<string, string> = {
  product: 'Sản phẩm',
  customer: 'Khách hàng',
  sales_order: 'Đơn hàng',
  order_line: 'Dòng hàng',
  shipment: 'Vận đơn',
};

export const FIELDS: Record<string, string> = {
  name: 'Tên',
  price: 'Giá',
  compare_at_price: 'Giá gốc',
  stock: 'Tồn kho',
  status: 'Trạng thái',
  category: 'Nhóm',
  description: 'Mô tả',
  phone: 'SĐT',
  address: 'Địa chỉ',
  total: 'Tổng tiền',
  paid: 'Đã thanh toán',
  note: 'Ghi chú',
  tracking_code: 'Mã vận đơn',
  fee: 'Phí ship',
  qty: 'Số lượng',
  unit_price: 'Đơn giá',
};

const MONEY = new Set(['price', 'compare_at_price', 'total', 'fee', 'unit_price', 'subtotal', 'shipping_fee', 'cod_amount']);

export function fieldValue(field: string, v: unknown, table?: string): string {
  if (v == null || v === '') return '—';
  if (MONEY.has(field)) return vnd(Number(v));
  if (field === 'status') return (table === 'shipment' ? SHIPMENT_STATUS : ORDER_STATUS)[String(v)] ?? (v === 'active' ? 'Đang bán' : v === 'hidden' ? 'Ẩn' : String(v));
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  return String(v);
}

export const SOURCE: Record<string, string> = {
  user: 'Chủ shop',
  agent: 'Agent đề xuất, chủ shop duyệt',
  system: 'Hệ thống',
  webhook: 'GHN báo về',
  seed: 'Dữ liệu mẫu',
};

export const timeAgo = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return new Date(iso).toLocaleString('vi-VN');
};
