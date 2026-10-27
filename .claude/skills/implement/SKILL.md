---
name: implement
description: Hiện thực story đã sẵn sàng bằng Dev phù hợp, tới PR và QA nếu đã được yêu cầu.
argument-hint: <mã story hoặc số issue>
disable-model-invocation: true
---

Hiện thực story: $ARGUMENTS

0. Chat chính: nếu chưa đọc trong phiên này, đọc `.claude/skills/orchestrate/SKILL.md` (giao việc, chờ agent, vòng sửa). Làm theo đúng giá trị trong đó.
1. Đọc issue và đúng mục story. Kiểm người đang nhận việc để tránh làm trùng, `status:ready`, phạm vi đã duyệt, mẫu UI/ADR liên quan đã duyệt. Chỉ gọi UX khi thiếu quyết định trải nghiệm, Tech Lead khi cần quyết định kiến trúc mới; không yêu cầu task Tech Lead cho mọi core. Thiếu cổng áp dụng thì báo đúng phần thiếu.
2. Sau khi fetch main, chạy `pnpm story:preflight --issue <số> --repo ducleo0/kitbase` (thêm `--continue` khi tiếp tục); xác minh nguồn/revision/fingerprint. Rồi chạy `pnpm story:pack --story <mã>` trong worktree story và đưa đường dẫn gói vào lời giao việc. Chat chính có model/effort phù hợp được trực tiếp làm Dev. Chọn `dev-lite` cho routine đủ điều kiện, `dev` cho core. Dev tự lập task kỹ thuật, viết test tính năng (kể cả e2e/contract), chốt cổng/môi trường/phụ thuộc và tự soát UI trước bàn giao. Không gọi QA chỉ để viết test giữa lúc code.
3. Giao ngữ cảnh mới: mã issue, mục story, mẫu UI, ADR, vùng ghi, đầu ra PR. Vòng sửa sau QA FAIL dùng Dev mới, chỉ nhận báo cáo QA và SHA (orchestrate mục 6). Dùng nhánh riêng theo quy tắc repo; worktree riêng nếu có người làm đồng thời.
4. Dev chạy lint, typecheck và ca liên quan trên máy, rồi lấy CI đầy đủ trên đúng SHA làm bằng chứng bộ tự động. Chỉ chạy `pnpm verify:story` đầy đủ trên commit sạch khi CI không chạy, bị skip hoặc thiếu job. Việc chỉ tài liệu/quy trình dùng scope `repo`; không dùng scope này nghiệm thu code sản phẩm. Thiếu script sản phẩm là blocker, không tạo script rỗng.
5. Bàn giao PR với SHA, tiêu chí → bằng chứng, lệnh/kết quả và giới hạn. Dùng `python3 scripts/github.py pr <số>` lấy thông tin PR/CI gọn và `pnpm ci:result` để chờ/lấy log đúng attempt. Ghi nội dung GitHub nhiều dòng bằng `--body-file`, không nhúng chuỗi shell.
6. Nếu đã được yêu cầu QA thì tiếp tục workflow verify, không xin lại quyền. Nếu chỉ được yêu cầu code thì báo PR và bước QA còn lại. Merge vẫn cần người dùng cho phép rõ ràng.
