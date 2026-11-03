# C06 · Liên hệ, Công việc, kit "Khởi đầu": stories và tiêu chí nghiệm thu

> Trạng thái: **spec đã duyệt** (03/11/2026, PR #96; S10 hoãn theo Q2) · PM · 03/11/2026 · Nguồn: `origin/main` tại `5984372`.
> Issue tạo 03/11/2026: S01 #97, S02 #98, S03 #99, S04 #100, S05 #101, S06 #102, S07 #103, S08 #104, S09 #105; S10 hoãn, không có issue. **10 story:** 8 `size:core`, 2 `size:routine` (S02, S06). Cổng kỹ thuật điểm 1–2: ADR-018 (PR #106). UX S08: PR #107 (thêm tiêu chí 8).
> Truy vết từ C02: C02-S08 (thực thi dữ liệu mẫu) → **C06-S10**; C02-S09 (màn quản lý cài đặt) → **C06-S08** phần xem và cài kit; phần tắt/bật trên giao diện hoãn (N37, Q3).
> "Cổng kỹ thuật điểm N" là mục N trong phần "Cổng kỹ thuật" của brief. "Quyền sửa liên hệ", "quyền xem việc"... là các khoá quyền của module theo ADR-015; tên khoá do Dev đặt theo ADR-005 §3.

## Thứ tự và cách kiểm

```mermaid
flowchart LR
  S01["S01 · Lưu, sửa liên hệ"] --> S02["S02 · Việc và trạng thái"]
  S02 --> S07["S07 · Kit Khởi đầu"]
  S02 --> S03["S03 · Giao việc"]
  S02 --> S04["S04 · Gắn liên hệ"]
  S01 --> S05["S05 · Tìm liên hệ"]
  S03 & S04 --> S06["S06 · Lọc việc, trễ hạn"]
  S07 --> S08["S08 · Màn Ứng dụng"]
  S05 & S06 & S07 --> S09["S09 · Trên admin tự sinh"]
  S07 -.-> S10["S10 · Dữ liệu mẫu (nếu giữ)"]
```

| Story | Chờ thêm | Cần UX | Cần ADR |
|---|---|---|---|
| S01, S02, S07 | — | Không | Không (ADR-005, 015, 016) |
| S03, S04 | Cổng kỹ thuật điểm 1 | Không | ADR-018 (đã duyệt) |
| S05, S06 | Bộ chạy truy vấn danh sách (C05) | Không | ADR-009, ADR-018 (đã duyệt) |
| S08 | — | **Có** (đã duyệt, PR #107) | Không |
| S09 | C05 merge | `ux-lite` khoá chữ | Không |
| S10 | Q2 = giữ | Không (dùng bản nháp S08) | **Có** (điểm 3) |

- Mọi test lệnh/truy vấn chạy trên Postgres thật. Mọi story kiểm: thiếu quyền, sai workspace, module chưa bật/đã tắt đều bị từ chối và không đổi dữ liệu (gate C02-S06).
- Dữ liệu fixture có tên, SĐT, email giả; mọi story chạm dữ liệu cá nhân kiểm log không chứa các giá trị đó (luật 6).
- Module và kit đăng ký tại điểm ghép ứng dụng; `packages/platform` không nhắc id module hay kit (C02-S10 giữ ranh giới).
- Đổi manifest/schema sự kiện thì ghi `CHANGELOG.md` của module ("Định nghĩa xong").

---

### C06-S01 · Lưu và sửa liên hệ

**Là** Chủ hoặc Nhân viên có quyền sửa liên hệ, **tôi muốn** lưu tên, số điện thoại, email và ghi chú của khách hoặc đối tác **để** có một danh bạ chung thay cho sổ tay và tin nhắn Zalo.

**Tiêu chí chấp nhận**

1. Given module Liên hệ đang bật và actor có quyền sửa liên hệ, When tạo liên hệ với tên "Nguyễn Thị Lân" và SĐT "0912 345 678", Then liên hệ được lưu với SĐT dạng chuẩn hoá, có nhật ký và sự kiện tạo liên hệ trong outbox cùng transaction; payload sự kiện chỉ có định danh, không có tên, SĐT, email, ghi chú.
2. Given SĐT viết "+84 912 345 678", "84912345678" hoặc "0912.345.678", When tạo hoặc sửa, Then được hiểu là cùng số "0912345678".
3. Given workspace A đã có liên hệ dùng "0912345678", When tạo liên hệ khác hoặc sửa liên hệ khác sang số đó ở A, Then bị từ chối với mã lỗi SĐT trùng kèm định danh liên hệ đang dùng số; Given số đó chỉ có ở workspace B, When tạo ở A, Then thành công và kết quả không tiết lộ gì về B.
4. Given tên rỗng, chỉ có khoảng trắng hoặc dài hơn 200 ký tự; SĐT sau chuẩn hoá không phải di động 10 số bắt đầu bằng 0 hoặc cố định 11 số bắt đầu bằng 02; email sai định dạng; ghi chú dài hơn 5.000 ký tự, When tạo hoặc sửa, Then bị từ chối với lỗi theo từng trường và không ghi gì. SĐT, email, ghi chú không bắt buộc; nhiều liên hệ được để trống SĐT.
5. Given Chủ chạy thử tạo/sửa liên hệ, When chưa duyệt, Then không có thay đổi; When duyệt, Then áp dụng đúng bản đã xem; Given liên hệ bị sửa sau khi chạy thử, When duyệt, Then yêu cầu duyệt bản nháp mới (C03).
6. Given một lần sửa liên hệ đã áp dụng, When hoàn tác và liên hệ chưa bị sửa tiếp, Then trở về giá trị cũ, có nhật ký liên kết hai lần chạy; Given đã bị sửa tiếp, Then hoàn tác bị từ chối vì xung đột. Given một lần tạo liên hệ, When hoàn tác và liên hệ chưa bị sửa, Then liên hệ không còn (S04 thêm điều kiện việc gắn).
7. Given actor thiếu quyền sửa liên hệ, actor của workspace khác, hoặc module Liên hệ chưa bật/đã tắt, When gọi lệnh tạo/sửa, Then bị từ chối và không đổi dữ liệu.
8. Given manifest Liên hệ, When kiểm, Then tên, SĐT, email, ghi chú được khai là dữ liệu cá nhân; module khai khoá quyền xem và khoá quyền sửa; validator C02 nhận manifest không lỗi. Log của mọi ca trên không chứa tên, SĐT, email, ghi chú của fixture.

**Agent:** lệnh tạo và sửa liên hệ là công cụ soạn bản nháp (`agent: propose`); agent không tự áp dụng.
**Ngoài phạm vi:** đọc danh sách và tìm kiếm (S05); lưu trữ/xoá (N36); gộp trùng, nhập Excel (N35); địa chỉ, nhãn, loại liên hệ (N38); SĐT nước ngoài; màn hình (S09).
**Phụ thuộc:** C02, C03; ADR-005, 015, 016. Không cần UX. **Size:** core.

---

### C06-S02 · Tạo việc và chuyển trạng thái

**Là** thành viên có quyền sửa việc, **tôi muốn** ghi việc cần làm có ngày hạn và đánh dấu tiến độ **để** không quên việc đã hứa với khách hay với nhau.

**Tiêu chí chấp nhận**

1. Given module Công việc đang bật và actor có quyền sửa việc, When tạo việc với tiêu đề, ghi chú và ngày hạn (không bắt buộc), Then việc ở trạng thái Cần làm, có nhật ký và sự kiện tạo việc; payload chỉ có định danh, không có tiêu đề, ghi chú.
2. Given việc ở một trạng thái, When chuyển theo danh sách được phép: Cần làm → Đang làm, Cần làm → Xong, Đang làm → Xong, Cần làm/Đang làm → Đã huỷ, Xong/Đã huỷ → Cần làm (mở lại), Then trạng thái đổi, có nhật ký và sự kiện đổi trạng thái kèm trạng thái cũ và mới.
3. Given việc Đã huỷ (hoặc chuyển bất kỳ ngoài danh sách ở ca 2), When chuyển sang Xong, Then bị từ chối với lý do chuyển không được phép, trạng thái giữ nguyên.
4. Given ngày hạn, When lưu, Then là một ngày lịch theo giờ Việt Nam, không có giờ (cổng kỹ thuật điểm 2); ngày không tồn tại (ví dụ 31/02) bị từ chối; ngày đã qua được phép.
5. Given tiêu đề rỗng, chỉ khoảng trắng hoặc dài hơn 200 ký tự, hoặc ghi chú dài hơn 5.000 ký tự, When tạo/sửa, Then bị từ chối theo trường, không ghi gì.
6. Given lần tạo, sửa hoặc đổi trạng thái đã áp dụng, When hoàn tác và việc chưa bị đổi tiếp, Then trở về như trước; Given đã bị đổi tiếp, Then từ chối vì xung đột.
7. Given module Công việc khai phụ thuộc Liên hệ, When Chủ chạy thử cài Công việc ở workspace chưa bật Liên hệ, Then bản nháp cài kèm Liên hệ (C02-S05); Given Công việc đang bật, When chạy thử tắt Liên hệ, Then bị chặn và nêu Công việc.
8. Given actor thiếu quyền sửa việc, sai workspace hoặc module Công việc chưa bật/đã tắt, When gọi lệnh, Then bị từ chối, không đổi dữ liệu. Tiêu đề và ghi chú việc khai là dữ liệu cá nhân (có thể chứa tên, SĐT khách); log không chứa chúng.

**Agent:** lệnh tạo, sửa, đổi trạng thái việc là công cụ soạn bản nháp.
**Ngoài phạm vi:** người phụ trách (S03), gắn liên hệ (S04), lọc (S06), xoá việc (dùng Đã huỷ hoặc hoàn tác), nhắc hạn, việc lặp lại, việc con, bình luận, tệp (N33, N38).
**Phụ thuộc:** S01 (khai phụ thuộc Liên hệ). Mẫu module theo S01. Ngày hạn: cổng kỹ thuật điểm 2 (trả lời trên issue nếu không cần ADR). Không cần UX. **Size:** routine.

---

### C06-S03 · Giao việc cho thành viên

**Là** Chủ, **tôi muốn** giao việc cho một người trong đội **để** ai cũng biết việc nào của mình.

**Tiêu chí chấp nhận**

1. Given thành viên X đang hoạt động trong workspace, When người có quyền sửa việc giao hoặc đổi người phụ trách sang X lúc tạo hoặc sửa việc, Then lưu, có nhật ký và sự kiện giao việc chỉ chứa định danh.
2. Given người được chọn không phải thành viên đang hoạt động (đã bị gỡ, lời mời chưa nhận, thành viên workspace khác), When giao, Then bị từ chối với cùng một mã lỗi, không tiết lộ người đó có tồn tại hay thuộc workspace nào.
3. Given việc đang giao cho X, When X bị gỡ khỏi workspace (C01-S06), Then việc giữ nguyên trạng thái và người phụ trách; khi đọc việc thấy người phụ trách không còn trong workspace; giao lại cho người khác hoặc bỏ người phụ trách được.
4. Given việc có người phụ trách, When bỏ người phụ trách, Then việc không có ai phụ trách, có nhật ký.
5. Given lần giao việc đã áp dụng, When hoàn tác về người cũ và người cũ đã bị gỡ khỏi workspace, Then hoàn tác bị từ chối; người cũ còn hoạt động và việc chưa bị đổi tiếp thì hoàn tác thành công.
6. Given lệnh giao việc, When kiểm thành viên, Then dùng hợp đồng công khai của lõi `identity` theo cổng kỹ thuật điểm 1, không đọc thẳng bảng của `identity`; kiểm ranh giới C02-S10 đạt.
7. Given Nhân viên có quyền sửa việc, When giao việc cho Chủ hoặc Nhân viên khác, Then được phép (Nhân viên phân việc cho nhau, giả định).

**Agent:** lệnh giao việc là công cụ soạn bản nháp; tìm thành viên theo tên thuộc C08.
**Ngoài phạm vi:** báo cho người được giao (N33); nhiều người phụ trách một việc; Nhân viên chỉ thấy việc của mình (N39).
**Phụ thuộc:** S02; cổng kỹ thuật điểm 1; C01-S06. Không cần UX. **Size:** core.

---

### C06-S04 · Gắn việc với một liên hệ

**Là** Chủ, **tôi muốn** gắn việc với khách liên quan **để** biết việc "gọi lại báo giá" là cho ai.

**Tiêu chí chấp nhận**

1. Given liên hệ L ở cùng workspace và actor có quyền sửa việc và quyền xem liên hệ, When tạo hoặc sửa việc gắn L, Then lưu, có nhật ký; đọc việc thấy định danh và tên L (khi có quyền xem liên hệ).
2. Given liên hệ không tồn tại hoặc thuộc workspace khác, When gắn, Then bị từ chối với cùng một mã lỗi, không tiết lộ liên hệ có tồn tại ở đâu.
3. Given actor có quyền sửa việc nhưng không có quyền xem liên hệ, When gắn việc vào một liên hệ, Then bị từ chối, để không dùng việc để dò danh bạ.
4. Given việc đang gắn L, When bỏ gắn, Then việc không còn liên hệ, có nhật ký; mỗi việc gắn tối đa một liên hệ.
5. Given L có ít nhất một việc gắn, When hoàn tác lần tạo L, Then bị từ chối và nêu lý do còn việc gắn; không có việc nào trỏ tới liên hệ không còn.
6. Given Công việc bị tắt rồi bật lại (C02-S06), When đọc việc, Then người phụ trách và liên hệ gắn giữ nguyên.
7. Given lệnh gắn liên hệ, When kiểm tồn tại, Then dùng hợp đồng công khai của module Liên hệ theo cổng kỹ thuật điểm 1, không đọc thẳng bảng Liên hệ; kiểm ranh giới C02-S10 đạt.

**Agent:** gắn/bỏ gắn liên hệ là một phần lệnh tạo/sửa việc, soạn bản nháp.
**Ngoài phạm vi:** gắn nhiều liên hệ; gắn vào bản ghi module khác (N34); lịch sử chăm sóc khách.
**Phụ thuộc:** S01, S02; cổng kỹ thuật điểm 1. Không cần UX. **Size:** core.

---

### C06-S05 · Tìm liên hệ theo tên hoặc số điện thoại

**Là** Chủ hoặc Nhân viên đang trả lời khách trên điện thoại, **tôi muốn** gõ vài chữ không dấu hoặc vài số cuối là ra đúng người **để** không phải lục sổ.

**Tiêu chí chấp nhận**

1. Given liên hệ "Nguyễn Thị Lân", When tìm "lan", "LÂN" hoặc "thi lan", Then liên hệ có trong kết quả (không phân biệt dấu, hoa thường).
2. Given liên hệ SĐT "0912345678", When tìm "+84912345678", "0912 345 678" hoặc "5678", Then liên hệ có trong kết quả; tìm dãy số ít hơn 4 chữ số không tìm theo SĐT.
3. Given workspace có liên hệ, When xem danh sách không có từ khoá, Then liên hệ sửa gần nhất đứng trước, phân trang theo ADR-009; Given workspace chưa có liên hệ, Then danh sách rỗng, không lỗi.
4. Given liên hệ có việc gắn (S04), When xem chi tiết liên hệ, Then thấy các việc đang Cần làm/Đang làm gắn với liên hệ đó (khi có quyền xem việc).
5. Given actor thiếu quyền xem liên hệ, sai workspace hoặc module tắt, When truy vấn, Then bị từ chối; liên hệ của workspace B không bao giờ xuất hiện trong kết quả của A (thêm vào bộ test đọc chéo C01-S09).
6. Given truy vấn danh sách/chi tiết, When admin tự sinh và công cụ đọc của agent gọi, Then dùng cùng hợp đồng truy vấn theo ADR-009, không có truy vấn riêng cho từng nơi dùng.

**Agent:** truy vấn là công cụ đọc (agent tự chạy); trường cá nhân được che theo C07.
**Ngoài phạm vi:** tìm theo ghi chú, tìm gần đúng khi gõ sai chính tả, sắp xếp tuỳ chọn, xuất danh sách (N15).
**Phụ thuộc:** S01; ADR-009 duyệt; ca 4 cần S04. Không cần UX. **Size:** core.

---

### C06-S06 · Lọc việc và xem việc trễ hạn

**Là** Chủ, **tôi muốn** xem việc của từng người và việc đã trễ hạn **để** nhắc đúng người, đúng lúc.

**Tiêu chí chấp nhận**

1. Given có việc ở nhiều trạng thái, người phụ trách và liên hệ, When lọc theo trạng thái, theo người phụ trách, theo liên hệ, hoặc kết hợp, Then chỉ trả việc khớp mọi điều kiện, phân trang theo ADR-009.
2. Given actor là X, When lọc "việc của tôi", Then trả việc đang giao cho X; Given X chưa có việc, Then danh sách rỗng, không lỗi.
3. Given việc Cần làm hạn ngày 05/11/2026, When lọc trễ hạn lúc 23:30 ngày 05/11 giờ Việt Nam, Then việc **chưa** trễ; When lọc lúc 00:10 ngày 06/11 giờ Việt Nam, Then việc trễ. Việc Xong, Đã huỷ hoặc không có ngày hạn không bao giờ trễ.
4. Given không có từ khoá lọc, When xem danh sách, Then việc chưa xong đứng trước, trong đó ngày hạn sớm hơn đứng trước, việc không có ngày hạn đứng sau.
5. Given actor thiếu quyền xem việc, sai workspace hoặc module tắt, When truy vấn, Then bị từ chối; việc của workspace B không bao giờ xuất hiện (bộ test đọc chéo C01-S09).
6. Given admin tự sinh, bảng theo trạng thái và công cụ đọc của agent, When gọi, Then dùng cùng hợp đồng truy vấn ADR-009.

**Agent:** truy vấn là công cụ đọc ("việc nào trễ hạn?", "việc của Hoa").
**Ngoài phạm vi:** nhắc hạn tự động (N33), lịch dạng tháng, thống kê.
**Phụ thuộc:** S02, S03, S04; ADR-009 duyệt; cổng kỹ thuật điểm 2. Không cần UX. **Size:** routine.

---

### C06-S07 · Cài kit "Khởi đầu" vào workspace trống

**Là** Chủ của workspace mới, **tôi muốn** cài một kit có sẵn Liên hệ và Công việc qua một lần duyệt **để** có ngay công cụ dùng được mà không phải ghép từng phần. Đồng thời là bài kiểm "lõi xong" với module thật.

**Tiêu chí chấp nhận**

1. Given workspace mới chưa có kit, When Chủ chạy thử cài "Khởi đầu", Then bản nháp nêu Liên hệ và Công việc sẽ bật, quyền Nhân viên sẽ có (xem, sửa liên hệ; xem, sửa việc, theo Q4), không nêu tự động hoá, website hay onboarding nào; dữ liệu không đổi.
2. Given Chủ duyệt, When áp dụng, Then Liên hệ bật trước Công việc, kit được ghi nhận, có nhật ký và sự kiện cài; ngay sau đó Chủ tạo được liên hệ và việc (S01, S02).
3. Given Nhân viên đã nhận lời mời, When tạo/sửa liên hệ và việc, Then thành công; When chạy thử cài hoặc tắt module, Then bị từ chối vì thiếu quyền quản lý cài đặt.
4. Given workspace có liên hệ và việc, When Chủ tắt Công việc qua API (C02-S06), Then lệnh và truy vấn của Công việc bị chặn, Liên hệ vẫn dùng được; When bật lại, Then việc cũ còn nguyên định danh và nội dung.
5. Given Công việc đang bật, When Chủ chạy thử tắt Liên hệ, Then bị chặn và nêu Công việc.
6. Given "Khởi đầu" đã cài, When cài lại cùng phiên bản, Then không đổi gì, không phát sự kiện mới; Given kit khác, Then bị từ chối (C02-S07).
7. Given agent soạn bản nháp cài kit trong quyền của Chủ, When chưa có người duyệt, Then không có gì được áp dụng.
8. Given S01, S02, S07 đã xong, When so `packages/platform` với trước C06, Then không có id `contacts`, `tasks` hay id kit trong lõi; mọi sửa lõi được liệt kê trong PR kèm lý do và Tech Lead xác nhận là thiếu sót chung (không phải nhánh riêng cho hai module).
9. Given workspace A và B cùng cài "Khởi đầu", When người của B đọc hoặc ghi liên hệ, việc của A bằng mọi đường (lệnh, truy vấn, định danh đoán được), Then không được (bộ test đọc chéo C01-S09).
10. Given danh mục kit của bản production, When liệt kê, Then có "Khởi đầu", không có kit hay module fixture của C02/C04.

**Agent:** soạn bản nháp cài kit trong quyền của Chủ; không tự áp dụng, không tăng quyền Nhân viên.
**Ngoài phạm vi:** dữ liệu mẫu (S10/Q2), cấu hình theo ngành, nhiều kit, nâng/gỡ kit (ADR-016), tắt/bật trên giao diện (N37).
**Phụ thuộc:** S01, S02; C02-S05–S07. Không cần UX. **Size:** core.

---

### C06-S08 · Màn Ứng dụng: xem đã cài và cài kit "Khởi đầu"

**Là** Chủ, **tôi muốn** thấy workspace đang dùng những gì và tự cài kit "Khởi đầu" trên điện thoại **để** không phải nhờ ai gọi API.

**Tiêu chí chấp nhận**

1. Given workspace chưa có kit, When Chủ mở màn Ứng dụng, Then thấy kit "Khởi đầu", nó sẽ thêm gì (Liên hệ, Công việc, Nhân viên làm được gì) và lối bắt đầu cài.
2. Given Chủ bắt đầu cài, When hệ thống chạy thử, Then Chủ thấy bản nháp theo mẫu bản nháp C03 đã duyệt; chỉ khi Chủ duyệt mới áp dụng; bỏ bản nháp thì không có gì đổi.
3. Given đã cài, When mở màn, Then thấy kit đã cài và từng module đang bật hay đang tắt, kể cả module tắt qua API; không hiện phiên bản, hash hay thuật ngữ kỹ thuật cho người dùng.
4. Given Nhân viên, When mở màn, Then xem được những gì đã cài nhưng không có lối cài; gọi thẳng API cài vẫn bị từ chối.
5. Given cài thất bại (kit đã cài ở phiên khác, dữ liệu đổi sau khi xem, mất mạng), When duyệt, Then Chủ thấy lý do bằng chữ trong `copy/vi.md` và trạng thái không đổi; bản nháp hết hạn hoặc bị thay theo hành vi C03.
6. Given màn rộng 360px, When thực hiện ca 1–3, Then làm trọn được mà không cuộn ngang; mọi chữ lấy từ `copy/vi.md`.
7. Given danh mục, When hiển thị, Then chỉ có kit production ("Khởi đầu"), không có fixture.
8. Given workspace chưa có kit, When Chủ mở Trang chính, Then câu C01 "Phần này sẽ có ở bản sau" được thay bằng câu và nút "Xem bộ ứng dụng" dẫn tới màn Ứng dụng (màn H1 ở `flows/C06.md`; người dùng chốt UX Q2 ngày 03/11/2026).

**Agent:** không thêm công cụ; bản nháp cài kit do agent soạn (C08) hiện trong cùng mẫu bản nháp.
**Ngoài phạm vi:** tắt/bật module trên giao diện (N37), cài lẻ module, danh mục nhiều kit, mô tả kit dài kèm ảnh.
**Phụ thuộc:** S07; thiết kế UX được duyệt (`docs/design/flows/C06.md` + màn). Không cần C05. **Size:** core.

---

### C06-S09 · Dùng Liên hệ và Công việc trên admin tự sinh

**Là** Chủ hoặc Nhân viên, **tôi muốn** thêm, tìm, sửa liên hệ và việc, kéo việc qua các trạng thái ngay trên điện thoại **để** dùng hằng ngày mà không cần chat.

**Tiêu chí chấp nhận**

1. Given hai module khai báo màn danh sách, chi tiết, form (và bảng theo trạng thái cho Công việc) theo hợp đồng C05, When admin tự sinh dựng, Then có đủ màn mà C06 không viết component màn riêng.
2. Given màn 360px, When Chủ tạo liên hệ, tạo việc giao cho một Nhân viên và gắn liên hệ đó, rồi chuyển việc sang Xong, Then cả luồng làm được, mỗi thay đổi có trong nhật ký (e2e).
3. Given SĐT trùng hoặc chuyển trạng thái không được phép, When lưu, Then người dùng thấy thông báo lấy từ `copy/vi.md`, biết liên hệ nào đang dùng số đó; không có mã lỗi kỹ thuật trên màn.
4. Given chưa có liên hệ hoặc việc, When mở danh sách, Then thấy trạng thái rỗng theo mẫu C05.
5. Given thành viên chỉ có quyền xem (workspace test cài kit fixture chỉ cấp quyền xem cho Nhân viên), When mở màn, Then không có lối sửa; gọi thẳng vẫn bị từ chối.
6. Given Công việc đang tắt, When mở admin, Then không thấy Công việc trong điều hướng; Liên hệ vẫn dùng được.
7. Given việc trễ hạn, When xem danh sách việc, Then nhận ra được việc nào trễ hạn mà không cần mở từng việc (theo mẫu C05).
8. Mọi nhãn module, trường, trạng thái là khoá trong `copy/vi.md` do UX-lite thêm trước khi code.

**Agent:** không thêm; thao tác trên màn đi qua cùng lệnh agent dùng.
**Ngoài phạm vi:** màn làm tay riêng cho Liên hệ/Công việc; mọi khả năng dựng màn còn thiếu thuộc C05 (mở issue cho C05, không tự dựng).
**Phụ thuộc:** S05, S06, S07; C05 merge; UX-lite khoá chữ. Tách làm hai (Liên hệ, Công việc) nếu C05 chưa có bảng theo trạng thái. **Size:** core.

---

### C06-S10 · Chọn thêm dữ liệu mẫu khi cài kit *(chỉ làm nếu Q2 = giữ; đề xuất hoãn)*

**Là** Chủ cài kit lần đầu, **tôi muốn** tuỳ chọn có sẵn vài việc gợi ý **để** biết bắt đầu từ đâu.

**Tiêu chí chấp nhận**

1. Given kit "Khởi đầu" khai 3 việc gợi ý làm dữ liệu mẫu (không có liên hệ giả, không dữ liệu cá nhân), When Chủ chạy thử cài kit có chọn dữ liệu mẫu, Then bản nháp nêu rõ 3 việc sẽ được tạo; không chọn thì bản nháp không có.
2. Given Chủ duyệt, When áp dụng, Then 3 việc được tạo bằng lệnh của Công việc trong cùng lô cài kit, sau khi Công việc đã bật; lỗi ở bất kỳ bước nào thì rollback cả lô.
3. Given cài lại cùng kit hoặc gửi lại cùng khoá chống trùng, When áp dụng, Then không tạo thêm việc mẫu.
4. Given Nhân viên hoặc agent, When yêu cầu dữ liệu mẫu, Then không có đường tự áp dụng; chỉ Chủ duyệt.
5. Given việc mẫu đã tạo, When Chủ huỷ hoặc hoàn tác từng việc, Then làm được như việc thường.

**Agent:** agent có thể đề xuất chọn dữ liệu mẫu trong bản nháp cài kit; không tự áp dụng.
**Ngoài phạm vi:** liên hệ mẫu, dữ liệu mẫu theo ngành, xoá hàng loạt dữ liệu mẫu.
**Phụ thuộc:** S07, S08; cổng kỹ thuật điểm 3 (ADR-016 §4). **Size:** core.
