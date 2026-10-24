# C01 · Tài khoản, workspace, thành viên

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026
> Roadmap: đợt A, epic đầu tiên. Kiến trúc đã duyệt: ADR-003 (workspace, vai trò), ADR-006 (đăng nhập, mời). Task: `stories.md`.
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
| S01 | Đăng nhập bằng email: liên kết + mã 6 số; đăng xuất; đăng xuất mọi thiết bị; phiên 30 ngày |
| ~~S02~~ | ~~Đăng nhập bằng Google~~: dời sang đợt C, làm cùng C14 (Q3) |
| S03 | Tạo workspace, đổi tên, chuyển giữa các workspace |
| S04 | Mời thành viên: gửi, gửi lại, huỷ lời mời |
| S05 | Nhận lời mời |
| S06 | Đổi vai trò, gỡ thành viên |
| S07 | Vai trò Chủ / Nhân viên và khoá quyền dùng chung cho lệnh và truy vấn |
| S08 | Chỉ cho đăng ký theo danh sách email |
| S09 | Test trong CI chứng minh không đọc chéo dữ liệu giữa workspace |

Roadmap gốc gộp mời, nhận lời mời và quản lý thành viên vào một task (S04). Ở đây tách thành S04–S06 để mỗi task làm xong trong 1–2 ngày. Phạm vi không đổi.

## Ngoài phạm vi (và vì sao)

- **Mật khẩu, đăng nhập bằng SĐT + mã OTP.** Theo ADR-006. Xem lại khi có người dùng không có email.
- **Vai trò tuỳ chỉnh, chia quyền chi tiết** (N27). Chỉ có hai vai trò cố định.
- **Tên miền thật và dịch vụ gửi email thật.** Bạn đã quyết không lo tên miền lúc này. Khi chạy local, email đăng nhập và email mời đều vào Mailpit (http://localhost:8025). Chọn dịch vụ email thật ở C14.
- **Xoá tài khoản, xuất dữ liệu cá nhân** thuộc C13.
- **Gói cước, giới hạn số thành viên, thanh toán** chưa có trong lõi.
- **Đăng nhập cho khách của doanh nghiệp** (người mua trên website) thuộc kit, nếu kit cần.
- **Khoá quyền của từng module.** C01 làm cơ chế vai trò và khoá quyền, kèm khoá của chính phần thành viên. Module khai báo khoá của mình ở C02, và Lớp lệnh kiểm khoá ở C03.
- **Tạo địa chỉ website khi tạo workspace.** ADR-006 có ghi bước này, nhưng nó thuộc C11.

## Chỗ khác so với ADR-006 (cần Tech Lead ghi bổ sung sau khi bạn duyệt)

| ADR-006 ghi | Spec này | Vì sao |
|---|---|---|
| Không có màn chọn workspace, vào workspace gần nhất | Có chuyển qua lại giữa các workspace (S03) | Roadmap đã duyệt; thử nhiều kit trên một tài khoản cần nhiều workspace |
| "Chủ shop", "shop" | "Chủ", "workspace" (tên hiển thị theo Q1, Q2) | Lõi trung lập với ngành (PDR-004) |
| Tạo shop kèm tên miền con website | Không | Website thuộc C11 |

## Agent trong epic này

- Agent **không có công cụ nào** để mời, gỡ, đổi vai trò, tạo workspace hay đổi danh sách cho phép. Nếu được nhờ, agent trả lời rằng việc này Chủ tự làm.
- Agent làm việc trong quyền của người đang chat. Cơ chế quyền ở S07 là nền cho C08.

## Phụ thuộc

- **ADR-003 và ADR-006** đã duyệt.
- **Lớp lệnh (C03).** Theo ADR-006, mời, nhận lời mời, gỡ thành viên và đổi vai trò đều là lệnh có nhật ký. Nhưng C03 xếp sau C01, xem Q5.
- **Việc nền (C04).** Gửi email đi qua hàng đợi theo ADR-006. Trước khi có C04 thì gửi thẳng, xem Q5.
- **Mailpit** trong `infra/docker-compose.yml` khi chạy local.
- **S02 (Google) cần một project Google Cloud** có OAuth client cho `localhost`, do bạn tạo. Xem Q3.

## Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Liên kết trong email mở bằng trình duyệt nhúng của Gmail, Zalo, Facebook nên không giữ được phiên | Luôn có mã 6 số để gõ tay (ADR-006). UI demo có màn nhập mã |
| Cấu hình cookie, origin, giới hạn tần suất sai thì lộ phiên | Tech Lead review phần `size:core`; test cho từng ca ở S01 |
| Thư viện Better Auth đổi tuỳ chọn so với phác thảo trong ADR | Dev kiểm khi dựng (ADR-006 mục "Cần kiểm khi dựng") |

## Câu hỏi cho product owner (đã trả lời)

| # | Câu hỏi | Đề xuất | Quyết định |
|---|---|---|---|
| Q1 | Gọi "workspace" là gì trên giao diện? | **"Doanh nghiệp"** ở lõi (ví dụ "Tạo doanh nghiệp", "Chuyển doanh nghiệp"); kit đổi được nhãn này thành "shop", "quán", "spa"… (C02-S07) | Duyệt theo đề xuất · 24/10/2026 |
| Q2 | Tên hai vai trò? | **"Chủ"** và **"Nhân viên"** | Duyệt theo đề xuất · 24/10/2026 |
| Q3 | Đăng nhập Google làm trong C01 không? Bạn sẽ cần tạo project Google Cloud để thử trên máy | **Để sau.** C01 làm S01 (email); S02 chuyển sang làm trước khi có người dùng thật (đợt C, cùng C14) | Duyệt theo đề xuất · 24/10/2026 |
| Q4 | Danh sách cho phép đăng ký khi chạy local? | Giữ tính năng, **tắt khi chạy local**, bật trên staging và production | Duyệt theo đề xuất · 24/10/2026 |
| Q5 | Thứ tự code: C01 cần Lớp lệnh (C03) cho phần thành viên | Code S01–S03 trước; rồi C03-S01, S02 (lô lệnh và nhật ký); rồi S04–S09. Trước C04, email gửi thẳng thay vì qua hàng đợi | Duyệt theo đề xuất · 24/10/2026 |
| Q6 | Lời mời hết hạn sau mấy ngày; liên kết đăng nhập sống bao lâu? | Theo ADR-006: **lời mời 7 ngày, liên kết và mã 15 phút** | Duyệt theo đề xuất · 24/10/2026 |
