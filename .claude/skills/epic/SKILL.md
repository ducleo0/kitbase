---
name: epic
description: Khởi động một epic - giao cho agent pm viết brief và story có tiêu chí chấp nhận, rồi trình người dùng duyệt phạm vi.
argument-hint: <mã epic> <mô tả ngắn>, ví dụ C03 Lớp lệnh
disable-model-invocation: true
---

Khởi động epic: $ARGUMENTS

1. Kiểm tra `docs/product/epics/` đã có thư mục cho mã epic này chưa. Có rồi thì hỏi người dùng muốn viết lại hay bổ sung.
2. Giao cho agent `pm` với yêu cầu:
   - Đọc `docs/product/vision.md`, `roadmap.md`, `non-goals.md`, tài liệu liên quan trong `docs/research/` và `docs/architecture/`.
   - Tạo `docs/product/epics/<mã>-<tên-ngắn>/brief.md` và `stories.md` theo mẫu trong quy tắc của `pm`.
   - Chưa tạo issue.
3. Khi `pm` xong, đọc lại hai file và trình người dùng:
   - Tóm tắt 5 dòng: phạm vi, ngoài phạm vi, số story, rủi ro, câu hỏi cần người dùng trả lời.
   - Danh sách story kèm size (`routine` / `core`).
4. Dừng ở đây chờ người dùng duyệt. Sau khi duyệt, tạo issue cho từng story (`gh issue create`, nhãn `epic:<mã>`, `status:ready` hoặc `role:ux` / `role:tech-lead` theo quy tắc của `pm`). Chưa có `gh` thì in danh sách issue cần tạo để người dùng tạo tay.
