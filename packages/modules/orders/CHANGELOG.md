# Thay đổi hợp đồng module Đơn hàng

## 1.0.0 · K01-S06

- Module mới `orders` (`@kitbase/mod-orders`), phụ thuộc `catalog ^1.3.0`, `inventory ^1.0.0` (ADR-026 §1). Icon `receipt`.
- Bảng (migration `1001_orders.sql`), đều có `workspace_id`, RLS, guard ghi qua lệnh:
  - `orders.sales_order`: mã đơn tự tăng (`code`, unique theo workspace), trạng thái đơn (`new` | `confirmed` | `shipping` | `completed` | `bounced` | `cancelled`), thanh toán (`unpaid` | `partial` | `paid` | `refunded`), khách (`walk_in`), kênh bán, tiền hàng, tổng tiền, thời điểm đặt, `revision`, `search_text` sinh từ mã đơn.
  - `orders.order_line`: dòng đơn giữ tên hàng, SKU và đơn giá lúc bán; tham chiếu `orders.sales_order` và `catalog.variant` (RESTRICT).
- Quyền: `orders.view`, `orders.edit`. Cấu hình mặc định: `codePrefix: 'DH'`.
- Hợp đồng công khai: tên lệnh `orders.create_order`, `orders.revert_order_creation`; tên truy vấn `orders.search_orders`, `orders.list_lines`; sự kiện `orders.order_created` (aggregate `sales_order`, payload v1 `{ orderId }`); mã từ chối `orders.not_found`, `orders.line_invalid`, `orders.stopped`, `orders.qty`, `orders.price`.
- Lệnh T02: `orders.create_order` (công khai, nguồn `admin` + `agent`, `inverse: command` → `revert_order_creation`) tạo đầu đơn và các dòng trong cùng transaction, tính tiền bằng một hàm thuần dùng chung với `quote` sau này, không đụng tồn kho; `orders.revert_order_creation` (`internal`, nguồn `undo`, `inverse: none`) xoá dòng rồi xoá đơn, mã đã cấp bỏ trống.
