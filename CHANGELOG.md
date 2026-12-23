# Changelog

Ghi các bản phát hành của Kitbase. Thay đổi hợp đồng nền tảng (lệnh, sự kiện, migration) ghi chi tiết ở `packages/platform/CHANGELOG.md`.

## v0.4.0 · 23/12/2026

**Dùng cơ bản (M1a): admin tự sinh, Liên hệ và Công việc.** Bản đầu tiên dùng được trên giao diện: cài bộ "Khởi đầu" từ màn Ứng dụng, rồi lưu liên hệ, tạo và giao việc, đổi trạng thái việc, trên máy tính và điện thoại. Màn quản trị sinh từ manifest của module (C05), không viết riêng cho từng module. Vẫn chạy local theo `README.md`; cài lên máy chủ thật (M1b) đang tạm dừng. Spec C06 ở PR #96, C05 ở PR #110; hợp đồng theo ADR-009, ADR-018, ADR-019, ADR-020.

### Người dùng thấy được

- **Màn Ứng dụng**: xem ứng dụng đã cài, cài bộ "Khởi đầu" (Liên hệ, Công việc) vào doanh nghiệp trống bằng một lần duyệt (C06-S07, S08; #124, #125).
- **Điều hướng** chỉ hiện ứng dụng đang dùng và mục người dùng có quyền; có icon cho mục lõi và từng module; menu mở/đóng trên điện thoại (C05-S05, S12, S13; #141, #154, #184, nét icon #191). Nhật ký dùng icon riêng cho dòng đã hoàn tác (#171).
- **Danh sách**: tìm không dấu theo tên, nhiều từ hoặc một phần số điện thoại; xem thêm; lọc theo trạng thái, người, ngày; bộ lọc có tên như "Của tôi", "Trễ hạn" kèm dấu trên từng dòng (C05-S03, S06, S07; #121, #142, #143). Dấu bộ lọc không còn bị ẩn khi danh sách có nhiều cột (#187, PR #195).
- **Trang chi tiết** kèm bản ghi liên quan, ví dụ việc của một liên hệ (C05-S08, #155).
- **Form tạo và sửa**: lưu ngay, báo lỗi theo từng ô, có hoàn tác; chọn liên hệ và người phụ trách ngay trong form (C05-S09, S10; #159, #179).
- **Bảng theo trạng thái**: kéo thẻ (máy tính) hoặc chọn trạng thái từ menu trên thẻ (điện thoại), chỉ đưa các bước được phép, có hoàn tác (C05-S11, #180).
- **Liên hệ**: lưu, sửa, tìm; số điện thoại chuẩn hoá và không trùng trong doanh nghiệp, trùng thì mở được liên hệ đang dùng số đó (C06-S01, S05, S09; #111, #122, #188).
- **Công việc**: tạo, sửa, chuyển trạng thái, giao cho thành viên, gắn với liên hệ, ngày hạn và việc trễ hạn theo giờ Việt Nam (C06-S02 đến S06, S09; #112, #113, #114, #123, #188).

### Chạy local

- `pnpm db:reset --confirm-local-reset` xoá sạch cả việc nền cũ; thiếu hoặc sai biến môi trường thì migrate, API, worker báo tên biến và dừng, không in giá trị (C15-S01, #173).
- `pnpm dev:lan` mở bản local từ điện thoại cùng Wi-Fi: HTTPS tự ký trên IP mạng nhà, Mailpit có mật khẩu; chế độ mặc định vẫn chỉ nghe `127.0.0.1` (#192, PR #200). Hướng dẫn ở `README.md`.

### Kỹ thuật

- **Truy vấn danh sách** (ADR-009, C05-S01 đến S04): module khai collection (lọc, sắp, tìm, đếm, đánh dấu `pii`) và được kiểm ngay khi khai; một cửa đọc có phân trang keyset, tìm không dấu, tên bản ghi được trỏ tới, trường mở rộng; vẫn đọc được khi module phụ thuộc đang tắt (ADR-020) (#116, #118, #121, #140).
- **Hợp đồng admin** (ADR-019): `platform.get_workspace_schema` trả điều hướng, danh sách, chi tiết, form, bảng theo quyền và cấu hình hiệu lực; manifest thêm `admin.icon`, form, máy trạng thái, `referenceQueries`; lệnh bị từ chối có `details.field`, `reference`, `fieldCodes` để báo lỗi theo ô. Chi tiết ở `packages/sdk/CHANGELOG.md` và `packages/platform/CHANGELOG.md`.
- **Module và kit**: `contacts` 1.3.0, `tasks` 4.1.0, `identity` 1.2.0 (`identity.resolve_members`), kit `starter` 1.0.0. Migration lõi 0020, 0021; module `contacts` 1001–1002, `tasks` 1001–1004.
- **Kiểm phiên bản hợp đồng**: chỉ thêm lệnh/truy vấn thì đòi minor (#190); thay đổi phá vỡ ở phần admin đòi major (ADR-019 §6.1; #189, PR #198).
- **Test và CI**: e2e chạy song song, nới giới hạn tốc độ đăng nhập chỉ cho máy chủ e2e (#178); e2e được tối đa 15 phút (#170); test việc theo lịch không còn chập chờn (#181); e2e bảng chờ xác nhận chuyển thẻ, thêm ca QA của C06-S09 (#199).

### Chưa có trong bản này

- **Chưa thử trên điện thoại thật.** `pnpm dev:lan` đã QA trên máy tính (tiêu chí 1–10); product owner chưa xác nhận trên điện thoại thật (#192 tiêu chí 11). Giao diện điện thoại mới được kiểm bằng e2e ở 360px.
- Cài lên máy chủ thật, gửi email qua máy chủ email của khách, người quản trị đầu tiên (C15-S02 đến S05, M1b, tạm dừng).
- Dữ liệu mẫu khi cài kit (C06-S10, hoãn tới kit ngành đầu tiên); trường do doanh nghiệp tự thêm (ADR-021, epic C16).
- Lỗi đã biết: chuyển thẻ lần thứ hai trong lúc lần trước còn đang gửi thì bảng bỏ qua lần thứ hai (#197).

## v0.3.0 · 03/11/2026

**C04 · Sự kiện và việc nền**: sự kiện trong outbox (C03) được chuyển phát tới subscriber của module đang dùng, chạy trong đúng workspace, không trùng và ghi qua Lớp lệnh; việc nền có thử lại, hàng việc lỗi và việc theo lịch. Email mời thành viên gửi nền và tự thử lại. Chạy thêm tiến trình nền bằng `pnpm dev:workers` cạnh API (xem `README.md`). Spec ở PR #77, ADR-017 ở PR #79.

### C04 · Sự kiện và việc nền

- **S01** Tiến trình nền riêng trên Postgres (pg-boss): thử lại theo nhóm `internal`/`external`, hàng việc lỗi không lưu payload hay dữ liệu cá nhân, dừng êm tối đa 25 giây, không mất việc khi bị tắt đột ngột (#88).
- **S02** Chuyển phát sự kiện đã commit tới đúng subscriber của module đang active trong workspace; một bộ chuyển phát được bầu, có dự phòng; NOTIFY đánh thức ngay, quét dự phòng mỗi 2 giây (#89).
- **S03** Subscriber chạy dưới RLS của workspace, handler và lệnh qua CommandBus cùng dấu `processed_event` trong một transaction; giao trùng không chạy hiệu ứng hai lần; nhật ký ghi nguồn subscriber (#90).
- **S04** Giữ thứ tự sự kiện theo bản ghi gốc; một chuỗi lỗi không chặn bản ghi khác; thêm `pnpm ops:jobs list|retry|skip` để xử lý việc lỗi có ghi người làm và lý do (#91).
- **S05** Việc theo lịch: dọn dữ liệu hạ tầng hết hạn mỗi ngày và cảnh báo khi sự kiện chờ quá 60 giây, chạy một lần dù nhiều worker, không chạy bù lịch lỡ (#92).
- **S06** Email mời và gửi lại chuyển sang subscriber nền: yêu cầu trả về ngay sau khi lưu, SMTP lỗi thì tự thử lại; API bỏ trường `emailFailed` (#93).

## v0.2.0 · 30/10/2026

**C02 · Module, kit và manifest**: lõi nền tảng biết khai báo, kiểm, đăng ký, cài, vô hiệu hoá và cài lại module/kit bằng hợp đồng công khai, mọi thay đổi đi qua Lớp lệnh (C03). Nghiệm thu bằng API và test, chưa có màn hình mới; chạy trên máy theo `README.md`. Spec ở PR #57, ADR-016 ở PR #58.

### C02 · Module, kit và manifest

- **S01** Khai báo và kiểm một module bằng hợp đồng công khai: lệnh, truy vấn, quyền, sự kiện, tool suy ra rủi ro; lỗi chỉ rõ module và trường (#68).
- **S02** Khai báo kit dữ liệu thuần (module, cấu hình, quyền staff, seed, preset), bắt tham chiếu sai và vòng luật tĩnh, không chạy mã (#69).
- **S03** Registry lưu snapshot bất biến theo phiên bản, tra cứu cấu hình theo workspace (cấu hình mặc định, kit, rồi overlay) qua `platform.get_workspace_registry`; migration `0010_registry.sql` (#70).
- **S04** Chứng minh bảng, metadata và kiểu của module khớp nhau; sinh kiểu Kysely theo schema module và kiểm SQL migration của module (#71).
- **S05** Chủ cài module qua bản nháp và duyệt (`platform.install_module`), nguyên tử, có hoàn tác (#72).
- **S06** Vô hiệu hoá module (`platform.uninstall_module`), chặn lệnh/truy vấn của module đã tắt, cài lại giữ nguyên dữ liệu (#73).
- **S07** Cài kit cùng cấu hình và quyền mặc định bằng một lần duyệt (`platform.install_kit`); chưa thực thi seed (#74).
- **S10** Chặn phá ranh giới module và thay đổi hợp đồng không khai báo: luật import, kiểm phiên bản/ghi chú so với lịch sử trên CI (#75).
- **S08, S09** (thực thi seed, màn quản lý cài đặt) chuyển sang C06 cùng kit thật.

### Chưa có trong bản này

- Thực thi seed và màn quản lý cài đặt (C06), chuyển phát sự kiện từ outbox (C04), kit ngành đầu tiên.
- Gỡ/chuyển kit và nâng phiên bản module đã cài.

## v0.1.1 · 28/10/2026

Bản sửa lỗi cho v0.1.0.

- **C03-S06 · Nhật ký** hiện tên người làm (phần trước `@` của email, chỉ trong cùng doanh nghiệp) thay cho mã tài khoản, thêm dòng tóm tắt từng lệnh và bố cục dòng/chi tiết theo demo đã duyệt (#54, #55).

## v0.1.0 · 28/10/2026

Bản đầu tiên của lõi nền tảng: **C01 · Tài khoản, workspace, thành viên** và **C03 · Lớp lệnh**. Chưa có server hay staging (thuộc C14); bản này chạy trên máy theo hướng dẫn trong `README.md`.

### C01 · Tài khoản, workspace, thành viên

- **S00** Nền monorepo (API, Admin, platform, UI token) và tách dữ liệu theo workspace bằng RLS (#24).
- **S01** Đăng nhập bằng email, không mật khẩu, và quản lý phiên (#25).
- **S08** Chỉ cho đăng ký theo danh sách email được phép (#26).
- **S03** Tạo, đổi tên và chuyển qua lại giữa các doanh nghiệp (#37).
- **S07** Vai trò Chủ / Nhân viên và khoá quyền theo hợp đồng quyền dùng chung (#39).
- **S09** Test chứng minh không đọc chéo dữ liệu giữa các workspace (#41).
- **S04** Mời thành viên qua email, gửi lại và huỷ lời mời (#43).
- **S05** Nhận lời mời vào doanh nghiệp (#45).
- **S06** Đổi vai trò và gỡ thành viên (#48).

### C03 · Lớp lệnh

- **S01** Chạy lô lệnh nguyên tử, ghi sự kiện vào outbox cùng transaction (#34).
- **S02** Nhật ký lệnh và chặn mọi ghi bảng nghiệp vụ không đi qua lệnh (#36).
- **S03** Chạy thử thành bản nháp (ChangeSet) có thể xem (#49).
- **S04** Duyệt áp dụng hoặc bỏ bản nháp (#50).
- **S05** Hoàn tác lần chạy có thể đảo ngược, từ chối khi dữ liệu đã đổi (#51).
- **S06** Xem nhật ký lệnh của workspace (#52).

### Quy trình và công cụ

- Đội agent dùng chung cho Claude Code và Codex, hook giữ vùng ghi, `pnpm verify:story`, `pnpm ci:result`, `story:pack` (#23, #27, #35, #38, #40, #42, #44, #46, #47).

### Chưa có trong bản này

- Cài module/kit từ manifest (C02), chuyển phát sự kiện từ outbox và việc nền (C04): outbox đã ghi nhưng chưa có subscriber.
- Đăng nhập Google, staging, sao lưu, theo dõi lỗi (C14).
