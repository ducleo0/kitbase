---
name: verify
description: QA độc lập nghiệm thu PR, tái sử dụng CI đúng SHA và kiểm phần ảnh hưởng.
argument-hint: <số PR hoặc tên nhánh>
disable-model-invocation: true
---

Nghiệm thu: $ARGUMENTS

0. Chat chính: nếu chưa đọc trong phiên này, đọc `.claude/skills/orchestrate/SKILL.md` (giao việc, chờ agent, vòng sửa). QA con không cần đọc file này.
1. Dùng `python3 scripts/github.py pr <số-hoặc-nhánh>` lấy SHA, file đổi và CI. Script chỉ thu bằng chứng, không quyết định PASS hay phân loại rủi ro. QA đọc diff thực tế; tên file/nhãn routine không đủ kết luận an toàn.
2. Routine không đụng auth, phiên, RLS/quyền, tiền, dữ liệu khách hoặc migration khó đảo ngược → `qa-lite`; còn lại hoặc chưa rõ → `qa`. Model/effort theo cấu hình vai; không đổi model đang chạy bằng lời nhắc.
3. Giao QA mã PR/story, gói story (`pnpm story:pack --story <mã>`), mẫu đã duyệt, worktree/cổng preview. Không gửi lịch sử Dev; thông tin vận hành không phải kết luận nghiệm thu. QA tự xác minh SHA và nguồn/revision/fingerprint hướng dẫn. Cùng story tiếp tục QA cũ, chỉ thêm lỗi và SHA mới.
4. QA xác minh CI thành công trên đúng SHA và thực chạy đủ các kiểm tra bắt buộc trong workflow. Không dùng `gh pr checks` (token repo có thể trả 403); dùng snapshot và `gh run view`. CI thiếu/skip/không đọc được hoặc môi trường không tương đương thì chạy phần thiếu của `pnpm verify:story` (workflow, i18n, lint, typecheck, test, build, e2e) trên commit sạch, lưu bằng chứng; dùng `pnpm ci:result` lấy log/artifact đúng attempt. QA vẫn tự kiểm tiêu chí, ca biên, UI và đọc code.
5. Sau sửa, review diff từ SHA trước và kiểm lỗi + vùng ảnh hưởng; cần CI đủ trên SHA cuối. Thay nền tảng dùng chung hoặc chưa rõ ảnh hưởng thì mở rộng kiểm. Gom lỗi có bằng chứng một lượt, phân mức theo tác động; không FAIL theo số lượng góp ý.
6. PASS → báo sẵn sàng cho người dùng test/cho phép merge. FAIL → giao Dev mới sửa theo báo cáo (orchestrate mục 6) và QA cũ kiểm lại nếu đã được cho phép trong phạm vi; không hỏi lại cùng quyền. BLOCKED → ghi bằng chứng còn thiếu, không báo PASS. Không tự đổi tiêu chí hay merge.
