# C05 · Truy vấn và admin tự sinh

> Trạng thái: **spec đã duyệt** (product owner, 03/11/2026, Q1–Q5 theo đề xuất) · PM · 03/11/2026 · Nguồn: `origin/main` tại `b8ef141` (C01–C04 đã xong; spec C06, ADR-009, ADR-018, UX C06-S08 đã duyệt 03/11/2026).
> Hợp đồng nền: [ADR-009](../../../architecture/adr/ADR-009-truy-van-api-doc.md) (đã duyệt, Q1–Q5 chọn (a)), [ADR-018](../../../architecture/adr/ADR-018-tham-chieu-module-kieu-ngay.md) §6–§8 (toán tử `member`, `date`, `me`, `'today'`, `refs.inactive`), ADR-005, ADR-015, ADR-016 §7. Mẫu giao diện: `docs/design/principles.md` nhóm KP, KTT, KF; mẫu bản nháp và hoàn tác C03.
> Chưa tạo issue.
> **Ưu tiên 22/12/2026 (PDR-005):** S09, S10, S11 thuộc mốc M1 Dùng cơ bản, làm trước mọi việc khác ngoài C15-S01. Thứ tự ở `roadmap.md` §2. Phạm vi và tiêu chí không đổi.

## Vấn đề

Lõi đã cài được module, chạy lệnh qua bản nháp và nhật ký (C01–C04), nhưng **chưa có cách chung nào để đọc và xem dữ liệu nghiệp vụ**:

- Mỗi màn hiện có (Thành viên, Nhật ký) gọi một route riêng và một màn viết tay. Làm vậy cho mỗi module thì mỗi kit ngành phải viết lại admin, trái mốc "lõi xong" số 1 (`roadmap.md` §3: viết thêm kit mà không sửa lõi).
- C06 đã có module thật (Liên hệ, Công việc) nhưng **chỉ dùng được qua API**. C06-S05, S06 (tìm liên hệ, lọc việc) cần bộ chạy truy vấn danh sách của ADR-009; C06-S09 cần bộ dựng màn từ manifest. Cả ba đang chờ C05.
- Agent (C08) cần công cụ đọc an toàn, cùng quyền với người đang chat; ADR-009 chọn dùng chính truy vấn của admin làm công cụ đọc.

Dẫn chứng nhu cầu của chủ doanh nghiệp: **chưa có phỏng vấn**. Nghiên cứu nội bộ: chủ shop dùng điện thoại nhiều hơn máy tính (vision §2, giả định), "admin chỉ cần đủ tốt; khác biệt nằm ở agent + nháp/duyệt + kit" ([NT §9]), "Admin: 3 màn làm tay, còn lại tự sinh" ([NT §8]). Mọi quy tắc hiển thị dưới đây là **giả định**, kiểm khi người dùng test C06-S09 trên điện thoại và khi pilot.

## Mục tiêu

- Một module mới khai truy vấn và màn trong manifest là có **danh sách, chi tiết, form, bảng theo trạng thái** trên admin, và agent có công cụ đọc, **không sửa `apps/admin` hay `packages/platform`**.
- Mọi lần đọc đi qua một cửa: kiểm thành viên, quyền, module đang bật, RLS theo workspace; log không chứa dữ liệu cá nhân hay từ khoá tìm.
- Chủ trên điện thoại (360px) tìm một bản ghi bằng vài chữ không dấu hoặc 4 số cuối SĐT, mở ra, sửa và lưu **trong vòng 1 phút** (đo khi người dùng test trên máy với C06-S09).
- C06-S05, S06, S09 không còn bị chặn.

## Chỉ số thành công

- Module fixture trung lập của C05 (đăng ký tại điểm ghép ứng dụng) hiện đủ danh sách, chi tiết, form, bảng theo trạng thái mà diff không đụng `apps/admin` hay `packages/platform`.
- p95 dưới 300 ms cho một truy vấn danh sách 25 dòng có lọc và sắp, và cho một lượt tìm, trên fixture 50.000 dòng một workspace, 5 workspace, Postgres local (ADR-009 §8). Số đo ghi trong PR S02, S03.
- Bộ test đọc chéo C01-S09 phủ endpoint đọc: `ids`, trường mở rộng, tham chiếu của workspace B không bao giờ ra ở A.
- Mỗi màn danh sách, chi tiết, bảng theo trạng thái tải dữ liệu bằng **một** lượt gọi đọc (e2e đếm request).
- Log của mọi test truy vấn không chứa từ khoá tìm, giá trị lọc, kết quả hay dữ liệu cá nhân của fixture. URL trình duyệt không chứa từ khoá tìm.

## Trong phạm vi

- **Truy vấn danh sách khai báo** (ADR-009 §1, §3–§9): module chọn trường đọc được, trường lọc, trường sắp, có tìm hay không, đếm theo nhóm; một bộ chạy chung; endpoint đọc theo lô; giới hạn cứng; CI kiểm index và đánh dấu dữ liệu cá nhân.
- **Tìm không dấu** trong Postgres: gõ không dấu ra có dấu, tìm theo một phần SĐT, nhiều từ không cần đúng thứ tự (đề xuất chỉnh G3, Q2).
- **Trường mở rộng, tham chiếu, thành viên, ngày** khi đọc (ADR-009 §6, ADR-018 §6): tên bản ghi được trỏ tới, "không có quyền xem", "đã rời workspace", lọc "của tôi", lọc theo "hôm nay" giờ Việt Nam.
- **Metadata cho admin** (`platform.get_workspace_schema`): chỉ module đang bật, đã lọc theo quyền người hỏi.
- **Admin tự sinh**: điều hướng theo module đang bật; danh sách (tìm, lọc, xem thêm, tổng tối đa "10.000+"); bộ lọc có tên do module khai (ví dụ "Trễ hạn", "Việc của tôi") (đề xuất, Q3); chi tiết và bản ghi liên quan; form tạo và sửa, chọn bản ghi liên kết và thành viên; bảng theo trạng thái (kanban), đổi trạng thái bằng kéo thả hoặc menu.
- **Kiểu trường trên admin** chỉ gồm những kiểu module thật đang dùng: chữ, chữ dài, SĐT, email, lựa chọn, ngày, ngày giờ, liên kết bản ghi, thành viên (Q1).
- **Lưu trên admin áp dụng ngay** qua Lớp lệnh với nguồn `admin`, có nhật ký và hoàn tác theo mẫu C03; không qua bản nháp (Q4).
- **Agent (metadata):** mỗi truy vấn danh sách có schema vào/ra dạng JSON Schema, trường cá nhân đánh dấu `pii`, để C07/C08 dùng làm công cụ đọc. C05 không làm chat.

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ghi ở |
|---|---|---|
| Nhảy tới trang số N; đếm chính xác trên 10.000 | ADR-009 Q1, Q2 đã chốt (a) | G1, G2 |
| Xếp kết quả tìm "giống nhất lên đầu"; tìm theo nghĩa | ADR-009 Q3 (a); xem lại ở C08 | G3 |
| Lọc "hoặc", bộ lọc người dùng tự lưu | Chưa có dẫn chứng; bộ lọc có tên do module khai thay phần lớn nhu cầu | N44 |
| Sắp xếp do người dùng chọn (bấm đầu cột) | Mỗi danh sách có thứ tự mặc định hợp lý do module khai; tìm và lọc thay cho sắp | N40 |
| Cập nhật thời gian thực (SSE) | ADR-009 G7; admin tải lại sau lệnh của mình, khi quay lại tab và khi bấm làm mới. Đội 1–10 người ít khi cùng sửa một bản ghi | N41 |
| Xuất file, thao tác hàng loạt từ danh sách | ADR-009 G8; thao tác hàng loạt để agent soạn lô lệnh (C08) | N15, N42 |
| Nhãn theo ngành ghi đè nhãn mặc định | Kit "Khởi đầu" không cần; kit ngành mới biết cần đổi nhãn nào | G9, N43 |
| Tiền, số, đúng/sai, địa chỉ, JSON trên admin | Chưa module nào dùng; tiền kéo theo quyết định font cột số (principles Q1) | Q1, N45 |
| Màn làm tay của module (`admin.screens`) | Chưa module nào có | N46 |
| Nhật ký riêng trên trang chi tiết bản ghi | Màn Nhật ký C03 đã có mọi thay đổi | N47 |
| Phát hiện hai người sửa chồng một bản ghi trên form | Hiếm ở đội nhỏ; mọi lần lưu có nhật ký và hoàn tác được | N48 |
| Tạo bản ghi liên quan điền sẵn từ trang chi tiết ("thêm việc cho khách này") | Form có ô chọn liên kết; đo lại khi người dùng test C06-S09 | N49 |
| Kiểu xem lịch, dashboard tự sinh | Chưa có dẫn chứng; C06 đã loại lịch dạng tháng | N50 |
| Gợi ý câu chat trong trạng thái rỗng (KTT8) | Chưa có chat; thêm ở C08 | C08 |
| Quyền theo dòng, che SĐT theo vai trò | ADR-009 Q4, Q5 (a); N39 | G5, G6 |

## Đối chiếu giả định ADR-009

| # | Giả định ADR-009 | Spec C05 | Tech Lead cần sửa ADR? |
|---|---|---|---|
| G1 | "Xem thêm", không nhảy trang | **Giữ** (S06, S11) | Không |
| G2 | Tổng tối đa "10.000+" | **Giữ** (S02, S06) | Không |
| G3 | Một ô tìm, không dấu, khớp một phần từ 2 ký tự, theo thứ tự đang chọn | **Giữ phần chính, chỉnh ba điểm** (S03, Q2): (1) nhiều từ thì mỗi từ phải khớp, không cần đúng thứ tự ("nguyen lan" ra "Nguyễn Thị Lân"); (2) từ khoá trông như SĐT được chuẩn hoá như SĐT trước khi so ("0912 345 678", "+84912345678" ra "0912345678"), theo C06-S05-2; (3) dãy chỉ có chữ số mà ít hơn 4 chữ số không khớp theo SĐT (C06-S05-2) | **Có**: §5 (cách chuẩn hoá `q`, tách từ). Vẫn không xếp theo độ liên quan |
| G4 | Lọc AND, không "hoặc", không lưu bộ lọc | **Giữ**, **thêm** bộ lọc có tên do module khai trong manifest (ví dụ "Trễ hạn" = trạng thái chưa xong và hạn trước hôm nay), dùng làm lựa chọn lọc một chạm và để đánh dấu dòng khớp (S07, Q3). Không phải bộ lọc người dùng lưu | **Có**: §6 thêm khai báo vào `AdminViewDef` hoặc truy vấn danh sách; cách đánh dấu dòng (máy chủ trả cờ hay client tự so) |
| G5 | Không quyền theo dòng | **Giữ**; "Việc của tôi" là bộ lọc (ADR-018 §6) | Không |
| G6 | Có quyền xem thì thấy đủ SĐT | **Giữ** | Không |
| G7 | Không thời gian thực; tải lại khi chạy lệnh, quay lại tab, kéo để làm mới | **Giữ**; "kéo để làm mới" để UX chọn cách làm mới trên điện thoại (S06) | Không |
| G8 | Không xuất file, không thao tác hàng loạt | **Giữ** | Không |
| G9 | Nhãn theo kit thay nhãn mặc định | **Hoãn tới kit ngành**: C05 chỉ dùng `labelKey` của manifest | **Có (nhỏ)**: §6 ghi "chưa làm ở C05", không đổi hình dạng metadata |

Ngoài G1–G9, spec cần thêm các điểm ADR-009 chưa chốt (mục "Cổng kỹ thuật").

## Giao diện và UX

| Story | Cần UX? | Kiểm bằng |
|---|---|---|
| S01–S04 | Không | API + test tích hợp Postgres thật. Mã lỗi là khoá, chưa hiện cho người dùng |
| **S05 · Điều hướng theo module** | **Có (`ux`)** | e2e: mục điều hướng, màn chưa có quyền, màn không còn dùng được |
| **S06 · Danh sách** | **Có** | e2e 360/768/1280: dòng hai tầng ở điện thoại, bảng ở máy tính (KP1, KP2), ô tìm, xem thêm, đang tải, rỗng, lỗi |
| **S07 · Lọc và bộ lọc có tên** | **Có** | e2e: tab trạng thái, chip lọc, lọc "của tôi", rỗng do lọc (KP4, KTT8) |
| **S08 · Chi tiết** | **Có** | e2e: khối nhãn–giá trị, gọi/sao chép SĐT, bản ghi liên quan (KP7) |
| **S09 · Form** | **Có** | e2e: lỗi theo ô, lưu, hoàn tác (KP6, KF) |
| **S10 · Chọn liên kết và thành viên** | **Có** | e2e: ô chọn có tìm, thành viên đã rời (KF9, KP0) |
| **S11 · Bảng theo trạng thái** | **Có** | e2e: cột, số đếm, đổi cột bằng menu (điện thoại) và kéo thả (máy tính), chặn chuyển không được phép (KP9, KTT7) |

- **Một lượt UX cho cả epic:** `docs/design/flows/C05.md` và một prototype bấm thử được có bản điện thoại, dữ liệu giả lấy Liên hệ và Công việc làm ví dụ (dữ liệu C06, không phải code C06). `/design-review C05` trước khi trình.
- UX quyết thêm: chỗ của các mục module trên điện thoại khi số mục tăng (hàng tab hiện tại có Trang chính, Ứng dụng, Thành viên, Nhật ký, Cài đặt; principles Q2 hẹn thanh dưới khi có chat ở C08), cách làm mới trên điện thoại (G7), hình dạng "dấu nhận biết" của bộ lọc có tên (S07).
- Mọi chữ lấy từ `copy/vi.md`. Chữ chung của admin tự sinh (Xem thêm, Tìm, Lưu, "10.000+", trạng thái rỗng, lỗi tải) do UX thêm; nhãn module, trường, trạng thái của Liên hệ/Công việc do UX-lite thêm ở C06-S09.

## Cổng kỹ thuật (cần Tech Lead)

ADR-009 và ADR-018 đủ cho **S01, S02, S04, S05, S06, S08**. Các điểm dưới đây chưa có quyết định; đề xuất Tech Lead gộp vào **một ADR bổ sung ADR-009** (gợi ý ADR-019), người dùng duyệt trước khi S03, S07, S09, S11 sang `ready`:

1. **Tìm kiếm (G3, S03):** chuẩn hoá từ khoá trông như SĐT; tách từ, mỗi từ khớp; dãy số dưới 4 chữ số không khớp SĐT. Giữ không xếp theo độ liên quan, giữ con trỏ keyset.
2. **Bộ lọc có tên (G4, S07):** khai ở đâu trong manifest, dùng toán tử nào (chỉ toán tử có sẵn của ADR-009 §3 và ADR-018 §6), validator kiểm gì, đánh dấu dòng khớp thế nào mà không thêm lượt gọi.
3. **Chuyển trạng thái trên bảng (S11):** hợp đồng `moveWith` / `stateMachines` (ADR-005 mới khai `stateMachines` dạng chưa có kiểu): trạng thái nào chuyển được sang trạng thái nào, lệnh nào thực hiện, admin biết trước để chỉ đưa lựa chọn hợp lệ. Áp dụng cho Công việc (C06-S02 ca 2–3) ở C06-S09.
4. **Form (S09):** form sửa gửi gì (cả bản ghi hay chỉ trường đổi), lấy giá trị hiện tại từ đâu; lỗi lệnh trả theo trường kèm định danh bản ghi liên quan (ví dụ SĐT trùng, C06-S01-3) để admin mở được bản ghi đó; đổi tên thực thể trong `referencedBy` (ADR-018 §4) thành nhãn.
5. **Kiểu trường trên admin (Q1):** validator từ chối view hoặc form dùng kiểu chưa hỗ trợ trên admin, báo rõ kiểu nào.
6. **G9:** ghi "hoãn tới kit ngành" vào §6.

Không cần ADR mới: hai loại truy vấn, endpoint lô, phân trang, đếm, giới hạn, quyền, RLS, log (ADR-009 §1–§8); toán tử thành viên/ngày, `refs.inactive` (ADR-018 §6, L7); gate module (ADR-016 §7).

## Thứ tự và phụ thuộc

| Đợt | Story | Chờ gì | Mở khoá |
|---|---|---|---|
| **1 · ngay sau duyệt spec** | S01 → S02; S04 (sau S01) | Không (ADR-009, 018 đã duyệt) | S02 xong: C06-S06 làm được phần lọc thường; S04 xong: C06-S06 đủ |
| **1b · sau ADR bổ sung** | S03 | Cổng kỹ thuật điểm 1 | C06-S05 |
| **2 · sau UX duyệt** | S05 → S06 → S08 → S09 → S10 | UX C05; S06, S10 cần S03 (ô tìm); S09 cần thêm cổng điểm 4–5 | C06-S09 phần Liên hệ (danh sách, chi tiết, form) |
| **2 · sau UX + ADR bổ sung** | S07 (sau S06), S11 (sau S06) | Cổng điểm 2, 3 | C06-S09 phần Công việc (lọc, trễ hạn, bảng theo trạng thái) |

- UX làm song song với đợt 1; S01–S04 không chờ UX.
- C06 đợt 1 (S01–S04, S07) không chờ C05. C05 dùng **module fixture trung lập** cho test tự động (Q5); Liên hệ và Công việc lên admin ở C06-S09.
- Release C05 khi đủ S01–S11.

## Phụ thuộc

- **Đã có:** C01 (thành viên, quyền, `memberDisplayName`), C02 (manifest, registry, gate), C03 (lệnh, áp dụng trực tiếp, nhật ký, hoàn tác, mẫu bản nháp), C04. ADR-001, 003, 005, 009, 015, 016, 018.
- **Song song:** C06 (module thật; C06-S02 khai chuyển trạng thái theo hợp đồng ở cổng điểm 3 khi C06-S09 làm), UX C05, ADR bổ sung ADR-009.
- **Bên nhận:** C06-S05, S06, S09; C07 (đánh dấu `pii` trong JSON Schema); C08 (công cụ đọc); C11 (truy vấn `public` cho website, ngoài C05).

## Rủi ro

- **Bộ chạy chung dựng SQL động.** Lỗi ở đây lộ dữ liệu của mọi module. Giảm: tên bảng/cột chỉ từ manifest đã kiểm, giá trị luôn bind, transaction chỉ đọc, test RLS A↔B cho từng phần (`ids`, `ext`, `refs`), QA core ở S02–S04.
- **Epic lớn (11 story), nhiều UI.** Giảm: đợt 1 (API) không chờ UX; UX một lượt cho cả epic; cắt kiểu trường, sắp tuỳ chọn, thời gian thực.
- **Hợp đồng màn trong manifest đổi giữa chừng** (bộ lọc có tên, chuyển trạng thái) làm C06-S09 phải sửa. Giảm: ADR bổ sung chốt trước S07, S11; C06-S09 chỉ bắt đầu khi S11 merge (hoặc tách phần Liên hệ sau S10).
- **Hiệu năng trên điện thoại và mạng yếu** chưa đo trên máy thật. Giảm: một lượt gọi mỗi màn, 25 dòng mỗi lần, đo p95 ở máy chủ; người dùng test trên điện thoại ở C06-S09.
- **Admin tự sinh "đủ tốt" chưa được shop thật xác nhận.** Mọi quy tắc hiển thị là giả định; ghi điều chỉnh vào "Sau khi làm".
- **Dữ liệu cá nhân trên màn và trong URL.** Từ khoá tìm thường là SĐT. Giảm: không đưa từ khoá vào URL hay log (S06), test kiểm.

## Câu hỏi cho người dùng

| # | Câu hỏi | Đề xuất | Phương án khác |
|---|---|---|---|
| Q1 | Admin tự sinh ở C05 chỉ hiện các kiểu trường module thật đang dùng (chữ, chữ dài, SĐT, email, lựa chọn, ngày, ngày giờ, liên kết, thành viên)? | **Có.** Tiền, số, đúng/sai, địa chỉ làm khi kit ngành cần; tiền kéo theo việc chọn font cho cột số (principles Q1), nên để lúc có bảng tiền thật | Làm đủ mọi kiểu ngay: thêm khoảng 1–2 ngày công và phải chọn font cột số bây giờ |
| Q2 | Tìm kiếm: gõ nhiều từ không cần đúng thứ tự ("nguyen lan" ra "Nguyễn Thị Lân") và gõ SĐT kiểu nào cũng ra ("0912 345 678", "+84...")? | **Có.** Chủ hay bỏ tên đệm, hay dán số từ Zalo có dấu cách; cần chỉnh nhỏ ADR-009 §5 | Giữ ADR-009 như cũ: chỉ khớp đúng chuỗi liền; "nguyen lan" không ra "Nguyễn Thị Lân" |
| Q3 | Module được khai **bộ lọc có tên** ("Trễ hạn", "Việc của tôi") hiện thành lựa chọn một chạm, và dòng khớp "Trễ hạn" có dấu nhận biết trên danh sách? | **Có.** C06-S09 ca 7 cần nhận ra việc trễ hạn; Chủ không phải tự ghép hai điều kiện trên điện thoại. Nằm trong S07 (cùng lọc thường), thêm khoảng 1 ngày công và một điểm ADR | Không: S07 chỉ còn lọc theo từng trường; việc trễ hạn nhận ra bằng ngày hạn và thứ tự (việc chưa xong, hạn sớm đứng đầu). C06-S09 ca 7 phải sửa |
| Q4 | Bấm **Lưu** trên form hay đổi cột trên bảng thì **áp dụng ngay** (có nhật ký, hoàn tác theo mẫu C03), không qua bản nháp? | **Có.** Người dùng tự bấm là đã duyệt, như đổi vai trò thành viên ở C01. Bản nháp dành cho agent (vision §7.1 giữ nguyên) | Mọi lần lưu tay cũng qua bản nháp: thêm một bước duyệt mỗi lần sửa, chậm trên điện thoại |
| Q5 | Test tự động của C05 dùng **module fixture trung lập**; Liên hệ và Công việc lên admin ở C06-S09 như spec C06 đã duyệt? | **Có.** Lõi không biết ngành; fixture phủ được ca biên mà module thật không có. Khi test trên máy, PR hướng dẫn bật kit fixture ở môi trường local (không có trong bản production, C06-S07 ca 10) | Gộp C06-S09 vào C05 để test luôn trên Liên hệ/Công việc: đổi phạm vi hai epic đã duyệt |

## Bàn giao

- **11 story** trong [stories.md](stories.md): 9 `size:core`, 2 `size:routine` (S08, S10).
- Cần: một ADR bổ sung ADR-009 (cổng kỹ thuật điểm 1–6); UX một lượt cho S05–S11.
- Sau khi duyệt: tạo issue; S01 `status:ready`; S02, S04 `ready` khi S01 merge; S03, S07, S09, S11 chờ ADR bổ sung; S05–S11 gắn `role:ux` tới khi UX duyệt.

## Sau khi làm

_(Điền khi epic xong: số lần phải sửa `apps/admin` khi thêm module, p95 đo được, quy tắc hiển thị nào người dùng đổi sau khi test C06-S09.)_
