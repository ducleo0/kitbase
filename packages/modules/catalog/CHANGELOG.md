# Thay đổi hợp đồng module Sản phẩm

## 1.0.0 · K01-S01

- Module mới `catalog` (`@kitbase/mod-catalog`), không phải core, không phụ thuộc module nào (ADR-026 §1). Icon `shopping-bag`.
- Bảng (migration `1001_catalog.sql`), đều có `workspace_id`, RLS, guard ghi qua lệnh và nhật ký:
  - `catalog.category` (Nhóm hàng, một cấp): `name`, `name_key` (tên gấp: chữ thường, bỏ dấu, gộp khoảng trắng; duy nhất trong workspace, nên "Ao" trùng "Áo").
  - `catalog.product`: `name`, `category_id` (`ref` → `catalog.category`), `status` (`selling` | `stopped`), và bản chép của biến thể duy nhất: `sku`, `barcode`, `price`, `cost` (`money`, `bigint` đồng), `track_stock`, `allow_backorder`. Lệnh của module ghi hai dòng trong cùng transaction; cột chép để danh sách, tìm và form tự sinh chạy trên một bảng.
  - `catalog.variant`: biến thể ẩn mang mã và giá mà đơn, tồn, phiếu nhập trỏ tới; `sku`, `barcode` duy nhất trong workspace khi có (trống thì nhiều biến thể được trống). SKU so không phân biệt hoa thường ("at-01" trùng "AT-01", cột `sku_key` là chữ thường của SKU do lệnh ghi, `UNIQUE (workspace_id, sku_key)`, quyết định trên #240), lưu và hiển thị đúng cách viết đã nhập; mã vạch so đúng từng ký tự.
  - `catalog.product_snapshot`: giá trị trước khi sửa/khôi phục/hoàn tác tạo, để lệnh ngược chỉ mang ID (giá vốn không vào nhật ký).
- Khoá quyền: `catalog.view_products`, `catalog.view_cost`, `catalog.edit_products`, đều do kit cấp.
- Lệnh công khai (`agent: propose`):
  - `catalog.create_category({name}) → {categoryId}`, `catalog.update_category({categoryId, name}) → {categoryId, previousName, createdAt}`. Tên trùng (không phân biệt hoa thường, dấu) → `catalog.category_taken`, `details.field: 'name'`, `reference` tới nhóm đang dùng tên.
  - `catalog.create_product({name, categoryId?, price, cost?, sku?, barcode?, trackStock? = true, allowBackorder? = false}) → {productId, variantId}`: sản phẩm Đang bán, đúng một biến thể.
  - `catalog.update_product({productId, name?, categoryId?, status?, price?, cost?, sku?, barcode?, trackStock?, allowBackorder?}) → {productId, snapshotId}`.
  - SKU/mã vạch trùng → `catalog.sku_taken` / `catalog.barcode_taken`, `details.field`, `reference` tới sản phẩm giữ mã. Nhóm không có trong workspace → `catalog.category_not_found` (`field: 'categoryId'`); sản phẩm không có → `catalog.product_not_found`.
  - Lỗi schema theo trường (`fieldCodes`): `catalog.name_required`, `catalog.name_too_long` (200 ký tự), `catalog.price_required`, `catalog.price_negative`, `catalog.cost_negative`, `catalog.category_required`, `catalog.category_too_long`. Giá không phải số nguyên đồng bị từ chối theo trường, không có khoá riêng.
- Lệnh nội bộ chỉ dùng khi hoàn tác (`agent: forbidden`): `catalog.restore_category`, `catalog.revert_category_creation`, `catalog.restore_product`, `catalog.revert_product_creation`. Hoàn tác tạo bị từ chối khi còn dữ liệu trỏ tới: `catalog.category_in_use` (sản phẩm dùng nhóm), `catalog.product_in_use` (từ S04: đơn, phiếu nhập, sổ tồn trỏ biến thể), kèm `referencedBy`.
- Truy vấn (collection): `catalog.search_products` (khoá xem, **không** có `cost`), `catalog.search_products_with_cost` (khoá xem giá vốn, thêm `cost`), cùng lọc `category_id`, `status`, sắp `name`, `price`, `updated_at`, tìm theo tên không dấu, SKU, mã vạch; `catalog.search_categories`. Công cụ đọc của agent dùng đúng các truy vấn này.
- Admin: danh sách, chi tiết theo cặp view có/không giá vốn (view giá vốn khai trước và khai khoá `catalog.view_cost`), form tạo/sửa sản phẩm và nhóm hàng; trang nhóm hàng có khối Sản phẩm.
- Sự kiện v1, payload chỉ có ID/cờ: `catalog.category_created|updated|removed` (`{categoryId}`, aggregate `category`); `catalog.product_created|updated|removed` (`{productId}`), `catalog.variant_created|updated|removed` (`{productId, variantId}`), `catalog.variant_tracking_changed` (`{productId, variantId, trackStock}`), aggregate `product`.
- Chưa có: `catalog.resolve_variants` (S04 thêm khi Kho cần), trường tự thêm (`custom`, chờ C16 bước 1–4).
