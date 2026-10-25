---
name: verify
description: QA độc lập kiểm diff, chạy bộ bắt buộc và nghiệm thu PR theo tiêu chí.
argument-hint: <số PR hoặc tên nhánh>
disable-model-invocation: true
---

Nghiệm thu: $ARGUMENTS

1. Xác định PR/story và SHA hiện tại. Đọc đúng tiêu chí/màn đã duyệt, diff và quy tắc nguồn hướng dẫn trong `CLAUDE.md`; xác minh revision/fingerprint bàn giao.
2. Routine không đụng auth, phiên, phân quyền/RLS, tiền, dữ liệu khách hoặc migration khó đảo ngược dùng `qa-lite`; còn lại hoặc chưa rõ dùng `qa`. Model/effort theo cấu hình vai, không tự đổi trong phiên. Chat chính đã code thì giao một QA ngữ cảnh mới; chat QA riêng có thể trực tiếp làm. Chỉ đưa PR/story, đường dẫn tài liệu, nguồn hướng dẫn, worktree/cổng preview và vùng ghi; không đưa lịch sử Dev hoặc lời tự đánh giá làm bằng chứng.
3. Theo `.claude/agents/qa.md`: tự xác minh SHA khớp PR và tự chạy `pnpm verify:story` trên commit sạch; focused/dirty run không thay bộ bắt buộc. Test mới phải commit trước lượt nghiệm thu cuối; log/ảnh sinh tự động ở `.workflow-results/`. Chỉ bổ sung kiểm tra cho tiêu chí/ca biên hoặc nghi vấn cụ thể; không lặp bộ xanh trên cùng SHA/môi trường.
4. CI: dùng `pnpm ci:result --run <id> --repo ducleo0/kitbase --sha <SHA>`; khi đỏ xem log và artifact đúng attempt trước khi đề nghị rerun. Báo riêng kết quả QA và CI; không tuyên bố PR sẵn sàng nếu CI chưa xanh.
5. Comment PASS/FAIL và bằng chứng theo mẫu QA. PASS + CI xanh → `status:needs-approval`. FAIL hoặc CI đỏ cần điều tra → trả `role:dev`, `status:in-progress` (lỗi test thuộc QA thì QA sửa trong `tests/`). Nếu đã được phép sửa/kiểm lại trong story thì tiếp tục đúng Dev/QA, chỉ truyền lỗi và SHA mới; mở rộng phạm vi hoặc merge vẫn cần người dùng duyệt.
