# ADR-025 · Trường tự thêm: thêm kiểu dữ liệu và Relation (liên kết tới bản ghi khác)

Trạng thái: **đã duyệt** 24/12/2026 (product owner, #232): Q1–Q5 theo đề xuất, thêm Q6 cho sắp xếp theo trường tự thêm (§7). Chưa áp dụng vào sản phẩm; hiện thực theo §5.
Làm rõ 25/12/2026 (#267, PR #312): index GIN `custom` không được dùng dưới RLS; giữ thiết kế, ngưỡng 200.000 dòng một workspace, chi tiết và số đo ở đầu [ADR-021](ADR-021-truong-workspace-tu-them.md). Sửa §2, §6, §7.3 và "Khi nào xem lại" cho khớp.
Làm rõ 25/12/2026 (soát trước C16-S06..S09): §3.2 `target` trong metadata là chuỗi `<module>.<bảng>` như code S03, không phải object; thêm `modules[].relationTargets` để admin biết đích hợp lệ và nhãn của đích; §4 luật giá trị lọc trường tự thêm trên URL (áp ADR-024 §5). Đọc rõ quyết định đã duyệt, không đổi hướng.
Làm rõ 25/12/2026 (PR #333, C16-S04): §3.4 điều kiện READ COMMITTED áp cho cả lô hoàn tác (ADR-002 §8); §6 thêm ca chen nhau với hoàn tác. Không đổi hướng.
Làm rõ 27/12/2026 (#327 ý 1, 2, 4; QA PR #312): §2 thêm ba mục: cờ `pii` của từng trường áp lúc chạy ở cổng LLM, JSON Schema giữ `pii: true` cho mọi `custom.*`; khoá `custom.<key>` trong `filter` chỉ kiểm lúc chạy, không thêm `propertyNames`; giá trị lọc rỗng trả `query.invalid_input`, admin không gửi. Ý 5 (cảnh báo quy mô) ở đầu [ADR-021](ADR-021-truong-workspace-tu-them.md). Không đổi hướng. Sửa tên lệnh ngược theo code: `contacts.revert_contact_creation`, `tasks.revert_task_creation` (#300).
Ngày: 2026-12-24
Nguồn: [issue #232](https://github.com/ducleo0/kitbase/issues/232), quyết định của product owner 24/12/2026 (thêm Multi-select, Date and Time, Link, số thập phân, Rating, Relation; bổ sung `int`/`money`/`bool` và màu lựa chọn; kéo C16 lên đợt này); câu hỏi UX Q3, Q4, Q5 trên #232; nền `cdcc100`.
Liên quan: [ADR-021](ADR-021-truong-workspace-tu-them.md) §1–§6, §8, §10 (bổ sung), [ADR-018](ADR-018-tham-chieu-module-kieu-ngay.md) §2–§4 (dùng lại), [ADR-019](ADR-019-hop-dong-admin-tu-sinh.md) §3, §5, §7, [ADR-024](ADR-024-bang-luoi-admin-sua-tren-o.md) §1, §4, [ADR-009](ADR-009-truy-van-api-doc.md) §4 (`refs`), [ADR-020](ADR-020-phuc-hoi-doc-collection-khi-phu-thuoc-tat.md), [ADR-002](ADR-002-lop-lenh.md) §8, [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §7.

## Vì sao là ADR mới, không sửa ADR-021

- ADR-021 tự ghi ở "Khi nào xem lại": cần `ref`/`member` hoặc nhiều lựa chọn thì **viết ADR mới**. Relation đảo một quyết định ADR-021 §2 đã nêu rõ lý do (JSONB không có khoá ngoại); đảo quyết định đã duyệt nên nằm ở văn bản riêng có lý do riêng.
- Product owner đã duyệt nguyên văn ADR-021 (PR #186). Giữ nguyên văn đó và đặt phần mới ở đây giúp đọc được chính xác cái gì đổi.
- ADR-021 chưa có dòng code nào, nên không có dữ liệu cũ phải chuyển: mọi kiểu dưới đây phát hành ngay trong bản hiện thực đầu tiên. ADR-021 chỉ thêm một dòng trỏ sang đây.

Phần ADR-021 không nhắc tới trong ADR này giữ nguyên: A5 + B2 + C2 (cột `custom jsonb` trên bảng của module, định nghĩa trong `platform.custom_field`, ghi qua lệnh của chính module), quyền `owner_only`, giới hạn 30 trường, không xoá hẳn trường, không tìm `q`. Riêng "chưa sắp" của ADR-021 §5 được thay bằng §7 (Q6).

## Bối cảnh

- Product owner muốn bộ kiểu gần Twenty: Text, Long text, Number, Currency, Boolean, Date, Date and Time, Select, Multi-select, Phone, Email, Link, Rating, Relation. Không làm: JSON, Array, Full Name, nhiều loại tiền, nhiều email/SĐT, Files, Address.
- UX hỏi (#232): Q3 màu của lựa chọn, Q4 thêm `int`/`money`/`bool`, Q5 icon module mới.
- Relation là phần khó. Với cột `ref` của module, ADR-018 giữ toàn vẹn bằng **khoá ngoại hai cột** `ON DELETE RESTRICT`: Postgres chặn trỏ sang workspace khác, chặn xoá đích còn bị trỏ, kể cả khi hai giao dịch chen nhau. Giá trị trường tự thêm nằm trong JSONB nên **không có khoá ngoại**; phải dựng lại đủ bốn bảo đảm đó bằng cách khác.
- Hiện trạng code: bản ghi chỉ bị xoá hẳn qua lệnh ngược của "tạo" (`contacts.revert_contact_creation` gọi `ctx.references` sau khi khoá dòng `FOR UPDATE`; `tasks.revert_task_creation` không gọi vì Công việc chưa bị ai trỏ tới). `platform.referencing_entities` (migration `0020`) chỉ dò khoá ngoại trong `pg_catalog`. Chưa có xoá theo yêu cầu (C13).

## Các phương án cho Relation

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| R1. Sinh bảng nối có khoá ngoại theo từng cặp nguồn–đích lúc chạy | Khoá ngoại thật | DDL lúc chạy, trái ADR-021 A1 và ADR-016 B1; mỗi bản cài một schema | Rất cao |
| R2. Bảng nối chung trong lõi `platform.custom_link(source, target_entity, target_id)` | Một chỗ để dò ngược | Không khoá ngoại được tới bảng bất kỳ (đa hình); lõi giữ dữ liệu về bản ghi của module; xoá nguồn để lại dòng mồ côi; hoàn tác nhiều bảng | Cao |
| R3. Bảng nối trong module đích, có khoá ngoại tới đích | Khoá ngoại phía đích | Module nguồn ghi vào bảng của module đích, trái "module sở hữu bảng" | Cao |
| **R4. Giá trị nằm trong `custom` như kiểu khác; lõi giữ toàn vẹn bằng: kiểm qua truy vấn `resolve` của đích (ADR-018), khoá dòng đích `FOR KEY SHARE` khi gắn, trigger chặn xoá đích dựa trên định nghĩa trường, và mở rộng `ctx.references`** | Không DDL lúc chạy; giá trị cùng dòng nên RLS, hoàn tác, snapshot của module áp dụng nguyên vẹn; hợp đồng giữa module vẫn là truy vấn công khai; khoá dòng làm đúng việc khoá ngoại làm khi chen nhau | Lõi tự làm phần việc của khoá ngoại (một hàm khoá, một trigger, một nhánh dò); bộ đọc phải chịu được id không còn (phòng hờ) | Thấp: chuyển sang bảng giá trị theo module (ADR-021 A4) vẫn giữ hợp đồng |

Chọn **R4**.

## Quyết định

**Nói gọn:**

- Trường tự thêm có 14 kiểu: Text, Long text, Number (chọn 0–4 chữ số thập phân), Currency (đồng), Boolean, Date, Date and Time, Select, Multi-select, Phone, Email, Link, Rating (1–5 sao), Relation, và Select/Multi-select có màu cho từng lựa chọn.
- **Relation** gắn bản ghi này với một hoặc nhiều bản ghi khác (ví dụ Liên hệ → "Việc liên quan", Liên hệ → "Người giới thiệu" là một Liên hệ khác). Chỉ gắn được tới loại dữ liệu mà module đã mở cho liên kết.
- An toàn như cột liên kết của module: không gắn nhầm sang doanh nghiệp khác; nhân viên không xem được Liên hệ thì không gắn được Liên hệ; **bản ghi còn đang được liên kết thì không xoá (hoàn tác tạo) được**, và nói rõ còn loại dữ liệu nào đang liên kết, kể cả khi hai người thao tác cùng lúc.
- Hoàn tác một lần sửa bản ghi mà sẽ gắn lại tới bản ghi không còn dùng được thì bị từ chối, không gắn bừa.
- Lọc theo các kiểu mới ở mức "bằng / thuộc danh sách / trống". **Sắp xếp được** theo trường tự thêm kiểu Text, Number, Currency, Date, Date and Time, Rating, Select (theo thứ tự lựa chọn), Boolean; Multi-select, Relation, Long text, Phone, Email, Link không sắp (§7).

### 1. Định nghĩa trường (bổ sung ADR-021 §1)

`platform.custom_field` thêm bốn cột, ràng buộc theo `kind`:

```sql
  scale smallint CHECK (scale BETWEEN 0 AND 4),   -- chỉ 'number'
  target text,                                    -- chỉ 'relation': '<module>.<bảng>' đích
  multiple boolean,                               -- chỉ 'relation'
  -- enum_values: dùng cho 'enum' và 'multi_select'
  CHECK ((kind = 'number') = (scale IS NOT NULL)),
  CHECK ((kind = 'relation') = (target IS NOT NULL AND multiple IS NOT NULL)),
  CHECK ((kind IN ('enum', 'multi_select')) = (enum_values IS NOT NULL))
```

- Index `(workspace_id, target) WHERE kind = 'relation'` cho trigger và `ctx.references` (mục 4).
- Cột nhật ký thêm `target`, `multiple`, `scale` (không phải dữ liệu cá nhân).
- `enum_values` mỗi phần tử: `{ value, label, archived, color }`, `color` là số nguyên 0–6 (0 = không màu, 1–6 trỏ token `--kb-tag-1..6` của UX). Màu là dữ liệu trình bày, đổi được bằng `update_custom_field`, không vào nhật ký (nằm trong `enum_values`), hoàn tác bằng snapshot như nhãn. **Trả lời UX Q3: phương án (a).**
- Bất biến sau khi tạo: `kind`, `target`, `multiple` (muốn đổi thì tạo trường mới). `scale` **chỉ tăng được** (giá trị cũ vẫn hợp lệ); giảm thì phải tạo trường mới.
- Tối đa 100 lựa chọn mỗi trường `enum`/`multi_select`.

### 2. Danh sách kiểu (thay bảng ADR-021 §2)

| `kind` | Tên trên giao diện (UX) | Giá trị JSON đã lưu | Kiểm khi ghi | Lọc |
|---|---|---|---|---|
| `text` | Text | như ADR-021 | như ADR-021 | `eq`, `in`, `isNull` |
| `longtext` | Long text | như ADR-021 | như ADR-021 | `isNull` |
| `number` | Number | số JSON | chuỗi `^-?\d+(\.\d+)?$` hoặc số JSON; tối đa `scale` chữ số sau dấu chấm; tối đa 15 chữ số có nghĩa (khứ hồi chính xác qua `number` của JS) | `eq`, `isNull` |
| `money` | Currency | số nguyên JSON, đơn vị đồng (luật 7) | số nguyên, \|x\| ≤ 999.999.999.999.999; cho phép âm (công nợ) | `eq`, `isNull` |
| `bool` | Boolean | chỉ lưu `true` | `true`; `false` hoặc `null` = **xoá khoá** | `eq: true`, `eq: false` (= không có khoá) |
| `date` | Date | như ADR-021 | như ADR-021 | `isNull` |
| `datetime` | Date and Time | chuỗi ISO 8601 UTC chuẩn hoá `YYYY-MM-DDTHH:mm:ss.sssZ` | phải có múi giờ (`Z` hoặc `+07:00`), giờ không múi bị từ chối; lưu đổi về UTC (luật 7), hiển thị giờ Việt Nam | `isNull` |
| `enum` | Select | `value` | `value` của lựa chọn chưa `archived` | `eq`, `in`, `isNull` |
| `multi_select` | Multi-select | mảng `value`, 1–20 phần tử, không trùng, sắp theo thứ tự lựa chọn trong định nghĩa | giá trị **mới thêm** phải chưa `archived`; giá trị `archived` đã có trong bản ghi được giữ | `in` (có ít nhất một), `isNull` |
| `phone` | Phone | như ADR-021 | như ADR-021 | `eq`, `in`, `isNull` |
| `email` | Email | như ADR-021 | như ADR-021 | `eq`, `in`, `isNull` |
| `url` | Link | chuỗi ≤ 2.048 ký tự | phân tích bằng `URL` (WHATWG), chỉ `http:`/`https:`, không có `user:pass@`; không tự thêm scheme (admin thêm `https://` trước khi gửi nếu người dùng gõ thiếu) | `isNull` |
| `rating` | Rating | số nguyên 1–5 | số nguyên 1–5 | `eq`, `in`, `isNull` |
| `relation` | Relation | `multiple = false`: chuỗi UUID; `true`: mảng UUID 1–20 phần tử, không trùng | mục 3 | `eq` (một), `in` (một: thuộc danh sách; nhiều: có ít nhất một), `isNull` |

- Giá trị trống vẫn là **không có khoá** (ADR-021 §2); mảng rỗng cũng là xoá khoá.
- `bool` không phân biệt "chưa đặt" và "Không": khớp ô tích trên giao diện, giữ một dạng lưu duy nhất nên lọc không có trường hợp lạ.
- `number` gộp số nguyên và số thập phân bằng `scale` (0 = số nguyên), vì Twenty và demo chỉ có một kiểu "Number". Không dùng tên `int` của `ColumnMeta`: trường tự thêm có danh sách kiểu riêng; kiểu trùng tên với `ColumnMeta` giữ đúng nghĩa (`text`, `longtext`, `money`, `bool`, `date`, `datetime`, `enum`, `phone`, `email`). Câu "dùng đúng tên `ColumnMeta.kind`" ở ADR-021 §2 hiểu theo nghĩa này. `relation` cố ý khác tên `ref` vì không có khoá ngoại.
- `eq`/`in` dịch sang `custom @> jsonb_build_object(key, giá trị)` (mảng thì bọc mảng một phần tử), nhiều giá trị là `OR` của các `@>`; `isNull` là `NOT (custom ? key)`. Index GIN `jsonb_ops` của ADR-021 §3 giữ nguyên, **không** đổi sang `jsonb_path_ops` (không hỗ trợ `?`); dưới RLS hai phép này không dùng index đó (làm rõ 25/12/2026, ADR-021 đầu văn bản). `eq: false` của `bool` là `NOT custom @> {key: true}`. `in` tối đa 20 giá trị.
- Số JSON trong Postgres là `numeric` nên `eq` của `number`/`money` so chính xác.
- Input `custom` (ADR-021 §4) nới kiểu: `Record<string, string | number | boolean | string[] | null>`. Lõi chuẩn hoá về dạng lưu ở bảng trên trước khi ghi; định dạng hiển thị (dấu chấm nghìn, `₫`) là việc của admin, API không nhận chuỗi đã định dạng.
- Lỗi theo kiểu dùng khoá `platform.custom_field.invalid_<kind>` (ADR-021 §4), thêm `platform.custom_field.relation_unavailable` cho mục 3.
- Bộ đọc vẫn phải chịu được `kind` chưa biết (ADR-021 §8.4).
- **Làm rõ 27/12/2026 (#327 ý 4): giá trị lọc rỗng.** Giá trị lọc được chuẩn hoá như khi ghi. Giá trị chuẩn hoá thành "không có khoá" (chữ rỗng hoặc toàn khoảng trắng của `text`, `phone`, `email`) hoặc không bao giờ lưu được (SĐT sai dạng, lựa chọn không tồn tại, số quá `scale`) → `query.invalid_input` với `paths: ['filter.custom.<key>']`, như code S03. Lõi **không** tự đổi `eq: ''` thành `isNull: true` (âm thầm đổi câu hỏi) và **không** bỏ qua điều kiện (trả cả bảng như thể đã lọc). Muốn tìm bản ghi trống thì dùng `isNull: true`. Khác với ghi: ghi `''` hoặc `null` là xoá khoá (ADR-021 §2), hợp lệ.
  - Admin C16-S08 (lọc): ô giá trị của điều kiện `text`/`phone`/`email` còn trống hoặc chỉ có khoảng trắng thì coi như chưa có điều kiện: không gửi, không tính là đang lọc. "Trống"/"Không trống" là toán tử `isNull` riêng, không phải `eq: ''`.
  - Admin C16-S06 (sửa trên ô): xoá hết chữ rồi lưu thì gửi `null` cho khoá đó (lõi cũng nhận `''`, nhưng `null` rõ nghĩa hơn trong nhật ký).
  - Agent (C08) theo cùng luật: lỗi `invalid_input` có `paths` là tín hiệu sửa điều kiện, không thử lại nguyên văn.
- **Làm rõ 27/12/2026 (#327 ý 2): khoá `custom.<key>` trong `filter` chỉ kiểm lúc chạy.** JSON Schema của `filter` trên bảng có `custom` dùng `additionalProperties` là mảnh điều kiện sinh tự động, **không** có `propertyNames` theo mẫu `custom.<key>`. Khoá lạ (không phải cột lọc khai báo, không khớp mẫu) bị input schema của SDK chặn lúc chạy → `query.invalid_input`; khoá đúng mẫu nhưng không tồn tại hoặc `archived` bị bộ chạy chặn (ADR-021 §5). `sort.field` đã có mẫu trong schema, không đổi. **Quyết định: giữ như hiện tại (phương án a).** Thêm `propertyNames` đổi mảnh sinh tự động, nên hash hợp đồng của mọi bảng có `custom` đổi và contract-check (snapshot mảnh, PR #346) phải nhận cả mảnh cũ lẫn mới, hoặc xếp thành major; người gọi không được thêm gì vì khoá lạ vốn đã bị từ chối. Ai dùng JSON Schema làm mô tả công cụ (agent C08) không được coi schema là đủ chặt: `invalid_input` kèm `paths` là đường báo khoá sai. Xem lại khi mảnh này phải đổi major vì lý do khác (gộp `propertyNames` vào cùng lần), hoặc C08 thấy mô hình hay gửi khoá lạ mà `propertyNames` chặn được trước.
- **Làm rõ 27/12/2026 (#327 ý 1): cờ `pii` theo từng trường.** JSON Schema hợp đồng (SDK `customFilterSchema`, `customValuesOutput`) tĩnh theo phiên bản module, nằm trong hash hợp đồng và snapshot (ADR-016), nên không biết trường nào của workspace là dữ liệu cá nhân và đánh `pii: true` cho mọi `custom.*`. **Quyết định: giữ schema như vậy, che theo từng trường lúc chạy (phương án a).** Trong schema, `pii: true` của `custom.*` nghĩa là "có thể chứa dữ liệu cá nhân, cờ chính xác ở định nghĩa trường". Câu "JSON Schema output … dùng `pii` của định nghĩa" ở ADR-021 §5 đọc theo nghĩa này.
  - Cổng LLM (C08), khi đưa kết quả truy vấn hoặc đầu vào lệnh có `custom` cho mô hình, che theo `customFields[].pii` của `platform.get_workspace_schema` lấy trong cùng lượt gọi (hoặc bản cache có `schemaHash` còn hiệu lực): `pii: false` đưa nguyên, `pii: true` che. **Mặc định che:** khoá không có trong `customFields` hiện tại (trường đã lưu trữ, `kind` lạ, metadata chưa tải được) che như `pii: true`. Đổi `pii` bằng `update_custom_field` đổi `schemaHash`, lượt gọi sau theo cờ mới.
  - Các nơi khác giữ cờ của schema (coi mọi `custom.*` là dữ liệu cá nhân): log không bao giờ ghi giá trị hay khoá lọc (luật 6) và gói `report` của C14 không có giá trị trường tự thêm.
  - Không chọn (b) sinh schema theo workspace: hash hợp đồng sẽ đổi theo dữ liệu của khách, contract-check và snapshot không còn so được bản build với bản cài, và đổi cờ `pii` của một trường thành đổi hợp đồng module.

### 3. Relation: gắn, đọc, xoá đích, hoàn tác

#### 3.1 Module mở đích cho liên kết (manifest chuẩn 1.3)

```ts
interface TableMeta {
  …;
  custom?: true;                               // ADR-021
  relationTarget?: { resolve: QueryName };     // MỚI: bảng được trường Relation trỏ tới
}
```

- Validator: bảng khai `relationTarget` phải có `titleField`, có truy vấn danh sách chính (ADR-009 §6) và `resolve` là truy vấn kiểm tham chiếu theo quy ước ADR-018 §2 (`{ ids }` → `{ items: { id }[] }`, không dữ liệu cá nhân) của chính module.
- Migration của module gọi `platform.register_relation_target('<schema>.<bảng>'::regclass)` để gắn trigger chặn xoá (mục 3.4). Test manifest kiểm hai chiều: khai `relationTarget` thì có trigger, có trigger thì có khai.
- `relationTarget` vào `contract_hash`: thêm là minor; **bỏ là major** (dữ liệu của khách đang trỏ tới).
- Đề xuất bản đầu: `contacts.contact` (đã có `contacts.resolve_contacts`) và `tasks.task` (thêm `tasks.resolve_tasks`; `tasks.revert_task_creation` phải gọi `ctx.references` sau khi khoá dòng, như Liên hệ). Trỏ tới thành viên: câu hỏi Q1.
- Nguồn và đích có thể là **cùng một bảng** (Liên hệ → Liên hệ). Module nguồn **không** cần `dependsOn` module đích: liên kết là dữ liệu của workspace, không phải mã của module. Module nguồn không biết, không gọi, không import module đích; lõi làm mọi việc qua hợp đồng công khai (luật 4).

#### 3.2 Tạo trường Relation

- `platform.define_custom_field` nhận thêm `target`, `multiple`. Lệnh kiểm `target` là bảng có `relationTarget` của một module **đang active**.
- Metadata `customFields` (ADR-021 §5) thêm `scale?`, `multiple?`, `target?: EntityName` (chuỗi `'<module>.<bảng>'`, như input `define_custom_field` và cột `target`), `enumValues[].color` (và `id`, theo "Làm rõ" 25/12/2026 ở đầu ADR-021, #269).
- **Làm rõ 25/12/2026 (khớp code S03, PR #312).** Bản trước ghi `target?: { entity, labelKey }`; code đã phát hành ở S03 là `z.string()`. Giữ chuỗi: đổi sang object là đổi hợp đồng metadata không tương thích, và nhãn của đích không thuộc định nghĩa trường. Nhãn lấy từ danh sách đích dưới đây.
- **Danh sách đích hợp lệ (làm rõ 25/12/2026).** `platform.get_workspace_schema` thêm cho mỗi module **đang active** có bảng khai `relationTarget`: `modules[].relationTargets: Array<{ entity: EntityName; labelKey: I18nKey }>` (`labelKey` là `TableMeta.labelKey` của bảng đích). Có cho mọi người đọc được metadata của module (không chứa dữ liệu); vào `schemaHash`. Admin dùng nó cho (1) bước chọn "ứng dụng đích" của form trường (C16-S05 ca 2) thay cho việc tự đoán theo view có `titleField`, và (2) nhãn đích của trường đã có (C16-S05 ca 3, C16-S07). Lệnh `define_custom_field` vẫn là nơi quyết định (từ chối đích không khai `relationTarget` hoặc module tắt). Hiện thực cùng phần `relationTarget` của S04 (#268, PR #333); S05 (#331) đọc từ đây. Thêm khoá metadata là cộng thêm, ghi CHANGELOG SDK và platform. Sự kiện `platform.custom_field_*` thêm `target?`, `multiple?`, `scale?` (optional, giữ version 1).
- Module đích bị tắt: trường Relation trỏ tới nó **ẩn khi đọc và không ghi được** (như trường `archived`), định nghĩa và giá trị giữ nguyên; bật lại thì thấy lại. Không thêm cổng chặn tắt module (ADR-016 §7, ADR-020).

#### 3.3 Gắn (ghi giá trị)

`ctx.customFields(entity)` (ADR-021 §4) đổi `validatePatch` thành **async**. Với mỗi trường Relation trong patch, chỉ các id **mới thêm** so với giá trị hiện tại được kiểm (như ADR-018 §2: bỏ gắn không kiểm):

1. **Khoá dòng đích** bằng hàm lõi `platform.lock_relation_targets(target regclass, ids uuid[]) RETURNS uuid[]`: `SELECT id … WHERE workspace_id = <workspace hiện tại> AND id = ANY($2) FOR KEY SHARE`, `SECURITY INVOKER`, dưới RLS, SQL dựng bằng `format('%I')` từ catalog. Đây là đúng khoá Postgres lấy khi kiểm khoá ngoại: không cản sửa đích, chỉ cản xoá đích cho tới khi giao dịch gắn kết thúc.
2. **Kiểm đích dùng được** bằng `ctx.query(<resolve của đích>, { ids })` (ADR-018 §2): kiểm quyền của actor (không xem được Liên hệ thì không gắn được), cùng transaction, thấy bản ghi vừa tạo trong cùng lô.
3. Id không có trong cả hai kết quả → `command.invalid_input`, `paths: ['custom.<key>']`, `fieldCodes: ['platform.custom_field.relation_unavailable']`. Một mã cho mọi lý do (không có, khác workspace, đã xoá, không có quyền), không lặp id trong lỗi.

Mỗi đích khác nhau tốn hai câu SQL; trường không đổi thì không tốn gì. Kết quả kiểm không vào dấu vân tay; áp dụng bản nháp chạy lại nên kiểm lại (ADR-018 §2).

Cần kiểm khi dựng: `FOR KEY SHARE` đòi quyền `UPDATE` trên bảng đích (`kitbase_app` đã có qua `register_business_table`) và áp policy RLS của `UPDATE`; khoá dòng không bị trigger chặn ghi ngoài lệnh (ADR-002 §7) coi là ghi; chế độ chạy thử cũng lấy khoá (transaction rollback nên nhả ngay).

#### 3.4 Xoá đích còn được liên kết

- **Kiểm trước, có lý do:** `platform.referencing_entities` (migration mới, `CREATE OR REPLACE`, không sửa `0020`) thêm nhánh: với mỗi `custom_field` `kind = 'relation'` có `target` = bảng đích (mọi `status`, kể cả `archived` và trường của module đang tắt, vì giá trị vẫn nằm trong dòng), chạy `EXISTS (SELECT 1 FROM <entity nguồn> WHERE workspace_id = … AND custom @> … [AND id <> target_id khi cùng bảng])`. Trả tên thực thể nguồn như nhánh khoá ngoại. `ctx.references` và lệnh xoá của module **không đổi chữ ký**; module đích nhận `<module>.<thực thể>_in_use` với `referencedBy` như ADR-018 §4.
- **Chốt cuối thay khoá ngoại:** trigger `BEFORE DELETE FOR EACH ROW` do `platform.register_relation_target` gắn, chạy cùng kiểm trên cho `OLD.id`; còn liên kết thì `RAISE` SQLSTATE `23503`. Lớp lệnh đã đổi mọi 23503 chưa xử lý thành `command.reference_conflict` (ADR-018 §4), nên không cần mã mới. Trigger bảo vệ cả đường xoá không đi qua `ctx.references` (module quên gọi, C13 sau này).
- **Hai giao dịch chen nhau** (ADR-018 nói khoá ngoại lo; ở đây khoá dòng lo):
  - Gắn trước: dòng đích đã khoá `FOR KEY SHARE`; lệnh xoá (khoá `FOR UPDATE` hoặc `DELETE`) chờ tới khi lệnh gắn commit, rồi trigger thấy liên kết và chặn.
  - Xoá trước: lệnh gắn chờ khoá; khi lệnh xoá commit, dòng không còn nên bước 3.3.1 không trả id đó, lệnh gắn bị từ chối.
  - Điều kiện: mọi lô, **kể cả lô hoàn tác**, chạy ở `READ COMMITTED` để `ctx.references` và câu trong trigger thấy dữ liệu vừa commit (ADR-002 §3, làm rõ ADR-002 §8 ngày 25/12/2026). Ở SERIALIZABLE cả hai đọc theo ảnh chụp đầu giao dịch nên bỏ sót liên kết vừa commit, và khoá `FOR KEY SHARE` không gây lỗi tuần tự hoá: đích bị xoá dù còn liên kết (tái hiện ở PR #333). Test bắt buộc (mục 6).
- Không có xoá dây chuyền, không tự gỡ liên kết: mọi thay đổi dữ liệu đi qua lệnh (luật 1).

#### 3.5 Đọc và quyền đọc đích

- `include.custom` trả id như mọi giá trị. `include.refs` (ADR-009 §4) thêm khoá `custom.<key>` cho trường Relation active: một phần tử `{ id, title, hidden, missing? }` khi `multiple = false`, mảng khi `true`.
- Bộ chạy đọc `titleField` của đích **một câu cho mỗi bảng đích** (gộp mọi trường và mọi dòng), dưới RLS. Quyền theo truy vấn danh sách chính của đích, module đích tắt → `hidden: true` (ADR-009 §4, ADR-020). Id không tìm thấy dù có quyền → `title: null, missing: true` (phòng hờ; theo mục 3.4 không nên xảy ra). `title` mang `pii` theo cột của đích.
- Lọc `custom.<key>` theo id không đòi quyền xem đích (giống lọc cột `ref`), vì chỉ lọc trên dữ liệu của bảng nguồn mà actor đã đọc được.

#### 3.6 Hoàn tác

- Hoàn tác lần sửa bản ghi nguồn khôi phục `custom` từ snapshot của module (ADR-021 §4). Trước khi ghi, lệnh khôi phục gọi `ctx.customFields(entity).validateRestore(current, snapshot)`: chỉ kiểm lại theo 3.3 các id Relation **có trong snapshot mà không có trong hiện tại**; không dùng được thì từ chối `platform.custom_field.relation_unavailable` (như ADR-018 §5 với người đã rời). Giá trị `enum`/`multi_select` đã `archived` được khôi phục bình thường.
- Hoàn tác tạo bản ghi nguồn (xoá nguồn): không cần kiểm gì, liên kết đi cùng dòng.
- Hoàn tác tạo bản ghi đích còn được liên kết: bị chặn theo 3.4, nêu loại dữ liệu nguồn.

### 4. Admin (bổ sung ADR-019 §3, §5 và ADR-024 §1)

- Bảng có `custom` thì mọi form tạo/sửa của thực thể đó phải dùng lệnh nhận input `custom` (validator kiểm dấu của phần input SDK). Admin biết lệnh để ghi trường tự thêm qua chính form đó, không cần khai thêm.
- Ô trường tự thêm sửa được trên bảng khi đủ điều kiện 1, 2, 3, 5 của ADR-024 §1, trường active và admin có renderer cho `kind`. Gửi `{ [idInput]: row.id, custom: { [key]: giá trị } }`.
- Picker Relation dùng lại picker `ref` của C05-S10, đọc bằng truy vấn danh sách chính của đích. Nút "+" thêm cột chỉ hiện với quyền `platform.manage_custom_fields`.
- Link mở tab mới với `rel="noopener noreferrer nofollow"`; chữ hiển thị là dữ liệu, luôn được escape.
- **Lọc trường tự thêm trên URL (làm rõ 25/12/2026, áp ADR-024 §5).** URL được giữ khoá `custom.<key>`, toán tử và giá trị khi trường có `pii: false` và giá trị thuộc loại: `value` của lựa chọn (`enum`, `multi_select`), UUID (`relation`), số (`number`, `money`, `rating`), `bool`, `isNull`. Giá trị chữ gõ tay (`text`, `phone`, `email` với `eq`/`in`) và mọi giá trị của trường `pii: true` **không** lên URL: điều kiện đó giữ trong bộ nhớ phiên của màn như từ khoá `q`, mở lại từ URL thì không có điều kiện đó. Nhãn trường không lên URL (chỉ `key`). ADR-024 §5 cho giá trị `enum`, ngày, UUID; số và đúng/sai của trường không `pii` cùng loại (không phải chữ tự do) nên được thêm. Không có ngoại lệ cho `text` không `pii`: chữ gõ tay là nơi người dùng hay dán dữ liệu cá nhân dù trường không đánh dấu. C16-S08 ca 5 hiểu theo luật này (PM sửa câu chữ của ca 5 nếu cần).
- **UX Q5 (icon):** đồng ý để tới khi chọn kit ngành; thêm khoá icon theo ADR-019 §7 là minor.

### 5. Trình tự hiện thực (thay ADR-021 §10, C16 kéo lên đợt này)

| Bước | Nội dung | Phụ thuộc |
|---|---|---|
| 1 | `platform.custom_field` (đủ cột mục 1) + snapshot, bốn lệnh, quyền, sự kiện; test RLS A↔B, hoàn tác, giới hạn | không |
| 2 | SDK: `TableMeta.custom`, input `custom`, `ctx.customFields` với validator 13 kiểu (trừ Relation), test manifest | 1 |
| 3 | Bộ chạy truy vấn: `include.custom`, lọc theo bảng mục 2, sắp theo §7, `customFields`, `schemaHash`; đo p95 lọc và sắp | 1, 2 |
| 4 | Liên hệ và Công việc bật `custom` (ADR-021 §8.3), lệnh tạo/sửa/khôi phục nhận `custom` | 2 |
| 5 | Relation: `relationTarget`, `lock_relation_targets`, `register_relation_target` + trigger, nhánh mới của `referencing_entities`, `validateRestore`, `refs` cho `custom.<key>`; `tasks.resolve_tasks`, `tasks.revert_task_creation` gọi `ctx.references` | 2, 3, 4 |
| 6 | Admin: nút "+", trang Trường dữ liệu, renderer/ô sửa 14 kiểu, picker Relation | 3, 4 (5 cho Relation), UX #234 |
| 7 | Agent đề xuất thêm trường (C12) | 1, C08 |

Bước 1–4 không phụ thuộc Relation; bước 6 làm được các kiểu khác trong lúc bước 5 làm. Bước 5 là `size:core`, test Postgres thật bắt buộc. Mỗi bước ghi chú chuẩn manifest 1.3 vào `module-manifest.md` §9.

### 6. Bằng chứng bắt buộc cho Relation (Dev/QA)

- RLS A↔B: id của workspace B → `relation_unavailable`; `refs` không lộ tiêu đề của B.
- Nhân viên không có quyền xem Liên hệ: gắn bị từ chối; đọc thấy `hidden: true`.
- Chen nhau, Postgres thật, hai kết nối: (a) gắn giữ khoá, xoá chờ rồi bị chặn; (b) xoá giữ khoá, gắn chờ rồi bị từ chối. Không còn dòng nào trỏ tới id đã xoá.
- Chen nhau với **hoàn tác** (làm rõ 25/12/2026): (c) bản nháp hoàn tác tạo đích X được duyệt khi lệnh gắn Y → X đang giữ khoá; lệnh gắn commit trước thì hoàn tác bị từ chối (`<module>.<thực thể>_in_use` hoặc `command.reference_conflict`), X còn, Y vẫn trỏ X; (d) hoàn tác giữ khoá trước thì lệnh gắn chờ rồi bị từ chối `relation_unavailable`. Kiểm cho Liên hệ; Công việc dùng cùng đường nên một ca là đủ.
- Trigger chặn `DELETE` thẳng (không qua `ctx.references`) với 23503 → `command.reference_conflict`.
- Trường `archived` và trường của module nguồn đang tắt vẫn chặn xoá đích; liên kết tới chính mình không chặn xoá chính nó.
- Hoàn tác sửa bị từ chối khi đích trong snapshot đã bị xoá hoặc không còn quyền; hoàn tác khi chỉ bỏ liên kết thì qua.
- Module đích tắt: trường ẩn, ghi bị từ chối, bật lại thấy nguyên giá trị.
- `referencing_entities` p95 < 150 ms với 30 trường Relation trỏ tới cùng bảng trên fixture ADR-009 (người dùng duyệt 26/12/2026, thay 50 ms: dưới RLS không dùng được index cho `custom` nên mọi cách viết đều quét dòng của workspace; S04 đo trên CI p95 37–80 ms; mỗi lần xoá đích kiểm hai lượt nên tổng ≤ 300 ms, đúng ngân sách ADR-021 §5; vẫn bắt được lỗi lùi về một câu mỗi trường, khoảng 450 ms), đo bằng vai `kitbase_app` (làm rõ 25/12/2026: bỏ yêu cầu `EXPLAIN` dùng GIN, dưới RLS không đạt được; nhánh dò ngược gộp mọi trường Relation của một bảng nguồn vào **một** câu `EXISTS … (custom @> … OR …)` để quét dòng của workspace một lần, không một câu mỗi trường). Đo thô trước S04 (Postgres local, máy đang tải): 1 trường ~15 ms, 30 trường gộp ~100 ms ở 50.000 dòng, tức dự kiến **vượt 50 ms**; S04 đo thật rồi theo "Khi nào xem lại": Tech Lead quyết hướng trước khi S04 merge.

### 7. Sắp xếp theo trường tự thêm (Q6; thay "chưa sắp" của ADR-021 §5)

#### 7.1 Kiểu nào sắp được và sắp theo gì

| `kind` | Biểu thức sắp (SQL, `k` là tham số) | Ghi chú |
|---|---|---|
| `text` | `(custom ->> k) COLLATE "vi-x-icu"` | Thứ tự tiếng Việt như cột chữ (ADR-024 §3) |
| `number`, `money`, `rating` | `(custom -> k)::numeric` | Giá trị đã kiểm khi ghi nên phép ép kiểu không lỗi |
| `date`, `datetime` | `(custom ->> k) COLLATE "C"` | Dạng lưu cố định độ dài (`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm:ss.sssZ`, UTC) nên thứ tự chữ = thứ tự thời gian; không ép kiểu nên không phụ thuộc `DateStyle` |
| `enum` | `array_position($values, custom ->> k)` | `$values` là mảng `value` theo thứ tự lựa chọn trong định nghĩa (gồm cả lựa chọn `archived`), bộ chạy đọc từ định nghĩa đã có trong lô |
| `bool` | `(custom ? k)` | Tăng dần: Không trước, Có sau. Hai trạng thái (Q5) nên không có trống |
| `multi_select`, `relation`, `longtext`, `phone`, `email`, `url` | không sắp | Multi-select và Relation nhiều không có một giá trị đại diện tự nhiên; Relation sắp theo tiêu đề phải đọc bảng của module khác cho mọi dòng (cùng lý do ADR-009 §3 không sắp `ref`/`member`); bốn kiểu còn lại không có nhu cầu, giống cột module |

- Input `sort` (ADR-009 §3) nhận `field: 'custom.<key>'` khi trường active và kiểu sắp được; ngoài ra → `query.invalid_input`. Vẫn **một** trường sắp mỗi lần, cộng `id` làm khoá phụ. Trường tự thêm không cần nằm trong `sorts` của manifest (manifest không biết khoá của workspace).
- Trống (không có khoá) xếp **cuối cả hai chiều**, như ADR-009 (`NULLS LAST` cả `ASC` lẫn `DESC`).
- Metadata `customFields` thêm `sortable: boolean` để admin và agent không phải tự suy từ `kind`. Thanh "Sắp xếp" (ADR-024 §3) liệt kê thêm các trường có `sortable: true`.

#### 7.2 Phân trang ổn định

- Giữ keyset của ADR-009: con trỏ chỉ chứa `id` dòng cuối; trang sau tính lại biểu thức sắp trên dòng `after` trong cùng câu SQL và so `(biểu thức, id)`, có xử lý trống như cột thường. Con trỏ không chứa giá trị trường, nên không lộ dữ liệu cá nhân.
- Băm `h` của con trỏ gồm thêm `revision` của định nghĩa trường đang sắp. Đổi thứ tự lựa chọn, đổi `scale` hay ẩn trường giữa hai trang → `query.cursor_expired`, admin tải lại từ đầu thay vì trả trang lẫn thứ tự cũ và mới.
- Dòng bị sửa giữa hai trang có thể đổi chỗ (giống cột thường, G7): không trùng, không sót dòng nhờ khoá phụ `id`.

#### 7.3 Index và hiệu năng

- **Không có index btree theo từng trường.** Index theo biểu thức `custom ->> 'khoá'` phải tạo lúc người dùng thêm trường, tức DDL lúc chạy, trái ADR-021 A1 (mọi bản cài cùng schema). Câu sắp dùng index có `workspace_id` sẵn có (dưới RLS **không** dùng GIN kể cả khi có lọc trường tự thêm, làm rõ 25/12/2026), tính biểu thức cho các dòng khớp bộ lọc rồi lấy `limit + 1` dòng đầu bằng top-N heapsort; không sắp toàn bộ.
- Ước lượng: 50.000 dòng một workspace (ngưỡng ADR-009) là một lượt quét các dòng của workspace và tính một biểu thức JSONB mỗi dòng. Cột `custom` ≤ 16 KB, thường nhỏ hơn 2 KB nên nằm ngay trong dòng. Mục tiêu giữ nguyên ADR-009 §8: **p95 < 300 ms** cho 25 dòng, có một điều kiện lọc, sắp theo một trường tự thêm, trên fixture 50.000 dòng với 20 trường tự thêm có dữ liệu. Đo riêng `text` (`vi-x-icu` là phép so chậm nhất) và `number`. `statement_timeout` 3 giây của ADR-009 vẫn chặn trường hợp xấu.
- Không có index nên đổi phiên bản ICU khi nâng image Postgres không cần `REINDEX` cho phần này (khác ADR-024 §3); thứ tự chỉ đổi theo ICU mới, không có dữ liệu nào phải sửa.
- Vượt mục tiêu thì xem "Khi nào xem lại": chuyển sang bảng giá trị có kiểu theo module (ADR-021 A4), có index btree theo kiểu, hợp đồng §2 và §7.1 giữ nguyên.

#### 7.4 Bằng chứng bắt buộc (Dev/QA, Postgres thật)

- Mỗi kiểu sắp được: tăng/giảm đúng, trống cuối cả hai chiều; `text` ra `Anh < Ánh < Ấn`, `Dũng < Duy < Đặng`; `enum` theo thứ tự lựa chọn (không theo chữ cái), lựa chọn `archived` vẫn đúng chỗ; `number` có số âm và số thập phân; `datetime` lưu từ `+07:00` sắp đúng theo UTC.
- Phân trang keyset qua ranh giới giá trị trùng và ranh giới trống/không trống, không trùng/sót dòng; đổi thứ tự lựa chọn giữa hai trang → `cursor_expired`.
- Sắp theo trường `archived`, trường không tồn tại hoặc kiểu không sắp được → `query.invalid_input`; RLS A↔B không đổi kết quả.
- Số đo p95 theo 7.3 ghi vào PR.

## Hệ quả

**Với product owner:**

- Có đủ 14 kiểu product owner đã chọn, cùng màu cho lựa chọn. Tất cả vẫn không đổi cấu trúc cơ sở dữ liệu ở máy khách; nâng cấp không đụng trường khách tự thêm.
- Relation an toàn như liên kết có sẵn giữa Công việc và Liên hệ: không lộ dữ liệu doanh nghiệp khác, không gắn được thứ mình không được xem, không xoá được bản ghi đang được liên kết.
- Sắp xếp được theo hầu hết trường tự thêm (§7); vẫn chưa lọc "từ… đến…" theo trường tự thêm (kể cả Number, Currency, Rating, Date). Sắp trên bảng rất lớn có thể chậm hơn sắp theo cột có sẵn vì không có index riêng cho từng trường.
- Bản đầu chỉ liên kết được tới Liên hệ và Công việc; module sau tự mở cho liên kết khi khai `relationTarget`.

**Với đội:**

- Dễ: kiểu mới chỉ là luật kiểm + renderer, không migration dữ liệu; Relation dùng lại đúng quy ước ADR-018 (truy vấn `resolve`, `ctx.references`, mã 23503 → `reference_conflict`), module đích chỉ khai một dòng manifest và một lời gọi trong migration.
- Khó hơn: lõi tự làm phần việc của khoá ngoại (hàm khoá, trigger, nhánh dò ngược); bộ đọc phải chịu id không còn; `validatePatch` thành async; mỗi lệnh khôi phục từ snapshot của module bật `custom` phải gọi `validateRestore`.
- Rủi ro chấp nhận: dò ngược đi qua JSONB nên chậm hơn khoá ngoại; chỉ chạy khi xoá, và có điều kiện xem lại dưới đây.
- Việc phải làm thêm: copy cho tên kiểu và lỗi `platform.custom_field.*` (UX); PM cập nhật roadmap C16 theo bảng mục 5; Tech Lead cập nhật `module-manifest.md` §3 (`relationTarget`) khi bước 5 bắt đầu.

## Quyết định product owner đã chốt (24/12/2026, #232)

Product owner duyệt Q1–Q5 theo đề xuất (in đậm) và thêm Q6.

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| Q1 | Relation tới **thành viên** (ví dụ "Người chăm sóc" trên Liên hệ) có làm đợt này? | (a) Chưa, chỉ Liên hệ và Công việc; (b) Làm, thành kiểu riêng `member` (thành viên không bao giờ bị xoá nên không có bài toán xoá đích; đã rời thì hiện "đã rời" như ADR-018) | **(a)** để đợt này gọn; (b) là phần cộng thêm, làm sau không đổi gì đã làm |
| Q2 | Xoá (hoàn tác tạo) bản ghi đang được liên kết | (a) Chặn và nói rõ loại dữ liệu đang liên kết; (b) Cho xoá, tự gỡ liên kết | **(a)**: giống Công việc → Liên hệ hiện nay; (b) phải sửa bản ghi khác ngầm, không hoàn tác được gọn |
| Q3 | Bản ghi đích có hiện danh sách ngược "Được liên kết từ" (như Twenty hiện cả hai phía) không? | (a) Chưa, chỉ hiện ở phía nguồn; (b) Có, trên trang chi tiết và panel của đích | **(a)** đợt này; (b) làm sau bằng bộ lọc `custom.<key>` đã có, không đổi hợp đồng, cần UX |
| Q4 | Giới hạn: Relation nhiều và Multi-select tối đa **20** mục mỗi ô; Number tối đa 4 chữ số thập phân, chỉ tăng được | Đồng ý / đổi số | **Đồng ý**; đổi số là quyết định sản phẩm, không cần ADR |
| Q5 | Boolean không phân biệt "chưa đặt" và "Không" | Đồng ý / cần ba trạng thái | **Đồng ý** (ô tích chỉ có hai trạng thái) |
| Q6 | Sắp xếp theo cột tự thêm | Product owner yêu cầu thêm: mọi kiểu sắp được hợp lý | **Làm** theo §7; Multi-select, Relation và kiểu chữ dài/liên lạc không sắp, lý do ở §7.1 |

## Khi nào xem lại

- p95 lọc hoặc sắp theo trường tự thêm > 300 ms trên fixture §7.3, hoặc một bảng > 50.000 dòng mỗi workspace có người sắp theo trường tự thêm thường xuyên, hoặc một bảng có `custom` > 200.000 dòng mỗi workspace (làm rõ 25/12/2026); hoặc cần lọc khoảng theo Number/Currency/Rating/Date/Date and Time: chuyển ADR-021 A4 (index btree theo kiểu), giữ hợp đồng.
- Cần sắp theo Relation hoặc Multi-select: ADR mới.
- `platform.referencing_entities` p95 > 150 ms, hoặc bảng nguồn > 200.000 dòng mỗi workspace, hoặc C13 cần xoá hàng loạt, hoặc một bảng bị > 30 trường Relation trỏ tới: thêm bảng chỉ mục ngược do lõi duy trì, hoặc chuyển A4 có khoá ngoại.
- Module của bên thứ ba (N26): xem lại việc lõi khoá dòng và gắn trigger trên bảng của module ngoài.
- C13 xoá theo yêu cầu cho bản ghi đang được liên kết: cần lệnh gỡ liên kết trước khi làm sạch.
- Cần Files, Address hoặc nhiều email/SĐT: ADR riêng.
