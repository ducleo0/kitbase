# C06 · Liên hệ, Công việc, kit "Khởi đầu"

> Trạng thái: **spec đã duyệt** (người dùng, 03/11/2026, [PR #96](https://github.com/ducleo0/kitbase/pull/96)) · PM · 03/11/2026 · Nguồn: `origin/main` tại `5984372` (C01–C04 đã xong; C02 v0.2.0).
> **Q1–Q5 đã chốt 03/11/2026** theo đề xuất: S10 (dữ liệu mẫu) hoãn tới kit ngành. ADR-009 đã duyệt cùng ngày (PR #95), Q4 "không có quyền theo dòng, việc của tôi là bộ lọc" áp dụng cho C06. C05 (admin tự sinh) làm song song; phần phụ thuộc ghi ở mục "Tách đợt để không bị C05 chặn".
> **Issue đã tạo 03/11/2026:** S01 #97, S02 #98, S03 #99, S04 #100, S05 #101, S06 #102, S07 #103, S08 #104, S09 #105. S10 hoãn (Q2), không có issue.
> **Cổng đã duyệt 03/11/2026:** cổng kỹ thuật điểm 1–2 chốt bằng [ADR-018](../../../architecture/adr/ADR-018-tham-chieu-module-kieu-ngay.md) (PR #106); điểm 3 không cần vì S10 hoãn. UX màn Ứng dụng (S08) duyệt ở PR #107 (`docs/design/flows/C06.md`), thêm tiêu chí 8 cho S08 (Trang chính dẫn tới màn Ứng dụng, UX Q2).
> **Ưu tiên 22/12/2026 (PDR-005):** S09 (#105) thuộc mốc M1 Dùng cơ bản, làm ngay sau C05-S09–S11; S10 giữ hoãn. Phạm vi và tiêu chí không đổi.

## Vấn đề

Lõi đã có tài khoản, workspace, Lớp lệnh, registry module/kit và sự kiện (C01–C04), nhưng mới được kiểm bằng **fixture trong test**. Chưa có module thật nào chạy trên lõi, nên chưa biết:

- viết một module sản phẩm có phải sửa `packages/platform` không (mốc "lõi xong" số 1 ở `roadmap.md` §3; dấu hiệu xem lại PDR-004);
- cài kit vào workspace trống, tạo dữ liệu, hoàn tác, tắt/bật module có chạy đúng với dữ liệu thật không;
- C05 (admin tự sinh) và C08 (agent) lấy gì làm dữ liệu thật để dựng màn và công cụ.

R1 (`roadmap.md` §5, duyệt 24/10/2026) và PDR-004 chọn **Liên hệ + Công việc + kit "Khởi đầu"** làm thứ kiểm lõi, vì kit ngành nào cũng dùng lại được. Người dùng duyệt 28/10/2026 chuyển thực thi dữ liệu mẫu (C02-S08) và màn quản lý cài đặt (C02-S09) sang đây.

Dẫn chứng nhu cầu của chủ doanh nghiệp: **chưa có phỏng vấn**. Nghiên cứu nội bộ ghi chủ shop quản lý khách bằng Excel/Zalo/trí nhớ (vision §2, [NT §2]) và "CRM-lite là nhu cầu sát nhất của chính các shop" ([NT §8]). Mọi trường, trạng thái và quyền mặc định dưới đây là **giả định**, sẽ kiểm khi chọn kit ngành và pilot.

## Mục tiêu

- Một module Liên hệ và một module Công việc chạy trên lõi qua hợp đồng công khai, **không thêm nhánh riêng cho chúng trong `packages/platform`**.
- Từ workspace trống, Chủ cài kit "Khởi đầu" qua một bản nháp, rồi Chủ và Nhân viên tạo/sửa liên hệ và việc; mọi thay đổi có nhật ký, hoàn tác được trong giới hạn C03.
- Chủ, trên điện thoại, cài kit rồi tạo một liên hệ và một việc gắn liên hệ đó trong vòng **3 phút** (đo khi người dùng test trên máy sau S08, S09).
- C05 và C08 có module thật để dựng admin và công cụ đọc/soạn nháp.

## Chỉ số thành công

- S01–S07 merge mà `packages/platform` không chứa id `contacts`, `tasks` hay id kit; mọi sửa lõi phát sinh được ghi trong PR kèm lý do và Tech Lead xác nhận là thiếu sót chung. **Số lần phải sửa lõi** được ghi vào mục "Sau khi làm" để đánh giá PDR-004.
- Bộ nghiệm thu S07 chạy trọn: cài kit → Chủ/Nhân viên tạo dữ liệu → tắt Công việc bị chặn → bật lại giữ nguyên dữ liệu → tắt Liên hệ bị chặn vì Công việc phụ thuộc.
- Bộ test đọc chéo của C01-S09 bao gồm bảng Liên hệ và Công việc; không đọc/ghi được dữ liệu workspace khác.
- Log không chứa tên, SĐT, email, tiêu đề/ghi chú việc trong mọi test có dữ liệu fixture cá nhân.

## Trong phạm vi

- **Module Liên hệ:** tên, SĐT Việt Nam (chuẩn hoá, duy nhất trong workspace), email, ghi chú. Tạo, sửa, hoàn tác. Tìm không dấu theo tên và theo SĐT.
- **Module Công việc:** tiêu đề, ghi chú, ngày hạn, trạng thái (Cần làm, Đang làm, Xong, Đã huỷ), người phụ trách là thành viên workspace, gắn tối đa một liên hệ. Lọc theo trạng thái, người phụ trách ("việc của tôi"), liên hệ, trễ hạn. Công việc phụ thuộc Liên hệ.
- **Quyền:** mỗi module khai khoá xem và khoá sửa (ADR-015). Kit "Khởi đầu" cấp cho Nhân viên cả bốn khoá (Q4).
- **Kit "Khởi đầu":** chỉ dữ liệu: hai module + quyền Nhân viên. Không có tự động hoá, website, onboarding.
- **Màn Ứng dụng** (phần của C02-S09): xem kit/module đã cài và đang bật hay tắt; Chủ cài kit "Khởi đầu" qua bản nháp.
- **Liên hệ và Công việc trên admin tự sinh** (C05): khai báo màn danh sách, chi tiết, form, bảng theo trạng thái; nghiệm thu trên điện thoại.
- **Agent (metadata):** lệnh tạo/sửa/đổi trạng thái/giao việc là công cụ soạn bản nháp (`agent: propose`); truy vấn là công cụ đọc. Trường cá nhân khai `pii`. C07/C08 dùng sau; C06 không làm chat.

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ghi ở |
|---|---|---|
| Tắt/bật module trên giao diện (phần còn lại của C02-S09) | Ít dùng (ADR-005 câu hỏi PM 1); API C02-S06 đã có, S07 kiểm bằng API | N37 |
| Thực thi dữ liệu mẫu (C02-S08) | Đề xuất hoãn, chờ Q2. "Khởi đầu" không cần dữ liệu mẫu; kit ngành mới biết cần gì | Q2, S10 |
| Lưu trữ/xoá liên hệ hay việc (ngoài hoàn tác) | Tạo nhầm thì hoàn tác; việc không làm nữa thì "Đã huỷ". Xoá theo yêu cầu của khách thuộc C13 | N36 |
| Nhập liên hệ từ Excel/danh bạ, gộp liên hệ trùng | Cần khi chuyển dữ liệu thật vào pilot; định dạng phụ thuộc kit ngành | N35 |
| Địa chỉ, nhãn/nhóm liên hệ, loại liên hệ (khách/nhà cung cấp), trường tự thêm | Chưa có dẫn chứng; kit ngành bổ sung bằng bảng phụ (ADR-005 C3) | N38 |
| Nhắc việc đến hạn, việc lặp lại, việc con, bình luận, tệp đính kèm | Nhắc việc cần kênh thông báo chưa có; còn lại chưa có dẫn chứng | N33, N38 |
| Gắn việc vào bản ghi bất kỳ của module khác | Cần cơ chế tham chiếu đa module; chưa có module thứ ba để kiểm | N34 |
| Nhân viên chỉ thấy việc/liên hệ của mình | Quyền theo từng bản ghi, ngoài ADR-015 | N39 |
| SĐT nước ngoài | Người dùng là shop Việt bán cho khách Việt (N29) | N29 |
| Chọn kit ngành đầu tiên | Việc riêng của đợt B (roadmap §2, R4); C06 không quyết định thay | Q5 |

## Tách đợt để không bị C05 chặn

| Đợt | Story | Chờ gì | Nghiệm thu |
|---|---|---|---|
| **1 · ngay sau duyệt spec** | S01, S02, S07 | Không (dùng ADR-005, 015, 016 đã duyệt) | API + test tích hợp trên Postgres thật, như C02 |
| **1b · sau cổng Tech Lead** | S03, S04 | ADR-018 (**đã duyệt** 03/11/2026, PR #106) | API + test |
| **1c · sau bộ chạy truy vấn** | S05, S06 | ADR-009 (**đã duyệt** 03/11/2026, PR #95) và bộ chạy truy vấn danh sách do C05 dựng (ADR-009 "Việc phải làm" bước 1–3; ADR-018 §8 L7) | API + test |
| **2 · sau UX duyệt** | S08 | Thiết kế màn Ứng dụng (**đã duyệt** 03/11/2026, PR #107) | e2e, người dùng bấm thử trên điện thoại |
| **2 · sau C05 merge** | S09 | C05 (bộ dựng màn từ manifest), khoá chữ do UX thêm | e2e trên 360px |

- C06 **không chờ C05** cho đợt 1: module, kit, quyền, hoàn tác, gate tắt/bật đều kiểm được bằng API như C02 đã làm. Người dùng test trên máy bằng lệnh trong mô tả PR.
- S08 là màn nền tảng làm tay (giống màn Thành viên), **không cần C05** để chạy; nếu C05 đã có mẫu danh sách được duyệt thì UX dùng lại.
- S09 **chỉ** khai báo màn trong manifest và viết e2e; mọi khả năng dựng màn thuộc C05. Thiếu khả năng nào (ví dụ bảng theo trạng thái) thì mở issue cho C05, không tự dựng màn riêng trong C06.
- C05 có thể dùng module thật của đợt 1 làm dữ liệu kiểm ngay khi S01, S02 merge.
- Release C06 khi đủ S01–S09 (trừ story bị hoãn). Đợt 1 merge dần theo quy trình.

## Giao diện và UX

| Story | Cần UX? | Lý do |
|---|---|---|
| S01–S07, S10 | Không | Nghiệm thu bằng API/test. Mã lỗi trả về là khoá, chưa hiện cho người dùng |
| **S08 · Màn Ứng dụng** | **Có (`ux`)** | Màn mới: danh mục kit, trạng thái module, lối cài. Bản nháp cài dùng lại mẫu bản nháp C03 đã duyệt |
| **S09 · Admin tự sinh** | **`ux-lite`: khoá chữ** | Tên module, tên trường, tên trạng thái, thông báo lỗi (SĐT trùng, chuyển trạng thái không được phép) phải có trong `docs/design/copy/vi.md`. Không làm prototype nếu mẫu C05 đã duyệt đủ dùng |

## Cổng kỹ thuật (cần Tech Lead)

> **Đã chốt 03/11/2026:** điểm 1–2 bằng ADR-018 (PR #106); điểm 3 bỏ vì S10 hoãn (Q2).

ADR-005, 015, 016 đủ cho S01, S02, S07. Các điểm dưới đây chưa có quyết định; đề xuất Tech Lead gộp vào **một ADR** (gợi ý ADR-018, hoặc bổ sung ADR-009 nếu hợp hơn), người dùng duyệt trước khi S03, S04 sang `ready`:

1. **Tham chiếu chéo module** (S03, S04): lệnh của Công việc kiểm thành viên (lõi `identity`) và liên hệ (module `contacts`) tồn tại trong cùng workspace bằng hợp đồng công khai nào, trong transaction lệnh; có khoá ngoại xuyên schema hay không; hành vi khi đích đổi (thành viên bị gỡ, lần tạo liên hệ bị hoàn tác khi đang có việc gắn). Phải giữ luật 4.
2. **Ngày hạn là ngày lịch giờ Việt Nam, không có giờ** (S02, S06): xác nhận cách lưu đối chiếu luật 7 và cách tính "trễ hạn". Điểm nhỏ, có thể trả lời bằng comment trên issue S02 nếu không cần ADR.
3. **Thực thi dữ liệu mẫu** (S10, chỉ khi Q2 chọn giữ): ADR-016 §4 yêu cầu spec/ADR bổ sung: actor chạy lệnh mẫu, kiểm quyền, chống trùng, cách thể hiện trong bản nháp, hoàn tác.

Không cần ADR mới: vị trí package module/kit (`modules/<id>`, `kits/<id>` theo ADR-001), đăng ký tại điểm ghép ứng dụng (ADR-016 §1), gate tắt/bật (ADR-016 §7).

## Phụ thuộc

- **Đã có:** C01 (thành viên, quyền, gỡ thành viên), C02 (manifest, registry, cài/tắt, cài kit, `platform.manage_modules`), C03 (lệnh, bản nháp, nhật ký, hoàn tác), C04 (outbox, chuyển phát). ADR-001, 003, 005, 015, 016, 017.
- **Đã duyệt 03/11/2026:** ADR-009 (PR #95), ADR-018 (PR #106), UX màn Ứng dụng S08 (PR #107, dùng mẫu bản nháp C03).
- **Đang làm song song:** C05: bộ chạy truy vấn danh sách (chặn S05, S06) và bộ dựng màn (chặn S09).
- **Bên nhận:** C05 (dữ liệu thật để dựng màn), C07 (che trường `pii`), C08 (công cụ agent), C09 (sự kiện của hai module), kit ngành (Liên hệ là bảng khách dùng chung nếu Q1 = có).

## Rủi ro

- **Phải sửa lõi khi viết module thật.** Đây chính là thứ C06 cần phát hiện; rủi ro là sửa lén bằng nhánh riêng. Giảm: S07 ca 8 yêu cầu ghi rõ mọi sửa lõi; QA kiểm `packages/platform` không nhắc id module.
- **ADR-009 hoặc C05 trễ** thì S05, S06, S09 trễ theo; đợt 1 vẫn xong và C05 có dữ liệu thật.
- **Hợp đồng màn trong manifest (`admin.views`) có thể đổi trong C05.** S09 chỉ bắt đầu khi C05 đã merge hợp đồng đó.
- **Liên hệ chứa dữ liệu cá nhân** (Nghị định 13/2023): log, payload sự kiện, nhật ký. Mọi story chạm Liên hệ là `size:core`, QA core.
- **Liên hệ thành bảng khách chung** (nếu Q1 = có): thiết kế sai bây giờ thì kit ngành phải chuyển dữ liệu. Giảm: giữ tối thiểu trường; kit ngành thêm bằng bảng phụ.
- **Giả định chưa kiểm:** trường, trạng thái việc, quyền Nhân viên mặc định chưa hỏi shop thật nào.

## Câu hỏi cho người dùng

> Người dùng chốt 03/11/2026: cả Q1–Q5 theo cột "Đề xuất".

| # | Câu hỏi | Đề xuất | Phương án khác |
|---|---|---|---|
| Q1 | Liên hệ có là **bảng khách/đối tác dùng chung** mà kit ngành sau này trỏ vào (ví dụ đơn hàng gắn liên hệ) không? | **Có.** Một danh sách người cho cả workspace ([NT §6]); kit ngành thêm trường bằng bảng phụ. Liên hệ vẫn là module thường, không phải core (ADR-016). Hệ quả: SĐT phải duy nhất và chuẩn hoá ngay từ S01 | Liên hệ chỉ là danh bạ của C06; kit ngành tự có bảng khách. Dễ hơn bây giờ, nhưng sau này có hai danh sách lệch nhau |
| Q2 | Thực thi **dữ liệu mẫu** khi cài kit (C02-S08) làm ở C06 hay hoãn? | **Hoãn tới kit ngành.** "Khởi đầu" không cần dữ liệu mẫu (liên hệ giả lẫn vào khách thật là phiền); bớt 1 story core và 1 điểm ADR. Mở lại khi kit ngành cần (ví dụ xem trước website có sản phẩm mẫu) | Giữ S10: mẫu là 3 việc gợi ý (không có liên hệ giả), Chủ chọn trong bản nháp cài kit. +1 story core, +1 điểm ADR |
| Q3 | Màn quản lý cài đặt (C02-S09): chỉ làm **xem + cài kit**, hoãn tắt/bật module trên giao diện? | **Có.** Trước C08/C12 đây là cách duy nhất không qua API để cài kit; tắt/bật hiếm dùng và đã có API | Làm đủ cả tắt/bật: +1 story core, thêm trạng thái chặn/phụ thuộc cho UX |
| Q4 | Nhân viên mặc định trong "Khởi đầu" được **xem và sửa cả Liên hệ lẫn Công việc**? | **Có.** Nhân viên chốt đơn cần thêm khách. Nhân viên vẫn không cài/tắt module được (`platform.manage_modules` chỉ Chủ) | Nhân viên chỉ xem liên hệ, chỉ Chủ thêm/sửa |
| Q5 | Khi nào **brainstorm chọn kit ngành** (roadmap đợt B, R4)? | Bắt đầu khi đợt 1 C06 merge, xong trước khi spec C08, để C08 viết công cụ cho đúng ngành | Đợi hết C06 |

## Bàn giao

- **10 story** trong [stories.md](stories.md): 8 `size:core`, 2 `size:routine` (S02, S06). S10 chỉ làm nếu Q2 chọn giữ.
- Cần: một ADR (cổng kỹ thuật, điểm 1–2, thêm điểm 3 nếu giữ S10); UX cho S08; UX-lite khoá chữ cho S09. **Đã có:** ADR-018 (PR #106), UX S08 (PR #107); UX-lite khoá chữ S09 làm khi C05 có mẫu.
- Issue tạo 03/11/2026: #97–#105 (S10 không có issue). S01 `status:ready` (đang làm); các story khác `ready` khi phụ thuộc và cổng tương ứng xong.

## Sau khi làm

_(Điền khi epic xong: số lần phải sửa lõi, chỗ sửa, bài học cho kit ngành.)_
