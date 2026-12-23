# C15 · Cài đặt tự host (bản đầu)

> Trạng thái: **đã duyệt 22/12/2026** · PM · 22/12/2026 · cập nhật 23/12/2026 (S02–S05 tạm dừng rồi mở lại cùng ngày, `roadmap.md` M1b) · Nguồn: PDR-005, `origin/main` tại `5d64971`.
> Issue: S01 #161, S02 #162, S03 #163, S04 #164, S05 #165; Tech Lead #166, #168.
> Thuộc mốc **M1 Dùng cơ bản** (`roadmap.md` §2). Cập nhật phiên bản, sao lưu, theo dõi lỗi **không** nằm ở đây; thuộc C14 (mốc M2).

## Vấn đề

Product owner quyết ngày 22/12/2026: Kitbase để khách tự cài, không làm SaaS (PDR-005). Hiện Kitbase chỉ chạy được trên máy dev, và ngay cả ở đó cũng vướng:

- Product owner mở bản local không được, phải nhờ reset dữ liệu (chat 22/12/2026).
- `pnpm db:reset` không xoá việc nền đang chờ (schema `pgboss`), nên sau reset còn việc cũ chạy lại.
- Tài liệu chạy thiếu biến bắt buộc: `BUILD_SHA`, `DEPLOY_ACTOR` (cho `db:migrate`), `INVITATION_TOKEN_SECRET` (phải giống nhau ở API và worker, lệch thì lời mời không mở được).
- Chưa có gói nào để cài lên một máy chủ khác: không có cấu hình production, không có HTTPS, email chỉ chạy qua Mailpit trên máy.
- Không có cách tạo người quản trị đầu tiên cho một bản cài. Nếu mở bản cài ra Internet với danh sách cho phép đang tắt, **ai biết địa chỉ cũng đăng ký và tạo workspace được**.

Dẫn chứng từ khách thật: **chưa có**. Người cài là ai (Q1 ở `roadmap.md`) chưa chốt; spec này giả định người cài biết dùng máy chủ Linux cơ bản (chạy lệnh, sửa file cấu hình), **không** phải chủ shop.

## Mục tiêu

- Một người biết dùng máy chủ Linux cơ bản, chỉ làm theo hướng dẫn tiếng Việt, đi từ **máy chủ trống tới lúc Chủ đăng nhập được trên điện thoại trong vòng 60 phút**.
- Bản cài mới mặc định **đóng**: người lạ biết địa chỉ cũng không tạo được tài khoản.
- Thiếu hay sai cấu hình thì hệ thống **nói rõ thiếu gì**, không chạy nửa vời.

## Chỉ số thành công

- Diễn tập cài (S05) do một người **không viết code Kitbase** làm, theo đúng hướng dẫn, xong trong ≤ 60 phút, ghi lại mọi chỗ phải hỏi.
- Sau diễn tập: Chủ đăng nhập, mời một Nhân viên, Nhân viên nhận lời mời bằng email thật, cả hai dùng Liên hệ và Công việc trên điện thoại qua HTTPS.
- Không có bước nào cần sửa code hay chạy lệnh ngoài hướng dẫn.

## Trong phạm vi

- Sửa chạy local: reset sạch, tài liệu đủ biến, thiếu biến thì báo rõ (S01).
- Gói cài một lệnh: một file cấu hình, một lệnh khởi chạy toàn bộ (giao diện, API, việc nền, Postgres), tự chạy migration, HTTPS (S02).
- Email do khách cấp (SMTP) và lệnh gửi thử (S03).
- Người quản trị đầu tiên và chế độ đăng ký đóng (S04).
- Hướng dẫn cài tiếng Việt và diễn tập cài trên máy chủ sạch (S05).

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ở đâu |
|---|---|---|
| Cập nhật phiên bản, sao lưu, khôi phục | Cần cho khách có dữ liệu thật, không cần để dùng thử cơ bản; làm ngay sau M1 | C14, mốc M2 |
| Trang quản trị bản cài trên web (đổi cấu hình, xem tình trạng) | Người cài làm bằng file cấu hình; chưa có dẫn chứng chủ shop cần | N53 |
| Cài bằng một cú bấm (trình cài có giao diện, chợ ứng dụng của nhà cung cấp máy chủ) | Chưa biết người cài là ai (Q1) | N53 |
| Đăng nhập Google | Mỗi bản cài phải tự đăng ký ứng dụng Google; email là đủ | C01-S02, sau M3 |
| Dữ liệu mẫu khi cài | Đã hoãn tới kit ngành (C06 Q2, 03/11/2026); không cần để dùng cơ bản | C06-S10 |
| Kiểm bản quyền, khoá kích hoạt | Mô hình thu tiền chưa chốt (Q7) | N52 |
| Chạy trên Windows, máy chủ không có Docker | Thu hẹp việc kiểm thử; quyết định cụ thể thuộc Tech Lead | ADR-022 §1 |

## Phụ thuộc

- **ADR-022 tự host** (#166, PR #172, đề xuất, chưa duyệt; trước mang số ADR-021): đóng gói, HTTPS, cấu hình bí mật, email, người quản trị đầu tiên. Chặn S02–S05. S01 không chờ (đã xong, PR #173).
- C01 (đăng nhập email, lời mời, danh sách cho phép S08), C04 (việc nền gửi email).
- Diễn tập S05 cần M1 phần màn xong (C05-S09–S11, C06-S09): **đã xong**, release `v0.4.0` (23/12/2026).

## Câu hỏi còn mở

- ~~Q1 (ai cài), Q2 (một bản cài cho ai), Q3 (ai được tạo workspace)~~: product owner chốt theo đề xuất 22/12/2026 (`roadmap.md` §6). S04 tiêu chí 4 ghi theo Q3 (a).
- ~~Máy chủ tối thiểu và hệ điều hành hỗ trợ~~: Tech Lead đề xuất ở ADR-022 §1, PM đã ghi vào S05 tiêu chí 7 (23/12/2026). Con số RAM là ước lượng, đo lại khi diễn tập.
- Người diễn tập S05 (người không viết code Kitbase): product owner chỉ định trước khi bắt đầu S05.

## Sau khi làm

_(Điền khi epic xong: thời gian diễn tập cài thực tế, các chỗ người cài phải hỏi, lỗi cấu hình hay gặp.)_
