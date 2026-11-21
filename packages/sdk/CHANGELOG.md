# SDK

## Unreleased

- Thêm khai báo collection danh sách: filters, sorts, defaultSort, search, countsBy và JSON Schema theo kiểu cột, có đánh dấu pii. Khai báo chỉ có fields giữ hợp đồng tra cứu ID; bộ chạy danh sách được bàn giao ở C05-S02.
- Kiểm liên kết query/command của admin view, kiểu lọc/sắp/đếm và đánh dấu pii của truy vấn tự viết.

### C05-S07 · bộ lọc có tên

- Bổ sung tương thích minor `CollectionDefinition.namedFilters`, `AdminViewDef.namedFilters`, input `namedFilter`/`include.matches` và output dòng `matches` theo ADR-019 §1.
- Validator giữ toán tử ADR-009/018; metadata, JSON Schema và contract hash chứa khai báo mới. Điều kiện thường và có tên luôn AND; dấu dòng giữ PII khi điều kiện dùng cột PII.
- Không migration, lệnh hay sự kiện mới. Module dùng khả năng mới phải tăng minor; bỏ/đổi nghĩa bộ lọc cần major theo ADR-019 §6.
