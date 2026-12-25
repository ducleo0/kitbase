# ADR-024 · Bảng lưới admin: sửa trên ô, đổi trạng thái trên dòng, sắp xếp chữ tiếng Việt, xem nhanh và view

Trạng thái: **đã duyệt** 24/12/2026 (product owner duyệt trong chat, ghi ở #232). Thanh view chỉ làm mức A; mức B (tự lưu view) không làm ở đợt này
Ngày: 24/12/2026
Sửa câu (25/12/2026, theo C05-S18 AC7 đã sửa ở PR #322): §1 "Sửa chồng" nói cả hai lần sửa hoàn tác được, sai với ADR-002 §8 bước 3. Sửa cho khớp: chỉ lần sửa sau cùng hoàn tác được. Không đổi hành vi hay hợp đồng.
Nguồn: [issue #232](https://github.com/ducleo0/kitbase/issues/232) (product owner chọn bảng lưới, sửa trên ô, side panel, khung kiểu Twenty từ 768px); nền `758203cef79fd38db75a6dd031b67e763f70defc`.
Liên quan: [ADR-002](ADR-002-lop-lenh.md) §8/§10/§11, [ADR-009](ADR-009-truy-van-api-doc.md) §3/§6/G5/G6/G7, [ADR-019](ADR-019-hop-dong-admin-tu-sinh.md) §1–§6.1/§8, [ADR-021](ADR-021-truong-workspace-tu-them.md) §4, [ADR-023](ADR-023-nang-cap-sao-luu-khoi-phuc-tu-host.md) · C05 brief Q4, N48.

## Bối cảnh

Issue #232 đổi admin tự sinh từ 768px trở lên sang kiểu Twenty: bấm ô để sửa, bấm dòng mở panel xem nhanh, thanh view, nút Lọc/Sắp xếp, chỉnh độ rộng cột. Dưới 768px giữ dòng hai tầng. Thiết kế (UX) đang làm song song; ADR này chỉ trả lời phần kỹ thuật.

Hiện trạng trên `main`:

- Form sửa (ADR-019 §3) đã gửi **chỉ ô thay đổi**, nguồn `admin`, áp dụng ngay (C05 Q4), có idempotency và lỗi theo ô (§4, §8.1). Metadata chỉ trả form khi người xem có quyền view **và** quyền lệnh (`registry/schema.ts`).
- Lệnh sửa của Liên hệ và Công việc có lệnh ngược (`restore` theo snapshot). Nhật ký chỉ ghi cột `revision`, nên hoàn tác bị chặn khi bản ghi đã bị sửa tiếp (ADR-002 §8), không ghi đè.
- Không có quyền theo cột hay theo dòng (ADR-009 G5, G6).
- `status` của Công việc không nằm trong form sửa; chỉ đổi được bằng máy trạng thái, mà máy chỉ có hiệu lực khi kanban tham chiếu bằng `moveWith` (ADR-019 §2, §6.1).
- Sắp xếp: một trường trong allowlist `sorts`, có index `(workspace_id, cột)` (ADR-009 §3, §8). Câu `ORDER BY` dùng collation mặc định của database. Đo trên `postgres:18` local: collation mặc định xếp `Ấn < Anh < Ánh` và `Đặng < Dũng < Duy`; collation ICU `vi-x-icu` có sẵn trong image và xếp đúng `Anh < Ánh < Ấn`, `Dũng < Duy < Đặng`. Hiện chưa module nào khai sắp theo cột chữ.
- ADR-009 và ADR-019 ("Khi nào xem lại") đều để ngoài phạm vi **bộ lọc do người dùng tự lưu**.

## Các phương án

| Vấn đề | Phương án chọn | Phương án khác | Chi phí đổi sau này |
|---|---|---|---|
| Sửa một ô | Dùng lại form sửa ADR-019 §3, suy ra ô nào sửa được từ metadata sẵn có | Thêm khoá `inlineEdit` vào manifest cho từng cột; thêm lệnh lõi sửa một trường | Thấp: thêm khoá tắt sau nếu module cần |
| Chống sửa chồng | Giữ N48: ô cuối cùng thắng, chỉ ô đó bị ghi | Thêm `expectedRevision` vào lệnh sửa | Thấp: thêm input optional là minor |
| Đổi trạng thái trên dòng | Cho view `list` khai `moveWith` như kanban | Ô trạng thái chỉ đọc trên bảng; đưa `status` vào form sửa (phá máy trạng thái) | Thấp |
| Sắp theo cột chữ | Collation ICU `vi-x-icu` cho câu sắp và index | Collation mặc định (sai thứ tự tiếng Việt); sắp theo `vn_fold` (gộp `D`/`Đ`, `a`/`á`) | Trung bình: đổi collation phải dựng lại index |
| Độ rộng cột | Lưu ở trình duyệt, theo người + workspace + view | Bảng mới trên máy chủ | Thấp |
| Thanh view | Mức A: "Tất cả" + bộ lọc có tên module đã khai | Mức B: người dùng tự lưu view (bảng mới, lệnh mới) | Mức B cần quyết định phạm vi và bổ sung ADR |
| Side panel | Dùng lại view `detail` và truy vấn `ids: [id]` | Truy vấn "xem nhanh" riêng | Thấp |

## Quyết định đề xuất

### 1. Sửa trên ô = form sửa với một ô (làm rõ ADR-019 §3, không đổi manifest)

Admin **tự suy ra** ô nào sửa được từ metadata đang có; module không khai thêm gì. Một ô của view `list` hoặc `detail` sửa được khi đủ cả năm điều kiện:

1. Khổ màn ≥ 768px (dưới mức này giữ hành vi C05 hiện tại).
2. Metadata có form `mode: 'edit'` cho cùng entity. Vì metadata đã bỏ form khi thiếu quyền lệnh, đây chính là kiểm quyền; **không có quyền theo cột** (G5/G6 giữ nguyên).
3. `query` của form **bằng** `query` của view đang hiện. Khi đó giá trị trên dòng là snapshot hợp lệ của form, không cần đọc thêm. Khác truy vấn thì ô chỉ đọc, sửa qua form.
4. Cột của ô là đích của một binding trong form, không `readOnly`, kiểu thuộc allowlist ADR-019 §5. `ref`/`member` dùng picker C05-S10.
5. Lệnh sửa có `inverse` dạng `command`. Không có thì ô chỉ đọc (issue yêu cầu mọi lần sửa trên ô có Hoàn tác).

Khi người dùng xác nhận ô (Enter, rời ô, chọn trong picker):

- Giá trị không đổi so với dòng thì **không gửi lệnh**. Đổi thì gửi `{ [idInput]: row.id, [input]: giá trị mới }`, quy tắc null/bỏ thuộc tính như ADR-019 §3. Mỗi lần xác nhận một ô là một lệnh; không sửa nhiều ô một lượt, không dán vùng.
- Nguồn `admin`, áp dụng ngay, idempotency C03: giữ key khi thử lại cùng giá trị, giá trị mới dùng key mới. Trong lúc gửi, ô đó khoá; ô khác vẫn sửa được.
- Thành công: đọc lại **đúng dòng đó** bằng cùng truy vấn với `ids: [id]` (một lượt đọc), giữ dòng tại chỗ. Thứ tự sắp, bộ lọc và tổng số cập nhật ở lần làm mới tiếp theo theo G7, để dòng không nhảy khỏi tầm mắt. Toast Hoàn tác dùng `runId` của lần chạy.
- Lỗi: ô giữ giá trị người dùng vừa gõ và hiện lỗi tại ô, chọn câu theo ADR-019 §8.1 (mã nghiệp vụ → `fieldCodes` → câu chung). Lỗi có `reference` (SĐT trùng) đọc tên theo §4. Lỗi không gắn được vào ô hiện ở banner.
- Hoàn tác: `undo(runId)` theo ADR-002 §8. Nếu bản ghi đã bị sửa tiếp (kể cả ô khác), hoàn tác bị từ chối với lý do, không ghi đè.
- **Sửa chồng (N48 giữ nguyên):** không so `revision`. Hai người sửa cùng một ô thì người lưu sau thắng; vì chỉ gửi ô đã đổi, các ô khác không bị ghi đè. Cả hai lần đều có nhật ký. Chỉ **lần sửa sau cùng** hoàn tác được; hoàn tác lần trước bị từ chối kèm lý do (giá trị hiện tại của ô khác giá trị "sau" của lần đó, ADR-002 §8 bước 3), không ghi đè lần sửa sau.
- Trường workspace tự thêm (ADR-021) sửa trên ô qua input `custom` của cùng lệnh, khi ADR-021 được hiện thực; ADR này không thêm gì cho phần đó.
- Agent không đổi: agent vẫn chạy thử và ra bản nháp (ADR-002).

### 2. Đổi trạng thái trên dòng: view `list` được khai `moveWith` (bổ sung ADR-019 §2, §6.1; đổi chuẩn manifest)

- View `list` được khai `moveWith: 'stateMachine:<tên>'` với cùng luật như kanban: máy cùng entity, `field` của máy nằm trong `columns` của view. Không cần `groupBy`, không có giới hạn 19 cột vì bảng không chia cột theo trạng thái.
- Ô của `field` đó mở menu các chuyển **đi ra** từ giá trị hiện tại, lấy từ metadata đã lọc theo quyền và cấu hình (§2). Admin gửi `{ [idInput]: row.id, [toInput]: đích, [expectedFromInput]: giá trị trên dòng }`. Lệnh vẫn khoá bản ghi và kiểm lại nguồn, cạnh, cấu hình, quyền; lệch nguồn bị từ chối như kanban. Hoàn tác theo lệnh ngược của lệnh chuyển. Sau đó xử lý như §1 (đọc lại dòng, toast, lỗi tại ô).
- Ô `field` của máy **không** sửa qua form ngay cả khi có binding: validator từ chối form sửa bind vào cột đang là `field` của một máy được view tham chiếu, để không có hai đường đổi trạng thái.
- Không khai `moveWith` trên list thì ô trạng thái chỉ đọc trên bảng (đổi qua kanban hoặc trang chi tiết).
- **Hợp đồng và phiên bản:** view `list` có `moveWith` vào phần admin của `contract_hash`, nhận diện theo `entity` + `query` + `moveWith`, giống kanban ở §6.1: thêm là minor, bỏ hoặc đổi `query`/`moveWith`/`entity` là major. Máy được list tham chiếu cũng tính là "được tham chiếu" theo §6, nên vào hợp đồng. Chuẩn manifest vẫn là 1.2 (trường optional trên view, minor SDK).
- Công việc: khai `moveWith` trên view `list` hiện có, dùng lại máy `tasks.status` của kanban; không đổi lệnh.

### 3. Sắp theo cột chữ dùng collation `vi-x-icu` (làm rõ ADR-009 §3, §8)

- Bộ chạy truy vấn danh sách sắp cột `kind: 'text'` bằng `COLLATE "vi-x-icu"`, ở cả `ORDER BY` lẫn so sánh keyset. Cột không phải chữ giữ nguyên.
- Index bắt buộc của cột chữ trong `sorts` là `(workspace_id, <cột> COLLATE "vi-x-icu")`. Test index của ADR-009 §8 kiểm đúng collation; thiếu thì CI đỏ.
- Module thêm cột vào `sorts` (ví dụ `name` của Liên hệ, `title` của Công việc) là minor theo ADR-009; migration của module chỉ **thêm** index. Bảng của doanh nghiệp nhỏ đủ nhỏ để `CREATE INDEX` trong migration thường; không cần `CONCURRENTLY`.
- Thanh "Sắp xếp" chỉ liệt kê cột thuộc `sorts` của truy vấn của view; vẫn một trường mỗi lần. `ref`, `member`, `longtext` không sắp được (ADR-009 §3).
- **Tự host:** phiên bản ICU đi theo image Postgres. Công cụ nâng cấp (ADR-023) kiểm `pg_collation` lệch phiên bản sau khi đổi image và chạy `REINDEX` các index dùng `vi-x-icu`, báo rõ trong log nâng cấp. Collation mặc định của database có cùng rủi ro, nên đây không phải rủi ro mới.

### 4. Độ rộng cột lưu ở trình duyệt

- Lưu trong `localStorage`, khoá theo id người dùng + id workspace + module + view; giá trị chỉ là tên cột → số px. Không có dữ liệu khách, không gửi lên máy chủ, không migration.
- Cột không còn trong metadata thì bỏ qua; thiếu giá trị thì dùng độ rộng mặc định của UX. Đổi máy hoặc trình duyệt thì về mặc định.
- Cột ẩn/hiện và thứ tự cột: cùng cách lưu này **nếu** UX đưa vào phạm vi; không đổi `columns` của manifest.

### 5. Thanh view: mức A dùng được ngay, mức B cần quyết định phạm vi

**Mức A (đề xuất cho đợt này):** thanh view = "Tất cả" + các `namedFilters` mà view đã chọn (ADR-019 §1). Công việc có "Của tôi", "Trễ hạn"; Liên hệ chỉ có "Tất cả". Không bảng mới.

- Trạng thái đang xem (view, bộ lọc, sắp xếp, panel đang mở) nằm trên URL để tải lại và gửi link được. URL chỉ chứa khoá view, toán tử và giá trị `enum`, ngày, UUID; **không** chứa `q` hay giá trị cột có `pii` (ADR-019 §4).

**Mức B (người dùng tự lưu view):** ADR-009 và ADR-019 đã để ngoài phạm vi. Làm thì cần bảng mới trong lõi, migration, RLS, lệnh tạo/đổi/xoá qua Lớp lệnh, và kiểm lại view đã lưu khi module nâng cấp bỏ bộ lọc hoặc cột. Trước khi Dev làm, cần PM đưa vào phạm vi và người dùng chốt các câu sau, rồi Tech Lead bổ sung mục vào ADR này:

| Câu hỏi | Đề xuất |
|---|---|
| View của riêng từng người hay chung cả workspace? | Riêng từng người trước; chung cần khoá quyền mới |
| Lưu gì? | Bộ lọc có tên, bộ lọc, sắp xếp, cột ẩn/thứ tự. Không lưu `q`, không lưu bộ lọc trên cột `pii` |
| Module nâng cấp bỏ khoá mà view đang dùng? | Bỏ phần không còn hợp lệ khi đọc, báo "view đã được điều chỉnh", không lỗi trang |
| Có hoàn tác thao tác lưu/xoá view không? | Có, theo mẫu snapshot của ADR-021 §1 |

### 6. Side panel xem nhanh: không cần hợp đồng truy vấn mới

- Panel hiện view `detail` của entity, đọc bằng chính truy vấn của view đó với `ids: [id]`, `include.refs`, và các danh sách `related` như trang chi tiết hiện có: **một HTTP request** mỗi lần mở (ADR-009 §4/§6). Trong lúc tải có thể hiện ngay các ô đã có trên dòng.
- Chỉ mở được khi metadata có view `detail` cho entity và người xem có quyền; không có thì bấm dòng không mở panel.
- Ô trong panel sửa được theo đúng §1/§2, so với `query` của view `detail`.
- URL chỉ thêm id bản ghi (UUID). Dưới 768px vẫn mở trang chi tiết như C05.

### 7. Trình tự và bằng chứng

| Phần | Story Dev | Bằng chứng Dev/QA bắt buộc |
|---|---|---|
| §1 | Sửa trên ô (list + panel) | Ô sửa được đúng năm điều kiện: thiếu quyền lệnh, khác query, cột readOnly, lệnh không inverse đều ra ô chỉ đọc; không đổi giá trị thì không có request; chỉ gửi đúng một input + id; retry cùng key không tạo hai lần chạy; lỗi tại ô (fieldCodes, SĐT trùng có reference); hoàn tác và hoàn tác bị chặn khi bản ghi đã sửa tiếp; đọc lại đúng một dòng; e2e Liên hệ + Công việc; dưới 768px không có sửa trên ô |
| §2 | Trạng thái trên dòng | Validator: list `moveWith` thiếu cột `field`, form bind vào cột của máy bị từ chối; metadata chỉ trả cạnh hợp lệ theo quyền/cấu hình; gọi cạnh sai và lệch nguồn bị lệnh từ chối; hoàn tác; `contract_hash` và `adminChange` (#198) phân loại thêm/bỏ list `moveWith` đúng minor/major; CHANGELOG Công việc |
| §3 | Sắp xếp | Postgres thật: `Anh < Ánh < Ấn`, `Dũng < Duy < Đặng`, phân trang keyset qua ranh giới chữ có dấu không trùng/sót dòng; test index bắt collation; CHANGELOG module thêm `sorts` |
| §4–§6 | Khung, thanh view mức A, panel | Panel một request; URL không chứa `q`/PII; độ rộng cột bỏ qua cột lạ; A/B workspace không lẫn dữ liệu |

Không có migration dữ liệu nghiệp vụ hay backfill. Migration duy nhất là index mới của module khi thêm `sorts`. Không thêm dịch vụ hạ tầng hay dependency lớn; thư viện bảng/lưới phía giao diện (nếu Dev muốn dùng) là quyết định riêng cần ADR theo danh sách bắt buộc.

## Hệ quả

**Dễ hơn:** module có form sửa là tự có sửa trên ô, không khai thêm. Mọi lần sửa trên ô vẫn qua Lớp lệnh, có nhật ký, hoàn tác và cùng quyền như form. Tên khách xếp đúng thứ tự tiếng Việt. Không bảng mới cho đợt này.

**Khó hơn hoặc phải chấp nhận:**

- Sửa nhanh hơn thì dễ sửa chồng hơn. Người lưu sau thắng ở đúng ô đó; lần trước vẫn xem và hoàn tác được trong nhật ký. Nếu khách phàn nàn thì thêm kiểm `revision` (xem mục dưới).
- Sau khi sửa, dòng có thể tạm nằm sai thứ tự hoặc không còn khớp bộ lọc cho tới lần làm mới; UX cần chữ/hiển thị cho trạng thái này.
- View đã lưu kiểu Twenty (mỗi người tự đặt tên, lưu bộ lọc) **chưa có** ở đợt này. Muốn có thì cần bước phạm vi và bổ sung ADR (§5 mức B).
- Công cụ nâng cấp tự host phải thêm bước kiểm phiên bản collation.

**Việc phải làm thêm:** SDK cho phép `moveWith` trên list và thêm luật validator §2; `contract-check.ts` thêm list `moveWith`; bộ chạy truy vấn thêm collation cho cột chữ; Liên hệ/Công việc thêm `sorts` và index; ADR-023 thêm bước kiểm collation.

## Cần người dùng duyệt

1. §1: sửa trên ô dùng lại form sửa, tự suy ra từ metadata; giữ "người lưu sau thắng" (N48), không kiểm `revision`.
2. §2: view `list` được khai `moveWith` để đổi trạng thái ngay trên dòng; thuộc hợp đồng như kanban. Nếu không duyệt: ô trạng thái chỉ đọc trên bảng.
3. §3: sắp cột chữ theo `vi-x-icu`, index theo collation đó, công cụ nâng cấp kiểm lệch collation.
4. §4–§6: độ rộng cột lưu ở trình duyệt; thanh view mức A; panel dùng view chi tiết. Mức B (tự lưu view) để sau, cần quyết định phạm vi riêng.

## Khi nào xem lại

- Có báo cáo thật về mất dữ liệu do hai người sửa cùng ô → thêm input optional `expectedRevision` cho lệnh sửa và lỗi "đã có người sửa".
- PM đưa view tự lưu vào phạm vi → bổ sung mục mức B (bảng, lệnh, quyền).
- Module cần tắt sửa trên ô dù có form sửa → thêm khoá tắt trên view (minor).
- Cần sắp theo tham chiếu/thành viên hoặc nhiều cột → đổi ADR-009 §3.
- Bảng có > 100.000 dòng mỗi workspace và tạo index trong migration làm nâng cấp chậm quá 1 phút → chuyển sang tạo index ngoài transaction.
