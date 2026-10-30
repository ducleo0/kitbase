# C04 · Sự kiện và việc nền: stories và tiêu chí nghiệm thu

> Trạng thái: **spec đã duyệt** (người dùng, 30/10/2026, [PR #77](https://github.com/ducleo0/kitbase/pull/77)) · PM · 30/10/2026 · Nguồn: `origin/main` tại `b09f75e`.
> Issue: S01 #81, S02 #82, S03 #83, S04 #84, S05 #85, S06 #86. Mọi story là **size:core** (đụng `packages/platform`, hàng đợi, dữ liệu workspace); QA core nghiệm thu.
> **Cổng đã qua:** người dùng duyệt spec (PR #77) và ADR-017 cho 8 điểm ở mục "Cổng kỹ thuật" của [brief](brief.md) (PR #79), cùng ngày 30/10/2026. Các tham chiếu "ADR bổ sung điểm N" trong story chỉ để truy vết.
> Q1–Q3 đã chốt 30/10/2026 theo phương án đề xuất ([brief](brief.md) mục "Câu hỏi cho người dùng"); không cần thêm story.
> **ADR bổ sung** là ADR-017 ([PR #79](https://github.com/ducleo0/kitbase/pull/79), đã duyệt 30/10/2026); "điểm N" ứng với mục N của ADR-017. Sửa 30/10/2026 theo góp ý Tech Lead trên PR #77: S01-2, S01-6, S02-11, S02-12, S03-4, S03-7, S03-8, S04-5, S04-7, S04-8, S05-2, S05-5, S06-2, S06-9.

## Thứ tự và cách kiểm

```mermaid
flowchart LR
  S01["S01 · Tiến trình nền, thử lại, hàng lỗi"] --> S02["S02 · Chuyển phát sự kiện"]
  S02 --> S03["S03 · Subscriber an toàn"]
  S03 --> S04["S04 · Giữ thứ tự"]
  S03 --> S06["S06 · Email mời gửi nền"]
  S01 --> S05["S05 · Việc theo lịch"]
```

- Kiểm bằng module fixture trung lập chỉ có trong test, đăng ký tại điểm ghép ứng dụng như C02. Không thêm module sản phẩm.
- Mọi test chạy trên Postgres thật (testcontainers). Số đo thời gian lấy trên môi trường test của CI/máy dev, không phải cam kết production.
- Không story nào gọi dịch vụ ngoài thật ngoài SMTP (Mailpit khi chạy máy, SMTP giả lập trong test).
- Agent: C04 không thêm công cụ agent. Subscriber chạy bằng actor hệ thống `subscriber:<id>`, không áp dụng bản nháp thay người dùng.

---

### C04-S01 · Tiến trình nền chạy việc có thử lại và hàng việc lỗi

**Là** đội vận hành Kitbase, **tôi muốn** một tiến trình nền chạy việc trên Postgres, tự thử lại khi lỗi tạm thời và giữ lại việc hết lượt thử **để** không việc nào âm thầm biến mất và các story sau có nền để dựng.

**Tiêu chí chấp nhận**

1. Given máy dev đã chạy migration, When chạy tiến trình nền bằng lệnh có trong hướng dẫn chạy máy (cùng lúc với `api`), Then tiến trình khởi động mà không tự tạo hay sửa schema lúc chạy; role lúc chạy không có quyền DDL.
2. Given một việc của nền tảng lỗi tạm thời ở lần chạy đầu, When lần thử lại sau thành công, Then việc hoàn tất đúng một lần; khoảng chờ giữa các lần thử tăng dần theo bộ tham số `internal` hoặc `external` của ADR-004 §7 (`external` trong SDK là bộ ADR-004 §7 gọi là `connector`; ADR bổ sung điểm 1).
3. Given việc lỗi hết số lần thử, When lần cuối thất bại, Then việc chuyển sang hàng việc lỗi và có một bản ghi việc lỗi gồm loại việc, workspace (nếu có), mã lỗi, số lần thử, thời điểm; không có tên, email, số điện thoại hay nội dung payload chứa dữ liệu cá nhân.
4. Given handler báo lỗi "không nên thử lại" (dữ liệu sai), When việc chạy, Then việc vào thẳng hàng việc lỗi, không thử lại.
5. Given tiến trình nền bị dừng đột ngột khi việc đang chạy, When khởi động lại, Then việc đó được chạy lại, không mất.
6. Given tiến trình nhận tín hiệu dừng bình thường, When còn việc đang chạy, Then nó ngừng nhận việc mới và chờ việc đang chạy xong tối đa 25 giây (ADR bổ sung điểm 6) rồi thoát; việc chưa xong được chạy lại như ca 5.
7. Given log của tiến trình nền trong các ca trên, When kiểm bằng dữ liệu fixture có tên/email/SĐT, Then log không chứa các giá trị đó (luật 6).

**Ngoài phạm vi:** bộ chuyển phát sự kiện (S02), lịch (S05), màn theo dõi hàng đợi, báo động ra kênh ngoài (C14).
**Phụ thuộc:** ADR-004 §7, ADR-003 (role, "Cần kiểm khi dựng"); ADR bổ sung điểm 5, 6. **Size:** core.

---

### C04-S02 · Chuyển phát sự kiện tới subscriber của module đang dùng

**Là** người viết module, **tôi muốn** khai subscriber trong manifest và nhận đúng sự kiện đã commit của workspace có module đó **để** thêm phản ứng sau thay đổi mà không sửa lõi.

**Tiêu chí chấp nhận**

1. Given module fixture active ở workspace A khai subscriber nghe sự kiện `X`, When một lệnh phát `X` và commit, Then đúng một việc được tạo cho subscriber đó và sự kiện được đánh dấu đã chuyển phát trong cùng một transaction; p95 từ commit tới lúc subscriber bắt đầu ≤ 1 giây khi worker đang chạy.
2. Given lệnh phát `X` rồi bị rollback (kể cả chạy thử), When bộ chuyển phát chạy, Then không có việc nào được tạo.
3. Given module của subscriber chưa cài hoặc đã tắt ở workspace A nhưng active ở B, When `X` phát ở A và ở B, Then chỉ B có việc; xử lý sự kiện của A theo ADR bổ sung điểm 2.
4. Given sự kiện không có subscriber nào, When chuyển phát, Then được đánh dấu đã chuyển phát, không tạo việc.
5. Given hai tiến trình nền cùng chạy, When có sự kiện mới, Then chỉ một bộ chuyển phát hoạt động, mỗi sự kiện chỉ sinh một việc cho mỗi subscriber; When tiến trình đang giữ vai chuyển phát bị dừng đột ngột, Then tiến trình còn lại tiếp quản trong ≤ 30 giây và không sự kiện nào bị bỏ hoặc nhân đôi.
6. Given tín hiệu đánh thức bị mất, When sự kiện commit, Then vẫn được chuyển phát trong ≤ 3 giây nhờ quét định kỳ.
7. Given hai transaction commit lệch thứ tự (sự kiện có id nhỏ hơn commit sau), When chuyển phát, Then cả hai đều được chuyển phát.
8. Given một lần commit phát 500 sự kiện, When chuyển phát, Then mọi sự kiện được chuyển phát đúng một lần trong ≤ 10 giây.
9. Given thêm module fixture có subscriber mới tại điểm ghép ứng dụng, When chạy bộ nghiệm thu, Then subscriber nhận sự kiện mà không sửa file nào trong `packages/platform`.
10. Given subscriber khai nghe sự kiện mà ADR bổ sung điểm 1 không cho phép, When kiểm manifest, Then bị từ chối và chỉ rõ subscriber cùng sự kiện sai.
11. Given module thường (không phải lõi) khai subscriber `kind: 'external'`, When kiểm manifest, Then bị từ chối và chỉ rõ subscriber sai (khung gọi ra ngoài tới C10 mới có).
12. Given manifest khai sự kiện có `version` khác 1, When kiểm manifest, Then bị từ chối và chỉ rõ sự kiện sai (chốt chặn cho tới khi làm nâng cấp payload).

**Ngoài phạm vi:** xử lý trong handler (S03), thứ tự (S04), phát lại sự kiện cũ, đẩy thời gian thực lên admin.
**Phụ thuộc:** C04-S01; ADR-004 §3, §4; ADR-016 (module active); ADR bổ sung điểm 1, 2, 4. **Size:** core.

---

### C04-S03 · Subscriber chạy đúng workspace, không trùng và ghi qua Lớp lệnh

**Là** chủ doanh nghiệp, **tôi muốn** mọi phản ứng nền chỉ đụng dữ liệu doanh nghiệp của tôi và không chạy hai lần **để** dữ liệu không bị lẫn hay nhân đôi.

**Tiêu chí chấp nhận**

1. Given việc của sự kiện thuộc workspace A, When handler chạy, Then nó chỉ đọc được dữ liệu của A; truy vấn dữ liệu của B trả rỗng.
2. Given việc mang workspace A nhưng trỏ tới sự kiện của B (test T6, ADR-003 §7), When chạy, Then lỗi không thử lại, không gọi handler, có bản ghi việc lỗi.
3. Given cùng một sự kiện được giao cho cùng subscriber hai lần, When cả hai chạy (kể cả song song), Then hiệu ứng chỉ xảy ra một lần.
4. Given handler cần đổi dữ liệu nghiệp vụ, When gọi lệnh, Then lệnh chạy qua Lớp lệnh với nguồn `{ kind: 'system', job: 'subscriber:<id>' }` và khoá chống trùng `<subscriber>:<eventId>`; nhật ký lệnh (C03-S06) hiện `subscriber:<id>`; ghi thẳng vào bảng nghiệp vụ bị chặn.
5. Given subscriber `internal` mà handler lỗi sau khi lệnh đã chạy, When transaction kết thúc, Then cả thay đổi lẫn dấu "đã xử lý" đều không được lưu và việc được thử lại.
6. Given tiến trình nền dừng đột ngột ngay sau khi handler ghi xong, When chạy lại, Then không có thay đổi thứ hai.
7. Given lệnh do subscriber gọi bị từ chối vì nguồn, quyền, hoặc vì lệnh không thuộc module của subscriber, module trong `dependsOn` của nó hay lõi, When chạy, Then việc vào hàng lỗi không thử lại và lần từ chối có trong nhật ký lệnh.
8. Given handler `internal` đã gọi một lô lệnh cho một sự kiện, When gọi lô lệnh thứ hai cho cùng sự kiện đó, Then việc lỗi không thử lại với mã `subscriber.multiple_batches`; không thay đổi nào của cả hai lô được lưu.

**Agent:** không có. Subscriber không phải agent và không duyệt bản nháp thay người dùng.
**Ngoài phạm vi:** giữ thứ tự (S04), gọi dịch vụ ngoài 3 bước (C10), nâng cấp payload giữa phiên bản.
**Phụ thuộc:** C04-S02; ADR-004 §5; ADR-002, ADR-003. **Size:** core.

---

### C04-S04 · Giữ thứ tự sự kiện theo bản ghi gốc

**Là** người viết module, **tôi muốn** khai subscriber `ordered` và nhận sự kiện của cùng một bản ghi đúng thứ tự **để** phản ứng sau không chạy trước phản ứng trước.

**Tiêu chí chấp nhận**

1. Given ba sự kiện số thứ tự 1, 2, 3 của cùng một bản ghi, When việc của sự kiện 2 tới trước 1, Then 2 chờ và chạy sau 1; handler thấy thứ tự 1, 2, 3.
2. Given sự kiện có số thứ tự ≤ số đã xử lý (cũ hoặc trùng), When tới, Then được đánh dấu xong, không gọi handler.
3. Given sự kiện của hai bản ghi khác nhau, When một bản ghi đang chờ, Then bản ghi kia vẫn chạy bình thường.
4. Given sự kiện 1 của bản ghi R rơi vào hàng việc lỗi, When sự kiện 2, 3 của R tới, Then chúng không chạy, có bản ghi cho đội biết R đang bị kẹt ở subscriber nào; bản ghi khác không bị ảnh hưởng.
5. Given R đang kẹt ở sự kiện 1, When đội chạy lệnh vận hành `pnpm ops:jobs retry <failureId> --reason <mã>` (thử lại) hoặc `pnpm ops:jobs skip <failureId> --reason <mã>` (bỏ qua; ADR bổ sung điểm 3), Then với thử lại: 1, 2, 3 chạy đúng thứ tự; với bỏ qua: handler không được gọi cho 1, còn 2, 3 chạy tiếp đúng thứ tự. Mỗi lần gỡ kẹt ghi vào bản ghi việc lỗi cách gỡ, người làm, thời điểm và mã lý do (nhật ký gỡ kẹt); thiếu người làm hoặc mã lý do không thuộc danh sách thì lệnh bị từ chối.
6. Given subscriber không khai `ordered`, When nhận sự kiện của cùng bản ghi, Then không bị chặn bởi thứ tự.
7. Given subscriber `ordered` chỉ nghe một phần loại sự kiện của bản ghi R (ví dụ nghe loại của sự kiện 1 và 3, không nghe loại của sự kiện 2), When các sự kiện 1, 2, 3 của R tới, Then subscriber xử lý 1 rồi 3, không chờ 2.
8. Given subscriber `ordered` của module M đã xử lý sự kiện 1 của R, When M bị tắt, R phát sự kiện 2 (kể cả khi việc của 2 đã xếp hàng trước lúc tắt), rồi M bật lại và R phát sự kiện 3, Then subscriber xử lý 3 không chờ 2 và handler không được gọi cho 2.

**Ngoài phạm vi:** màn gỡ kẹt cho Chủ; thứ tự giữa các bản ghi khác nhau.
**Phụ thuộc:** C04-S03; ADR-004 §1, §5 (phương án C3); ADR bổ sung điểm 3, 5. **Size:** core.

---

### C04-S05 · Việc theo lịch: dọn dữ liệu hết hạn và báo sự kiện chờ lâu

**Là** đội vận hành Kitbase, **tôi muốn** các việc định kỳ của nền tảng tự chạy **để** dữ liệu hạ tầng không phình mãi và đội biết khi sự kiện bị kẹt.

**Tiêu chí chấp nhận**

1. Given hai tiến trình nền cùng chạy, When tới giờ của một việc theo lịch, Then việc đó chạy đúng một lần cho khung giờ đó.
2. Given sự kiện đã chuyển phát quá 90 ngày, sự kiện chưa chuyển phát lâu hơn thế, dấu "đã xử lý" và khoá chống trùng của lệnh (ADR-002 §10) quá 30 ngày, bản ghi việc lỗi và cảnh báo đã giải quyết quá 90 ngày, việc đã xong quá hạn giữ của ADR-004 §11, When việc dọn hằng ngày chạy, Then chỉ xoá các dòng hết hạn; sự kiện **chưa chuyển phát** và việc lỗi/cảnh báo **chưa giải quyết** không bao giờ bị xoá; không dòng dữ liệu nghiệp vụ nào bị đụng.
3. Given sự kiện chưa chuyển phát cũ nhất đã chờ quá 1 phút, When việc kiểm mỗi phút chạy, Then có bản ghi cảnh báo cho đội gồm số sự kiện chờ và thời gian chờ lâu nhất, không có dữ liệu cá nhân. Given cùng một lần kẹt kéo dài, When việc kiểm chạy nhiều lần, Then không tạo cảnh báo mới mỗi phút; tần suất nhắc lại theo ADR.
4. Given việc theo lịch lỗi, When lỗi, Then được thử lại theo bộ `internal`; lần chạy kế tiếp vẫn diễn ra đúng lịch.
5. Given tiến trình nền tắt qua nhiều khung giờ, When bật lại, Then các khung đã lỡ không chạy dồn; lần chạy đúng lịch kế tiếp dọn đủ phần còn thiếu và báo đúng tình trạng sự kiện chờ hiện tại.
6. Given dữ liệu của nhiều workspace, When việc dọn chạy, Then chỉ dùng quyền và bảng ADR bổ sung điểm 4 cho phép; test chứng minh không đọc/ghi bảng nghiệp vụ.

**Ngoài phạm vi:** lịch do module/kit hoặc người dùng khai (N21), đối soát với đối tác (C10), gửi cảnh báo ra kênh ngoài (C14).
**Phụ thuộc:** C04-S01; ADR-004 §10, §11; ADR bổ sung điểm 4, 5. **Size:** core.

---

### C04-S06 · Email mời thành viên gửi nền và tự thử lại

**Là** Chủ, **tôi muốn** email mời tự được gửi lại khi hệ thống email lỗi tạm thời **để** tôi không phải tự bấm "Gửi lại" mỗi lần.

**Tiêu chí chấp nhận**

1. Given Chủ mời một email, When lệnh mời commit, Then yêu cầu trả về không chờ SMTP và email mời tới Mailpit trong ≤ 5 giây khi SMTP hoạt động.
2. Given SMTP lỗi tạm thời lúc mời (từ chối hoặc không kết nối được), When SMTP hoạt động lại trong thời gian thử lại, Then email mời tới mà Chủ không cần thao tác; người nhận chỉ nhận một email cho lần mời đó. (Email mời là "ít nhất một lần": nếu tiến trình chết sau khi SMTP đã nhận thư mà trước khi ghi dấu xử lý, người nhận có thể nhận thêm một thư cùng liên kết; chấp nhận theo ADR bổ sung điểm 7, không kiểm như lỗi.)
3. Given Chủ bấm "Gửi lại" trước khi email lần trước gửi được, When các việc chạy, Then chỉ email có liên kết mới nhất được gửi; email chứa liên kết đã chết không được gửi.
4. Given lời mời đã bị huỷ, đã hết hạn hoặc đã được nhận trước khi việc chạy, When việc chạy, Then không gửi email.
5. Given lệnh mời bị từ chối hoặc rollback, When kiểm, Then không có email nào được gửi.
6. Given hết lượt thử mà vẫn lỗi, When kết thúc, Then có bản ghi việc lỗi không chứa email hay token; lời mời vẫn ở nhóm "Lời mời đang chờ" như luồng C01 và Chủ bấm "Gửi lại" được (theo Q1).
7. Given trải nghiệm C01 đã duyệt, When mời và gửi lại thành công, Then chữ và màn giữ nguyên (`invite.sent`, `members.resent`); không thêm chữ mới ngoài `copy/vi.md`.
8. Given log của API và tiến trình nền trong các ca trên, When kiểm, Then không chứa email người được mời, email người mời hay token.
9. Given Chủ mời hoặc gửi lại lời mời, When lệnh trả kết quả, Then phản hồi không còn trường `emailFailed`; thông báo lỗi C2f/C3f chỉ hiện khi chính việc lưu lời mời lỗi, không hiện vì email.

**Agent:** không có; agent không được mời thành viên (ADR-006).
**Ngoài phạm vi:** trạng thái "chưa gửi được" trên màn thành viên (Q1 đã chốt không làm), email đăng nhập và thu hồi phiên gửi nền (Q2), dịch vụ email thật (C14).
**Phụ thuộc:** C04-S03; C01-S04; ADR-014 §6; ADR bổ sung điểm 7. **Size:** core.
