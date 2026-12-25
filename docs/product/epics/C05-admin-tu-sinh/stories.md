# C05 · Truy vấn và admin tự sinh: stories và tiêu chí nghiệm thu

> Trạng thái: **spec đã duyệt** (product owner, 03/11/2026, Q1–Q5 theo đề xuất) · PM · 03/11/2026 · Nguồn: `origin/main` tại `b8ef141`.
> Spec ban đầu gồm 11 story; bổ sung C05-S12 theo phạm vi đã duyệt tại [issue #152](https://github.com/ducleo0/kitbase/issues/152) (21/11/2026); bổ sung C05-S13 theo yêu cầu product owner tại [issue #183](https://github.com/ducleo0/kitbase/issues/183) (23/12/2026). **13 story:** 10 `size:core`, 3 `size:routine` (S08, S10, S13). **Bổ sung 24/12/2026 (#232, admin kiểu Twenty từ 768px):** S14–S20, theo [flows/C05.md](../../../design/flows/C05.md) T1–T32 (product owner duyệt demo 24/12/2026, PR #234) và [ADR-024](../../../architecture/adr/ADR-024-bang-luoi-admin-sua-tren-o.md) (đã duyệt); 3 `size:core` (S16, S18, S19), 4 `size:routine`. Trường tự thêm (T13–T31 phần trường) là epic C16 riêng (`epics/C16-truong-tu-them/`). Issue (24/12/2026): S14 #258, S15 #259, S16 #260, S17 #261, S18 #262, S19 #263, S20 #264; `status:ready`: S14, S16, S20. Câu hỏi Q1–Q5 và cổng kỹ thuật ở [brief](brief.md).
> "Cổng điểm N" là mục N trong phần "Cổng kỹ thuật" của brief. "Module fixture" là module trung lập chỉ đăng ký trong test và môi trường local (như fixture C02, C04), không có trong bản production (C06-S07 ca 10). Tên truy vấn, khoá quyền, mã lỗi do Dev đặt theo ADR-009, ADR-005 §3.

## Thứ tự và cách kiểm

```mermaid
flowchart LR
  S01["S01 · Khai truy vấn danh sách"] --> S02["S02 · Đọc: lọc, sắp, xem thêm"]
  S01 --> S04["S04 · Tham chiếu, thành viên, ngày"]
  S02 --> S03["S03 · Tìm không dấu"]
  S02 --> S05["S05 · Điều hướng theo module"]
  S05 --> S06["S06 · Danh sách"]
  S06 --> S07["S07 · Lọc, bộ lọc có tên"]
  S06 --> S08["S08 · Chi tiết"]
  S08 --> S09["S09 · Form tạo, sửa"]
  S09 --> S10["S10 · Chọn liên kết, thành viên"]
  S06 --> S11["S11 · Bảng theo trạng thái"]
  S05 --> S13["S13 · Vẽ icon điều hướng"]
  S12["S12 · Khai icon module"] --> S13
  S04 --> S08
  S03 --> S06
  S03 --> S10
```

| Story | Chờ thêm | Cần UX | Cần ADR | Size |
|---|---|---|---|---|
| S01, S02, S04 | — | Không | ADR-009, 018 (đã duyệt) | core |
| S03 | Cổng điểm 1 | Không | **Bổ sung ADR-009** | core |
| S05, S06 | UX C05 | **Có** | ADR-009 | core |
| S07 | UX C05, cổng điểm 2 | **Có** | **Bổ sung ADR-009** | core |
| S08 | UX C05 | **Có** | ADR-009, 018 | routine |
| S09 | UX C05, cổng điểm 4–5 | **Có** | **Bổ sung ADR-009** | core |
| S10 | UX C05 | **Có** | ADR-009, 018 | routine |
| S11 | UX C05, cổng điểm 3 | **Có** | **Bổ sung ADR-009** | core |
| S12 | — | Không | ADR-019 §7 (đã duyệt) | core |
| S13 | S12 | Không (mẫu C05 đã duyệt) | ADR-019 §7 (đã duyệt) | routine |

- Mọi test truy vấn chạy trên Postgres thật. Mọi story kiểm: không phải thành viên, thiếu quyền, sai workspace, module chưa bật/đã tắt đều bị từ chối và không lộ dữ liệu (ADR-009 §2, ADR-016 §7).
- Fixture có tên, SĐT, email giả; mọi story kiểm log không chứa từ khoá tìm, giá trị lọc, kết quả và dữ liệu cá nhân (luật 6, ADR-009 §7).
- Story UI: e2e ở 360px và 1280px, không cuộn ngang trang; mọi chữ từ `copy/vi.md`; khớp màn UX đã duyệt.
- `apps/admin` và `packages/platform` không nhắc id module hay kit (C02-S10).
- Đổi manifest hoặc SDK thì ghi `module-manifest.md` §9 qua Tech Lead và `CHANGELOG.md` của package ("Định nghĩa xong").

---

### C05-S01 · Module khai truy vấn danh sách và được kiểm ngay khi khai

**Là** người viết module, **tôi muốn** khai một danh sách đọc được (trường nào đọc, lọc, sắp, tìm, đếm, quyền gì) và các màn admin trỏ vào nó **để** admin và agent đọc được dữ liệu của module mà tôi không viết truy vấn tay, và khai sai thì biết trước khi deploy.

**Tiêu chí chấp nhận**

1. Given module fixture khai một truy vấn danh sách trên bảng của chính nó với trường đọc, lọc, sắp, tìm, đếm theo nhóm và khoá quyền, When chạy kiểm manifest, Then nhận không lỗi; truy vấn có tên `<module>.<tên>`, nằm trong danh sách truy vấn của module, vào `contract_hash` (ADR-016 §5).
2. Given truy vấn trỏ bảng của module khác, khai trường lọc/sắp không có trong trường đọc, khai toán tử lọc trái kiểu cột (ADR-009 §3), khai `countsBy` không phải cột lựa chọn, hoặc thiếu khoá quyền, When kiểm, Then bị từ chối với lỗi nêu đúng trường sai.
3. Given màn danh sách, chi tiết, bảng theo trạng thái không trỏ truy vấn danh sách trên đúng bảng, form không trỏ lệnh, cột màn không thuộc trường của truy vấn, `groupBy` không thuộc `countsBy`, When kiểm, Then bị từ chối (ADR-009 §6).
4. Given trường sắp hoặc trường liên kết dùng để lọc không có index bắt đầu bằng `(workspace_id, <trường>)`, hoặc bảng có tìm mà thiếu cột tìm kiếm và index, hoặc cột tìm kiếm ghép khác tập cột `searchable` của manifest, When chạy test manifest trên Postgres thật, Then CI đỏ và nêu bảng, trường (ADR-009 §8, §5).
5. Given truy vấn danh sách có trường cá nhân, When xuất schema vào/ra dạng JSON Schema, Then trường đó mang đánh dấu `pii`; Given truy vấn tự viết trả trường trùng tên cột `pii` mà không đánh dấu, Then test manifest báo lỗi (ADR-009 §7).
6. Given module fixture có cột kiểu thành viên và ngày (ADR-018 §1), When khai trong truy vấn danh sách, Then kiểm theo bảng toán tử ADR-018 §6.

**Agent:** schema vào/ra của mỗi truy vấn danh sách xuất được dạng JSON Schema có đánh dấu `pii`, để C08 dùng làm công cụ đọc; C05 không thêm công cụ.
**Ngoài phạm vi:** chạy truy vấn (S02); bộ lọc có tên (S07); chuyển trạng thái (S11); kiểu trường chưa hỗ trợ trên admin (S06, cổng điểm 5).
**Phụ thuộc:** ADR-009 §1, §3, §6, §7, §9; ADR-018 §1. Không cần UX. **Size:** core.

---

### C05-S02 · Đọc danh sách có lọc, sắp, xem thêm và đếm qua một cửa

**Là** Chủ hoặc Nhân viên (qua admin, sau này qua agent), **tôi muốn** đọc danh sách bản ghi đã lọc và sắp, tải tiếp từng đợt **để** xem đúng phần mình cần mà vẫn nhanh khi dữ liệu nhiều.

**Tiêu chí chấp nhận**

1. Given module fixture đang bật có 60 bản ghi, When gọi endpoint đọc theo lô với truy vấn danh sách không có tham số, Then nhận 25 bản ghi đầu theo thứ tự mặc định và con trỏ trang sau; When gọi tiếp bằng con trỏ cho tới hết, Then nhận đủ 60, không trùng, không sót, con trỏ cuối rỗng.
2. Given lọc theo hai trường cùng lúc (AND), When đọc, Then chỉ trả bản ghi khớp cả hai; Given sắp theo một trường có giá trị rỗng, When sắp tăng hoặc giảm, Then giá trị rỗng luôn ở cuối và xem thêm vẫn đúng thứ tự.
3. Given lấy con trỏ với một bộ lọc rồi gọi trang sau với bộ lọc khác, hoặc bản ghi cuối trang đã bị xoá, When gọi, Then nhận mã con trỏ hết hạn; con trỏ không chứa giá trị cột nào (giải mã ra chỉ có định danh và băm).
4. Given xin tổng và đếm theo nhóm, When có dưới 10.000 bản ghi, Then tổng và từng nhóm đúng; When có trên 10.000, Then tổng báo "đã chạm trần" (G2).
5. Given một lô gồm truy vấn được phép và truy vấn thiếu quyền, When gọi, Then truy vấn được phép trả dữ liệu, truy vấn kia trả mã thiếu quyền; Given module của một truy vấn đã tắt hoặc chưa cài, Then truy vấn đó trả cùng một mã "không dùng được" cho cả hai trường hợp; Given không phải thành viên, Then cả lô 404 (ADR-009 §2).
6. Given `ids` gồm định danh của workspace B, When người của A đọc, Then các id đó không có trong kết quả, không lỗi phân biệt (thêm vào bộ test đọc chéo C01-S09). Bộ chạy không dùng được đường đọc bỏ qua workspace (ESLint chặn, ADR-009 §7).
7. Given vượt giới hạn (hơn 20 truy vấn mỗi lô, `limit` ngoài 1–100, `in` hơn 50 giá trị, `ids` hơn 100), When gọi, Then bị từ chối với lỗi đầu vào, lỗi chỉ nêu đường dẫn trường, không lặp lại giá trị; Given truy vấn chạy quá 3 giây, Then cả lô trả mã hết thời gian.
8. Given fixture 50.000 dòng một workspace và 5 workspace, When đo truy vấn danh sách 25 dòng có lọc và sắp, Then p95 dưới 300 ms; số đo ghi trong PR (ADR-009 §8).
9. Given mọi ca trên, When đọc log, Then chỉ có tên truy vấn, workspace, loại actor, thời gian, số dòng, mã lỗi; không có bộ lọc, `ids`, con trỏ, kết quả.

**Agent:** agent dùng đúng endpoint và schema này với actor của người đang chat (ADR-009 §7); không có đường đọc riêng cho agent.
**Ngoài phạm vi:** tìm kiếm (S03); trường mở rộng, tham chiếu, thành viên, ngày (S04); route cũ `/me`, `/members`, `/history` giữ nguyên.
**Phụ thuộc:** S01; ADR-009 §2–§4, §7, §8; ADR-016 §7. Không cần UX. **Size:** core.

---

### C05-S03 · Tìm không dấu theo tên, nhiều từ và một phần SĐT

**Là** Chủ đang trả lời khách trên điện thoại, **tôi muốn** gõ vài chữ không dấu hoặc vài số là ra đúng bản ghi **để** không phải gõ đủ dấu hay đủ số.

**Tiêu chí chấp nhận**

1. Given bản ghi tên "Nguyễn Thị Lân", "Đặng Văn Ểnh", When tìm "lan", "LÂN", "thi lan", "dang van enh", hoặc chuỗi tổ hợp dấu kiểu NFD từ bàn phím điện thoại, Then bản ghi tương ứng có trong kết quả.
2. Given "Nguyễn Thị Lân", When tìm "nguyen lan" hoặc "lan nguyen", Then có trong kết quả (mỗi từ phải khớp, không cần đúng thứ tự; Q2, cổng điểm 1); When tìm "nguyen hoa", Then không có.
3. Given bản ghi SĐT "0912345678", When tìm "5678", "0912 345 678", "0912.345.678", "+84912345678" hoặc "84912345678", Then có trong kết quả; When tìm "567" (dưới 4 chữ số), Then không khớp theo SĐT (C06-S05-2).
4. Given từ khoá 1 ký tự hoặc hơn 100 ký tự, When tìm, Then bị từ chối với lỗi đầu vào; Given từ khoá chứa `%` hoặc `_`, Then được hiểu là ký tự thường.
5. Given tìm kết hợp lọc, When đọc và xem thêm, Then kết quả theo thứ tự đang chọn (không xếp theo độ liên quan, G3) và con trỏ dùng được như danh sách thường; Given không có kết quả, Then danh sách rỗng, không lỗi.
6. Given fixture 50.000 dòng, When tìm từ khoá 3 ký tự trở lên, Then p95 dưới 300 ms; số đo ghi trong PR.
7. Given bất kỳ lượt tìm nào, When đọc log, Then không có từ khoá; cột tìm kiếm không bao giờ có trong kết quả trả về.

**Agent:** công cụ đọc của agent nhận cùng từ khoá; trường cá nhân trong kết quả vẫn đánh dấu `pii`.
**Ngoài phạm vi:** tìm gần đúng khi gõ sai chính tả, xếp theo độ liên quan, tìm theo nghĩa (ADR-009 §5, Q3); tìm trong ghi chú (C06 đã loại).
**Phụ thuộc:** S02; cổng điểm 1 (bổ sung ADR-009 §5). Mở khoá C06-S05. Không cần UX. **Size:** core.

---

### C05-S04 · Đọc tên bản ghi được trỏ tới, người phụ trách và lọc theo ngày

**Là** Chủ, **tôi muốn** thấy tên khách gắn với việc, tên người phụ trách và lọc "của tôi", "trước hôm nay" **để** đọc danh sách hiểu ngay mà không phải mở từng bản ghi.

**Tiêu chí chấp nhận**

1. Given bản ghi fixture có cột liên kết tới bảng của module phụ thuộc, When đọc có xin tham chiếu, Then mỗi liên kết có định danh và tiêu đề của bản ghi đích, đọc bằng số câu cố định theo trang, không theo từng dòng (ADR-009 §6, §8).
2. Given actor không có quyền xem bảng đích, hoặc module đích đang tắt, When đọc, Then liên kết có định danh, tiêu đề rỗng và cờ "không có quyền xem"; bản ghi chính vẫn đọc được.
3. Given cột thành viên trỏ tới người đã bị gỡ khỏi workspace, When đọc, Then thấy tên hiển thị của người đó kèm cờ "đã rời" (ADR-018 §5, §6); tiêu đề tham chiếu đánh dấu `pii`.
4. Given lọc thành viên "của tôi", When Chủ đọc, Then chỉ trả bản ghi giao cho Chủ; Given actor không phải người dùng, Then lỗi đầu vào (ADR-018 §6).
5. Given cột ngày, When lọc "trước hôm nay" lúc 23:30 ngày 05/11/2026 giờ Việt Nam, Then bản ghi hạn 05/11 **chưa** khớp; lúc 00:10 ngày 06/11 giờ Việt Nam thì khớp (đồng hồ của test điều khiển được). Ngày vào ra dạng `YYYY-MM-DD`.
6. Given module mở rộng khai trường trên bảng fixture và đang bật, actor có quyền của nó, When đọc có xin trường mở rộng, Then thấy trường dưới tên module đó; thiếu quyền hoặc module tắt thì không có phần đó, không lỗi (ADR-009 §6).
7. Given dữ liệu của workspace B, When người của A đọc tham chiếu hoặc trường mở rộng trỏ tới id của B, Then không có gì của B (bộ test đọc chéo C01-S09).

**Agent:** agent đọc được "việc của tôi", "việc trễ hạn" bằng cùng toán tử; tên người, tên khách trong tham chiếu được che theo C07.
**Ngoài phạm vi:** lọc, sắp theo trường mở rộng (ADR-009 §6); tham chiếu đa hình (N34).
**Phụ thuộc:** S01 (S02 cho endpoint); ADR-009 §6; ADR-018 §6, §8 L7. Mở khoá C06-S06. Không cần UX. **Size:** core.

---

### C05-S05 · Admin hiện đúng những gì workspace đang dùng

**Là** Chủ hoặc Nhân viên, **tôi muốn** điều hướng của admin tự có các mục của ứng dụng đang bật mà tôi được xem **để** không thấy thứ mình không dùng được và không phải chờ đội làm màn mới.

**Tiêu chí chấp nhận**

1. Given workspace bật module fixture có hai bảng có màn danh sách, When thành viên có quyền xem cả hai mở admin, Then điều hướng có hai mục, nhãn lấy từ `labelKey` qua `copy/vi.md`, thứ tự theo manifest; admin lấy thông tin này bằng truy vấn metadata của workspace (ADR-009 §6), không import manifest.
2. Given Nhân viên chỉ có quyền xem một bảng, When mở admin, Then chỉ thấy mục đó; Given mở thẳng đường dẫn của bảng kia, Then thấy màn "chưa có quyền" trong khung app (KTT10, KP11), không có dữ liệu.
3. Given module fixture đang tắt hoặc chưa cài, When mở admin, Then không có mục của nó; Given mở thẳng đường dẫn cũ, Then thấy màn "không còn dùng được" có nút về Trang chính; dữ liệu không đổi.
4. Given Chủ vừa cài kit hoặc module khác tắt module khi admin đang mở, When thao tác kế tiếp gặp mã không dùng được hoặc thiếu quyền, Then admin tải lại metadata và điều hướng đúng trạng thái mới, không cần tải lại trang.
5. Given workspace chưa bật module nào có màn, When mở admin, Then điều hướng chỉ có mục lõi (Trang chính, Ứng dụng, Thành viên, Nhật ký, Cài đặt) như hiện tại.
6. Given màn 360px, When có đủ mục lõi và hai mục module, Then mọi mục tới được, không cuộn ngang trang (cách sắp do UX chốt).
7. Given metadata, When kiểm nội dung trả về, Then chỉ có module đang bật, bỏ màn mà actor thiếu quyền của màn hoặc truy vấn/lệnh nó dùng; không có phiên bản, hash hay tên kỹ thuật hiện cho người dùng.

**Agent:** không thêm; C08 dùng cùng metadata để biết công cụ đọc nào đang có.
**Ngoài phạm vi:** màn làm tay của module (N46); nhãn ghi đè theo kit (G9, N43); thanh điều hướng dưới (principles Q2, chờ C08).
**Phụ thuộc:** S02; UX C05 duyệt. **Size:** core.

---

### C05-S06 · Danh sách tự sinh: tìm, xem thêm, trên điện thoại và máy tính

**Là** Chủ, **tôi muốn** mở một mục và thấy danh sách dễ đọc trên điện thoại, tìm nhanh, kéo xuống xem tiếp **để** tìm ra bản ghi cần làm mà không cần máy tính.

**Tiêu chí chấp nhận**

1. Given màn danh sách của module fixture khai cột, When mở ở 360px, Then mỗi bản ghi là một dòng hai tầng (KP1); ở 1280px là bảng tối đa khoảng 6 cột, ẩn cột phụ trước khi phải cuộn ngang; giá trị hiện theo kiểu trường (KP0): ngày `05/11/2026`, ngày giờ giờ Việt Nam, lựa chọn là nhãn, rỗng là `—`.
2. Given có hơn 25 bản ghi, When cuộn tới cuối hoặc bấm xem thêm, Then tải tiếp 25, giữ phần đã có; tổng hiện số đúng hoặc "10.000+" (G1, G2).
3. Given ô tìm, When gõ "lan", Then danh sách chỉ còn kết quả tìm (S03) mà không gửi một lượt đọc cho mỗi phím gõ; xoá ô tìm thì về danh sách đầy đủ; **từ khoá không xuất hiện trong URL**, lịch sử trình duyệt hay log.
4. Given đang tải lần đầu, lỗi tải, chưa có bản ghi nào, tìm không ra, When mở, Then thấy đúng trạng thái theo mẫu UX (KTT6, KTT8, KTT9): rỗng có lối tạo bản ghi khi actor có quyền tạo; tìm không ra nói đang tìm gì và có lối xoá tìm.
5. Given bấm một dòng mở chi tiết, When quay lại, Then danh sách giữ từ khoá, các đợt đã tải và vị trí cuộn.
6. Given sau khi chính mình lưu một thay đổi (S09), khi quay lại tab, hoặc khi làm mới theo cách UX chọn, When danh sách hiện, Then dữ liệu mới được tải lại (G7).
7. Given màn khai cột có kiểu chưa hỗ trợ trên admin (tiền, số, đúng/sai, địa chỉ, JSON; Q1), When kiểm manifest, Then bị từ chối và nêu kiểu (cổng điểm 5).
8. Given 360px, When làm ca 1–5, Then không cuộn ngang trang; mọi nút tối thiểu 44 × 44px; chữ từ `copy/vi.md`.

**Agent:** không thêm; danh sách dùng cùng truy vấn agent dùng.
**Ngoài phạm vi:** lọc (S07); sắp do người dùng chọn (N40); thao tác hàng loạt, xuất file (N42, N15).
**Phụ thuộc:** S03 (cho ca 3), S05; UX C05 duyệt. **Size:** core.

---

### C05-S07 · Lọc theo trạng thái, người, và bộ lọc có tên do module khai

**Là** Chủ, **tôi muốn** bấm một lần để xem "việc trễ hạn" hay "việc của tôi", hoặc lọc theo trạng thái và người phụ trách **để** nhắc đúng người, đúng lúc mà không phải tự ghép điều kiện.

**Tiêu chí chấp nhận**

1. Given màn danh sách khai trường lọc kiểu lựa chọn, When mở, Then có lối chọn một trạng thái (mặc định "Tất cả") theo KP4; chọn thì danh sách và tổng đổi theo, giữ dữ liệu cũ trong lúc tải (KTT6).
2. Given trường lọc kiểu thành viên, When chọn lọc, Then có lựa chọn "Của tôi" đứng đầu, rồi các thành viên; thành viên đã rời vẫn lọc được nếu còn bản ghi giao cho họ.
3. Given trường lọc kiểu liên kết, When chọn một bản ghi đích, Then chỉ còn bản ghi trỏ tới nó.
4. Given module fixture khai bộ lọc có tên "Quá hạn" (trạng thái chưa xong và ngày trước hôm nay) (Q3, cổng điểm 2), When Chủ bấm nó, Then danh sách chỉ còn bản ghi khớp; When xem danh sách không lọc, Then dòng khớp "Quá hạn" có dấu nhận biết mà không cần mở bản ghi, và không thêm lượt gọi đọc.
5. Given bộ lọc có tên dùng toán tử không có trong ADR-009 §3 / ADR-018 §6, hoặc trỏ trường không lọc được, When kiểm manifest, Then bị từ chối.
6. Given đang có lọc, When không có kết quả, Then câu rỗng nói đúng điều đang lọc và có lối xoá lọc (KTT8); bấm xoá lọc về danh sách đầy đủ.
7. Given lọc kết hợp tìm, When xem thêm, Then mọi đợt đều khớp cả lọc và tìm; quay lại từ chi tiết giữ nguyên lọc (như S06 ca 5).
8. Given 360px, When có nhiều lựa chọn lọc, Then các chip lọc cuộn ngang trong khung, không xuống dòng lẻ, không cuộn ngang trang (KP4, KR4).

**Agent:** bộ lọc có tên có trong metadata, để C08 dùng làm câu hỏi sẵn ("việc nào trễ hạn?") mà không tự ghép điều kiện.
**Ngoài phạm vi:** lọc "hoặc", bộ lọc người dùng tự lưu (N44); lọc theo trường mở rộng.
**Phụ thuộc:** S04, S06; cổng điểm 2; UX C05 duyệt. **Size:** core.

---

### C05-S08 · Trang chi tiết và bản ghi liên quan

**Là** Chủ, **tôi muốn** mở một bản ghi để thấy đủ thông tin, gọi hoặc sao chép SĐT ngay và thấy các bản ghi gắn với nó **để** làm việc với khách mà không chuyển qua lại nhiều màn.

**Tiêu chí chấp nhận**

1. Given màn chi tiết của bảng fixture, When mở một bản ghi, Then đầu trang là tiêu đề (`titleField`) và trạng thái; thân là các cặp nhãn–giá trị theo kiểu trường (KP0, KP7); SĐT có lối gọi và sao chép, email có lối gửi thư và sao chép.
2. Given trường liên kết, When đích xem được, Then là link mở chi tiết đích; When không có quyền xem đích, Then hiện "Không có quyền xem" thay tên; Given thành viên đã rời, Then tên kèm dấu "đã rời" (S04).
3. Given màn khai bản ghi liên quan (bảng có liên kết trỏ về bản ghi này), When mở, Then thấy danh sách liên quan theo thứ tự mặc định của nó, có xem thêm; actor thiếu quyền xem bảng liên quan thì không có khối đó; không có bản ghi nào thì một dòng chữ rỗng (KTT8).
4. Given trang chi tiết có một khối liên quan, When tải, Then chỉ một lượt gọi đọc (ADR-009 B2).
5. Given id không có, đã bị hoàn tác tạo, hoặc thuộc workspace khác, When mở đường dẫn, Then cùng một màn "không tìm thấy" trong khung app có nút về danh sách (KP11), không lộ bản ghi có tồn tại ở đâu.
6. Given actor có quyền sửa, When xem, Then có lối sửa (S09) là nút chính duy nhất; không có quyền thì không có lối sửa.
7. Given 360px, When xem bản ghi có giá trị dài, Then nhãn trên giá trị dưới, không cuộn ngang trang.

**Agent:** không thêm; chi tiết dùng cùng truy vấn danh sách với `ids` mà agent dùng.
**Ngoài phạm vi:** nhật ký riêng trên trang chi tiết (N47); tạo bản ghi liên quan điền sẵn (N49).
**Phụ thuộc:** S04, S06; UX C05 duyệt. **Size:** routine.

---

### C05-S09 · Form tạo và sửa bản ghi, lưu ngay có hoàn tác

**Là** Chủ hoặc Nhân viên có quyền sửa, **tôi muốn** thêm hoặc sửa bản ghi bằng một form gọn trên điện thoại, sai ở đâu biết ở đó **để** cập nhật dữ liệu ngay khi đang nói chuyện với khách.

**Tiêu chí chấp nhận**

1. Given module fixture khai form tạo trỏ lệnh tạo và thứ tự trường, When mở form, Then các ô theo thứ tự đó, đúng kiểu ô theo kiểu trường (KP0, KF5): chữ, chữ dài, SĐT (bàn phím số), email, lựa chọn (KF7, KF9), ngày (ô chọn ngày); đánh dấu bắt buộc theo KF4.
2. Given nhập hợp lệ, When bấm Lưu, Then lệnh chạy áp dụng ngay với nguồn admin (Q4), có nhật ký; mở chi tiết bản ghi vừa tạo; toast báo xong có lối hoàn tác theo mẫu C03.
3. Given form sửa của một bản ghi, When mở, Then ô có sẵn giá trị hiện tại; When sửa một trường và Lưu, Then chỉ trường đó đổi, có nhật ký; danh sách và chi tiết hiện giá trị mới mà không cần tải lại trang.
4. Given lệnh từ chối theo trường (rỗng, quá dài, sai định dạng), When Lưu, Then lỗi hiện dưới đúng ô, chữ lấy từ `copy/vi.md`, con trỏ tới ô sai đầu tiên (KF3, KF11), không có gì được ghi.
5. Given lệnh từ chối kèm bản ghi liên quan (ví dụ giá trị phải duy nhất đã có ở bản ghi khác), When Lưu, Then thấy lỗi dưới ô và mở được bản ghi đang dùng giá trị đó (cổng điểm 4; C06-S09 ca 3).
6. Given mất mạng hoặc hết phiên khi Lưu, When gửi, Then form giữ nguyên chữ đã gõ, có banner lỗi và lối thử lại; thử lại không tạo hai bản ghi (khoá chống trùng C03).
7. Given hoàn tác lần tạo bị từ chối vì còn bản ghi khác trỏ tới (ADR-018 §4), When hoàn tác, Then người dùng thấy tên loại bản ghi đang trỏ tới bằng nhãn ("còn Công việc đang gắn" ở C06), không thấy tên kỹ thuật.
8. Given actor không có quyền của lệnh, When mở thẳng đường dẫn form, Then màn "chưa có quyền"; gọi thẳng lệnh vẫn bị từ chối (ADR-015 §4).
9. Given bấm Lưu hai lần liền, When đang gửi, Then chỉ một lần chạy (KTT6, KF11).
10. Given 360px, When form dài hơn một màn, Then nút Lưu luôn trong tầm ngón cái (KP6, KR6); chữ gõ không dưới 16px.

**Agent:** không thêm; form gọi đúng lệnh mà agent dùng để soạn bản nháp, nên mọi kiểm tra ở lệnh áp dụng cho cả hai.
**Ngoài phạm vi:** ô chọn liên kết và thành viên (S10); phát hiện sửa chồng (N48); kiểu trường chưa hỗ trợ (Q1, N45); trường tự thêm.
**Phụ thuộc:** S08; cổng điểm 4, 5; UX C05 duyệt. **Size:** core.

---

### C05-S10 · Chọn bản ghi liên kết và người phụ trách trong form

**Là** Chủ, **tôi muốn** gõ vài chữ để chọn khách hoặc người phụ trách khi tạo việc **để** gắn đúng người mà không phải nhớ mã.

**Tiêu chí chấp nhận**

1. Given form có trường liên kết, When mở ô chọn và gõ "lan", Then thấy kết quả tìm của bảng đích (S03) với tiêu đề đích; chọn một dòng thì ô hiện tiêu đề đó; có lối bỏ chọn.
2. Given actor không có quyền xem bảng đích, When mở form, Then ô liên kết không cho chọn và nói vì sao (KTT11); gọi thẳng lệnh với liên kết vẫn bị từ chối (ADR-018 §2).
3. Given trường thành viên, When mở ô chọn, Then chỉ có thành viên đang hoạt động (không có lời mời chưa nhận, người đã rời), "Tôi" đứng đầu.
4. Given bản ghi đang giao cho người đã rời, When mở form sửa, Then ô hiện tên kèm dấu "đã rời"; lưu mà không đổi trường đó thì được; chọn lại người đó thì không có trong danh sách.
5. Given chọn một bản ghi đích vừa bị người khác hoàn tác tạo hoặc thành viên vừa bị gỡ, When Lưu, Then lỗi dưới đúng ô bằng chữ từ `copy/vi.md`, không ghi gì (ADR-018 §2).
6. Given 360px, When chọn, Then ô chọn mở dạng sheet (KO1), ô tìm có focus, không cuộn ngang.

**Agent:** không thêm; tìm thành viên theo tên cho agent thuộc C08.
**Ngoài phạm vi:** chọn nhiều bản ghi; tạo nhanh bản ghi đích ngay trong ô chọn.
**Phụ thuộc:** S09; S03; ADR-018 §2, §6; UX C05 duyệt. **Size:** routine.

---

### C05-S11 · Bảng theo trạng thái: xem và đổi trạng thái trên điện thoại

**Là** Chủ, **tôi muốn** xem bản ghi chia cột theo trạng thái và chuyển một bản ghi sang trạng thái mới chỉ bằng một thao tác **để** cập nhật tiến độ nhanh mà không mở form.

**Tiêu chí chấp nhận**

1. Given module fixture khai màn bảng theo trạng thái với cột nhóm kiểu lựa chọn, When mở, Then mỗi giá trị là một cột theo thứ tự khai, đầu cột có nhãn và số đếm; mỗi cột tối đa 20 thẻ rồi xem thêm riêng; cả màn tải bằng một lượt gọi đọc (ADR-009 §4).
2. Given bản ghi ở trạng thái A và chuyển A → B được phép theo khai báo của module (cổng điểm 3), When kéo thẻ sang cột B (máy tính) hoặc chọn B từ menu trên thẻ (điện thoại), Then thẻ sang cột B ngay (KTT7), lệnh chuyển trạng thái chạy với nguồn admin, có nhật ký, số đếm hai cột cập nhật; toast có lối hoàn tác theo mẫu C03.
3. Given chuyển A → C không được phép, When kéo, Then không thả được vào C và người dùng biết vì sao; menu trên thẻ chỉ đưa các trạng thái được phép.
4. Given lệnh từ chối khi áp dụng (bản ghi vừa bị người khác đổi, mất quyền, mất mạng), When chuyển, Then thẻ trở về cột cũ, toast lỗi có lý do từ `copy/vi.md` và lối thử lại (KTT7); dữ liệu không đổi.
5. Given actor chỉ có quyền xem, When mở, Then không kéo được và không có menu chuyển; gọi thẳng lệnh vẫn bị từ chối.
6. Given cột không có bản ghi, When mở, Then cột rỗng theo KP9 (viền đứt, không nền); Given bảng có lọc hoặc tìm (S06, S07), Then mọi cột áp cùng điều kiện.
7. Given 360px, When xem, Then mỗi cột rộng gần hết màn, cuộn ngang giữa các cột trong khung có hít (KP9, KR4), trang không cuộn ngang.
8. Given module fixture **thứ hai** có danh sách, chi tiết, form và bảng theo trạng thái được thêm chỉ qua điểm ghép ứng dụng, When so diff với trước, Then `apps/admin` và `packages/platform` không đổi; e2e của nó qua đủ ca 1–2 của S06, S08, S09, S11 (chỉ số thành công của epic).

**Agent:** chuyển trạng thái dùng đúng lệnh mà agent soạn bản nháp; khai báo chuyển được phép có trong metadata để agent không đề xuất chuyển sai.
**Ngoài phạm vi:** kéo nhiều thẻ cùng lúc; sắp thứ tự thẻ trong cột bằng tay; giới hạn số thẻ mỗi cột (WIP).
**Phụ thuộc:** S02 (đếm theo nhóm), S06, S07 (cho ca 6), S09 (mẫu lưu và hoàn tác); cổng điểm 3; UX C05 duyệt. **Size:** core.

---

### C05-S12 · Khai báo icon module và kiểm manifest

**Là** người phát triển module, **tôi muốn** khai báo tên icon tuỳ chọn trong manifest và được SDK kiểm tra **để** module có metadata icon hợp lệ cho bước giao diện sau.

**Tiêu chí chấp nhận**

1. Given module viết bằng TypeScript, When khai báo `admin.icon`, Then SDK có type/allowlist `ModuleIconName` và gợi ý tên đồng bộ với bảng “Khung và ứng dụng” trong KI8.
2. Given manifest khai `admin.icon` thuộc allowlist, When kiểm bằng validator, Then manifest hợp lệ; Given tên ngoài allowlist KI8, Then bị từ chối với đường dẫn lỗi phù hợp.
3. Given manifest không khai `admin.icon`, When kiểm bằng validator, Then manifest tiếp tục hợp lệ.
4. Given manifest có icon hợp lệ, When tạo snapshot và contract hash, Then giá trị icon được giữ trong biểu diễn chuẩn hoá, thứ tự/chuẩn hoá ổn định.
5. Given các trường hợp icon hợp lệ, ngoài allowlist, thiếu trường và snapshot/hash, When chạy contract tests, Then đủ các trường hợp trên được kiểm và không nới validator hiện có.
6. Given SDK hỗ trợ metadata icon, When kiểm dependency và runtime, Then không thêm dependency UI vào SDK và không đọc Markdown trong runtime.

**Agent:** không thêm thao tác hay dữ liệu nghiệp vụ cho agent; đây là metadata manifest.
**Ngoài phạm vi:** renderer và UI; nối tên icon với registry do story giao diện riêng thực hiện. Không migration/backfill; thiếu icon không chặn C05.
**Phụ thuộc:** [ADR-019 §7](../../../architecture/adr/ADR-019-hop-dong-admin-tu-sinh.md) và [module-manifest.md §3.5](../../../architecture/module-manifest.md) đã merge qua PR #153 (`a7a43cde73674b9dd4b1745d3fb17789f8df3d87`); KI8 [icons.md](../../../design/components/icons.md) qua PR #147. **Size:** core.
**Nguồn phạm vi và nghiệm thu:** [issue #152](https://github.com/ducleo0/kitbase/issues/152), đã duyệt; QA độc lập kiểm validator/hash.

---

### C05-S13 · Vẽ icon điều hướng admin (mục lõi và module có `admin.icon`)

**Là** Chủ, **tôi muốn** nhìn icon cạnh các mục điều hướng admin **để** nhận ra nhanh mục cần mở, nhất là trên điện thoại.

**Tiêu chí chấp nhận**

1. Given mở admin, When xem điều hướng, Then bốn mục lõi có icon: Trang chính `house`, Ứng dụng `layout-grid`, Thành viên `users`, Cài đặt `settings`.
2. Given module khai `admin.icon` trong manifest, When xem điều hướng, Then mục của module có đúng icon đó; Given module không khai, Then mục không có icon. Dữ liệu kiểm: manifest thật của module Liên hệ khai `admin.icon: contact-round` (không chỉ fixture test; product owner chốt 23/12/2026), Công việc không khai.
3. Given mục Nhật ký, When xem điều hướng, Then không có icon.
4. Given mục không có icon, When xem điều hướng, Then **không** có ô giữ chỗ: chữ bắt đầu ở mép trái, chấp nhận hàng chữ lệch so với mục có icon (product owner quyết 23/12/2026 trong #150).
5. Given trình đọc màn hình, When đọc mục điều hướng, Then icon có `aria-hidden="true"` và tên truy cập của nút giữ nguyên chữ hiện tại.
6. Given giao diện sáng, tối, máy tính (1280px) và điện thoại (360px, mở bằng nút **Mở điều hướng**), When xem điều hướng, Then icon cỡ `--kb-icon-md`, cách chữ `--kb-space-2`, hiển thị đúng ở cả bốn trường hợp.
7. Given story hoàn tất, When so `copy/vi.md` và file i18n với trước, Then không có chữ giao diện mới.

**Test:** test đơn vị hoặc component cho mục lõi có icon, module có và không có `admin.icon`, Nhật ký không có icon. E2e: luồng điều hướng hiện có vẫn qua, thêm khẳng định có icon ở một mục lõi và ở mục module có khai icon.
**Agent:** không thêm; chỉ là hiển thị.
**Ngoài phạm vi:** đổi thứ tự mục (code hiện là Nhật ký, Cài đặt, Thành viên; prototype là Thành viên, Nhật ký, Cài đặt), chưa có quyết định nên **giữ nguyên**; icon cho Nhật ký.
**Phụ thuộc:** S12 (snapshot đã chuyển `icon` sang admin); [ADR-019 §7](../../../architecture/adr/ADR-019-hop-dong-admin-tu-sinh.md) đã duyệt. **Size:** routine.
**Nguồn mẫu (không cần UX, Tech Lead):** [icons.md](../../../design/components/icons.md) mục "Điều hướng admin (C05)" và bảng "Khung và ứng dụng"; [flows/C05.md](../../../design/flows/C05.md) luồng chính bước 1; [C05-demo.html](../../../design/screens/C05-demo.html) sidebar máy tính và nút **Mở điều hướng** trên điện thoại (PR #158). Vị trí trong code: điều hướng `workspace-navigation` của `apps/admin`.
**Nguồn phạm vi và nghiệm thu:** [issue #183](https://github.com/ducleo0/kitbase/issues/183), product owner yêu cầu 23/12/2026 theo quyết định ở #150.

---

## Đợt #232 · Admin kiểu bảng tính từ 768px (bổ sung 24/12/2026)

Nguồn: [issue #232](https://github.com/ducleo0/kitbase/issues/232); thiết kế đã duyệt: [flows/C05.md](../../../design/flows/C05.md) mục "Đề xuất 24/12/2026 · issue #232" và vòng 2–4 (T1–T32), [C05-twenty-demo.html](../../../design/screens/C05-twenty-demo.html); kỹ thuật: [ADR-024](../../../architecture/adr/ADR-024-bang-luoi-admin-sua-tren-o.md) §1–§7. Story theo mẫu đã duyệt, **không cần UX hay Tech Lead thêm**; chữ đã có trong `docs/design/copy/vi.md` (`admin.*`).

Quyết định product owner áp dụng: chỉ dùng chế độ xem có sẵn, chưa tự lưu view (ADR-024 §5 mức A, N44); bỏ ô chọn đầu dòng và lệnh hàng loạt (T28, N42); không dùng dấu chấm giữa (` · `) để nối chữ trên giao diện (T32). **Dưới 768px giữ nguyên** dòng hai tầng và các bước 1–8 của flow C05.

```mermaid
flowchart LR
  S14["S14 · Khung, thanh bên, chuyển doanh nghiệp"] --> S15["S15 · Bảng lưới, thanh view, menu Cột"]
  S15 --> S17["S17 · Xem nhanh"]
  S15 --> S18["S18 · Sửa trên ô"]
  S18 --> S19["S19 · Đổi trạng thái trên dòng"]
  S16["S16 · Sắp xếp, chữ tiếng Việt"]
  S20["S20 · Bỏ dấu chấm giữa"]
```

Mọi story đợt này kiểm chung: ở 1280px và 768px theo flow, 360px không đổi so với `v0.4.0` (e2e điện thoại hiện có vẫn qua); sáng và tối; chỉ dùng bàn phím đi được mọi thao tác mới; workspace A không thấy dữ liệu, độ rộng cột hay cấu hình cột của B; URL không chứa từ khoá tìm hay dữ liệu cá nhân.

---

### C05-S14 · Khung mới, thanh bên nhiều module và chuyển doanh nghiệp

**Là** Chủ dùng máy tính, **tôi muốn** khung admin gọn với thanh bên liệt kê đủ module của kit và nút chuyển doanh nghiệp ở đầu **để** đi giữa các module và doanh nghiệp không lạc.

**Tiêu chí chấp nhận**

1. Given từ 768px, When mở admin, Then khung đúng T1: thanh bên trên nền nền, nội dung là tấm; thanh đầu trang có icon module, tên màn và **Thêm bản ghi** (khi có quyền tạo).
2. Given kit có n module (fixture 8 module), When xem thanh bên, Then thứ tự đúng T12: Trang chính, module theo thứ tự manifest, gạch ngăn, Ứng dụng, Thành viên, Nhật ký, Cài đặt; không nhóm, không thu gọn; thanh bên tự cuộn khi cửa sổ thấp.
3. Given người dùng thuộc 2 doanh nghiệp, When bấm nút doanh nghiệp ở đầu thanh bên, Then danh sách đúng T11 (dấu ✓ ở cái đang mở, mỗi cái kèm tên kit hoặc "chưa cài") và **Tạo doanh nghiệp mới** ở cuối.
4. Given đang ở module "Công việc" của A, When chọn B có cùng module, Then mở "Công việc" của B; B không có module đó thì mở module đầu; tìm, lọc, panel bị bỏ.
5. Given điện thoại 360px, When mở, Then nút doanh nghiệp nằm trên thanh đầu và danh sách là sheet; điều hướng mở dọc như C05 hiện tại.
6. Given doanh nghiệp chỉ có một, When bấm nút, Then vẫn mở danh sách với một mục và **Tạo doanh nghiệp mới**.

**Agent:** không liên quan.
**Ngoài phạm vi:** nhiều kit trong một doanh nghiệp (ADR-016 §3), nhóm/thu gọn module.
**Phụ thuộc:** C01 (chuyển workspace), C05-S13. Mẫu: flow C05 T1, T11, T12. **Size:** routine.

---

### C05-S15 · Bảng lưới, thanh chế độ xem và menu Cột

**Là** người dùng máy tính, **tôi muốn** danh sách dạng bảng tính chỉnh được độ rộng, ẩn hiện và đổi thứ tự cột **để** xem nhiều thông tin cùng lúc như trên Excel.

**Tiêu chí chấp nhận**

1. Given từ 768px, When mở danh sách Liên hệ hoặc Công việc, Then bảng lưới đúng T4: cột tên dính trái, đầu cột dính trên, icon kiểu trường ở đầu cột; bảng rộng hơn khung thì cuộn ngang trong khung; 25 dòng rồi **Xem thêm**.
2. Given kéo mép đầu cột (hoặc focus tay kéo rồi ←/→), When thả, Then độ rộng đổi và còn sau khi tải lại trang, theo người + doanh nghiệp + module trên trình duyệt đó (ADR-024 §4); cột lạ hoặc đã bỏ trong dữ liệu lưu bị bỏ qua, không lỗi.
3. Given thanh chế độ xem, When xem, Then "Tất cả" kèm nhãn số tổng, và menu các bộ lọc có tên module khai (Công việc: Tất cả, Của tôi, Trễ hạn); module chỉ có "Tất cả" thì là chữ, không mở menu (T2). Không có lưu chế độ xem riêng.
4. Given menu **Cột** (mọi vai), When ẩn một cột, kéo đổi thứ tự (hoặc focus tay kéo rồi ↑/↓, có câu đọc vị trí mới), **Về mặc định**, Then bảng đổi theo, lưu ở trình duyệt như ca 2; cột tên luôn hiện; cột mặc định ẩn là trường của view chi tiết không có trong view list (T17).
5. Given chế độ xem, lọc, sắp đang bật, When chép URL sang tab khác, Then mở đúng chế độ xem, lọc, sắp; từ khoá tìm không có trong URL (T3).
6. Given các trạng thái tải, rỗng, tìm lọc không ra, lỗi tải, thiếu quyền, When gặp, Then đúng bảng "Nhánh lỗi, quyền và trạng thái (từ 768px)" của flow.
7. Given không có cột ô chọn đầu dòng, When xem, Then không có thanh "Đã chọn" hay lệnh hàng loạt (T28).

**Agent:** không liên quan.
**Ngoài phạm vi:** view tự lưu (N44), ô chọn và lệnh hàng loạt (N42), lưu cấu hình cột lên máy chủ.
**Phụ thuộc:** S14; ADR-024 §4–§5. Sắp xếp ở S16. **Size:** routine.

---

### C05-S16 · Sắp xếp theo cột, chữ theo thứ tự tiếng Việt

**Là** Chủ, **tôi muốn** sắp danh sách theo tên, ngày hạn, lần cập nhật **để** tìm khách theo vần chữ cái và việc theo hạn.

**Tiêu chí chấp nhận**

1. Given cột có trong `sorts` của truy vấn, When chọn **Sắp xếp** hoặc bấm tiêu đề cột → Tăng dần / Giảm dần, Then danh sách sắp đúng; cột không trong `sorts` không có mục sắp (T3, T14).
2. Given tên "Anh", "Ánh", "Ấn", "Dũng", "Duy", "Đặng", When sắp tên tăng dần trên Postgres thật, Then thứ tự `Anh < Ánh < Ấn`, `Dũng < Duy < Đặng` (ADR-024 §3).
3. Given > 25 dòng có chữ có dấu ở ranh giới trang, When bấm Xem thêm nhiều lần, Then không trùng, không sót dòng (phân trang keyset).
4. Given Liên hệ, When kiểm manifest, Then có `sorts` theo tên (và lần cập nhật); Công việc có `sorts` theo hạn và lần cập nhật; mỗi cột sắp có index đúng collation, test bắt khi index thiếu collation; CHANGELOG module ghi thêm `sorts`.
5. Given công cụ nâng cấp tự host (ADR-023), When phiên bản collation của Postgres đổi so với lúc tạo index, Then báo lệch và hướng dẫn dựng lại index trước khi chạy tiếp (ADR-024 "Việc phải làm thêm").
6. Given sắp theo cột khác `sorts` qua API, When gọi, Then bị từ chối, không lộ dữ liệu.

**Agent:** công cụ đọc nhận tham số sắp theo `sorts` (metadata, ADR-021 §9 cho C08).
**Ngoài phạm vi:** sắp nhiều cột, sắp theo tham chiếu hay thành viên (ADR-024 "Khi nào xem lại"); sắp trường tự thêm (C16-S03).
**Phụ thuộc:** ADR-024 §3; C14 (công cụ nâng cấp, ca 5 làm khi C14-S04 đã có, không thì ghi việc nối vào C14-S04). **Size:** core (bộ chạy truy vấn lõi, migration).

---

### C05-S17 · Xem nhanh bản ghi ở panel bên phải

**Là** người dùng máy tính, **tôi muốn** bấm tên một dòng để xem đủ thông tin bên phải mà bảng vẫn còn **để** lướt nhiều bản ghi nhanh.

**Tiêu chí chấp nhận**

1. Given từ 768px, When bấm ô tên (hoặc Enter khi focus ô tên), Then panel mở với thân trường của view chi tiết; 1280px panel đứng cạnh, bảng co lại; 768–1279px panel nổi bám mép phải (T5).
2. Given panel đang mở, When bấm tên dòng khác, Then panel đổi sang dòng đó; ✕ hoặc Esc đóng, focus về ô tên.
3. Given **Mở trang đầy đủ**, When bấm rồi bấm **Về danh sách**, Then về bảng với lọc, sắp và panel còn mở.
4. Given mở panel, When đo, Then một request đọc cho bản ghi (ADR-024 §6); id bản ghi mở nằm trên URL, không có dữ liệu cá nhân.
5. Given vai chỉ xem, When mở panel, Then không có ô sửa; chip liên kết trong panel bấm được mở xem nhanh bản ghi đích (nếu có quyền xem đích).
6. Given bản ghi đã bị xoá (hoàn tác tạo) hoặc mất quyền, When mở từ URL cũ, Then panel báo không tìm thấy hoặc thiếu quyền, bảng vẫn dùng được.

**Agent:** không liên quan.
**Ngoài phạm vi:** nhật ký riêng trên panel (N47), danh sách "Được liên kết từ" (ADR-025 Q3).
**Phụ thuộc:** S15; ADR-024 §6. **Size:** routine.

---

### C05-S18 · Sửa ngay trên ô

**Là** Chủ hoặc Nhân viên có quyền sửa, **tôi muốn** bấm vào ô để sửa tại chỗ **để** cập nhật nhanh mà không mở form.

**Tiêu chí chấp nhận**

1. Given ô thuộc cột có trong form sửa của bản ghi, actor có quyền lệnh sửa, cột không readOnly và lệnh có hoàn tác, When bấm ô (Enter/F2, hoặc gõ thẳng ký tự trên ô chữ), Then mở ô sửa đúng kiểu (T6); thiếu bất kỳ điều kiện nào trong năm điều kiện ADR-024 §1 thì ô chỉ đọc.
2. Given ô sửa, When Enter, Tab hoặc bấm ra ngoài, Then lưu; Esc bỏ. Không đổi giá trị thì không gửi request (T7).
3. Given đổi giá trị, When lưu, Then gửi đúng một lệnh nguồn `admin` chỉ gồm id và đúng một trường; ô hiện giá trị mới + "Đang lưu…", khoá riêng ô; xong có toast "Đã đổi {field} của {name}" + **Hoàn tác**. Gửi lại cùng khoá chống trùng không tạo hai lần chạy.
4. Given sau khi lưu dòng không còn đúng thứ tự hoặc bộ lọc, When xem, Then dòng đứng yên, có chữ "Ngoài bộ lọc" khi hợp, dải thông tin và **Làm mới danh sách** đúng T8.
5. Given lỗi trường (SĐT sai, thiếu tên) hoặc SĐT trùng (lỗi có `reference`), When lưu, Then lỗi ngay tại ô, chữ đã gõ còn, có "Mở bản ghi đang dùng" với lỗi trùng; mất mạng hoặc hết phiên thì đúng bảng nhánh lỗi của flow.
6. Given hoàn tác khi bản ghi đã bị sửa tiếp, When bấm Hoàn tác, Then toast `admin.undo_stale`, không ghi đè.
7. Given hai người sửa cùng một ô, When người sau lưu, Then người sau thắng, không báo; lần trước có trong nhật ký; lần sửa sau cùng hoàn tác được, hoàn tác lần trước bị từ chối có thông báo (ADR-002 §8, ADR-024 §1, N48; làm rõ 25/12/2026, #262).
8. Given dưới 768px, When xem danh sách, Then không có sửa trên ô; trong panel và trang đầy đủ, mỗi giá trị là một ô sửa giống bảng.
9. E2e trên Liên hệ và Công việc; sau lưu chỉ đọc lại đúng một dòng.

**Agent:** không thêm; agent dùng lệnh sửa đã có.
**Ngoài phạm vi:** kiểm `revision` khi sửa chồng (ADR-024 "Khi nào xem lại"); sửa nhiều ô cùng lúc.
**Phụ thuộc:** S15; ADR-024 §1, §7. **Size:** core (hợp đồng admin, lệnh, hoàn tác).

---

### C05-S19 · Đổi trạng thái ngay trên dòng

**Là** người xử lý việc, **tôi muốn** đổi trạng thái ngay ở ô trạng thái trên bảng **để** không phải chuyển sang bảng theo trạng thái.

**Tiêu chí chấp nhận**

1. Given view `list` khai `moveWith`, When bấm ô trạng thái, Then menu chỉ có các chuyển hợp lệ theo quyền và cấu hình; chọn là chạy đúng lệnh chuyển, toast + Hoàn tác (ADR-024 §2).
2. Given view list khai `moveWith` thiếu cột `field`, hoặc form bind vào cột của máy trạng thái, When chạy validator, Then bị từ chối.
3. Given gọi cạnh không hợp lệ hoặc lệch nguồn, When gửi, Then lệnh từ chối, ô về giá trị cũ với `admin.transition_denied`.
4. Given đang có một lệnh chuyển đang gửi trên dòng đó, When chọn chuyển tiếp, Then bị khoá như #197 (flow C05 mục 8a) cho tới khi lệnh trước về.
5. Given thêm/bỏ list `moveWith`, When chạy kiểm hợp đồng (`contract-check`, #198), Then phân loại minor/major đúng; CHANGELOG Công việc ghi thay đổi.
6. Given view list không khai `moveWith`, When xem, Then ô trạng thái chỉ đọc.

**Agent:** không thêm.
**Ngoài phạm vi:** đổi trạng thái nhiều dòng (N42, T28).
**Phụ thuộc:** S18; ADR-024 §2, §7. **Size:** core (đổi chuẩn manifest).

---

### C05-S20 · Bỏ dấu chấm giữa khi nối chữ trên giao diện

**Là** người dùng, **tôi muốn** giao diện không dùng dấu ` · ` để nối chữ **để** dễ đọc, đúng quyết định của product owner (24/12/2026, T32).

**Tiêu chí chấp nhận**

1. Given mọi màn admin hiện có (Ứng dụng, Nhật ký, Thành viên, danh sách, chi tiết, bảng theo trạng thái), When tìm chuỗi ` · ` do code ghép, Then không còn; thay theo T32: số đếm là nhãn số nhỏ cạnh chữ, thông tin phụ nối bằng dấu phẩy, tên kèm ghi chú dùng ngoặc ("{tên} (đã rời)"), trước/sau là hai dòng hoặc hai phần tử cách khoảng.
2. Given dấu ` · ` nằm trong CSS (nội dung giả), When kiểm, Then cũng bỏ theo cùng luật.
3. Given test lint hoặc test đơn vị, When chạy, Then có kiểm chặn chuỗi ` · ` mới trong `apps/admin/src` (trừ comment).
4. Given e2e hiện có khẳng định chữ chứa ` · `, When cập nhật, Then khẳng định chữ mới, không hạ tiêu chí khác.
5. Không thêm khoá chữ mới; cần chữ mới thì dừng và hỏi UX-lite.

**Agent:** không liên quan.
**Ngoài phạm vi:** tiêu đề tài liệu Markdown.
**Phụ thuộc:** không. Mẫu: flow C05 T32, KV10. **Size:** routine.

