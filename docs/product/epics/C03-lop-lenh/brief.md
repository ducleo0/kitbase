# C03 · Lớp lệnh

> Trạng thái: **đã duyệt (26/10/2026)** · PM · Nguồn: `origin/main` tại `1aa5a7742f68772a6bf5fea013f958acf46df45e` · Roadmap đã duyệt 24/10/2026.

## Vấn đề

Kitbase cần một đường thực thi thống nhất cho mọi thay đổi dữ liệu nghiệp vụ. Nếu API, module hoặc agent tự ghi dữ liệu, người dùng không thể xem trước thay đổi, quyền có thể bị bỏ qua, và hệ thống thiếu nhật ký để giải thích ai đã làm gì. C01 đợt 2 đang chờ lớp nền này: `C01-S03` cần tạo/đổi workspace qua lệnh; các story thành viên cần kiểm quyền và nhật ký; sự kiện `identity.*` phải được ghi bền vững cùng thay đổi.

## Mục tiêu

- Mọi thay đổi nghiệp vụ đi qua một lệnh có kiểm tra đầu vào, nguồn gọi và quyền; database chặn ghi trực tiếp ngoài lệnh.
- Chủ shop có thể xem trước một lô thay đổi, duyệt đúng bản đã xem, xem nhật ký và hoàn tác thay đổi còn an toàn để hoàn tác.
- Agent chỉ đề xuất bản nháp; không có đường áp dụng thay người dùng.
- Cung cấp sớm C03-S01 và C03-S02 để mở khóa C01 đợt 2, không buộc C01 chờ các phần còn lại của C03.

## Chỉ số thành công

- Mọi bảng nghiệp vụ được kiểm tra trong CI đều có RLS, trigger nhật ký và trigger chặn ghi ngoài lệnh.
- Một yêu cầu gọi lặp với cùng khoá và cùng nội dung chỉ tạo một lần thay đổi; cùng khoá nhưng nội dung khác bị từ chối.
- Chạy thử không để lại thay đổi nghiệp vụ; áp dụng bản nháp chỉ thành công khi kết quả trên dữ liệu hiện tại khớp bản đã duyệt.
- C01 đợt 2 có thể dùng các hợp đồng S01/S02 đã nghiệm thu mà không cần bộ chạy tạm.

## Trong phạm vi

- Khai báo lệnh và hợp đồng gọi; chạy lô nguyên tử, áp dụng trực tiếp, khoá chống trùng và ngữ cảnh thực thi có giới hạn.
- Kiểm quyền từ tập khoá hiện tại của actor; không nhận actor do client tự khai; chặn lệnh `permission: 'account'` trên endpoint workspace chung.
- Ghi `outbox_event` cùng transaction với thay đổi và cung cấp `ctx.emit`; C04 nhận phần chuyển phát.
- Ghi `command_run`, `command_run_item`, `audit_change`; đăng ký bảng nghiệp vụ với RLS và trigger bắt buộc, gồm bảng dùng `id` làm cột phân tách workspace.
- Chạy thử thành bản nháp có dấu vân tay, áp dụng lại và yêu cầu duyệt lại nếu dữ liệu đã đổi.
- Bỏ bản nháp còn chờ duyệt; việc bỏ chỉ đổi trạng thái ChangeSet, không đổi dữ liệu nghiệp vụ.
- Hoàn tác qua lệnh ngược do lệnh khai báo, có kiểm xung đột.
- Nhật ký cơ bản cho người dùng: các lần chạy lệnh và thay đổi dữ liệu được ghi bởi C03.

## Ngoài phạm vi (và vì sao)

- Chuyển phát outbox, subscriber, hàng đợi, lịch, webhook và thử lại: thuộc C04; C03 chỉ ghi sự kiện bền vững trong transaction.
- Giao diện nhật ký hợp nhất webhook, việc nền và gửi ra ngoài: các nguồn đó chưa tồn tại ở C03; C04 bổ sung sau.
- Bộ truy vấn và admin tự sinh dùng chung: thuộc C05. Nhật ký C03 chỉ cần khả năng đọc tối thiểu cho lịch sử lệnh.
- Gọi dịch vụ ngoài trong lúc chạy lệnh: bị cấm trong transaction; C03 chỉ mô tả hiệu ứng ngoài trong bản nháp.
- Cho agent tự áp dụng, tự động hoá tùy ý, nhiều vai trò/quyền tùy chỉnh: không thuộc nguyên tắc MVP và non-goals hiện hành.
- Thay đổi quy tắc kiến trúc ADR-002/003/014/015: cần Tech Lead đề xuất ADR riêng sau khi product owner duyệt spec này.

## Phụ thuộc

- **Đã có:** ADR-002 (Lớp lệnh), ADR-003 (workspace/RLS), ADR-014 (actor `account` và lối vào workspace), ADR-015 (khoá quyền); nền code C01-S00, đăng nhập C01-S01 và danh sách cho phép C01-S08 đã nằm trong đợt trước.
- **Thứ tự:** C03-S01 → C03-S02. Sau khi S02 hoàn tất, C01 đợt 2 được bắt đầu; không phải đợi các story C03 còn lại.
- **C01 cần từ S01:** `defineCommand`, `CommandBus.applyDirect`, `ctx.lock`, `ctx.emit`, `ctx.reject`, `ctx.newId`, chống trùng; kiểm quyền bằng `actor.permissions`; endpoint chung từ chối lệnh `account`.
- **C01 cần từ S02:** `command_run`, `command_run_item`, `audit_change`; hàm đăng ký bảng nghiệp vụ hỗ trợ cột phân tách `id`; trigger chặn ghi ngoài lệnh và ghi lần từ chối vì thiếu quyền.
- **C04:** tiêu thụ outbox và thực hiện hiệu ứng sau commit.
- **C05:** có thể mở rộng truy vấn và mẫu giao diện sau; không chặn việc nghiệm thu lệnh và nhật ký tối thiểu của C03.

## Rủi ro

- Sai ranh giới transaction có thể để dữ liệu đổi mà thiếu nhật ký/sự kiện hoặc ngược lại; S01/S02 cần kiểm thử tích hợp trên Postgres thật.
- `command_run_item.input` và `audit_change` có thể chứa dữ liệu cá nhân; chỉ lưu dữ liệu cần cho lịch sử, không ghi token hay bí mật, và giữ theo quy tắc PII hiện hành.
- Phạm vi S01/S02 là lõi nền tảng (quyền, RLS, migration khó đảo ngược), nên cả hai là `size:core`; Dev triển khai theo ADR hiện hành và QA core nghiệm thu. Nếu phát hiện quyết định kiến trúc chưa được bao phủ hoặc xung đột ADR, dừng phần phụ thuộc và báo rõ để người dùng chốt hướng xử lý.

## Câu hỏi còn mở

- Không còn câu hỏi phạm vi bắt buộc trước khi duyệt. Spec chọn nhật ký cơ bản của C03 chỉ gồm lần chạy lệnh và thay đổi; tích hợp webhook/việc nền/hiệu ứng ngoài chờ C04.
