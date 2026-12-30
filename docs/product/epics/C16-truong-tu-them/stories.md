# C16 · Trường do doanh nghiệp tự thêm: stories và tiêu chí nghiệm thu

> Trạng thái: **phạm vi đã duyệt** (product owner, 24/12/2026, #232) · PM · 24/12/2026 · Nguồn: [brief](brief.md), ADR-021, ADR-025, [flows/C05.md](../../../design/flows/C05.md) T13–T31.
> **10 story:** 8 `size:core` (S01–S04 lõi, S05a `id` trường + truy vấn trường, S06 tiền, S07 Relation, S09 lệnh đổi thứ tự), 2 `size:routine` (S05, S08). Không cần UX hay ADR thêm: thiết kế và chữ đã duyệt ở PR #234, kỹ thuật ở ADR-021, ADR-025.
> **Issue (24/12/2026):** S01 #265, S02 #266, S03 #267, S04 #268, S05 #269, S06 #270, S07 #271, S08 #272, S09 #273. S01 `status:ready`, còn lại `status:draft` tới khi story đứng trước merge.
> **25/12/2026:** thêm S05a #328, tách từ S05 theo quyết định Tech Lead trên #269 (làm rõ ADR-021, PR #329). S05 AC3, AC6 và S09 phụ thuộc S05a.
> **25/12/2026 (sau soát trước S06–S09):** theo quyết định người dùng nhóm D ([comment trên PR #334](https://github.com/ducleo0/kitbase/pull/334)): S06 phụ thuộc thêm S05a (Tạo lựa chọn cần `id` của trường, #270); S08 ca 5 viết lại theo luật URL của ADR-025 §4 (làm rõ 25/12/2026, áp ADR-024 §5): chữ gõ tay không lên URL (C2).
> **29/12/2026 (soát sẵn sàng S07–S09; S01–S06, S05a đã merge):** S07 thêm giới hạn 20 bản ghi (C1, duyệt trên PR #334), ca không có quyền xem loại dữ liệu đích, và ghi rõ điện thoại mở trang chi tiết. S08 phụ thuộc thêm S07 (lọc Relation dùng lại ô chọn của S07). S09 đổi sang `size:core` vì cần lệnh lõi đổi thứ tự trường, và phụ thuộc phần làm rõ ADR-021 §6 (Tech Lead). Thứ tự với K01 ở mục "Thứ tự làm S07–S09".

## Thứ tự (ADR-025 §5)

```mermaid
flowchart LR
  S01["S01 · Định nghĩa trường, lệnh, quyền"] --> S02["S02 · Ghi giá trị 13 kiểu, Liên hệ + Công việc"]
  S02 --> S03["S03 · Đọc, lọc, sắp"]
  S02 & S03 --> S04["S04 · Relation (lõi)"]
  S01 --> S05a["S05a · id trường, truy vấn trường"]
  S03 & S05a --> S05["S05 · Thêm cột, form trường"]
  S03 & S05a --> S06["S06 · Hiện và sửa trên ô 13 kiểu"]
  S04 & S06 --> S07["S07 · Relation trên admin"]
  S06 & S07 --> S08["S08 · Lọc, sắp trên admin"]
  S05 & S05a --> S09["S09 · Trang Trường dữ liệu, điện thoại"]
```

### Thứ tự làm S07–S09 (29/12/2026)

Mỗi vùng code chỉ một Dev. S07 và S08 sửa cùng form, trang chi tiết và danh sách admin với K01-S06 (#245), K01-P7 (#366), K01-P8 (#367).

1. **S09** chạy song song K01-S06 được, ngay khi phần làm rõ ADR-021 §6 đã merge; xong trước khi K01-P7 sửa trang danh sách, không kịp thì làm sau P7.
2. K01-S06 → K01-P7 → **S07** → **S08** → K01-P8. P7 đi trước S07 vì đang chặn bảy story K01. S07, S08 chạy song song các story K01 chỉ sửa module (từ K01-S07 trở đi), miễn story đó không sửa `apps/admin/src`.
3. **S08 và K01-P8 không làm trùng:** S08 làm khung Lọc theo kiểu trường và cách ghi điều kiện lên URL; P8 chỉ thêm khoảng ngày cho cột `date`, `datetime` do module khai (ADR-026 §9.2). Trường tự thêm kiểu Date, Date and Time vẫn chỉ lọc Trống, Có giá trị (ADR-025 §2).

Mọi story kiểm chung: workspace A không thấy trường hay giá trị của B (RLS, test A↔B); Nhân viên không thêm, sửa, lưu trữ trường (quyền `owner_only`), vẫn nhập giá trị nếu có quyền sửa bản ghi; mọi thao tác có nhật ký và hoàn tác; nhãn trường là dữ liệu của doanh nghiệp, không phải khoá chữ; log không chứa giá trị của trường đánh dấu dữ liệu cá nhân; chữ giao diện lấy từ `docs/design/copy/vi.md`; giao diện không dùng dấu ` · ` (C05 T32).

---

### C16-S01 · Định nghĩa trường: thêm, sửa, lưu trữ, khôi phục

**Là** Chủ, **tôi muốn** tạo trường mới cho một loại dữ liệu (ví dụ "Ngày sinh" cho Liên hệ) **để** ghi thông tin riêng của doanh nghiệp mình.

**Tiêu chí chấp nhận**

1. Given Chủ, When tạo trường cho `contacts.contact` với nhãn, kiểu (14 kiểu ADR-025 §2), có/không dữ liệu cá nhân, Then trường active, có `key` sinh từ nhãn (bỏ dấu, thêm hậu tố khi trùng), bất biến; có nhật ký, sự kiện; giá trị `scale` bắt buộc với Number, lựa chọn bắt buộc với Select/Multi-select, `target` và `multiple` bắt buộc với Relation (ràng buộc ADR-025 §1).
2. Given trường, When sửa nhãn, vị trí, dữ liệu cá nhân, thêm/đổi nhãn/màu/ẩn lựa chọn, Then lưu; When đổi kiểu, `scale`, `target`, `multiple` hoặc xoá lựa chọn, Then bị từ chối.
3. Given 30 trường active cho một loại dữ liệu, When tạo hoặc khôi phục thêm, Then bị từ chối với lỗi giới hạn.
4. Given lưu trữ trường, When đọc bản ghi, Then trường không còn trong metadata, đọc, ghi; giá trị cũ còn trong bản ghi; khôi phục thì thấy lại nguyên giá trị.
5. Given nhãn rỗng, > 80 ký tự, Select không có lựa chọn, hai lựa chọn trùng tên, `entity` không khai `custom` hoặc module tắt, When gọi, Then bị từ chối theo trường.
6. Given Nhân viên, When gọi bất kỳ lệnh nào trong bốn lệnh, Then bị từ chối; kit không cấp được quyền này.
7. Given hoàn tác tạo trường, Then trường bị lưu trữ; hoàn tác sửa, Then về giá trị snapshot; bản ghi đã sửa tiếp thì từ chối vì xung đột.

**Agent:** bốn lệnh `agent: propose` (agent đề xuất thêm trường làm ở C12).
**Ngoài phạm vi:** ghi giá trị (S02), Relation lõi (S04), màn (S05, S09).
**Phụ thuộc:** ADR-021 §1, §6, §7; ADR-025 §1, §5 bước 1. **Size:** core.

---

### C16-S02 · Ghi giá trị 13 kiểu; Liên hệ và Công việc bật trường tự thêm

**Là** Chủ hoặc Nhân viên có quyền sửa bản ghi, **tôi muốn** nhập giá trị cho trường tự thêm khi tạo hoặc sửa liên hệ, việc **để** dùng thông tin đó hằng ngày.

**Tiêu chí chấp nhận**

1. Given Liên hệ và Công việc khai `custom` (manifest 1.3), When tạo hoặc sửa với `custom: { key: giá trị }`, Then giá trị lưu đúng dạng ADR-025 §2 cho Text, Long text, Number, Currency, Boolean, Date, Date and Time, Select, Multi-select, Phone, Email, Link, Rating.
2. Given giá trị sai kiểu (Number thừa chữ số thập phân, Currency không nguyên, Date and Time không múi giờ, Link `ftp:` hoặc có `user:pass@`, Rating 6, Multi-select > 20 mục hoặc lựa chọn đã ẩn mới thêm), When ghi, Then bị từ chối với `platform.custom_field.invalid_<kind>` gắn `custom.<key>`, không ghi gì.
3. Given trống, `null`, mảng rỗng hoặc Boolean `false`, When ghi, Then xoá khoá khỏi bản ghi.
4. Given trường lưu trữ hoặc key lạ, When ghi, Then bị từ chối; bản ghi cũ có giá trị đó không bị xoá.
5. Given hoàn tác một lần sửa có đổi `custom`, Then về đúng giá trị cũ.
6. Given trường đánh dấu dữ liệu cá nhân, When chạy mọi ca trên, Then log và payload sự kiện không chứa giá trị.
7. Given nâng phiên bản module, When migration chạy, Then không động tới giá trị `custom` (ADR-021 §8).

**Agent:** lệnh tạo/sửa liên hệ, việc nhận `custom` qua công cụ đã có.
**Ngoài phạm vi:** Relation (S04).
**Phụ thuộc:** S01; ADR-025 §5 bước 2, 4. **Size:** core.

---

### C16-S03 · Đọc, lọc và sắp theo trường tự thêm

**Là** người dùng, **tôi muốn** lọc và sắp danh sách theo trường tự thêm **để** tìm đúng nhóm khách hay việc mình cần.

**Tiêu chí chấp nhận**

1. Given truy vấn danh sách và chi tiết, When đọc, Then có giá trị trường tự thêm và metadata `customFields` (nhãn, kiểu, `scale`, `multiple`, `target`, lựa chọn có màu, dữ liệu cá nhân); `schemaHash` đổi khi định nghĩa đổi.
2. Given lọc theo bảng ADR-025 §2 (`eq`, `in`, `isNull` tuỳ kiểu; Boolean `eq: false` = không có khoá; Multi-select `in` khớp khi có ít nhất một), When gọi, Then đúng; toán tử không hợp kiểu bị từ chối.
3. Given sắp theo ADR-025 §7 (Text theo thứ tự tiếng Việt, Number, Currency, Rating theo số, Date, Date and Time theo thời gian, Select theo thứ tự lựa chọn, Boolean), When gọi kèm Xem thêm qua nhiều trang, Then không trùng không sót; ô trống luôn cuối; Long text, Multi-select, Relation, Phone, Email, Link không sắp được.
4. Given fixture ADR-009 (50.000 dòng một workspace), When đo bằng câu SQL thật của bộ chạy dưới vai `kitbase_app` (RLS bật), Then p95 lọc và sắp theo trường tự thêm < 300 ms, gồm ca lọc khớp rất ít dòng và ca `isNull` không khớp dòng nào; số đo ghi vào PR. Lọc không dùng GIN dưới RLS; thiết kế an toàn tới 200.000 dòng một workspace trên một bảng có trường tự thêm, quá ngưỡng thì xem lại (làm rõ ADR-021, ADR-025 ngày 25/12/2026, #267, PR #319).
5. Given trường lưu trữ, When lọc hoặc sắp theo nó, Then bị từ chối với lỗi rõ để admin bỏ điều kiện.

**Agent:** công cụ đọc sinh từ metadata (ADR-021 §9), thấy trường tự thêm.
**Ngoài phạm vi:** tìm `q` theo trường tự thêm (ADR-021 §5).
**Phụ thuộc:** S01, S02; ADR-025 §5 bước 3, §7. **Size:** core.

---

### C16-S04 · Relation: liên kết tới bản ghi khác (lõi)

**Là** Chủ, **tôi muốn** một trường liên kết liên hệ hoặc việc với một hay nhiều bản ghi khác (ví dụ "Người giới thiệu" là một liên hệ) **để** nối thông tin không phải nhập lại.

**Tiêu chí chấp nhận**

1. Given Liên hệ và Công việc khai `relationTarget` (có `resolve`, trigger đăng ký), When tạo trường Relation trỏ `contacts.contact` một hoặc nhiều, Then được; trỏ bảng không khai `relationTarget` hoặc module tắt thì bị từ chối.
2. Given ghi id của workspace khác, đã xoá, hoặc Nhân viên không có quyền xem Liên hệ, When gắn, Then `platform.custom_field.relation_unavailable`, không lộ id hay tên.
3. Given đích còn được liên kết (kể cả từ trường đã lưu trữ hoặc module nguồn đang tắt), When hoàn tác tạo đích, Then bị từ chối, nêu loại dữ liệu đang liên kết; liên kết tới chính mình không chặn.
4. Given hai kết nối chen nhau trên Postgres thật (gắn giữ khoá / xoá chờ, và ngược lại), When chạy, Then không còn giá trị nào trỏ tới id đã xoá; `DELETE` thẳng bị trigger chặn thành `command.reference_conflict`.
5. Given hoàn tác một lần sửa sẽ gắn lại tới đích đã bị xoá hoặc mất quyền, Then bị từ chối; hoàn tác chỉ bỏ liên kết thì qua.
6. Given module đích tắt, When đọc, Then trường ẩn, ghi bị từ chối; bật lại thấy nguyên giá trị.
7. Given đọc, When đích không xem được, Then `refs` trả `hidden: true`, không lộ tiêu đề; `referencing_entities` p95 < 150 ms với 30 trường Relation trỏ cùng bảng (người dùng duyệt 26/12/2026, thay 50 ms; lý do ở ADR-025 §6).

**Agent:** agent đọc được tiêu đề bản ghi đích qua `refs` trong quyền người đang chat.
**Ngoài phạm vi:** Relation tới thành viên (ADR-025 Q1), danh sách "Được liên kết từ" (Q3).
**Phụ thuộc:** S02, S03; ADR-025 §3, §5 bước 5, §6. **Size:** core.

---

### C16-S05 · Thêm cột từ bảng và form trường

**Là** Chủ dùng máy tính, **tôi muốn** bấm "+" cuối hàng tiêu đề để thêm cột với kiểu dữ liệu có sẵn **để** thêm thông tin mới ngay khi đang xem bảng.

**Tiêu chí chấp nhận**

1. Given Chủ từ 768px, When bấm ô "+" (hoặc phím: lên hàng tiêu đề, End), Then danh sách 14 kiểu có ô tìm, icon + tên tiếng Anh theo thứ tự T20, không có dòng giải thích.
2. Given chọn kiểu, When điền form (T13, T21, T31): tên trường, lựa chọn có màu cho Select/Multi-select, số chữ số thập phân 0–4 kèm ví dụ cho Number, ứng dụng đích và Một/Nhiều cho Relation, câu hỏi dữ liệu cá nhân (mặc định Có cho Phone, Email), "n/30", Then **Thêm trường** tạo trường; cột mới ở cuối bảng, focus lên tiêu đề, toast + Hoàn tác (= lưu trữ).
3. Given menu tiêu đề cột của trường tự thêm, When Chủ chọn **Sửa trường**, Then form T15 không đổi được kiểu, `scale`, đích, Một/Nhiều (có câu khoá); ẩn/hiện lựa chọn; **Lưu trữ trường** không hỏi lại, toast + Hoàn tác (T16).
4. Given thiếu tên, > 80 ký tự, Select không có lựa chọn, đủ 30 trường, mất mạng, hết phiên, When lưu, Then đúng bảng "Nhánh lỗi, quyền vòng 2" của flow; form không đóng khi bấm ra ngoài.
5. Given Nhân viên, When xem bảng, Then không có ô "+", không có Sửa/Lưu trữ trường; menu Cột không có Thêm trường.
6. Given trường bị lưu trữ khi đang lọc hoặc sắp theo nó, Then bỏ điều kiện đó, danh sách tải lại.

**Agent:** không thêm.
**Ngoài phạm vi:** quản lý dưới 768px (S09).
**Phụ thuộc:** S03, S05a (AC3, AC6 dùng `id` của trường; AC1, AC2, AC4, AC5 làm trước được), C05-S15; flow C05 T13–T16, T20, T21, T31. **Size:** routine.

---

### C16-S05a · `id` của trường trong metadata và truy vấn danh sách trường (gồm đã lưu trữ)

**Là** Chủ, **tôi muốn** admin biết `id` của từng trường tự thêm và thấy được trường đã lưu trữ **để** sửa, lưu trữ trường từ menu tiêu đề cột (S05) và khôi phục trường ở trang Trường dữ liệu (S09).

Tách từ S05 (#269) theo quyết định Tech Lead: làm rõ ADR-021 ngày 25/12/2026 (PR #329), không cần UX, không cần ADR mới. Issue #328.

**Tiêu chí chấp nhận**

1. Given workspace có trường active, When gọi `platform.get_workspace_schema`, Then mỗi phần tử `modules[].customFields[entity]` có `id` = `platform.custom_field.id`; metadata trường của SDK và registry có `id`; điều kiện xem không đổi (ai đọc được danh sách thực thể); `schemaHash` vẫn đổi khi định nghĩa đổi.
2. Given Chủ, When gọi `platform.list_custom_fields` với `{ entity }`, Then nhận `{ fields }` gồm trường active (theo `position`, `key`) rồi trường `archived` (theo `key`), mỗi phần tử có các trường như metadata + `id` + `status`; `kind` lạ bị bỏ qua (ADR-021 §8.4); RLS bật.
3. Given `entity` không khai `custom`, không tồn tại, hoặc module đang tắt, When gọi, Then `query.invalid_input` (cùng quy tắc lệnh ADR-021 §6).
4. Given Nhân viên (không có `platform.manage_custom_fields`), When gọi `platform.list_custom_fields`, Then bị từ chối quyền; `get_workspace_schema` vẫn trả `id` của trường active cho Nhân viên đọc được thực thể.
5. Given hai workspace A, B, When A gọi, Then không thấy trường của B (test A↔B); log không chứa nhãn trường.
6. CHANGELOG của registry (`packages/platform`) và SDK ghi: thêm `id` vào metadata (cộng thêm, `schemaHash` đổi một lần khi nâng cấp) và truy vấn mới.

**Agent:** `id` có trong metadata để agent đề xuất `update_custom_field`/`archive_custom_field`; agent dùng truy vấn mới trong quyền của người đang chat.
**Ngoài phạm vi:** migration, lệnh hay sự kiện mới; đổi input của bốn lệnh quản lý trường; màn (S05, S09). Chi tiết kỹ thuật ở #328.
**Phụ thuộc:** S01; ADR-021 §1, §6, §8.4 và mục "Làm rõ" 25/12/2026. **Chặn:** S05 AC3, AC6; S09 khối "Đã lưu trữ". **Size:** core (đổi hợp đồng metadata, thêm truy vấn công khai ở `packages/platform`).

---

### C16-S06 · Hiện và sửa trên ô 13 kiểu

**Là** người dùng, **tôi muốn** mỗi kiểu trường hiện đúng định dạng và sửa được ngay trên ô **để** nhập nhanh mà không sai định dạng.

**Tiêu chí chấp nhận**

1. Given mỗi kiểu, When hiện trên bảng, panel, trang chi tiết, Then đúng bảng "Hiện và sửa theo kiểu" của flow và T22–T26: Number theo số chữ số thập phân, dấu phẩy thập phân, căn phải; Currency `1.250.000 ₫`; Boolean ô vuông + Có/Không; Date `22/10/2026`; Date and Time `22/10/2026 14:30` giờ Việt Nam; Select nhãn chấm màu; Multi-select nhiều nhãn; Link tên miền rút gọn mở tab mới (`noopener noreferrer nofollow`); Rating 1–5 sao.
2. Given sửa trên ô (≥768) và form (mọi khổ), When nhập, Then đúng hành vi T22–T26 (Multi-select có tìm và **Tạo lựa chọn** chỉ cho Chủ; Boolean bấm là lưu; Link tự thêm `https://`; Rating 5…1 + Bỏ chọn, điện thoại 5 nút 44px).
3. Given gõ sai (`admin.invalid_number`, `admin.invalid_decimals`, `admin.invalid_whole`, `admin.invalid_money`, `admin.invalid_link`), When lưu, Then lỗi tại ô, không gửi, chữ đã gõ còn.
4. Given Currency gõ `1250000` hoặc `1.250.000`, When lưu, Then gửi số nguyên 1250000.
5. Given lưu một ô trường tự thêm, When gửi, Then một lệnh sửa với `{ id, custom: { key: giá trị } }` (ADR-025 §4), toast + Hoàn tác.
6. Given trường có lựa chọn đã ẩn, When xem bản ghi cũ, Then hiện "{tên} (đã ẩn)", không chọn mới được.

**Agent:** không thêm.
**Ngoài phạm vi:** Relation (S07).
**Phụ thuộc:** S03, **S05a** (#328: "Tạo lựa chọn" ở ca 2 gọi `platform.update_custom_field`, cần `id` của trường), C05-S18; flow C05 vòng 2–4. **Size:** core (tiền).

---

### C16-S07 · Relation trên admin: chip và chọn bản ghi

**Là** người dùng, **tôi muốn** thấy bản ghi liên kết dưới dạng chip bấm được và chọn một hay nhiều bản ghi **để** đi qua lại giữa các bản ghi liên quan.

**Tiêu chí chấp nhận**

1. Given trường Relation, When hiện, Then chip bản ghi đích (nhiều bản ghi thì nhiều chip, tràn thì cắt) (T27).
2. Given sửa trên ô (từ 768px) hoặc trong form tạo, sửa (mọi khổ), When mở, Then trường một bản ghi là danh sách có tìm + Bỏ chọn (picker C05-S10); trường nhiều bản ghi là lớp nổi chọn nhiều như Multi-select, không có Tạo. Bản ghi đã chọn vẫn còn khi đổi từ khoá tìm. Given đã chọn 20 bản ghi, Then các mục chưa chọn không chọn được và có câu `admin.multi_max`; bỏ bớt một mục thì chọn lại được (C1).
3. Given panel, trang chi tiết, điện thoại, When bấm chip, Then từ 768px mở xem nhanh bản ghi đích, điện thoại mở trang chi tiết bản ghi đích; nút bút chì "Sửa {field}" cạnh chip.
4. Given đích không xem được, When hiện, Then thay chip bằng `admin.no_access`, không bấm được, không lộ tên. Given người xem không có quyền xem loại dữ liệu đích, When sửa, Then không mở được danh sách chọn, hiện `admin.pick_denied`; lưu trường khác của bản ghi không làm mất liên kết đang có.
5. Given lỗi `relation_unavailable` khi lưu, When hiện, Then lỗi tại ô (`admin.choice_gone`), chọn lại được, không lộ tên hay id.
6. Given vai chỉ xem, When bấm ô, Then mở xem nhanh bản ghi đầu tiên.

**Agent:** không thêm.
**Ngoài phạm vi:** danh sách ngược trên bản ghi đích (ADR-025 Q3).
**Phụ thuộc:** S04, S06, C05-S17 (đều đã merge); flow C05 T27 và mục "Soát trước C16-S06 đến S09". Không chạy song song K01-S06, K01-P7. **Size:** core (quyền xem đích).

---

### C16-S08 · Lọc và sắp theo trường tự thêm trên admin

**Là** người dùng, **tôi muốn** chọn trường tự thêm trong Lọc và Sắp xếp **để** dùng như trường có sẵn.

**Tiêu chí chấp nhận**

1. Given **Lọc**, When mở, Then mọi trường tự thêm active có trong danh sách; bước 2 theo kiểu đúng T29 (danh sách chọn nhiều + Trống; Boolean Có/Không; Bằng… + Trống + Có giá trị; chỉ Trống + Có giá trị). Ô "Bằng…" trống hoặc chỉ có khoảng trắng thì không thêm điều kiện; gõ sai định dạng thì báo lỗi như khi sửa ô (ADR-025 §2). Danh sách chọn nhiều nhận tối đa 20 giá trị (ADR-025 §2).
2. Given chọn Trống, When chọn thêm mục khác, Then Trống bị bỏ và ngược lại.
3. Given chip lọc, When hiện, Then "{tên trường}: {giá trị nối bằng dấu phẩy}"; bỏ chip là bỏ điều kiện.
4. Given **Sắp xếp** và menu tiêu đề cột, When mở, Then có mọi trường tự thêm trừ Long text, Multi-select, Relation (và Phone, Email, Link theo ADR-025 §7); thứ tự đúng T30, ô trống cuối.
5. Given lọc, sắp theo trường tự thêm không đánh dấu dữ liệu cá nhân, When chép URL rồi mở lại, Then đúng thứ tự sắp và đúng các điều kiện lọc theo giá trị lựa chọn (Select, Multi-select), Relation, số (Number, Currency, Rating), Boolean, Trống và Có giá trị. Given điều kiện "Bằng…" gõ tay của Text, Phone, Email, hoặc bất kỳ điều kiện nào của trường đánh dấu dữ liệu cá nhân, When xem URL, Then không có giá trị đó trên URL (chỉ giữ trong phiên của màn, như từ khoá tìm); mở URL đã chép thì không có điều kiện đó, không báo lỗi. URL chỉ chứa `key` của trường, không chứa nhãn; khoá của trường đã lưu trữ hoặc không còn bị bỏ qua (ADR-025 §4, ADR-024 §5).

**Agent:** không thêm.
**Ngoài phạm vi:** lọc theo khoảng ngày (K01-P8, chỉ cho cột module khai).
**Đã chốt 29/12/2026** ([quyết định trên #272](https://github.com/ducleo0/kitbase/issues/272)): theo thiết kế đã duyệt T3, T29, S08 làm **một nút Lọc** cho cả bộ lọc của module và trường tự thêm, bỏ hàng nút rời của C05-S07, K01-P1. Chia hai PR: khung Lọc và chip, rồi trường tự thêm. K01-P8 thêm khoảng ngày vào cùng nút này.
**Phụ thuộc:** S06, S07 (ô chọn Relation), C05-S16; flow C05 T3, T29, T30. Làm trước K01-P8. **Size:** routine.

---

### C16-S09 · Trang Trường dữ liệu và quản lý trường trên điện thoại

**Là** Chủ, **tôi muốn** một trang liệt kê mọi trường của một loại dữ liệu, cả trên điện thoại **để** thêm, sắp thứ tự, lưu trữ và khôi phục trường ở một chỗ.

**Tiêu chí chấp nhận**

1. Given nút "…" ở đầu danh sách, When chọn **Trường dữ liệu**, Then trang "Trường dữ liệu của {module}" có **Thêm trường**, "n/30" và ba khối đúng T18 (tự thêm, có sẵn chỉ đọc, đã lưu trữ có **Khôi phục trường**). Given loại dữ liệu không nhận trường tự thêm (ví dụ Tồn kho, Sổ biến động), Then không có mục Trường dữ liệu, ô "+" hay **Thêm trường**.
2. Given **Chuyển lên/Chuyển xuống**, When đổi, Then `position` chung cho cả doanh nghiệp đổi (form, panel, thứ tự cột mặc định); menu Cột (C05-S15) vẫn chỉ đổi cách hiện của một người. Mỗi lần chuyển là một lệnh, một dòng nhật ký, toast `admin.field_moved` + Hoàn tác; hoàn tác khi không có thay đổi xen giữa thì cả danh sách về đúng thứ tự trước đó. Lỗi kết nối thì `admin.field_move_error`, thứ tự về như cũ. Given danh sách đã được đổi ở nơi khác (`platform.custom_field.order_changed`), Then không ghi gì, tải lại và hiện thứ tự mới nhất kèm `admin.field_order_changed`. Given trường vừa chuyển đã bị đổi tiếp, When hoàn tác, Then từ chối kèm `admin.field_undo_stale` (ADR-021 §6 "Đổi thứ tự trường").
3. Given 360px, When quản lý trường, Then chỉ qua trang này; chọn kiểu và form trường là sheet; trường tự thêm hiện ở chi tiết và form sửa sau trường có sẵn (T19; phần hiện đã có từ S06, S09 kiểm lại đúng thứ tự sau khi chuyển).
4. Given Nhân viên, When mở trang, Then chỉ đọc kèm câu "Chỉ Chủ doanh nghiệp thêm, sửa và lưu trữ được trường."; không có khối "Đã lưu trữ" vì Nhân viên không gọi được `platform.list_custom_fields` (S05a AC4), khối này chỉ Chủ thấy.
5. Given khôi phục trường, When xong, Then toast `admin.field_restored` + Hoàn tác (= lưu trữ lại). Given đã đủ 30 trường, Then báo `admin.field_limit`, trường vẫn ở Đã lưu trữ.

**Agent:** lệnh đổi thứ tự theo cùng mức `agent: propose` như các lệnh quản lý trường khác.
**Phụ thuộc:** S05, S05a (đều đã merge); ADR-021 §6 "Đổi thứ tự trường" (`platform.reorder_custom_fields`, chốt 29/12/2026, 9 ca test bắt buộc ở đó); flow C05 T18, T19. **Size:** core (thêm lệnh ở `packages/platform`).
