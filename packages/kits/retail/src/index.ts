import { catalogModule } from '@kitbase/mod-catalog';
import { customersModule } from '@kitbase/mod-customers';
import { ordersModule } from '@kitbase/mod-orders';
import { shippingModule } from '@kitbase/mod-shipping';
import type { CommandCall } from '@kitbase/platform';

/** Kit Bán lẻ: chỉ là dữ liệu (ADR-005). Thứ tự module = thứ tự migration. */
export const retailKit = {
  id: 'retail',
  title: 'Bán lẻ',
  modules: [catalogModule, customersModule, ordersModule, shippingModule],
  /** Gợi ý cho agent: thuật ngữ và quy trình của ngành. */
  agentNotes: [
    'Shop bán lẻ online, chốt đơn qua Facebook/Zalo, giao bằng GHN, phần lớn thu COD.',
    'Quy trình đơn: Mới → Đã xác nhận → (tạo vận đơn GHN) → Đang giao → Đã giao. Có thể Huỷ trước khi giao, hoặc Hoàn hàng.',
    'Giá làm tròn tới 1.000đ. Phí ship mặc định 30.000đ nếu chủ shop không nói khác; đơn từ 500.000đ thường miễn ship.',
  ],
};

const P = (name: string, category: string, price: number, stock: number, sku: string, description: string): CommandCall => ({
  name: 'catalog.create_product',
  input: { name, category, price, stock, sku, description },
});

/** Dữ liệu mẫu: shop giày và đồ chạy bộ. */
export const retailSample = {
  workspaceName: 'Giày Chạy Bộ Sài Gòn',
  products: [
    P('Giày chạy Pegasus 41', 'Giày', 2_890_000, 14, 'GIAY-PEG41', 'Giày chạy hằng ngày, đệm êm, hợp chạy đường nhựa.'),
    P('Giày chạy Novablast 5', 'Giày', 2_650_000, 9, 'GIAY-NB5', 'Đệm nảy, nhẹ, hợp chạy tempo.'),
    P('Giày trail Speedgoat 6', 'Giày', 3_590_000, 5, 'GIAY-SG6', 'Đế bám tốt cho đường mòn, đường đất.'),
    P('Áo chạy thoáng khí Dri-Fit', 'Áo', 450_000, 40, 'AO-DRI', 'Vải khô nhanh, nhẹ.'),
    P('Áo singlet thi đấu', 'Áo', 390_000, 25, 'AO-SGL', 'Áo ba lỗ mỏng nhẹ cho ngày thi đấu.'),
    P('Quần short 2 lớp 5 inch', 'Quần', 520_000, 30, 'QUAN-5IN', 'Có lớp lót và túi gel.'),
    P('Tất chạy cổ thấp (3 đôi)', 'Phụ kiện', 180_000, 60, 'TAT-3', 'Chống phồng rộp.'),
    P('Đai chạy bộ đựng điện thoại', 'Phụ kiện', 250_000, 20, 'DAI-DT', 'Ôm sát, không nảy.'),
    P('Gel năng lượng (hộp 6)', 'Dinh dưỡng', 210_000, 35, 'GEL-6', 'Vị cam, 25g carb mỗi gói.'),
    P('Mũ lưỡi trai chạy bộ', 'Phụ kiện', 290_000, 18, 'MU-RUN', 'Vải lưới, có phản quang.'),
  ],
};
