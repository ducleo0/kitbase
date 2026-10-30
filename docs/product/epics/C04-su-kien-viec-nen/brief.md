# C04 · Sự kiện và việc nền

> Trạng thái: **spec đã duyệt** (người dùng, 30/10/2026, [PR #77](https://github.com/ducleo0/kitbase/pull/77); kỹ thuật theo ADR-017 đã duyệt 30/10/2026, [PR #79](https://github.com/ducleo0/kitbase/pull/79)) · PM · 30/10/2026 · Nguồn: `origin/main` tại `b09f75e` (C01, C03 đã release v0.1.0; C02 đã merge PR #68–#75).
> **Q1–Q3 đã chốt 30/10/2026** theo phương án đề xuất (mục "Câu hỏi cho người dùng").
> Issue đã tạo 30/10/2026: S01 #81, S02 #82, S03 #83, S04 #84, S05 #85, S06 #86 (đều `size:core`, `role:dev`). Chỉ S01 ở `status:ready`; story còn lại chuyển `ready` khi phụ thuộc merge. Các điểm ở mục "Cổng kỹ thuật" đã được ADR-017 chốt; stories đã chỉnh theo góp ý Tech Lead ngày 30/10/2026.

## Vấn đề

C03 đã ghi sự kiện vào `platform.outbox_event` cùng transaction với thay đổi, nhưng **chưa có gì đọc chúng**. Mọi việc phải làm "sau khi lưu" hiện chạy ngay trong yêu cầu HTTP, không có thử lại:

- **Email mời thành viên** gửi thẳng sau khi lệnh commit (ADR-014 §6). SMTP lỗi thì Chủ thấy thông báo "Đã lưu lời mời nhưng chưa gửi được email" và phải tự bấm "Gửi lại"; tải lại trang thì không còn dấu vết lỗi (luồng C01, dòng "Email mời gửi lỗi (trước C04)"). Hiện chạy với Mailpit nên hiếm lỗi; với dịch vụ email thật (C14) lỗi tạm thời là chuyện thường.
- **Không có chỗ cho phản ứng bất đồng bộ của module.** Manifest đã khai được `subscriptions` (C02-S01) nhưng không có bộ chạy. C09 (tự động hoá), C10 (khung kết nối) và C14 (vận hành) đều chờ C04 theo roadmap.
- **Không có việc theo lịch.** Bảng `outbox_event` lớn dần mãi; không ai biết khi sự kiện bị kẹt.

Dẫn chứng: roadmap đã duyệt 24/10/2026 (đợt A "Sự kiện và việc nền chạy"), ADR-004, ADR-014 §6, brief C01 Q5, test T6 dời từ C01-S09 (ADR-003 §7). **Chưa có phỏng vấn doanh nghiệp thật**; lợi ích với chủ doanh nghiệp là giả định, nguồn nhu cầu là mục tiêu kiểm lõi ở roadmap §3.

## Mục tiêu

- Sự kiện đã commit tới đúng subscriber của module đang dùng trong workspace, thường trong vòng 1 giây, không mất, không lẫn workspace; subscriber `internal` không chạy hiệu ứng hai lần (email mời là "ít nhất một lần", xem Rủi ro).
- Việc nền lỗi tạm thời tự thử lại; hết lượt thử thì được ghi lại để đội biết, không âm thầm biến mất.
- Một module mới khai subscriber trong manifest là chạy được, **không sửa `packages/platform`**.
- Chủ mời thành viên không còn phải tự gửi lại khi email lỗi tạm thời.

## Chỉ số thành công

- Trong bộ test tích hợp trên Postgres thật, khi worker đang chạy: p95 từ lúc commit tới lúc subscriber bắt đầu ≤ 1 giây; khi tín hiệu đánh thức bị mất: ≤ 3 giây.
- Bộ test "tắt tiến trình giữa chừng" (worker bị dừng giữa lúc chuyển phát, giữa lúc chạy handler): 0 sự kiện mất, 0 hiệu ứng chạy hai lần với subscriber `internal`.
- Test T6 (ADR-003 §7): việc mang workspace A nhưng trỏ sự kiện của B bị từ chối, không xử lý. CI xanh.
- Lô 500 sự kiện trong một lần commit (đỉnh ước lượng ở ADR-004) được chuyển phát hết, không trùng.
- SMTP giả lập lỗi rồi hồi lại: email mời tới Mailpit mà Chủ không cần bấm gì.
- Bộ nghiệm thu dùng module fixture trung lập thêm subscriber chỉ qua điểm ghép ứng dụng, không sửa code lõi (giống cách C02-S10 kiểm).

## Trong phạm vi

- Tiến trình `workers` chạy được trên máy và trong CI; hàng đợi việc nền trên Postgres theo ADR-004 (pg-boss), thử lại có giãn cách, hàng việc lỗi, ghi nhận việc lỗi không có dữ liệu cá nhân.
- Bộ chuyển phát outbox → subscriber: một bản chạy tại một thời điểm, đánh thức khi có commit, dự phòng quét định kỳ; chỉ subscriber của module đang active (và lõi) trong workspace của sự kiện nhận việc.
- Bọc subscriber: chạy trong đúng workspace, chống trùng theo sự kiện, ghi dữ liệu chỉ qua Lớp lệnh với khoá chống trùng và nguồn `subscriber:<id>`.
- Giữ thứ tự theo bản ghi gốc cho subscriber khai `ordered`.
- Việc theo lịch của nền tảng: dọn dữ liệu hạ tầng hết hạn giữ (ADR-004 §11) và báo đội khi sự kiện chờ quá lâu.
- Chuyển email mời thành viên sang subscriber có thử lại (ADR-014 §6), giữ nguyên trải nghiệm đã duyệt.

## Ngoài phạm vi (và vì sao)

| Không làm ở C04 | Vì sao | Đi đâu / khi nào xem lại |
|---|---|---|
| **Webhook nhận vào** (`webhook_inbox`, endpoint token, xác thực chữ ký) | Chưa có đối tác nào gửi webhook; không kiểm được trên dữ liệu thật. Roadmap đã đặt "webhook vào" và connector giả lập ở C10 | **Chuyển sang C10** (Q3, đã chốt 30/10/2026). C10 kiểm cùng connector giả lập |
| **Khung gọi ra ngoài 3 bước** (`outbound_request`, `partner_key`, `lookup_then_create`) và báo lỗi kết nối cho Chủ | Chỉ có nghĩa khi có connector; email mời đã có cách chống trùng riêng theo `send_seq` (ADR-014 §6) | C10 |
| **Email đăng nhập gửi nền** (`auth.send_email`) | Người dùng đang đứng ở màn nhập mã và tự bấm "Gửi lại mã" được; gửi nền lại làm mất báo lỗi tức thì, còn phải giữ mã đăng nhập dạng rõ trong hàng đợi. Xoay xở dễ, giá trị thấp | Giữ gửi thẳng (Q2, đã chốt). Xem lại khi có dịch vụ email thật (C14) và tỉ lệ gửi lỗi đo được > 1% |
| **Thu hồi phiên bằng subscriber** (`identity.revoke_orphaned_sessions`) | Thao tác chỉ đụng database, đang chạy ngay sau commit; mỗi yêu cầu vẫn kiểm thành viên nên người bị gỡ không đọc được gì (ADR-014 §6). Không có lợi ích người dùng thấy được | Giữ như hiện tại (Q2, đã chốt). Xem lại khi thấy lần thu hồi lỗi trong log |
| **Đẩy thay đổi lên admin theo thời gian thực** (SSE, ADR-004 §9) | Chưa có màn dữ liệu nghiệp vụ nào cần (admin tự sinh là C05); chưa có dẫn chứng chủ doanh nghiệp cần thấy ngay | Xét khi spec C05 |
| **Nâng cấp payload sự kiện giữa phiên bản** (upcast, ADR-004 §2) | Chưa sự kiện nào có phiên bản 2. CI của C02-S10 đã chặn sửa hợp đồng không khai | Làm trước khi sự kiện đầu tiên lên phiên bản 2 (Tech Lead xác nhận ở ADR) |
| **Lịch do module/kit khai** (ví dụ "việc quá hạn") và lịch do người dùng đặt | Chưa module nào cần; lịch do người dùng đặt là N21 | Module đầu tiên cần (C06/C09) |
| **Nhật ký việc nền cho Chủ**, công cụ phát lại sự kiện, màn theo dõi hàng đợi | Chủ chưa có việc nền nào ngoài email mời; theo dõi là việc của đội | Nhật ký hiệu ứng ngoài: C10. Theo dõi/báo động đầy đủ: C14 (ADR-012) |
| **Bộ máy luật** (`platform.rules`) | ADR-011, C09 | C09 |
| **Hiệu ứng ngoài thật** (GHN, ZNS, thanh toán, LLM) | PDR-004: không lên lịch | Kit ngành |

## Agent

C04 không thêm công cụ cho agent. Subscriber chạy bằng actor hệ thống `subscriber:<id>`, không phải agent, và không áp dụng bản nháp thay người dùng (N20 giữ nguyên). Lệnh do subscriber gọi vẫn kiểm nguồn và quyền như mọi lệnh khác.

## Giao diện và UX

**Không cần thiết kế mới** (Q1 đã chốt: không thêm trạng thái). Trải nghiệm mời thành viên giữ như luồng C01 đã duyệt (không lưu trạng thái "gửi lỗi"). Thông báo lỗi C2f/C3f chỉ còn hiện khi chính việc lưu lời mời lỗi. UX-lite chỉ cần sửa ghi chú dòng "Email mời gửi lỗi (trước C04)" trong `docs/design/flows/C01.md` cho khớp; không làm prototype.

## Phụ thuộc

- **Đã có:** ADR-004 (outbox, pg-boss, chuyển phát, thứ tự, thử lại), ADR-003 (RLS, role `kitbase_sys`, T6), ADR-014 §6 (email mời từ C04), ADR-016 (registry, module active, lõi `identity`/`commands`/`platform`). Code: `platform.outbox_event`, `platform.aggregate_seq`, `ctx.emit` (C03-S01); khai báo `subscriptions` trong manifest (C02-S01); gate module active (C02-S06).
- **Bên nhận:** C09 (luật bất đồng bộ là một subscriber), C10 (connector, webhook vào), C14 (theo dõi, báo động).
- **Không phụ thuộc** C05, C06, UX.

## Cổng kỹ thuật (cần ADR bổ sung)

ADR-004 đã chốt hướng chính. Các điểm dưới đây chưa có quyết định hoặc khác code hiện tại; đề xuất Tech Lead gộp vào **một ADR bổ sung ADR-004** (gợi ý ADR-017), người dùng duyệt trước khi tạo issue:

1. **Subscriber được nghe sự kiện của ai.** SDK hiện chỉ cho `subscriptions.on` trỏ sự kiện của chính module; ví dụ ở ADR-004 §3 nghe sự kiện module khác. Cần quy tắc (ví dụ: module trong `dependsOn` và lõi) giữ đúng luật 4.
2. **Việc nền và vòng đời module (ADR-016).** Sự kiện phát lúc module của subscriber chưa cài hoặc đã tắt thì bỏ hay giữ; việc đã xếp hàng khi module bị tắt thì sao; cài lại có nhận bù không.
3. **Gỡ kẹt subscriber `ordered`** khi một sự kiện trước rơi vào hàng lỗi: ai được làm, bằng cách nào, có nhật ký.
4. **Bộ chuyển phát và việc dọn dữ liệu chạy xuyên workspace** bằng `kitbase_sys`: phạm vi quyền đối chiếu luật 2 và ADR-003.
5. **Báo cho đội trước khi có ADR-012/C14:** tối thiểu là gì (bảng việc lỗi, log có cấu trúc không dữ liệu cá nhân).
6. **Schema pg-boss qua migration**, quyền role lúc chạy, cách chạy tiến trình `workers` trên máy và trong CI (ADR-003 "Cần kiểm khi dựng").
7. **Email mời qua subscriber:** hợp đồng `Mailer` hàng đợi, kết quả API khi email chưa gửi, chống gửi liên kết đã cũ.
8. Xác nhận dời `webhook_inbox`, `outbound_request` sang C10 và hoãn upcast không trái ADR-004; giữ email đăng nhập và thu hồi phiên như hiện tại không trái ADR-014 §6 (Q2, Q3 đã chốt).

## Rủi ro

- **Mất hoặc nhân đôi sự kiện** nếu ranh giới transaction giữa đánh dấu chuyển phát và tạo việc sai. Giảm: test tắt tiến trình giữa chừng là tiêu chí bắt buộc ở S02, S03.
- **Rò workspace trong worker** vì worker chạy bằng role hệ thống. Giảm: T6 và test đọc chéo trong S03.
- **Subscriber `ordered` bị chặn vô hạn** khi một sự kiện trước rơi vào hàng lỗi (cố ý theo ADR-004). Giảm: báo đội, cách gỡ kẹt do ADR quyết định (điểm 3).
- **Thư viện hàng đợi ra bản mới nhanh** (pg-boss 12.x). Giảm: ghim phiên bản theo ADR-004.
- **Email mời có thể trùng trong khe hẹp:** tiến trình chết đúng lúc sau khi SMTP nhận thư mà trước khi ghi dấu xử lý thì người nhận có thể nhận thêm một thư cùng liên kết (ADR-017 §7). Chấp nhận: không tốn tiền, liên kết vẫn đúng. Xem lại khi có báo thư trùng hoặc khi dịch vụ email thật có khoá chống trùng (C14).
- **Mất báo lỗi tức thì khi mời:** sau C04, Chủ không còn thấy toast lỗi email ngay vì email gửi nền. Đã chấp nhận ở Q1 (chốt 30/10/2026).
- Mọi story là `size:core` (đụng `packages/platform`, hàng đợi, dữ liệu workspace); cần QA core.

## Câu hỏi cho người dùng (đã chốt)

Người dùng trả lời 30/10/2026: chọn phương án đề xuất cho cả Q1–Q3.

| # | Câu hỏi | Đã chốt (30/10/2026) | Phương án không chọn |
|---|---|---|---|
| Q1 | Email mời gửi nền thì Chủ không còn thấy báo lỗi ngay khi bấm Mời. Hết lượt thử (khoảng 2–3 giờ) mà vẫn lỗi thì Chủ có cần thấy không? | **Không thêm trạng thái "chưa gửi được".** Giữ đúng luồng C01 đã duyệt: lời mời vẫn ở nhóm đang chờ, Chủ bấm "Gửi lại" khi người nhận báo chưa có email. Đội thấy việc lỗi qua ghi nhận việc lỗi. Không cần UX | Lời mời hiện "chưa gửi được email" sau khi hết lượt thử: thêm trạng thái, khoá copy, cần UX-lite và lệnh ghi trạng thái giao |
| Q2 | Có chuyển email đăng nhập và thu hồi phiên sang việc nền như ADR-014 §6 dự kiến không? | **Không, giữ như hiện tại.** Người đăng nhập tự bấm "Gửi lại mã"; thu hồi phiên chỉ đụng database và mỗi yêu cầu đã kiểm thành viên. Bớt hai story | Làm đủ cả ba theo ADR-014 §6 (+2 story core) |
| Q3 | Dời "webhook vào" từ C04 sang C10? | **Có.** C04 không có đối tác để kiểm; C10 đã có webhook vào và connector giả lập | Giữ ở C04 (+1–2 story core, kiểm bằng webhook giả) |

## Bàn giao

- **6 story, đều `size:core`:** S01–S06 trong [stories.md](stories.md).
- Không cần UX (Q1 đã chốt). Cần **một ADR bổ sung** cho các điểm ở mục "Cổng kỹ thuật".
- Nghiệm thu bằng test tích hợp/hợp đồng và chạy thử trên máy: mời thành viên khi SMTP tắt rồi bật lại, xem email tới Mailpit.
