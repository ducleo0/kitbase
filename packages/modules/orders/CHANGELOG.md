## 1.1.0 · K01-S07

- Phụ thuộc mới `contacts ^1.10.0` (ADR-026 §3.4) để gắn khách và tạo liên hệ kèm đơn.
- Migration `1002_order_customer.sql` (bảng có sẵn, không đổi cột audit đã đăng ký):
  - `orders.sales_order`: thêm `contact_id` (FK `contacts.contact`, RESTRICT), `channel` (8 kênh), `recipient_name`, `recipient_phone`, `address`, `save_contact`, `discount` (`amount` | `percent`), `discount_value`, `discount_amount`, `shipping_fee`, `assignee_member_id`, `created_by_member_id` (FK `identity.member`, RESTRICT); `buyer` được phép NULL khi đơn gắn liên hệ; index phục vụ lọc theo khách/người phụ trách/người tạo và kênh, địa chỉ gần nhất.
  - `orders.order_snapshot`: thêm `header` và các cột giá trị đầu đơn trước khi sửa (không khoá ngoại).
- Hợp đồng: danh sách `orderChannels`, `orderDiscounts`; `create_order`/`update_order`/`quote_order` nhận khách, người nhận (SĐT chuẩn hoá), địa chỉ, kênh, giảm giá, phí giao, người phụ trách; mã từ chối `orders.discount_over`, `orders.percent`, `orders.fee`, `orders.contact_denied`, `contacts.contact_not_found`, `contacts.name_required`, `contacts.invalid_phone` (và `tasks.assignee_unavailable` dùng lại vì chưa có chữ `orders.error.assignee_unavailable`).
- `orders.create_order`: mặc định người tạo làm người phụ trách, kênh theo đơn gần nhất của người tạo, `save_contact` tạo/gắn liên hệ qua `contacts.ensure_contact` (kiểm quyền `contacts.edit_contacts`), trả `createdContactId`; lệnh ngược `orders.revert_order_creation` xoá đơn rồi gọi `contacts.revert_contact_creation` khi có.
- `orders.update_order`: sửa trường đầu đơn theo patch, ghi snapshot đầu đơn khi có khác biệt; `orders.restore_order` trả lại đầu đơn và tính lại tiền hàng/giảm giá/tổng bằng hàm chung `computeOrderAmounts`.
- `orders.quote_order`: `values` thêm `discount_amount`; giảm % làm tròn xuống bằng BigInt; dùng chung phép tính với lệnh.

# Thay đổi hợp đồng module Đơn hàng

## 1.0.0 · K01-S06

- Module mới `orders` (`@kitbase/mod-orders`), phụ thuộc `catalog ^1.3.0`, `inventory ^1.0.0` (ADR-026 §1). Icon `receipt`.
- Bảng (migration `1001_orders.sql`), đều có `workspace_id`, RLS, guard ghi qua lệnh:
  - `orders.sales_order`: mã đơn tự tăng (`code`, unique theo workspace), trạng thái đơn (`new` | `confirmed` | `shipping` | `completed` | `bounced` | `cancelled`), thanh toán (`unpaid` | `partial` | `paid` | `refunded`), khách (`walk_in`), ghi chú `note` (dữ liệu cá nhân, tối đa 2000 ký tự, không vào nhật ký), tiền hàng, tổng tiền, thời điểm đặt, `revision`, `search_text` sinh từ mã đơn (không gồm `note`).
  - `orders.order_line`: dòng đơn giữ tên hàng, SKU và đơn giá lúc bán; tham chiếu `orders.sales_order` và `catalog.variant` (RESTRICT).
  - `orders.order_snapshot`: giá trị `note` trước một lần sửa để hoàn tác không cần ghi `note` vào nhật ký; không khoá ngoại tới `sales_order`, cột nhật ký chỉ `order_id`.
- Quyền: `orders.view`, `orders.edit`. Cấu hình mặc định: `codePrefix: 'DH'`.
- Hợp đồng công khai: tên lệnh `orders.create_order`, `orders.update_order`, `orders.restore_order` (nội bộ), `orders.revert_order_creation` (nội bộ); tên truy vấn `orders.search_orders`, `orders.list_lines`, `orders.quote_order`, `orders.pick_variants`; sự kiện `orders.order_created` (aggregate `sales_order`, payload v1 `{ orderId }`); mã từ chối `orders.order_not_found`, `orders.line_invalid`, `orders.stopped`, `orders.qty`, `orders.price`, `orders.status_locked`.
- Lệnh T02: `orders.create_order` (công khai, nguồn `admin` + `agent`, `inverse: command` → `revert_order_creation`) tạo đầu đơn và các dòng trong cùng transaction, tính tiền bằng một hàm thuần dùng chung với `quote`, không đụng tồn kho; `orders.revert_order_creation` (`internal`, nguồn `undo`, `inverse: none`) xoá snapshot, dòng rồi xoá đơn, mã đã cấp bỏ trống.
- Lệnh T03: `orders.update_order` (công khai, `admin` + `agent`, `orders.edit`) sửa đầu đơn theo patch và thay toàn bộ dòng khi có `lines`, chỉ ghi dòng thật sự khác, khoá đơn `FOR UPDATE`, từ chối `orders.status_locked` khi trạng thái khác `new`, ghi `order_snapshot` khi `note` đổi và trả `snapshotId`; lệnh ngược `orders.restore_order` (`internal`, `undo`) xoá dòng thêm, chèn lại dòng bỏ (cùng id), trả cột đã đổi của dòng sửa, lấy `note` từ snapshot, tính lại tiền hàng/tổng tiền và tăng `revision`.
- Truy vấn T03: `orders.quote_order` (`orders.edit`, đọc, không ghi) cùng hàm tính với lệnh, trả `values`, `lines`, `issues` theo dòng, không có giá vốn cũng không `note`; `orders.pick_variants` (`orders.edit`) đọc biến thể đang bán của `catalog`, ghép một lần `inventory.get_stock` (thiếu quyền tồn hoặc module kho tắt thì cột tồn là `null`). Công cụ agent: `create_order`, `update_order`, `quote_order`, `search_orders`.
