# Thay đổi hợp đồng module Kho

## 1.0.0 · K01-S04

- Module mới `inventory` (`@kitbase/mod-inventory`), phụ thuộc `catalog ^1.2.0` (ADR-026 §2). Icon `warehouse`.
- Bảng (migration `1001_inventory.sql`), đều có `workspace_id`, RLS, guard ghi qua lệnh:
  - `inventory.stock_level`: một dòng mỗi biến thể có biến động tồn (tạo ở biến động đầu tiên). `on_hand`, `reserved` là cột cộng dồn khai `derived`; `available` và `stock_status` (`ok` | `low` | `out`) là cột sinh của Postgres. Giữ bản chép chỉ để hiển thị và tìm: `display_name`, `sku`, `barcode`, `sale_status`, `track_stock`, `search_text`. Một dòng khai `extends` vào `catalog.variant` (khoá `variant_id`, quyền `inventory.view`, trường `on_hand`, `reserved`, `available`, `stock_status`).
  - `inventory.stock_movement`: sổ chỉ thêm, trigger chặn `UPDATE`/`DELETE` với vai `kitbase_app` (vai migration miễn, ADR-003). Lý do `stockReasons` (14 giá trị), `source_entity` + `source_id` (`docref`), `reverses_movement_id` (một dòng chỉ bị đảo một lần), `note` (`pii`), `actor_member_id`, các cột delta và số sau.
- Quyền: `inventory.view`, `inventory.adjust` (kit cấp). Cấu hình mặc định: `lowThreshold: 3`.
- Hợp đồng công khai: tên lệnh `inventory.move_stock`, `inventory.set_opening_stock`, `inventory.reverse_movements`, `inventory.sync_variant`; tên truy vấn `inventory.search_stock`, `inventory.search_movements`; sự kiện `inventory.stock_changed` (aggregate `stock_level`, payload v1 `{ variantId, onHandDelta, reservedDelta, onHand, reserved, reason, source }`); mã từ chối `inventory.insufficient_stock`, `inventory.opening_exists`, `inventory.untracked`, `inventory.later_movement_exists`, `inventory.variant_not_found`.
- Lệnh T03: `inventory.set_opening_stock` (công khai, `inverse: command` → `reverse_movements`), `inventory.move_stock` (`internal`, `inverse: caller`, lõi dùng chung, ghi sổ và `inventory.stock_changed`), `inventory.reverse_movements` (`internal`, `sources: ['undo']`). Dòng `stock_level` tạo ở biến động đầu tiên.
- T04: `inventory.sync_variant` (nguồn `system`, không `inverse`, cập nhật bản chép `display_name`, `sku`, `barcode`, `sale_status`, `track_stock`, `product_id` — `search_text` sinh lại — chỉ trên dòng `stock_level` đã có, tăng `revision` khi có thay đổi); subscription `inventory.sync_variant_copy` nghe `catalog.variant_created`, `catalog.variant_updated`, `catalog.variant_tracking_changed`.
