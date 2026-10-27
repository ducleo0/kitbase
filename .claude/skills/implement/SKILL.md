---
name: implement
description: Hiện thực story đã sẵn sàng bằng Dev phù hợp, tới PR và QA nếu đã được yêu cầu.
argument-hint: <mã story hoặc số issue>
disable-model-invocation: true
---

Hiện thực story: $ARGUMENTS

0. Chat chính: nếu chưa đọc trong phiên này, đọc `.claude/skills/orchestrate/SKILL.md` (giao việc, chờ agent, vòng sửa). Làm theo đúng giá trị trong đó.
1. Đọc issue và đúng mục story. Kiểm người đang nhận việc để tránh làm trùng, `status:ready`, phạm vi đã duyệt, mẫu UI/ADR liên quan đã duyệt. Chỉ gọi UX khi thiếu quyết định trải nghiệm, Tech Lead khi cần quyết định kiến trúc mới; không yêu cầu task Tech Lead cho mọi core. Thiếu cổng áp dụng thì báo đúng phần thiếu.
2. Sau khi fetch main, chạy `pnpm story:preflight --issue <số> --repo ducleo0/kitbase` (thêm `--continue` khi tiếp tục); xác minh nguồn/revision/fingerprint. Chat chính có model/effort phù hợp được trực tiếp làm Dev. Chọn `dev-lite` cho routine đủ điều kiện, `dev` cho core. Dev tự lập task kỹ thuật, viết test tính năng (kể cả e2e/contract), chốt cổng/môi trường/phụ thuộc và tự soát UI trước bàn giao. Không gọi QA chỉ để viết test giữa lúc code.
3. Giao ngữ cảnh mới: mã issue, mục story, mẫu UI, ADR, vùng ghi, đầu ra PR. Giữ đúng Dev cho vòng sửa cùng story. Dùng nhánh riêng theo quy tắc repo; worktree riêng nếu có người làm đồng thời.
4. Dev dùng `pnpm verify:story` trên commit sạch cho bộ tự động; trong vòng sửa chỉ chạy ca liên quan. CI đã xanh, đủ check trên đúng SHA thì không chạy trùng local. Việc chỉ tài liệu/quy trình dùng scope `repo`; không dùng scope này nghiệm thu code sản phẩm. Thiếu script sản phẩm là blocker, không tạo script rỗng.
5. Bàn giao PR với SHA, tiêu chí → bằng chứng, lệnh/kết quả và giới hạn. Dùng `python3 scripts/github.py pr <số>` lấy thông tin PR/CI gọn và `pnpm ci:result` để chờ/lấy log đúng attempt. Ghi nội dung GitHub nhiều dòng bằng `--body-file`, không nhúng chuỗi shell.
6. Nếu đã được yêu cầu QA thì tiếp tục workflow verify, không xin lại quyền. Nếu chỉ được yêu cầu code thì báo PR và bước QA còn lại. Merge vẫn cần người dùng cho phép rõ ràng.
