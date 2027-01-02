# Thay đổi bộ ứng dụng "Quản lý bán hàng" (`sales`)

Kit chỉ có dữ liệu (C02, ADR-005, ADR-016). Mỗi story K01 sau khi merge module mới thì trong cùng PR:

- thêm module vào `modules` với khoảng phiên bản, thêm khoá quyền Nhân viên theo bảng "Quyền mặc định" của brief K01 vào `roles.staff`, thêm cấu hình mặc định của module đó vào `config` (tiền tố mã, kênh bán, hãng giao, hạng mục thu chi, ngưỡng sắp hết);
- tăng phiên bản kit (minor) và ghi một mục ở đây; không sửa nội dung một phiên bản đã phát hành (registry từ chối cùng phiên bản khác nội dung);
- workspace đã cài kit từ trước bật module mới bằng `platform.install_module` (C02-S06), không cài lại kit. Cài lại kit với phiên bản khác bị từ chối `platform.kit_change_unsupported` (ADR-016 §3).

`tests/contract/sales-kit.test.ts` đòi mọi module sản phẩm không phải lõi nằm trong kit, nên quên thêm module là test đỏ.

## 1.3.0 · K01-S07

- `orders` lên `^2.0.0`: Đơn hàng thêm khách, người nhận, kênh bán, giảm giá, phí giao và phụ thuộc mới vào `contacts`.

## 1.2.0 · K01-S06

- Module: thêm `orders` `^1.0.0` (Đơn hàng), đầu thanh bên (flows/K01.md: Đơn hàng, Sản phẩm, Kho, Liên hệ, Công việc).
- `catalog` nâng phạm vi lên `^1.3.0` vì `orders` đọc giá bán và chọn biến thể đang bán qua `catalog.pick_variants`.
- Quyền Nhân viên: thêm `orders.view`, `orders.edit` (tạo, sửa đơn).
- Cấu hình: `orders.codePrefix: 'DH'` (mã đơn bắt đầu DH, ví dụ DH000001).

## 1.1.0 · K01-S04

- Module: thêm `inventory` `^1.0.0` (Kho), sau `catalog` trên thanh bên (flows/K01.md: Sản phẩm, Kho, Liên hệ, Công việc).
- `catalog` nâng phạm vi lên `^1.2.0` vì `inventory` đọc biến thể qua `catalog.resolve_variants`.
- Quyền Nhân viên: thêm `inventory.view` (xem tồn kho, có thể bán); không cấp `inventory.adjust` (không nhập tồn đầu, không điều chỉnh tồn).
- Cấu hình: `inventory.lowThreshold: 3` (ngưỡng sắp hết mặc định theo brief K01).

## 1.0.0 · K01-S03

- Kit mới `sales` (`@kitbase/kit-sales`), tên `kits.sales.name`, mô tả `kits.sales.summary`.
- Module: `catalog` `^1.0.0` (Sản phẩm), `contacts` `^1.0.0` (Liên hệ), `tasks` `^4.0.0` (Công việc).
- Quyền Nhân viên: `catalog.view_products`; `contacts.view_contacts`, `contacts.edit_contacts`, `tasks.view_tasks`, `tasks.edit_tasks` (như kit "Khởi đầu"). Không cấp `catalog.edit_products`, `catalog.view_cost`.
- Cấu hình: chưa có. Các mục cấu hình của tiêu chí 4 thuộc module chưa merge (`orders`, `purchasing`, `cashbook`, `inventory`); validator C02 không cho kit khai cấu hình của module không có trong kit.
- Không có dữ liệu mẫu, luật tự động, cửa hàng, câu hỏi khởi đầu.
