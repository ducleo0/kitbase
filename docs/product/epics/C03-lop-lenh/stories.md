# C03 · Lớp lệnh — stories và tiêu chí nghiệm thu

> Trạng thái: **chờ product owner duyệt** · PM · Nguồn: `origin/main` tại `1aa5a7742f68772a6bf5fea013f958acf46df45e`.
>
> Thứ tự ưu tiên: **S01 → S02 mở khóa C01 đợt 2**; S03–S06 hoàn thiện C03 và có thể chạy song song với C01 đợt 2/C02 theo roadmap. Mọi story C03 là `size:core` vì chạm `packages/platform`, transaction, quyền hoặc dữ liệu workspace.

## Thứ tự và phụ thuộc

```mermaid
flowchart LR
  S01["C03-S01 · Chạy lệnh trực tiếp"] --> S02["C03-S02 · Nhật ký và chặn ghi ngoài lệnh"]
  S02 --> C01["Mở khóa C01 đợt 2"]
  S02 --> S03["C03-S03 · Chạy thử và bản nháp"]
  S03 --> S04["C03-S04 · Duyệt và áp dụng bản nháp"]
  S02 --> S05["C03-S05 · Hoàn tác"]
  S02 --> S06["C03-S06 · Xem nhật ký"]
  S01 --> S05
  S03 --> S05
```

---

### C03-S01 · Chạy lô lệnh trực tiếp và ghi outbox

**Là** một phần lõi nền tảng, **tôi muốn** áp dụng một lô lệnh hợp lệ trong một transaction **để** mọi thay đổi có cùng một cửa thực thi an toàn và C01 có thể tạo workspace/thành viên qua hợp đồng thật.

**Tiêu chí chấp nhận**

1. Given lệnh có schema đầu vào và hợp đồng hợp lệ, When gọi lô bằng actor hợp lệ, Then hệ thống kiểm schema, nguồn và quyền trước khi chạy handler; thiếu khai báo bắt buộc thì không đăng ký được lệnh.
2. Given lô có nhiều lệnh, When mọi lệnh thành công, Then chúng cùng commit; When một lệnh bị `reject` hoặc lỗi nghiệp vụ, Then toàn bộ thay đổi của lô rollback.
3. Given lệnh đã commit thay đổi nghiệp vụ và phát sự kiện, When transaction hoàn tất, Then bản ghi outbox và thay đổi nghiệp vụ cùng commit; When transaction rollback, Then không còn bản ghi outbox của lô đó. `ctx.emit` không gọi dịch vụ ngoài.
4. Given handler cần khoá bản ghi, sinh ID lặp lại được hoặc từ chối có mã lý do, When dùng `ctx.lock`, `ctx.newId` hoặc `ctx.reject`, Then thao tác nằm trong cùng transaction và lý do từ chối có kiểu, không làm rò chi tiết nội bộ.
5. Given yêu cầu có khoá chống trùng mới, When gửi lại cùng khoá và cùng nội dung, Then trả kết quả lần đầu mà không chạy handler lần nữa. Given cùng khoá nhưng nội dung khác, Then từ chối xung đột và không đổi dữ liệu.
6. Given actor thiếu một khoá trong `actor.permissions`, When gọi lệnh, Then lệnh bị từ chối trước khi handler ghi dữ liệu. Quyền được đọc từ actor của request hiện tại; client không thể tự truyền actor hoặc tập quyền.
7. Given lệnh `permission: 'account'`, When gọi qua endpoint lệnh chung trong workspace, Then bị từ chối; chỉ lối vào riêng được phép chuyển loại lệnh này tới bus.
8. Given lệnh dành riêng cho người dùng, When được gọi dưới ngữ cảnh agent, Then không có đường áp dụng trực tiếp từ agent.
9. Given handler cố gọi HTTP, gửi email, gọi LLM hoặc connector, Then các thao tác đó không được thực hiện trong transaction lệnh.

**Agent:** có thể đề xuất lệnh để xem trước khi được cấp luồng dry-run; không có khả năng áp dụng.
**Ngoài phạm vi:** bản nháp/duyệt, trigger nhật ký trên bảng nghiệp vụ, hoàn tác, worker chuyển phát outbox.
**Phụ thuộc:** C01-S00, C01-S01; ADR-002, ADR-003, ADR-014, ADR-015. **Size:** core.

---

### C03-S02 · Ghi nhật ký và chặn ghi ngoài lệnh

**Là** chủ doanh nghiệp, **tôi muốn** mỗi lần chạy và mỗi dòng dữ liệu thay đổi được ghi lại **để** biết ai đã làm gì và ngăn các đường ghi bỏ qua Lớp lệnh.

**Tiêu chí chấp nhận**

1. Given một lô được áp dụng, When transaction commit, Then có một `command_run` và các `command_run_item` tương ứng, gắn actor, nguồn, trạng thái và lệnh cha/thứ tự khi có lệnh lồng.
2. Given lệnh insert/update/delete một dòng nghiệp vụ, When transaction commit, Then `audit_change` ghi bảng, ID dòng, loại thao tác và chỉ các cột đổi trước/sau. Không tạo bản ghi audit nếu transaction rollback.
3. Given transaction đổi dữ liệu trên bảng đã đăng ký mà không có mã lệnh, When ghi, Then database từ chối và không lưu thay đổi.
4. Given bảng nghiệp vụ mới được đăng ký, When hàm đăng ký chạy, Then bật và ép RLS, áp chính sách phân tách workspace, gắn trigger audit và trigger bắt buộc có lệnh.
5. Given bảng nghiệp vụ có `workspace_id`, When đăng ký, Then định danh dòng và policy dùng `workspace_id`; Given `identity.workspace` được phân tách theo `id`, When đăng ký với cấu hình cột `id`, Then truy vấn/ghi chỉ thấy và chỉ sửa workspace có ID khớp ngữ cảnh.
6. Given actor không có quyền gọi lệnh ghi, When bị từ chối, Then không đổi dữ liệu và vẫn có bản ghi lần chạy `rejected` được lưu trong transaction độc lập.
7. Given bảng nghiệp vụ được tạo nhưng không đăng ký, thiếu RLS hoặc thiếu một trigger bắt buộc, When CI quét catalog, Then kiểm tra thất bại và chỉ rõ bảng/điều kiện thiếu.
8. Given input, output hoặc thay đổi có thể chứa dữ liệu cá nhân, When lưu nhật ký, Then không ghi token, bí mật xác thực hoặc trường không cần thiết; transaction của workspace A không đọc được nhật ký workspace B.

**Agent:** không cần dùng nhật ký; log phục vụ kiểm tra và truy vấn của người dùng.
**Ngoài phạm vi:** truy vấn nhật ký hợp nhất sự kiện webhook, hàng đợi, gửi ra ngoài; xuất nhật ký tuỳ chỉnh.
**Phụ thuộc:** C03-S01; ADR-002 §7, ADR-003, ADR-015. Hoàn tất story này mở khóa C01 đợt 2. **Size:** core.

---

### C03-S03 · Chạy thử thành bản nháp có thể xem

**Là** chủ doanh nghiệp, **tôi muốn** xem trước toàn bộ kết quả của một lô trước khi duyệt **để** biết dữ liệu nào, sự kiện nào và hiệu ứng nào sẽ phát sinh.

**Tiêu chí chấp nhận**

1. Given lô lệnh hợp lệ, When yêu cầu chạy thử, Then handler chạy trong transaction rồi rollback toàn bộ dữ liệu nghiệp vụ, đồng thời trả bản xem trước gồm kết quả từng lệnh, thay đổi trước/sau, sự kiện dự kiến và lệnh không hoàn tác được.
2. Given lệnh cần sinh ID, When chạy thử và sau đó chạy lại cùng bản nháp, Then `ctx.newId()` cấp lại đúng các ID đã lưu theo cùng thứ tự.
3. Given bản xem trước được tạo, When lưu ChangeSet, Then có trạng thái chờ duyệt, workspace, dấu vân tay, phân bổ ID và hạn dùng 7 ngày.
4. Given lệnh bị từ chối nghiệp vụ hoặc quyền, When chạy thử, Then không tạo thay đổi nghiệp vụ; bản xem trước nêu mã lý do có thể hiển thị cho người dùng.
5. Given handler khai báo hiệu ứng ngoài, When chạy thử, Then bản xem trước mô tả loại hiệu ứng và việc không thể hoàn tác; không gửi yêu cầu ra dịch vụ ngoài.
6. Given dữ liệu chạy thử workspace A, When người ở workspace B đoán ID ChangeSet, Then không xem hoặc sửa được bản nháp đó.

**Agent:** chỉ có thể gọi chạy thử; không thể áp dụng bản nháp.
**Ngoài phạm vi:** UI biên tập bản nháp của agent; chạy worker hoặc gửi hiệu ứng ngoài.
**Phụ thuộc:** C03-S01, C03-S02. **Size:** core.

---

### C03-S04 · Duyệt và áp dụng bản nháp

**Là** người có quyền trong workspace, **tôi muốn** áp dụng đúng bản nháp mình đã xem **để** dữ liệu thay đổi mà không bị áp nhầm kết quả đã cũ.

**Tiêu chí chấp nhận**

1. Given ChangeSet còn hạn và người duyệt có quyền hiện tại cho mọi lệnh cấp trên cùng, When duyệt, Then lô được chạy lại trên dữ liệu mới nhất với các ID đã cấp và chỉ commit khi dấu vân tay trùng.
2. Given dữ liệu hoặc hiệu ứng dự kiến đã đổi, When duyệt, Then không commit, ChangeSet cũ thành `superseded`, bản nháp mới được lưu và kết quả yêu cầu duyệt lại.
3. Given quyền người duyệt đã bị thu hồi sau lúc tạo bản nháp, When duyệt, Then từ chối mà không ghi nghiệp vụ; lần từ chối vì quyền được ghi nhật ký.
4. Given ChangeSet đã hết hạn, bị áp dụng hoặc bị thay thế, When duyệt lại, Then từ chối rõ trạng thái và không chạy lệnh.
5. Given cùng ChangeSet được gửi duyệt lặp lại, When yêu cầu đến lần nữa, Then trả kết quả cũ, không áp dụng hai lần.
6. Given một lệnh trong bản nháp bị từ chối khi chạy lại, When duyệt, Then toàn bộ transaction rollback và trả lý do; không để lại các lệnh chạy trước đó.
7. Given ChangeSet đang chờ duyệt, When người tạo bản nháp hoặc Chủ bỏ bản nháp, Then ChangeSet chuyển sang `discarded`, không đổi dữ liệu nghiệp vụ và không thể duyệt lại.
8. Given ChangeSet không còn ở trạng thái chờ duyệt hoặc người gọi không phải người tạo bản nháp/Chủ, When gọi bỏ, Then từ chối và giữ nguyên trạng thái cùng dữ liệu.

**Agent:** không thể duyệt, bỏ hoặc áp dụng thay người.
**Ngoài phạm vi:** tự duyệt theo luật, duyệt hàng loạt nhiều ChangeSet.
**Phụ thuộc:** C03-S03; kiểm quyền và nhật ký từ C03-S01/S02. **Size:** core.

---

### C03-S05 · Hoàn tác lần chạy có thể đảo ngược

**Là** chủ doanh nghiệp, **tôi muốn** hoàn tác một lần chạy khi dữ liệu chưa bị sửa tiếp **để** sửa lỗi mà vẫn giữ đúng quy tắc nghiệp vụ.

**Tiêu chí chấp nhận**

1. Given lần chạy gốc khai báo lệnh ngược cho mọi lệnh, When yêu cầu hoàn tác, Then hệ thống tạo bản nháp lệnh ngược theo thứ tự ngược và yêu cầu người có quyền duyệt.
2. Given dòng dữ liệu hiện tại vẫn khớp giá trị sau của lần chạy gốc, When chạy lệnh ngược, Then thay đổi trở về trạng thái trước qua Lớp lệnh, có nhật ký và phát sự kiện mới.
3. Given một dòng đã bị sửa tiếp, When hoàn tác, Then từ chối do xung đột, nêu dữ liệu không còn khớp và không ghi đè.
4. Given lệnh gốc khai báo `inverse: none`, When yêu cầu hoàn tác, Then không cho chạy và trả lý do khai báo cho người dùng.
5. Given lần chạy gốc có hiệu ứng ngoài, When hiển thị bản nháp hoàn tác, Then cảnh báo hiệu ứng đã xảy ra không tự được thu hồi.
6. Given hoàn tác đã thành công, When xem lần chạy gốc, Then nhật ký liên kết trạng thái hoàn tác; gửi lại cùng yêu cầu hoàn tác không tạo thay đổi lần hai.

**Agent:** có thể đề xuất hoàn tác dưới dạng bản nháp; không thể duyệt.
**Ngoài phạm vi:** tự bù trừ hiệu ứng bên ngoài; hoàn tác vượt qua xung đột dữ liệu.
**Phụ thuộc:** C03-S01, C03-S02, C03-S03. **Size:** core.

---

### C03-S06 · Xem nhật ký lệnh của workspace

**Là** chủ doanh nghiệp, **tôi muốn** xem các lần chạy lệnh và thay đổi đã ghi **để** kiểm tra ai làm gì và mở lại bản nháp/lần chạy liên quan khi cần.

**Tiêu chí chấp nhận**

1. Given người dùng có quyền xem nhật ký trong workspace, When mở lịch sử, Then thấy lần chạy mới nhất trước với thời gian, actor, nguồn, trạng thái và mã lý do nếu bị từ chối.
2. Given lần chạy có thay đổi dữ liệu, When mở chi tiết, Then thấy thực thể, thao tác và các trường đã đổi trước/sau; không hiển thị bí mật hoặc trường bị đánh dấu không được lưu.
3. Given lần chạy có ChangeSet hoặc lần hoàn tác liên quan, When mở chi tiết, Then có thể đi tới bản nháp hoặc lần chạy liên quan còn được phép truy cập.
4. Given workspace chưa có lần chạy, When mở lịch sử, Then trạng thái rỗng giải thích chưa có hoạt động.
5. Given người dùng không thuộc workspace hoặc không có quyền xem nhật ký, When gọi API trực tiếp bằng ID workspace khác, Then không trả dữ liệu của workspace đó.
6. Given nhật ký của workspace chứa nhiều lần chạy hơn một trang, When tải tiếp, Then không lặp hoặc bỏ sót mục giữa các trang trong cùng thứ tự sắp xếp.

**Agent:** không có công cụ đọc nhật ký độc lập trong story này; agent chỉ nhận kết quả từ các hợp đồng được cấp ở epic khác.
**Ngoài phạm vi:** nhật ký webhook, sự kiện được chuyển phát, email và việc nền (C04); xuất Excel, lọc báo cáo nâng cao.
**Phụ thuộc:** C03-S02; truy vấn tối thiểu thuộc C03, có thể dùng lại khi C05 xây lớp truy vấn và admin tự sinh. **Size:** core.
