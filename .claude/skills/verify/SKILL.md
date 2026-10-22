---
name: verify
description: Nghiệm thu một pull request bằng agent qa với ngữ cảnh mới - chạy kiểm tra, đối chiếu tiêu chí chấp nhận, thử ca biên, review code, kết luận PASS hoặc FAIL.
argument-hint: <số PR hoặc tên nhánh>
disable-model-invocation: true
---

Nghiệm thu: $ARGUMENTS

1. Xác định nhánh và story của PR (từ tên nhánh hoặc mô tả PR).
2. Giao cho agent `qa`. Chỉ đưa: số PR hoặc tên nhánh, mã story, đường dẫn `stories.md` và màn hình đã duyệt. **Không** đưa tóm tắt của Dev hay lịch sử hội thoại: QA phải kiểm độc lập.
3. Story đụng bảo mật, phân quyền, tiền, dữ liệu khách: gọi `qa` với model `opus`.
4. Khi `qa` xong:
   - PASS → báo người dùng PR sẵn sàng để họ merge. Không tự merge.
   - FAIL → báo người dùng các lỗi mức "Chặn", hỏi có giao lại cho `dev` sửa luôn không.
