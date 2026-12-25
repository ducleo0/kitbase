# Thay đổi hợp đồng module Sản phẩm

## 1.1.0 · K01-S02

- Migration `1002_catalog_variants.sql`, chỉ thêm cột và bảng; dòng có sẵn giữ một biến thể ẩn, `position` 1, Đang bán, không có giá trị thuộc tính.
  - `catalog.product`: `option1_name`, `option2_name` (tên thuộc tính, tối đa hai, trống = sản phẩm một loại), `variant_count` (`int`, `derived`, lệnh duy trì). Cột chép giá, mã trên dòng sản phẩm từ nay là bản chép của **biến thể đầu tiên** (theo `position`); `update_product` sửa giá, mã thì sửa biến thể đó.
  - `catalog.variant`: `name` (tên hiển thị "Tên sản phẩm (Giá trị 1 / Giá trị 2)", khoá chữ `catalog.variant_name`, lệnh ghi; `titleField`), `option1`, `option2` và khoá so sánh `option1_key`, `option2_key` (chữ thường: "M" trùng "m"), `position`, `status` (`selling` | `stopped`). `UNIQUE (workspace_id, product_id, option1_key, option2_key)` kiểm lúc commit. Có `search_text` (tên, SKU, mã vạch) và index sắp `name`, `price`, `updated_at`. Dòng có sẵn trước bản này có `name` trống cho tới lần sửa sản phẩm kế tiếp.
  - `catalog.product_snapshot`: thêm `option1_name`, `option2_name`.
  - `catalog.variant_snapshot` (mới): giá trị biến thể trước khi đổi thuộc tính, sửa hoặc xoá biến thể; các dòng của một lần đổi chung `snapshot_id`.
- Lệnh công khai (`agent: propose`):
  - `catalog.set_product_options({productId, options: [{name, values[]}]}) → {productId, snapshotId, variantIds}` (`destructive`): đặt toàn bộ thuộc tính. Thuộc tính khớp theo tên, rồi theo vị trí (đổi tên). Biến thể ẩn thành tổ hợp đầu tiên, giữ id; chỉ tạo tổ hợp có giá trị mới (biến thể đã xoá không tự quay lại), biến thể mới lấy giá bán, giá vốn, cờ tồn của biến thể có nhiều giá trị chung nhất, mã để trống, xếp sau biến thể cũ; bỏ giá trị thì xoá biến thể mang giá trị đó. Lỗi theo trường (`fieldCodes`, admin đọc `catalog.error.<mã>`): ở `options` và ô tương ứng `options.<i>.name` / `options.<i>.values`: `catalog.option_third`, `catalog.option_name`, `catalog.option_dup` (hai thuộc tính trùng tên, không phân biệt hoa thường), `catalog.option_name_too_long`, `catalog.values_required` (mảng rỗng hoặc giá trị trống), `catalog.value_too_long` (200 ký tự), `catalog.value_dup` (giá trị trùng thứ hai), `catalog.variants_max` (quá 100, chỉ ở `options`).
  - `catalog.update_variant({variantId, status?, price?, cost?, sku?, barcode?, trackStock?, allowBackorder?}) → {productId, variantId, snapshotId}`: SKU, mã vạch như `update_product` (`catalog.sku_taken`, `catalog.barcode_taken`).
  - `catalog.remove_variant({variantId}) → {productId, variantId, snapshotId}` (`destructive`, cũng là lệnh ngược khi hoàn tác việc khôi phục biến thể).
  - Biến thể đã có đơn, phiếu nhập, sổ tồn (bảng trỏ tới theo ADR-018) không bị xoá: `catalog.variant.in_use` kèm `referencedBy` (và `field: 'options'` khi đến từ đổi thuộc tính); Chủ chuyển nó sang Ngừng bán. Mã `catalog.variant.in_use` chính là khoá chữ (không chỗ trống). Xoá biến thể cuối cùng: `catalog.last_variant` (chữ `catalog.error.last_variant`). Không có: `catalog.variant_not_found`.
- Lệnh nội bộ chỉ dùng khi hoàn tác: `catalog.restore_product_options` (về thuộc tính và tập biến thể trước, xoá biến thể mới tạo; biến thể mới đã được dùng thì từ chối `catalog.variant.in_use`), `catalog.restore_variant` (giá trị cũ hoặc tạo lại biến thể đã xoá cùng id).
- Truy vấn: `catalog.search_variants` (khoá xem, không có `cost`), `catalog.search_variants_with_cost` (khoá xem giá vốn); lọc `product_id`, `status`; sắp `name`, `price`, `updated_at`; tìm theo tên hiển thị, SKU, mã vạch. Truy vấn sản phẩm thêm trường `variant_count`.
- Admin: trang sản phẩm có khối liên quan Biến thể; danh sách, chi tiết biến thể theo cặp view có/không giá vốn; form sửa biến thể. `referenceQueries` thêm `catalog.variant`.
- Công cụ agent thêm ba lệnh và hai truy vấn trên.
- Sự kiện không đổi payload: đổi thuộc tính phát `product_updated` và `variant_created|updated|removed` cho từng biến thể; đổi tên sản phẩm phát `variant_updated` cho mỗi biến thể đổi tên.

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
