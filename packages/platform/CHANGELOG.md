# Thay đổi hợp đồng nền tảng

## C01-S00

- Thêm `createTenancy` với hai pool riêng, `withWorkspace(workspaceId, actor, fn)`, `withSystem(purpose, fn)`, `close()`.
- Workspace và actor chỉ có hiệu lực trong transaction; `withSystem` ghi mục đích bằng mã cố định, không có dữ liệu cá nhân.
- Migration nền tạo ba role không BYPASSRLS, ba schema và hai hàm SECURITY INVOKER: `current_workspace_id`, `register_tenant_table`.
- `register_tenant_table` chỉ dành cho migration, bật/ép RLS và tạo policy đọc/ghi; không cấp quyền hệ thống trên bảng nghiệp vụ.
- Chưa có lệnh, sự kiện, bảng nghiệp vụ hoặc `register_business_table` (C03-S02).
