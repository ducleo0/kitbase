---
name: implement
description: Hiện thực story đã ready bằng chat chính hoặc Dev có cấu hình phù hợp, tới PR.
argument-hint: <mã story hoặc số issue>, ví dụ C03-S02
disable-model-invocation: true
---

Hiện thực story: $ARGUMENTS

1. Đọc issue và đúng mục story/thiết kế/task kỹ thuật. Story phải `status:ready`; core phải có task kỹ thuật đã duyệt. Tiếp tục story `in-progress` thì xác minh nhánh/người thực hiện để tránh trùng.
2. Sau khi fetch main, chạy `pnpm story:preflight --issue <số> --repo ducleo0/kitbase` (thêm `--continue` khi tiếp tục). Xử lý issue/PR trùng, runtime thiếu hoặc hướng dẫn lệch trước khi giao. Quy tắc nguồn local, revision/fingerprint và giới hạn model nằm trong `CLAUDE.md` mục "Giao việc cho agent".
3. Chọn vai theo rủi ro: routine đủ điều kiện dùng `dev-lite`; auth, phiên, nền tảng, phân quyền/RLS, tiền hoặc dữ liệu khách dùng `dev`. Chat chính trực tiếp triển khai nếu model/effort phù hợp; không thêm Dev con chỉ để điều phối. Nếu cần agent, giao ngữ cảnh mới với issue, mục tài liệu, nguồn hướng dẫn đã xác minh, worktree/nhánh, vùng ghi và đầu ra; không chép toàn bộ file.
4. Theo `.claude/agents/dev.md`: kiểm script/môi trường sớm; chốt hợp đồng endpoint/cổng/phụ thuộc/cách kiểm trong issue/PR; chuẩn bị test QA trong một lượt nếu cần. Tự soát UI và phụ thuộc trước bộ cuối. Chạy focused khi sửa, commit rồi `pnpm verify:story`; không chạy lại bộ xanh nếu đầu vào không đổi.
5. Push nhánh riêng và mở PR tiếng Việt. Bàn giao SHA, thay đổi hợp đồng, cách kiểm từng tiêu chí và đường dẫn summary/log; gắn `status:in-review`, `role:qa`.
6. Nếu người dùng đã yêu cầu QA, thực hiện workflow `verify` với QA độc lập ngay; cùng story dùng lại QA khi sửa, chỉ giao báo cáo lỗi và SHA mới. Không cần agent riêng cho chạy lệnh, format, nhắc tiến độ hay theo dõi CI. Dùng `pnpm ci:result` để chờ CI. Giữ cổng người dùng test/cho phép merge.
