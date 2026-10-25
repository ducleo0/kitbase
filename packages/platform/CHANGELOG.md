# Thay đổi hợp đồng nền tảng

## C01-S08

- Thêm cổng `identity` với chính sách đăng ký dùng chung cho bước gửi mã và hook tạo tài khoản; tài khoản đã tồn tại tiếp tục đăng nhập được.
- Chính sách và quản trị đi qua `withSystem('signup.allowlist')`. `createSystemTenancy` tạo pool hệ thống riêng với vai hạn chế, ghi mục đích cố định; pool độc lập với transaction Better Auth để các hook chạy đồng thời không chờ lại chính pool của mình.
- Migration `0003_signup_allowlist` thêm bảng toàn cục `identity.signup_allowlist(email, created_at)`; chỉ `kitbase_sys` có `SELECT`, `INSERT`, `DELETE`, không cấp `UPDATE`, `TRUNCATE`, DDL hay quyền cho `kitbase_app`/PUBLIC.
- Khi S04 cung cấp bảng `identity.invitation` và quyền đọc ADR-014, chính sách nhận lời mời `pending` còn hạn ở mọi workspace. Không thêm bảng hay lệnh nhận lời mời trong S08.
- `SIGNUP_ALLOWLIST_ENABLED=true|false`: mặc định tắt ở localhost, bật ngoài localhost hoặc khi `NODE_ENV=staging|production`.
- Quản trị trên máy chủ: `pnpm admin:allowlist add <email>`, `remove <email>`, `list`. Hook pnpm đặt mức log `warn` riêng cho lệnh này để pnpm không in lại đối số, vẫn giữ stdout/stderr của CLI và cảnh báo/lỗi pnpm; các lệnh khác giữ cấu hình cũ. Kết quả và lỗi từ CLI không chứa email nguyên vẹn. Thêm/xoá lặp lại không gây lỗi, có thể đảo ngược bằng thao tác đối ứng.
- Không thêm lệnh nghiệp vụ, sự kiện hay manifest; allowlist là cấu hình hệ thống theo ADR-014 §4.

## C01-S00

- Thêm `createTenancy` với hai pool riêng, `withWorkspace(workspaceId, actor, fn)`, `withSystem(purpose, fn)`, `close()`.
- Workspace và actor chỉ có hiệu lực trong transaction; `withSystem` ghi mục đích bằng mã cố định, không có dữ liệu cá nhân.
- Migration nền tạo ba role không BYPASSRLS, ba schema và hai hàm SECURITY INVOKER: `current_workspace_id`, `register_tenant_table`.
- `register_tenant_table` chỉ dành cho migration, bật/ép RLS và tạo policy đọc/ghi; không cấp quyền hệ thống trên bảng nghiệp vụ.
- Chưa có lệnh, sự kiện, bảng nghiệp vụ hoặc `register_business_table` (C03-S02).
