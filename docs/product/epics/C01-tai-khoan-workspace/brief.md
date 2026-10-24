# C01 · Tài khoản, workspace, thành viên

> Trạng thái: **đã duyệt (24/10/2026)**, cập nhật 24/10/2026 theo 8 quyết định ở bước kỹ thuật (PR #12; xem "Quyết định từ bước kỹ thuật" và "Thay đổi sau khi duyệt") · PM
> Roadmap: đợt A, epic đầu tiên, chia hai đợt quanh C03. Kiến trúc đã duyệt: ADR-003 (workspace, vai trò), ADR-006 (đăng nhập, mời), ADR-014 (thao tác ngoài một workspace, lời mời), ADR-015 (khoá quyền). Task: `stories.md`. Task kỹ thuật: `docs/architecture/epics/C01.md`.
> Chữ "workspace" trong tài liệu là tên kỹ thuật. Trên giao diện gọi là **"doanh nghiệp"**, hai vai trò là **"Chủ"** và **"Nhân viên"** (Q1, Q2).

## Vấn đề

Mọi phần khác của lõi cần biết **ai đang thao tác, trong workspace nào, với vai trò gì**.

- Chưa có điều đó thì không có chỗ để cài module (C02).
- Chưa có điều đó thì không có người duyệt bản nháp (C03) và không phân biệt được Chủ với Nhân viên.
- Chưa có điều đó thì cũng không chứng minh được dữ liệu của workspace này không lộ sang workspace khác.

Đây là việc nền, không có dẫn chứng từ khách hàng; dẫn chứng là kiến trúc đã duyệt.

## Mục tiêu

- Người mới vào được Kitbase và có workspace riêng **trong 2 phút**, không cần mật khẩu.
- Chủ mời được người khác; người được mời vào đúng workspace với đúng vai trò.
- Không ai đọc hay ghi được dữ liệu của workspace khác. CI chứng minh điều này ở mọi PR.
- Mọi thao tác quản lý thành viên có nhật ký, và agent không làm được thao tác nào trong số đó.

## Chỉ số xong

Đây là mốc kỹ thuật, đo trên máy local với email bắt bằng Mailpit:
- Từ lúc nhập email tới lúc vào workspace mới: ≤ 2 phút.
- Thành viên bị gỡ mất quyền ở **request kế tiếp**, không chờ phiên hết hạn.
- Test rò rỉ phủ 100% bảng có `workspace_id`. Thêm bảng mà quên bảo vệ thì CI đỏ.

## Trong phạm vi

| Task | Nội dung |
|---|---|
| S00 | Nền móng code: khung repo, database chạy trên máy, CI, kiểm tách workspace từ đầu. Không có giao diện (quyết định 2) |
| S01 | Đăng nhập bằng email: liên kết + mã 6 số; đăng xuất; đăng xuất mọi thiết bị; phiên 30 ngày |
| ~~S02~~ | ~~Đăng nhập bằng Google~~: dời sang đợt C, làm cùng C14 (Q3) |
| S03 | Tạo workspace, đổi tên, chuyển giữa các workspace |
| S04 | Mời thành viên: gửi, gửi lại, huỷ lời mời |
| S05 | Nhận lời mời |
| S06 | Đổi vai trò, gỡ thành viên |
| S07 | Vai trò Chủ / Nhân viên và khoá quyền dùng chung cho lệnh và truy vấn |
| S08 | Chỉ cho đăng ký theo danh sách email |
| S09 | Test trong CI chứng minh không đọc chéo dữ liệu giữa workspace |

Roadmap gốc gộp mời, nhận lời mời và quản lý thành viên vào một task (S04). Ở đây tách thành S04–S06 để mỗi task làm xong trong 1–2 ngày. Phạm vi không đổi. S00 thêm sau bước kỹ thuật: không thêm tính năng, chỉ tách phần dựng nền ra khỏi S01.

**Thứ tự làm** (Q5 đã sửa): đợt 1 là S00 → S01 → S08, làm ngay; đợt 2 là S03 → S07 ‖ S09 → S04 → S05 → S06, làm sau khi C03-S01, S02 merge. Chi tiết ở `stories.md`, mục "Thứ tự làm".

## Ngoài phạm vi (và vì sao)

- **Mật khẩu, đăng nhập bằng SĐT + mã OTP.** Theo ADR-006. Xem lại khi có người dùng không có email.
- **Vai trò tuỳ chỉnh, chia quyền chi tiết** (N27). Chỉ có hai vai trò cố định.
- **Tên miền thật và dịch vụ gửi email thật.** Bạn đã quyết không lo tên miền lúc này. Khi chạy local, email đăng nhập và email mời đều vào Mailpit (http://localhost:8025). Chọn dịch vụ email thật ở C14.
- **Xoá tài khoản, xuất dữ liệu cá nhân** thuộc C13.
- **Gói cước, giới hạn số thành viên, thanh toán** chưa có trong lõi.
- **Đăng nhập cho khách của doanh nghiệp** (người mua trên website) thuộc kit, nếu kit cần.
- **Khoá quyền của từng module.** C01 làm cơ chế vai trò và khoá quyền, kèm khoá của chính phần thành viên. Module khai báo khoá của mình ở C02, và Lớp lệnh kiểm khoá ở C03.
- **Tạo địa chỉ website khi tạo workspace.** ADR-006 có ghi bước này, nhưng nó thuộc C11.
- **Nhập tên hiển thị.** Đăng nhập bằng email không cho biết tên. C01 gọi thành viên bằng phần trước `@` của email (quyết định 7). Có tên khi làm đăng nhập Google (S02, cùng C14).
- **Giới hạn ai được tạo workspace khi danh sách cho phép đang bật.** Ở pilot, người vào nhờ lời mời cũng tự tạo được workspace (quyết định 8). Ghi ở `non-goals.md` N32.

## Chỗ khác so với ADR-006 (đã ghi ở ADR-014 §7)

Tech Lead đã ghi các chỗ này vào ADR-014 §7 (đã duyệt 24/10/2026). Bảng dưới giữ để đọc nhanh; khi lệch nhau thì theo ADR-014.

| ADR-006 ghi | Spec này | Vì sao |
|---|---|---|
| Không có màn chọn workspace, vào workspace gần nhất | Có chuyển qua lại giữa các workspace (S03) | Roadmap đã duyệt; thử nhiều kit trên một tài khoản cần nhiều workspace |
| "Chủ shop", "shop" | "Chủ", "workspace" (tên hiển thị theo Q1, Q2) | Lõi trung lập với ngành (PDR-004) |
| Tạo shop kèm tên miền con website | Không | Website thuộc C11 |

## Agent trong epic này

- Agent **không có công cụ nào** để mời, gỡ, đổi vai trò, tạo workspace hay đổi danh sách cho phép. Nếu được nhờ, agent trả lời rằng việc này Chủ tự làm.
- Agent làm việc trong quyền của người đang chat. Cơ chế quyền ở S07 là nền cho C08.

## Phụ thuộc

- **ADR-003, ADR-006, ADR-014, ADR-015** đã duyệt.
- **Lớp lệnh (C03-S01, S02).** Tạo và đổi tên workspace, mời, nhận lời mời, gỡ thành viên, đổi vai trò đều là lệnh có nhật ký. Vì vậy đợt 2 của C01 (S03 trở đi) chờ C03-S01, S02 (Q5 đã sửa). C01 cần từ hai task này:
  - lệnh kiểm quyền theo tập khoá của người gọi (ADR-015 §4);
  - lối gọi lệnh chung trong một workspace từ chối lệnh dành cho tài khoản chưa vào workspace (ADR-014 §1);
  - đăng ký được bảng `identity.workspace`, bảng này phân tách theo cột `id` thay vì `workspace_id`;
  - ghi nhật ký cả lần bị từ chối vì thiếu quyền;
  - bảng sự kiện chờ phát (`outbox_event`) và cách lệnh ghi sự kiện cùng transaction (quyết định 3).
- **Việc nền (C04).** Gửi email đi qua hàng đợi theo ADR-006. Trước khi có C04 thì gửi thẳng ngay sau khi lệnh xong, ngoài transaction; thu hồi phiên cũng vậy (ADR-014 §6). C04 chỉ còn phần chuyển phát sự kiện, subscriber, thử lại.
- **Mailpit** trong `infra/docker-compose.yml` khi chạy local.
- **S02 (Google) cần một project Google Cloud** có OAuth client cho `localhost`, do bạn tạo. Xem Q3.

## Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Liên kết trong email mở bằng trình duyệt nhúng của Gmail, Zalo, Facebook nên không giữ được phiên | Luôn có mã 6 số để gõ tay (ADR-006). UI demo có màn nhập mã |
| Cấu hình cookie, origin, giới hạn tần suất sai thì lộ phiên | Tech Lead review phần `size:core`; test cho từng ca ở S01 |
| Thư viện Better Auth đổi tuỳ chọn so với phác thảo trong ADR | Dev kiểm khi dựng (ADR-006 mục "Cần kiểm khi dựng") |
| Đợt 2 của C01 chờ C03 qua đủ cổng spec, UI demo, kỹ thuật | Viết spec C03 ngay sau C01, trước C02; trong lúc chờ, Dev làm đợt 1 |
| Người được mời đi vòng qua danh sách cho phép để tự tạo workspace (quyết định 8) | Chấp nhận ở pilot vì người được mời do Chủ chọn. Xem lại theo N32 |

## Câu hỏi cho product owner (đã trả lời)

| # | Câu hỏi | Đề xuất | Quyết định |
|---|---|---|---|
| Q1 | Gọi "workspace" là gì trên giao diện? | **"Doanh nghiệp"** ở lõi (ví dụ "Tạo doanh nghiệp", "Chuyển doanh nghiệp"); kit đổi được nhãn này thành "shop", "quán", "spa"… (C02-S07) | Duyệt theo đề xuất · 24/10/2026 |
| Q2 | Tên hai vai trò? | **"Chủ"** và **"Nhân viên"** | Duyệt theo đề xuất · 24/10/2026 |
| Q3 | Đăng nhập Google làm trong C01 không? Bạn sẽ cần tạo project Google Cloud để thử trên máy | **Để sau.** C01 làm S01 (email); S02 chuyển sang làm trước khi có người dùng thật (đợt C, cùng C14) | Duyệt theo đề xuất · 24/10/2026 |
| Q4 | Danh sách cho phép đăng ký khi chạy local? | Giữ tính năng, **tắt khi chạy local**, bật trên staging và production | Duyệt theo đề xuất · 24/10/2026 |
| Q5 | Thứ tự code: C01 cần Lớp lệnh (C03) cho phần thành viên | ~~Code S01–S03 trước; rồi C03-S01, S02 (lô lệnh và nhật ký); rồi S04–S09.~~ Trước C04, email gửi thẳng thay vì qua hàng đợi | Duyệt theo đề xuất · 24/10/2026. **Sửa 24/10/2026 (quyết định 1, PR #12):** S03 ghi bảng workspace và thành viên nên phải đi qua Lớp lệnh (luật 1), không code trước C03 được. Thứ tự mới: S00, S01, S08 → C03-S01, S02 → S03, S07, S09, S04, S05, S06. Phần email gửi thẳng giữ nguyên |
| Q6 | Lời mời hết hạn sau mấy ngày; liên kết đăng nhập sống bao lâu? | Theo ADR-006: **lời mời 7 ngày, liên kết và mã 15 phút** | Duyệt theo đề xuất · 24/10/2026 |

## Quyết định từ bước kỹ thuật (đã chốt)

Người dùng đồng ý cả 8 đề xuất ở `docs/architecture/epics/C01.md` §8 ngày 24/10/2026 (PR #12). Số thứ tự theo §8.

| # | Câu hỏi | Quyết định | Đổi ở đâu |
|---|---|---|---|
| 1 | S03 làm trước hay sau C03-S01, S02? | **Sau.** Không có ngoại lệ với luật 1 | Q5; `stories.md` "Thứ tự làm", phụ thuộc S03, S07 |
| 2 | Thêm task dựng nền? | **Thêm `C01-S00`**, size core, không giao diện; kiểm bằng `docker compose up` và `pnpm test` xanh | Trong phạm vi; `stories.md` S00 |
| 3 | Bảng sự kiện chờ phát nằm ở C03 hay C04? | **C03-S01 hoặc S02**: bảng `outbox_event` và cách lệnh ghi sự kiện. C04 làm chuyển phát, subscriber, thử lại | Phụ thuộc; `roadmap.md` dòng C03, C04 |
| 4 | Người bị gỡ khỏi workspace cuối cùng thấy gì? | **Thu hồi mọi phiên ngay sau khi gỡ.** Họ thấy màn đăng nhập ở request kế tiếp, không thấy màn "không còn là thành viên". Người còn workspace khác thì thấy màn đó | S06-2, S06-4 |
| 5 | Liên kết mời cũ sau "Gửi lại", và liên kết sai? | **Thêm hai câu riêng** ("đã được gửi lại", "liên kết chưa đúng"); không dùng chung câu "đã bị huỷ" vì nói sai. UX viết chữ | S05-6 |
| 6 | Mời lại email đang chờ với vai trò khác? | **Vai trò đổi theo lần mời mới.** Lần mời mới nhất là ý của Chủ; nhật ký giữ cả hai lần | S04-3 |
| 7 | Tên thành viên lấy từ đâu? | **C01: phần trước `@` của email**, kèm email đầy đủ ở danh sách thành viên; người mời ghi bằng email đầy đủ. Có tên thật khi làm S02 (Google, cùng C14) | S04-8; Ngoài phạm vi |
| 8 | Người vào nhờ lời mời có tự tạo workspace được khi danh sách cho phép đang bật? | **Được, ở pilot.** Xem lại khi mở đăng ký rộng hoặc khi chi phí LLM theo workspace vượt mức | S03-4, S08-3; Ngoài phạm vi; Rủi ro; `non-goals.md` N32 |

## Thay đổi sau khi duyệt

- **24/10/2026 · PR #12 (8 quyết định trên).** Thêm S00 vào phạm vi; sửa Q5 (thứ tự làm, C01 chia hai đợt); thêm ADR-014, ADR-015 vào đầu file và phần phụ thuộc; ghi rõ những gì C01 cần từ C03-S01, S02; mục "Chỗ khác so với ADR-006" trỏ tới ADR-014 §7; thêm hai mục ngoài phạm vi (tên hiển thị, giới hạn tạo workspace); thêm hai rủi ro (chờ C03, đường vòng danh sách cho phép); thêm bảng quyết định ở trên. Tiêu chí đổi ở đâu: `stories.md`, mục "Thay đổi sau khi duyệt".
