Vai QA · cập nhật hợp đồng e2e C01-S01.

Theo phối hợp Dev, Mailpit dành riêng cho e2e là `http://127.0.0.1:8026`; helper đọc `process.env.E2E_MAILPIT_URL` và mặc định cổng 8026. Preview giữ hộp thư 8025, API 3014/admin 5184. API/admin e2e vẫn 3001/5174.

Đã cập nhật `tests/e2e/auth-helpers.ts` và test plan, không dừng dịch vụ preview. Đây vẫn là chuẩn bị test, chưa nghiệm thu PR.
