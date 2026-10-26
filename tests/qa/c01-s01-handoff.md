Vai QA · chuẩn bị test C01-S01, **chưa nghiệm thu**.

Đã đọc story, thiết kế và ADR độc lập; hợp đồng endpoint theo comment 6397002762.

- `tests/qa/c01-s01-plan.md`: ma trận AC1–9, UI/security và cổng nghiệm thu.
- `tests/e2e/email-login.spec.ts`: SMTP/Mailpit thật, gõ mã/link, GET scanner, replay, 5 lần sai, keyboard/cooldown, logout và logout-all có xác nhận với hai phiên ID khác nhau.
- `tests/e2e/auth-security.spec.ts`: Origin/JSON cho mọi mutation, validate payload, cookie và replay phiên sau logout.
- `tests/e2e/foundation.spec.ts`: shell chưa đăng nhập chuyển sang A1 theo S01.

Kiểm chuẩn bị đã chạy: ESLint tests/e2e ✓, TypeScript toàn repo ✓, Playwright discovery ✓ (20 ca gồm desktop 1280 và mobile 360). Chưa chạy runtime vì endpoint đang triển khai; chưa có kết luận PASS/FAIL PR.

Dev cần giữ: AC2/3/6/7/9 và đồng thời xác minh trong integration Postgres thật theo task kỹ thuật; QA sẽ tự chạy trên SHA PR. Ca e2e logout-all đợi cooldown 60 giây thật (timeout riêng 90 giây), toàn suite cần đủ ngân sách trong global timeout 180 giây hiện tại. Không dừng preview API3014/admin5184 và Mailpit8025; e2e dùng 3001/5174.
