# ADR-018 · Tham chiếu giữa module, thành viên và kiểu ngày (C06)

Trạng thái: **đã duyệt** · người dùng · 03/11/2026 (PR #106), Q1–Q2 đồng ý theo đề xuất. Chưa áp dụng vào sản phẩm; triển khai qua C06-S02, S03, S04, S06.
Ngày: 2026-11-03
Liên quan: [ADR-002](ADR-002-lop-lenh.md) §3, §5, §6, §8, §11, [ADR-003](ADR-003-phan-tach-workspace.md) §1 (khoá ngoại hai cột), T1, [ADR-005](ADR-005-manifest-module-kit.md) §1, §6.5 (lint migration), [ADR-009](ADR-009-truy-van-api-doc.md) §3, §6, §8, [ADR-015](ADR-015-khoa-quyen-loi.md) §1, §2, [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §5, §7, [ADR-017](ADR-017-chuyen-phat-su-kien-viec-nen-c04.md) §1 · spec C06 ([PR #96](https://github.com/ducleo0/kitbase/pull/96)): `docs/product/epics/C06-lien-he-cong-viec/brief.md` mục "Cổng kỹ thuật" điểm 1, 2; `stories.md` S02, S03, S04, S06 · luật kiến trúc 1, 2, 4, 7 trong `CLAUDE.md`

**Quan hệ với ADR đã duyệt** (không sửa ADR cũ):

- **Đổi chuẩn manifest** (ADR-005 §1, ADR-009 §3, §6) theo cách tương thích: thêm hai `kind` cột (`member`, `date`), thêm một luật kiểm cho `ref`. Không bỏ trường nào.
- **Bổ sung ADR-005 §6.5** (lint migration): khoá ngoại sang schema khác được trỏ thêm tới `identity.member`.
- **Thực hiện chỗ ADR-002 §3 bước 5.3 đã hẹn** (`ctx.query` trong handler lệnh) và chốt cách kiểm quyền của nó, vì ADR-002 chưa nói.
- **Bổ sung ADR-009 §3, §4, §6**: toán tử lọc cho hai `kind` mới, cờ `inactive` trong `refs`.
- Không có hạ tầng mới. Điểm 3 của cổng kỹ thuật (thực thi dữ liệu mẫu, S10) **không** thuộc ADR này vì người dùng đã hoãn S10 (Q2, 03/11/2026).

## Bối cảnh

C06 là lần đầu một module thật trỏ tới bản ghi của nơi khác:

- **Công việc → Liên hệ** (S04): mỗi việc gắn tối đa một liên hệ. Công việc khai `dependsOn: { contacts }`.
- **Công việc → thành viên workspace** (S03): người phụ trách là một thành viên. Thành viên thuộc lõi `identity`, không phải module.

Spec đã chốt hành vi, còn thiếu cách làm:

| Yêu cầu | Story |
|---|---|
| Kiểm đích tồn tại **trong cùng workspace** bằng hợp đồng công khai, không đọc thẳng bảng của nơi khác (luật 4) | S03-6, S04-7 |
| Không tồn tại, thuộc workspace khác, đã bị gỡ, lời mời chưa nhận: **cùng một mã lỗi**, không tiết lộ gì | S03-2, S04-2 |
| Gắn liên hệ đòi **quyền xem liên hệ**, để không dùng việc dò danh bạ | S04-3 |
| Thành viên bị gỡ: việc giữ nguyên người phụ trách, đọc thấy "không còn trong workspace" | S03-3 |
| Hoàn tác giao việc về người đã bị gỡ: từ chối | S03-5 |
| Hoàn tác tạo liên hệ khi còn việc gắn: từ chối, **nêu lý do**; không việc nào trỏ tới liên hệ không còn | S04-5 |
| Tắt rồi bật Công việc: tham chiếu giữ nguyên | S04-6 |
| Ngày hạn là **ngày lịch giờ Việt Nam, không giờ**; 31/02 bị từ chối | S02-4 |
| "Trễ hạn" đổi đúng lúc 00:00 giờ Việt Nam; Xong, Đã huỷ, không có hạn thì không bao giờ trễ | S06-3 |
| "Việc của tôi" là bộ lọc, không phải quyền (ADR-009 Q4) | S06-2 |
| Việc chưa xong trước, trong đó hạn sớm trước, không có hạn sau | S06-4 |

Hiện trạng code (`origin/main` @ `200d0a5`):

- `CommandContext` (`packages/sdk/src/command.ts`) **chưa có** `ctx.query`. Lệnh lồng `ctx.execute` không kiểm quyền lại (ADR-002 §3).
- `identity.member` có khoá chính `(workspace_id, id)`. Gỡ thành viên đổi `status` sang `removed`, **không xoá dòng**. Nhận lại lời mời cập nhật đúng dòng cũ (`on conflict (workspace_id, account_id)`), nên định danh thành viên không đổi khi người đó quay lại.
- `identity.list_members` (quyền `identity.view_members`, `all_members`) trả cả email và lời mời đang chờ: quá nhiều cho một lần kiểm.
- Manifest của `identity` có `tables: {}`; validator hiện chỉ kiểm `ref` trỏ tới một bảng có khai, không kiểm module đích có trong `dependsOn`.
- `ColumnMeta.kind` chỉ có `datetime` cho thời gian (ADR-009 §3: nhận, trả ISO 8601 UTC). Chưa có kiểu ngày.
- ADR-009 chỉ cho sắp **một** trường (cộng `id`).

## Các phương án

### A. Lệnh của Công việc kiểm đích tồn tại bằng gì

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Handler đọc thẳng `contacts.contact`, `identity.member` bằng SQL | Nhanh, ít code | Phá luật 4; kiểu DB theo module (ADR-005 §6.4) không cho gõ; bỏ qua quyền xem liên hệ (trái S04-3) | Cao: mỗi module trỏ tới module khác lặp lại vi phạm |
| A2. Gọi truy vấn danh sách ADR-009 của Liên hệ với `ids: [id]` | Không thêm hợp đồng | Phụ thuộc bộ chạy C05 chưa có (S04 sẽ chờ C05); trả cả trường cá nhân không cần; nặng hơn cần thiết | Thấp |
| **A3. Nơi bị trỏ tới khai một truy vấn kiểm tham chiếu nhỏ (`<module>.resolve_<thực thể>`: nhận danh sách id, trả id và trạng thái, không dữ liệu cá nhân). Lệnh gọi qua `ctx.query`, trong transaction của lệnh, kiểm quyền của actor** | Đúng luật 4; quyền xem tự áp dụng; thấy được bản ghi vừa tạo trong cùng lô; không chờ C05 | Thêm một truy vấn cho mỗi thực thể bị trỏ tới; lõi phải làm `ctx.query` | Thấp: sau C05 có thể thay bằng truy vấn danh sách mà không đổi lệnh |
| A4. Lệnh lồng `contacts.assert_contact` qua `ctx.execute` | Dùng cơ chế có sẵn | Lệnh dùng để đọc, ghi nhật ký vô ích; lệnh lồng không kiểm quyền lại nên hỏng S04-3 | Trung bình |

### B. Giữ toàn vẹn ở mức cơ sở dữ liệu

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| B1. Không khoá ngoại, chỉ kiểm ở ứng dụng | Schema các module độc lập hoàn toàn | Hoàn tác tạo liên hệ chạy cùng lúc với gắn việc có thể để lại việc trỏ vào liên hệ không còn (trái S04-5); mất lớp chặn chéo workspace của ADR-003 §1 | Cao: dữ liệu hỏng phải dọn tay |
| **B2. Khoá ngoại hai cột `(workspace_id, cột) → (workspace_id, id)`, `ON DELETE RESTRICT`** | Postgres bảo đảm không trỏ sai workspace, không trỏ vào dòng đã xoá, kể cả khi có tranh chấp; đã là mẫu trong `module-manifest.md` §4.1 | Xoá đích còn bị trỏ sẽ lỗi; cần cách báo lý do (phương án C) | Thấp |
| B3. Khoá ngoại `ON DELETE SET NULL (contact_id)` | Xoá liên hệ không bao giờ lỗi | Âm thầm bỏ gắn việc, trái S04-5; thay đổi do Postgres làm, không qua lệnh | Trung bình |

### C. Hoàn tác tạo liên hệ khi còn việc gắn: biết và báo lý do thế nào

Liên hệ **không được** biết Công việc (Công việc phụ thuộc Liên hệ; chiều ngược lại tạo vòng, ADR-005 §6.3).

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| C1. Cứ xoá; bắt lỗi khoá ngoại 23503, đọc tên bảng trong lỗi để báo | Không thêm gì vào lõi | Transaction đã hỏng giữa handler; phải tách nghĩa lỗi xoá với lỗi chèn; mỗi module tự bắt lỗi Postgres | Trung bình |
| C2. Liên hệ nghe sự kiện của Công việc để đếm việc gắn | Không đụng lõi | ADR-017 §1 cấm nghe module không có trong `dependsOn`; dữ liệu trễ nên vẫn có khe tranh chấp | Cao |
| **C3. Lõi có một hàm hỏi "dòng này còn bị bảng nào trỏ tới", dựa trên khoá ngoại khai trong `pg_catalog`, chạy dưới RLS. Lệnh xoá của module gọi trước khi xoá rồi `ctx.reject` kèm danh sách thực thể. Khoá ngoại B2 vẫn là chốt cuối** | Module không cần biết ai trỏ tới mình; dùng lại cho mọi module sau (đơn hàng → liên hệ); lý do rõ | Một hàm SQL và một helper mới trong lõi | Thấp |
| C4. Hoàn tác tạo liên hệ = lưu trữ (ẩn) thay vì xoá | Không bao giờ có tham chiếu treo | Chưa có lưu trữ (N36); trái S01-6 ("liên hệ không còn") | Trung bình |

### D. Cột người phụ trách

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| D1. `kind: 'ref', ref: 'identity.member'` | Không thêm kiểu | `identity` phải khai bảng `member` trong manifest và một truy vấn danh sách (lộ email); tiêu đề là tên hiển thị suy từ email, không phải một cột như `titleField` đòi | Trung bình |
| **D2. `kind: 'member'` mới: định danh `identity.member.id` của cùng workspace** | Lõi tự biết kiểm, đọc tên, đánh dấu đã rời, lọc "của tôi"; mọi module sau (người tạo đơn, người chăm khách) dùng chung | Thêm một `kind` (đổi chuẩn manifest) | Thấp |
| D3. Lưu `account_id` | Khớp với actor | `auth.user` là bảng toàn cục, không có khoá ngoại theo workspace (trái ADR-003 §1) | Cao |

### E. Ngày hạn

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| E1. `timestamptz` lúc 00:00 giờ Việt Nam (17:00 UTC hôm trước) | Đúng chữ luật 7 | Một "ngày" thành một thời điểm; client quên đổi múi giờ là lệch ngày; so "trễ hạn" phải cộng trừ giờ | Cao: dữ liệu sai lẫn vào dữ liệu đúng |
| **E2. Cột Postgres `date` + `kind: 'date'`; JSON là chuỗi `YYYY-MM-DD`; nghĩa là ngày lịch giờ Việt Nam** | Không có múi giờ để lệch; Postgres tự từ chối 31/02; so sánh, sắp, index như số | Thêm một `kind`; phải nói rõ luật 7 áp dụng cho thời điểm, không cho ngày lịch | Thấp |
| E3. Cột `text` dạng `YYYY-MM-DD` | Đơn giản | Cơ sở dữ liệu không kiểm ngày hợp lệ | Trung bình |

## Quyết định

**Nói gọn:**

- Công việc **hỏi** Liên hệ và lõi "định danh này có thuộc workspace và còn dùng được không" qua một **truy vấn công khai nhỏ** của bên bị hỏi. Câu trả lời chỉ có định danh và trạng thái, không có tên, SĐT hay email. Người hỏi phải có quyền xem bên kia, nên Nhân viên không có quyền xem liên hệ thì cũng không gắn được.
- Cơ sở dữ liệu **khoá chặt** quan hệ: một việc không thể trỏ vào liên hệ hay thành viên của workspace khác, cũng không thể trỏ vào liên hệ đã bị xoá, kể cả khi hai người bấm cùng lúc.
- **Thành viên bị gỡ** thì việc vẫn ghi tên họ, kèm dấu "đã rời workspace"; giao mới hoặc hoàn tác về người đó bị từ chối. Họ quay lại thì mọi thứ dùng được như cũ.
- **Hoàn tác tạo một liên hệ đang có việc gắn** bị từ chối và nói rõ "còn Công việc đang gắn", kể cả khi module Công việc đang tắt.
- **Ngày hạn là một ngày trên lịch**, không có giờ, hiểu theo giờ Việt Nam. Việc **trễ hạn** khi chưa Xong/Đã huỷ và ngày hạn đã qua; sang 00:00 giờ Việt Nam là đổi.
- Lõi thêm vài khả năng **dùng chung** cho mọi module sau này; không có dòng nào nhắc tới Liên hệ hay Công việc.

Chọn **A3 + B2 + C3 + D2 + E2**.

### 1. Khai báo trong manifest

```ts
interface ColumnMeta {
  kind: 'id' | 'ref' | 'member' | 'date' | 'text' | 'longtext' | 'int' | 'money' | 'bool' | 'enum'
      | 'datetime' | 'phone' | 'email' | 'address' | 'json';   // MỚI: 'member', 'date'
  ref?: `${ModuleId}.${TableName}`;                            // chỉ với kind 'ref'
  …                                                             // giữ nguyên các trường khác
}
```

| `kind` | Cột Postgres | Nghĩa | Validator kiểm |
|---|---|---|---|
| `ref` | `uuid` | Bản ghi của một bảng module | **Mới:** `ref` trỏ bảng của chính module hoặc của module có trong `dependsOn`; bảng đích có `titleField` nếu đích ở module khác |
| `member` | `uuid` | `identity.member.id` cùng workspace | Không có `ref`; không có `enumValues` |
| `date` | `date` | Ngày lịch giờ Việt Nam, không giờ | Không có `ref` |

Ví dụ (minh hoạ; Dev đặt tên):

```ts
task: { labelKey: 'tasks.task', titleField: 'title', columns: {
  assignee_member_id: { kind: 'member', labelKey: 'tasks.task.assignee' },
  contact_id:         { kind: 'ref', ref: 'contacts.contact', labelKey: 'tasks.task.contact' },
  due_date:           { kind: 'date', labelKey: 'tasks.task.due_date' },
  …
} }
```

### 2. Kiểm tham chiếu khi ghi: `ctx.query` và truy vấn `resolve`

**`ctx.query(name, input)`** thêm vào `CommandContext`:

- Tra truy vấn trong registry, qua `queryGate` (ADR-016 §7) như mọi truy vấn.
- **Kiểm quyền của actor** như một truy vấn ở cấp trên cùng. Khác `ctx.execute` (lệnh lồng không kiểm lại), vì đọc chéo là cách dò dữ liệu; S04-3 cần điều này. Thiếu quyền thì lệnh bị từ chối với `workspace.forbidden`, không đổi dữ liệu, có nhật ký từ chối (ADR-015 §4).
- Chạy **trên chính transaction của lệnh**: cùng RLS, cùng workspace, thấy bản ghi vừa tạo ở lệnh trước trong cùng lô (tạo liên hệ rồi tạo việc gắn liên hệ đó trong một bản nháp). Handler truy vấn không ghi.
- Kết quả đọc không vào dấu vân tay (ADR-002 §4). Khi áp dụng, handler chạy lại nên đọc lại: đích bị gỡ/xoá sau lúc chạy thử thì áp dụng bị từ chối, không cần cơ chế riêng.
- Subscriber (ADR-017) giữ `ctx.query` của nó (transaction đọc riêng); ADR này không đổi.

**Truy vấn kiểm tham chiếu** (quy ước cho mọi thực thể được module khác trỏ tới):

| Truy vấn | Ai khai | Quyền | Input | Output |
|---|---|---|---|---|
| `identity.resolve_members` | Lõi (`packages/platform/identity`) | `identity.view_members` (`all_members`) | `{ ids: uuid[] }`, 1–100 | `{ items: { id, active: boolean }[] }` |
| `contacts.resolve_contacts` | Module Liên hệ | khoá xem liên hệ | `{ ids: uuid[] }`, 1–100 | `{ items: { id }[] }` |

- Id không có, hoặc thuộc workspace khác, đơn giản là **không có trong `items`** (RLS lọc). Lời mời chưa nhận không phải thành viên nên cũng không có.
- Output **không có dữ liệu cá nhân**; vì vậy không cần đánh dấu `pii` và an toàn nếu sau này agent dùng.
- Lệnh trỏ tới thực thể của module khác chỉ kiểm khi **giá trị tham chiếu đổi sang một giá trị khác `null`**. Sửa tiêu đề một việc đang gắn liên hệ không kiểm lại; bỏ gắn, bỏ người phụ trách không kiểm.
- Mỗi tham chiếu một mã lỗi duy nhất cho mọi lý do "không dùng được" (không có, khác workspace, đã bị gỡ), gắn đường dẫn trường. Mã do Dev đặt theo `<module>.<lý do>` và UX-lite thêm khoá chữ ở S09.
- Thành viên kiểm `active: true`. Liên hệ chỉ cần có mặt.
- Module gọi theo tên truy vấn, lấy schema từ `/contract` của module đích (ADR-005 §6.1). Lõi được gọi theo tên, không import code `identity`.

### 3. Khoá ngoại

- Cột `ref` và `member` có khoá ngoại **hai cột**, `ON DELETE RESTRICT`:

  ```sql
  FOREIGN KEY (workspace_id, contact_id)         REFERENCES contacts.contact (workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, assignee_member_id) REFERENCES identity.member  (workspace_id, id) ON DELETE RESTRICT
  ```

  Cột cho phép `NULL`; khoá ngoại không kiểm khi cột rỗng (`MATCH SIMPLE` mặc định), `workspace_id` không bao giờ rỗng.
- Đích được phép (lint migration, bổ sung ADR-005 §6.5): bảng của module trong `dependsOn`, `identity.workspace`, và **mới** `identity.member`. Không khoá ngoại sang bảng lõi khác.
- **Không** dùng `ON DELETE CASCADE` hay `SET NULL` sang schema khác: mọi thay đổi dữ liệu nghiệp vụ đi qua lệnh (luật 1).
- Mỗi cột `ref`, `member` có index btree `(workspace_id, <cột>)`: cần cho lọc (ADR-009 §8) và cho mục 4.
- ADR-003 T1 đã quét "mọi khoá ngoại tới bảng nghiệp vụ gồm `workspace_id`"; test manifest thêm: mỗi cột `ref`/`member` có đúng một khoá ngoại như trên.

### 4. Đích bị xoá khi còn bị trỏ tới

- Lõi thêm hàm SQL `platform.referencing_entities(target regclass, target_id uuid) RETURNS text[]`:
  - Duyệt khoá ngoại trong `pg_catalog` trỏ tới `target` có dạng `(workspace_id, cột) → (workspace_id, id)`; với mỗi bảng trỏ tới, chạy `EXISTS (… WHERE workspace_id = <workspace hiện tại> AND <cột> = target_id)` bằng SQL dựng với `format('%I')` từ catalog, giá trị là tham số.
  - `SECURITY INVOKER`, chạy bằng `kitbase_app` dưới RLS (không vào danh sách `SECURITY DEFINER` của ADR-003 §5.5).
  - Trả tên thực thể `<schema>.<bảng>` (ví dụ `tasks.task`), không trả id, không đếm.
- SDK: `ctx.references({ table, id })` gọi hàm trên; `table` phải là bảng **của chính module** gọi (kiểm lúc chạy).
- Lệnh xoá của module (ví dụ lệnh ngược của "tạo liên hệ", `internal`, `sources: ['undo']`) gọi `ctx.references` **trước khi xoá**; có kết quả thì `ctx.reject('<module>.<thực thể>_in_use', …)` kèm `referencedBy: ['tasks.task']`. Admin đổi tên thực thể thành nhãn ("Công việc") qua metadata.
- Kiểm theo **khoá ngoại có thật**, không theo trạng thái module: Công việc đang tắt thì hoàn tác tạo liên hệ có việc gắn vẫn bị chặn.
- Chốt cuối là khoá ngoại: hai giao dịch chen nhau (một bên hoàn tác tạo liên hệ, một bên gắn việc) thì một bên gặp lỗi 23503. Lõi đổi **mọi** lỗi 23503 chưa được xử lý trong handler thành từ chối `command.reference_conflict` ("dữ liệu liên quan vừa thay đổi, thử lại"), không phải lỗi hệ thống. Không đọc thông điệp lỗi của Postgres.

### 5. Thành viên bị gỡ, quay lại; hoàn tác giao việc

| Tình huống | Hành vi |
|---|---|
| Thành viên X bị gỡ (C01-S06) | Dòng `identity.member` của X chuyển `removed`, không xoá. Việc giữ `assignee_member_id` = X; trạng thái việc không đổi. Không có subscriber dọn việc |
| Đọc việc của X | `refs` trả tên hiển thị và `inactive: true` (mục 6) |
| Giao mới cho X | Từ chối (mục 2, `active: false`) |
| Hoàn tác lần giao/đổi/bỏ người phụ trách về X | Lệnh ngược (`internal`, `sources: ['undo']`, ví dụ `tasks.restore_assignee`) chạy lại cùng kiểm mục 2 khi khôi phục về một người; X đã rời thì từ chối. Khôi phục về "không ai" không kiểm |
| X nhận lời mời quay lại | Cùng định danh thành viên chuyển `active`; giao, hoàn tác về X dùng được lại |
| Xoá hẳn dòng thành viên | Không có đường nào trong MVP. Khoá ngoại `RESTRICT` sẽ chặn; C13 (xoá theo yêu cầu) phải làm sạch email trên dòng thay vì xoá (câu hỏi Q1) |

Phía Liên hệ:

| Tình huống | Hành vi |
|---|---|
| Sửa liên hệ, hoàn tác sửa liên hệ | Không ảnh hưởng việc gắn |
| Hoàn tác tạo liên hệ còn việc gắn | Từ chối theo mục 4 |
| Tắt rồi bật Công việc hoặc Liên hệ | Không xoá dữ liệu (ADR-016 §7), khoá ngoại giữ nguyên, tham chiếu còn nguyên. Tắt Liên hệ khi Công việc đang bật đã bị gate chặn |
| Gỡ module | Giữ bảng và dữ liệu (ADR-016 §7); không có xoá dây chuyền |

### 6. Đọc, lọc tham chiếu và thành viên (bổ sung ADR-009)

- `refs` (ADR-009 §4, §6) mở rộng tương thích: `{ id, title, hidden, inactive? }`.
  - Cột `ref`: như ADR-009, `titleField` của bảng đích, quyền theo truy vấn danh sách chính của đích.
  - Cột `member`: bộ chạy lõi đọc tên hiển thị theo quy ước C01-S04 (phần trước `@` của email, `memberDisplayName`), kể cả thành viên đã rời; `inactive: true` khi `removed`. Mọi thành viên có `identity.view_members` nên không có `hidden`. `title` đánh dấu `pii` (tên người).
- Toán tử lọc (bổ sung bảng ADR-009 §3):

| `kind` | Toán tử | Sắp được |
|---|---|---|
| `member` | `eq`, `in`, `isNull`, **`me: true`** | không |
| `date` | `eq`, `gt`, `gte`, `lt`, `lte`, `isNull`; giá trị là `YYYY-MM-DD` hoặc **`'today'`** | được (`NULL` cuối, như ADR-009 §4) |

- `me: true`: máy chủ thay bằng định danh thành viên của actor trong workspace (đọc trong cùng transaction). Actor không phải người dùng (website, hệ thống) → `query.invalid_input`. Admin và agent lọc "việc của tôi" mà không cần biết định danh của mình.
- `'today'`: máy chủ tính ngày hôm nay **theo giờ Việt Nam** từ đồng hồ tiêm được của ứng dụng (test đặt được 23:30 và 00:10), rồi truyền như tham số. Không dùng `now()` của Postgres để test điều khiển được giờ.
- Lõi tính, không lưu: không có cột "trễ hạn".

### 7. Ngày lịch (`kind: 'date'`)

- Lưu cột `date`. Vào ra JSON là chuỗi `YYYY-MM-DD` (zod `z.iso.date()`), không có giờ, không có múi giờ. Postgres từ chối ngày không tồn tại; zod chặn trước để trả lỗi theo trường.
- **Luật 7** ("thời gian lưu UTC") áp dụng cho **thời điểm** (`datetime`, `timestamptz`). Ngày lịch không phải thời điểm; nghĩa của nó được chốt là ngày theo giờ Việt Nam (mọi workspace dùng giờ Việt Nam, N29). Hiển thị không đổi múi giờ.
- **Trễ hạn** (S06-3) = trạng thái thuộc {Cần làm, Đang làm} **và** `due_date < 'today'`. Module khai trong truy vấn danh sách bằng hai bộ lọc có sẵn (`status in`, `due_date lt 'today'`); không cần toán tử mới.
- **Sắp hai tầng** (S06-4) mà ADR-009 chỉ cho một trường: module Công việc thêm một cột sinh `int` chỉ đọc, ví dụ

  ```sql
  queue_rank int GENERATED ALWAYS AS (
    (CASE WHEN status IN ('todo','doing') THEN 0 ELSE 1 END) * 1000000
    + COALESCE(due_date - DATE '2000-01-01', 999999)) STORED
  ```

  rồi khai `sorts: ['queue_rank', …]` và index `(workspace_id, queue_rank, id)`. Không đổi ADR-009. Tên giá trị trạng thái là của Dev.
- Sự kiện có ngày hạn trong payload (nếu có) dùng cùng chuỗi `YYYY-MM-DD`.

### 8. Phần lõi phải sửa (ghi vào mục "Sau khi làm" của brief C06)

Mọi sửa dưới đây là khả năng chung, không nhắc id module hay kit:

| # | Sửa | Story làm | Ghi chú |
|---|---|---|---|
| L1 | `ctx.query` trong `CommandContext` (mục 2) | S03 (story làm trước) | ADR-002 đã hẹn; ADR này chốt kiểm quyền |
| L2 | `identity.resolve_members` | S03 | Truy vấn lõi mới, minor `identity` |
| L3 | `kind: 'member'` trong SDK + validator; lint migration cho `identity.member` | S03 | |
| L4 | `kind: 'date'` trong SDK + validator | S02 | S02 là `routine`; phần này nhỏ, theo đúng mục 7 |
| L5 | Luật `ref` → `dependsOn` trong validator | S04 | |
| L6 | `platform.referencing_entities` + `ctx.references`; đổi 23503 thành `command.reference_conflict` | S04 | Migration lõi mới |
| L7 | Toán tử `member`, `date`, `me`, `'today'`; `refs.inactive` trong bộ chạy truy vấn | Người dựng bộ chạy ADR-009 (C05), hoặc S06 nếu bộ chạy đã có | Không chặn S03, S04 |

Thứ tự: S02 (L4) → S03 (L1–L3) → S04 (L5, L6; dùng lại L1). S03 và S04 làm song song được nếu L1 tách thành PR nhỏ merge trước. `contacts.resolve_contacts` thuộc module Liên hệ, làm trong S04.

## Hệ quả

**Với bạn (product owner):**

- Giao việc, gắn khách: chọn nhầm người đã rời hay khách không còn thì bị từ chối bằng một câu rõ, không lộ thông tin workspace khác.
- Người đã rời vẫn hiện tên trên việc cũ, kèm dấu "đã rời", để biết việc nào cần giao lại.
- Không thể "hoàn tác tạo khách" khi khách đó đang có việc; phải bỏ gắn việc trước.
- Ngày hạn không bao giờ lệch ngày vì múi giờ. "Trễ hạn" đổi lúc nửa đêm giờ Việt Nam.
- Module sau này (ví dụ đơn hàng gắn khách, người tạo đơn) dùng lại đúng cách này, không phải quyết lại.

**Với đội:**

- Dễ:
  - Một quy ước cho mọi tham chiếu: khai `kind`, viết khoá ngoại hai cột, gọi truy vấn `resolve` của đích, xoá thì hỏi `ctx.references`.
  - Toàn vẹn dữ liệu do Postgres giữ, kể cả khi tranh chấp; test không phải mô phỏng hết các khe thời gian.
  - "Việc của tôi", "trễ hạn" là bộ lọc thường, admin và agent dùng chung.
- Khó hơn:
  - Schema của Công việc gắn với schema của Liên hệ và `identity.member` qua khoá ngoại: đổi khoá chính của các bảng đó là việc lớn (vốn đã vậy với `identity.workspace`).
  - Không xoá hẳn được liên hệ hay thành viên còn bị trỏ tới; C13 phải thiết kế xoá theo yêu cầu bằng làm sạch dữ liệu hoặc gỡ tham chiếu qua lệnh trước.
  - `ctx.query` kiểm quyền còn `ctx.execute` thì không: Dev phải nhớ hai luật khác nhau (ghi rõ trong JSDoc của SDK).
- Việc phải làm: bảng mục 8. Sau khi duyệt, Tech Lead cập nhật `module-manifest.md` §3 (hai `kind`, luật `ref`) và §8 (lint khoá ngoại), kèm ghi chú thay đổi ở §9.

## Cần kiểm khi dựng

- `ctx.query` truyền transaction của lệnh cho handler truy vấn. Truy vấn tự viết hiện mở `tenancy.withWorkspace` riêng (ví dụ `identity.list_members`); hai truy vấn `resolve` phải dùng transaction được truyền vào. Test: tạo liên hệ và việc gắn nó trong **một** lô, chạy thử và áp dụng.
- `ctx.query` trong chế độ chạy thử và khi áp dụng lại bản nháp: đích bị gỡ giữa hai lần → `rejected` với mã lỗi của tham chiếu, không ghi gì.
- `platform.referencing_entities`: thứ tự `conkey`/`confkey` khi dò khoá ngoại hai cột; chỉ nhận khoá ngoại đúng dạng; `kitbase_app` có quyền `SELECT` trên bảng trỏ tới; `EXPLAIN` dùng index `(workspace_id, cột)`.
- `identity.remove_member` đang khoá dòng bằng `FOR UPDATE`, xung đột với khoá `FOR KEY SHARE` mà Postgres lấy khi kiểm khoá ngoại: giao việc và gỡ thành viên cùng lúc sẽ chờ nhau (đúng, nhưng ngắn). Cân nhắc đổi sang `FOR NO KEY UPDATE` trong S03.
- Đổi 23503 thành `command.reference_conflict` ở lớp lệnh: transaction đã hỏng, lớp lệnh không được chạy thêm SQL trong đó trước khi ROLLBACK (kể cả khi đang dựng bản xem trước).
- `z.iso.date()` của zod 4 từ chối `2026-02-31` và `2026-02-29`; nếu không, thêm kiểm bằng `Date.UTC`.
- Ngày "hôm nay" giờ Việt Nam tính bằng `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })` trên Node 24 (có đủ ICU).
- Cột sinh `queue_rank`: biểu thức `date - date` là `IMMUTABLE`; trigger nhật ký và trigger chặn ghi ngoài lệnh (ADR-002 §7) chấp nhận cột sinh; dấu vân tay bản nháp có cột này (không sao, nó là hệ quả của cột khác).

## Câu hỏi cho người dùng

> Người dùng chốt 03/11/2026: Q1 và Q2 đồng ý theo đề xuất.

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| Q1 | Thành viên đã rời **không bao giờ bị xoá hẳn** khỏi workspace (chỉ đánh dấu đã rời, như C01 đang làm), để việc cũ còn biết ai đã làm. Sau này người đó yêu cầu xoá dữ liệu (C13) thì làm sạch email thay vì xoá dòng. Đồng ý? | (a) Đồng ý; (b) cho xoá hẳn, việc cũ mất người phụ trách | **(a)**: giữ lịch sử, khoá ngoại bảo vệ được; nhật ký C03 vốn đã cần dòng thành viên cũ |
| Q2 | Mọi workspace dùng **giờ Việt Nam** cho ngày hạn và "trễ hạn", không có cài đặt múi giờ theo workspace. Đồng ý? | (a) Cố định giờ Việt Nam; (b) mỗi workspace chọn múi giờ | **(a)**: người dùng là shop Việt (N29); đổi sau chỉ cần thay chỗ tính `'today'`, không đổi dữ liệu |

## Khi nào xem lại

- Cần gắn một bản ghi vào **bản ghi bất kỳ** của module khác (N34, tham chiếu đa hình): khoá ngoại thường không làm được, cần ADR mới.
- C13 thiết kế xoá theo yêu cầu cho liên hệ hoặc thành viên còn bị trỏ tới.
- Có module của bên thứ ba (N26): xem lại việc lõi dò khoá ngoại của mọi schema và cho khoá ngoại sang `identity.member`.
- Cần múi giờ theo workspace (Q2 = b), hoặc cần hạn có giờ (`datetime`) cho một loại việc khác.
- Một bản ghi bị trỏ tới từ > 10 bảng, hoặc `platform.referencing_entities` > 50 ms p95: chuyển sang danh sách bảng trỏ tới tính sẵn lúc deploy.
