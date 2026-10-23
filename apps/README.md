# Ứng dụng · vùng của `dev`

Theo ADR-001:

| Thư mục | Khối triển khai |
|---|---|
| `api/` | Hono: đăng nhập, Lớp lệnh, Truy vấn, webhook nhận vào, SSE, phục vụ file admin. Agent chạy trong tiến trình này qua thư viện `packages/agent` |
| `workers/` | pg-boss: chuyển phát outbox, consumer của module, connector gọi ra, việc theo lịch |
| `admin/` | Admin web (Vite + React) |
| `storefront/` | Website bán hàng (Astro SSR); gọi API nội bộ, không truy cập DB trực tiếp |

Pilot chưa có `apps/agent`. Khi cần tách agent thành tiến trình riêng thì thêm `apps/agent` dùng chung `packages/agent` (điều kiện ở ADR-001 "Khi nào xem lại").
