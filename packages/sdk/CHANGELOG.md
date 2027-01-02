# SDK

## K01-S07 · gợi ý dưới ô đầu form (`form.hints`)

- Khối `form` nhận `hints: Record<input, chữ>` (ADR-026 §6.8 B, tuỳ chọn, minor): chữ gợi ý dưới ô đầu form, khoá phải là ô hiện trong form (`unknown field`). `workspaceSchemaOutput`: `form.fields[].hintKey` lấy theo `form.hints` nếu có; kiểm khoá chữ ở `formCopyProblems` như `lines.hints` (mọi module có hints phải có khoá trong `copy/vi.md`, không chỗ trống).

## K01-S07 · chuẩn hoá SĐT dùng chung

- Thêm `normalizePhone` (chuẩn hoá SĐT Việt Nam về dạng trong nước `0…`, `null` khi trống, `undefined` khi không hợp lệ) vào SDK và xuất từ `@kitbase/sdk` (ADR-026 §13.7). Module Liên hệ dùng lại, không chép logic.

## K01-P7 · khối liên quan có cột

- `workspaceSchemaOutput`: `related[].columns` (tuỳ chọn, ADR-026 §9 E, K01-P7) cùng hình với `columns` của view (`field`, `kind`, `ref?`, `labelKey?`, `enumLabels?`, `readOnly?`); dùng chung một zod schema với `columns` của view.

## K01-P7 · form có bản ghi cha và form tạo

- `availableWhen` (§6.9 A) nhận trên form `create` có `parent`, xét trên bảng cha của chính module: bảng cha khác module (`parent must be in this module`), cột không phải `enum` hoặc giá trị ngoài `enumValues` (`unknown enum value <giá trị>`), thiếu view `detail` của bảng cha đọc cột đó (`requires a detail view reading the field`). Chuỗi lỗi đổi thành `requires an action, edit or parent form`; `placement` nhận trên form `create` có `parent`, chuỗi lỗi đổi thành `requires action, edit or parent form` (giữ `not with tone`).
- Form `create` có `key`, không `parent`, thiếu `labelKey`: `<view>.labelKey: required` (§6.9 C); form `action` và form có `parent` giữ `requires labelKey`.
- `workspaceSchemaOutput`: `form.quoteOnOpen: true` (tuỳ chọn) khi form `create` có `quote` mà output khai `defaults` cấp đầu (§6.9 D).
- Khối `form.lines.initial` (ADR-026 §6.9 B, `module-manifest.md` §3.10, tuỳ chọn, minor): `query` (truy vấn công khai không phải danh sách của chính module, cùng khoá quyền với view; input `{ [parent.input]: UUID }`, output `{ lines: { title, values }[] }`, `values` khai thuộc tính thì có `initial.input`), `input` (ô `ref` của phần tử dòng), `quantityInput` (ô số nguyên của phần tử dòng). Chỉ nhận trên form `create` có `parent`, dòng bảng, không cùng `picker`. Validator `adminInitialProblems` trả đúng chuỗi lỗi của §3.10 (`requires table lines`, `requires a parent create form`, `not with picker`, `requires a ref field of the line`, `requires an int field of the line`, `requires a query of the module`, `requires permission <khoá>`, `input must be { <parent.input> }`, `output must be { lines: { title, values }[] }`). `workspaceSchemaOutput`: `form.lines.initial` như khai.

## K01-S05 · nhãn ô riêng của form và ô số âm

- Khối `form` nhận `labels: Record<input, chữ>` (ADR-026 §6.3, #244, tuỳ chọn, minor): nhãn từng ô của form, ghi đè nhãn cột; khoá phải là ô hiện trong form (`unknown field`). `workspaceSchemaOutput`: `form.fields[].labelKey` lấy theo `form.labels` nếu có.
- `workspaceSchemaOutput`: ô `int` của form có thêm `signed: true` khi input lệnh cho phép số âm (metadata `signed`, ADR-026 §6.3).

## K01-S06 · icon Đơn hàng

- `moduleIconNames` thêm `receipt` (ADR-026 §8, KI8): minor, manifest cũ không đổi.

## K01-S04 · metadata trường mở rộng

- `workspaceSchemaOutput`: `modules[].extends` (ADR-009 §6, ADR-005 C3, tuỳ chọn, minor): theo entity đích, mỗi phần mở rộng có `namespace`, `table`, `fields: [{ field, kind, labelKey?, enumValues? }]`. Chỉ có khi actor có quyền đọc của module mở rộng; vào `schemaHash`; module không khai `extends` giữ nguyên metadata.
- `adminFieldKinds` thêm `docref` (ADR-026 §5): cột `docref` hiện được trong view list/detail/kanban tự sinh (chỉ đọc); admin hiển thị tiêu đề qua `include.refs`.

## K01-S04 · icon Kho

- `moduleIconNames` thêm `warehouse` (ADR-026 §8, KI8): minor, manifest cũ không đổi.

## #307 · giá trị `custom` quá dài trả `invalid_<kind>`

- `customValuesInput` bỏ giới hạn độ dài trên từng giá trị (chuỗi và phần tử mảng) và số mục mảng; vẫn giữ khoá ≤ 64 ký tự và tối đa 100 khoá. `validateCustomPatch` đã kiểm từng kiểu (`TEXT_MAX`, `LONGTEXT_MAX`, `MULTI_SELECT_MAX`, lựa chọn có trong enum) và trả `platform.custom_field.invalid_<kind>` tại `custom.<key>`; `CUSTOM_BYTES_MAX` và giới hạn body HTTP vẫn chặn kích thước.

## K01-P6 · chọn hàng, giá trị đầu, toast riêng, sửa theo trạng thái, lệnh chạy ngay

- Khối `form.lines.picker` (ADR-026 §6.8 A, `module-manifest.md` §3.9, tuỳ chọn, minor): `input` (ô `ref` của phần tử dòng), `quantityInput` (ô số nguyên của phần tử dòng), `query` (truy vấn chọn của chính module, không phải danh sách, cùng khoá quyền với view; input `{ q?, cursor?, limit? }`, output `{ items: { id, title, values }[], nextCursor }`), `columns` (0–3, `kind` `text` | `code` | `int` | `money`, `labelKey?`), `status?` (`field`, `values: { [giá trị]: { key, tone: 'warning' | 'danger' } }`), `keys { title, hint, picked, submit, empty?, emptyBody? }`. Validator `adminPickerProblems` trả đúng chuỗi lỗi của §3.9 (`requires table lines`, `requires a ref field of the line`, `requires an int field of the line`, `requires a query of the module`, `input must be { q?, cursor?, limit? }`, `output must be { items: { id, title, values }[], nextCursor }`, `at most 3`, `duplicate field`, `unknown kind`, `output values lack`, `unknown tone`, `required`, `requires empty`).
- `quote` output nhận `defaults?` cấp đầu (§6.8 B): với form `create`, khoá phải là ô hiện trong form (`unknown field`), kiểu như input lệnh (`type differs from command`); form `edit`, `action` bỏ qua nên một `quote` dùng chung cho tạo và sửa vẫn hợp lệ. `adminQuoteProblems` nay nhận thêm `command`.
- `form.doneKey` (§6.8 C, mọi mode, tuỳ chọn): toast sau khi lệnh chạy xong. Chữ kiểm ở nền tảng.
- Form `edit` nhận `availableWhen` và `placement: 'menu'` (§6.8 D): chuỗi lỗi đổi thành `requires an action or edit form` / `requires action or edit form`; thêm luật `query` của form sửa phải đọc cột của `availableWhen` (`edit query lacks <cột>`).
- Form `action` được `fields: []` (§6.8 E); form `create`, `edit` vẫn `form requires fields`.
- `workspaceSchemaOutput`: `form.doneKey`, `form.lines.picker` như khai. `NestedQuery` (kiểu của `query(name, input)` trong bối cảnh truy vấn tự viết, ADR-018 A3).

## C16-S04 · Relation: liên kết tới bản ghi khác (lõi)

- Manifest 1.3: `TableMeta.relationTarget?: { resolve }` (ADR-025 §3.1). Validator đòi `titleField`, truy vấn danh sách của bảng chứa `titleField`, và `resolve` là truy vấn của chính module nhận `{ ids }`, trả `{ items: { id }[] }` không trường nào khác.
- `CustomFieldsHelper`: `validatePatch` và `write` thành **async** (kiểm id Relation mới gắn); thêm `validateRestore(current, snapshot)` cho hoàn tác từ snapshot. Module gọi phải `await`.
- Query: `customRelationRef` (`{ id, title, hidden, missing? }`, `title` mang `pii`) và `customRelationRefs` (một ref hoặc mảng). Danh sách trên bảng khai `custom` nhận thêm `refs['custom.<key>']`.
- `workspaceSchemaOutput`: `modules[].relationTargets?: { entity, labelKey }[]` (ADR-025 §3.2, làm rõ 25/12/2026): bảng khai `relationTarget` của module đang bật, nhãn là `TableMeta.labelKey`. Cộng thêm; có cho mọi người đọc được metadata, vào `schemaHash` (workspace có module `contacts` hoặc `tasks` đổi `schemaHash` một lần khi nâng cấp).

## K01-S02 · dòng giá trị, ô `text_list`, `quote.notices`, `placement`

- Khối `form.lines` (manifest 1.4, ADR-026 §6.7, `module-manifest.md` §3.8): không khai `entity` là **dòng giá trị**, không có bảng con. `entity`, `parentColumn`, `lineIdInput`, `bindings` thành tuỳ chọn trong schema; dòng bảng (có `entity`) vẫn bắt buộc ba khoá còn lại (`<lines>.<khoá>: required`) và không nhận `labels`, `hints`, `keys` (`not allowed on table lines`). Dòng giá trị nhận `labels` (đủ mọi ô), `hints`, `keys { line, add, remove, value?, addValue?, removeValue?, savedHint? }`; `query` là truy vấn không phải danh sách của module, cùng khoá quyền với view, input có `idInput`, output có `[input]` cùng hình. Ô là `text` (chuỗi trơn) hoặc tối đa một `text_list` (mảng chuỗi trơn).
- Validator `adminValueLinesProblems` theo bảng §3.8; `valueFieldKind`, `adminValueLineFields`, `isValueLines` dùng chung cho nền tảng. Form `action` có dòng giá trị được `fields: []` (`form requires fields` bỏ qua cho dòng giá trị). `lines.fields` rỗng nay báo `<lines>.fields: required` từ validator thay vì lỗi schema.
- `form.placement: 'menu'` (chỉ form `action`, không cùng `tone`): `requires action form` / `not with tone`.
- `quote`: luật input có `idInput` nay áp cho cả form `action` (không chỉ `edit`); output nhận `notices?: { key, params? }[]` (sai hình: `output notices must be { key, params? }[]`); dòng giá trị không có cột dòng nên mọi khoá ở `lines[].values`/`defaults` của output bị từ chối như cũ.
- `workspaceSchemaOutput`: `form.placement`; `form.valueLines { input, query, min, max, fields: [{ input, kind: 'text' | 'text_list', labelKey, hintKey?, required, maxLength? }], keys }`. Form có dòng bảng giữ `form.lines` như cũ.

## C16-S05a · id của trường tự thêm và danh sách trường

- `customFieldMetadata` thêm `id` (uuid, bắt buộc): `fieldId` mà `platform.update_custom_field`, `archive_custom_field`, `restore_custom_field` nhận. Cộng thêm vào `workspaceSchemaOutput`; `schemaHash` của workspace có trường tự thêm đổi một lần khi nâng cấp.
- `customFieldListItem` (= `customFieldMetadata` + `status: 'active' | 'archived'`), `customFieldListOutput` (`{ fields }`) và kiểu `CustomFieldListItem`: output của truy vấn `platform.list_custom_fields`, admin dùng chung kiểu.

## C05-S19 · đổi trạng thái ngay trên dòng

- View `list` được khai `moveWith: 'stateMachine:<tên>'` (ADR-024 §2, trường optional sẵn có, minor; manifest cũ không đổi). Khi khai, máy được kiểm như máy của kanban (cạnh duy nhất, giá trị enum, lệnh public của module nhận nguồn admin, inverse dạng command, ba input, cạnh có `form`), trừ hai điểm: `field` của máy phải nằm trong `columns` của list (`must be a column of the list`) thay cho `groupBy`, và không có giới hạn 19 cột. Máy khác entity: `must match the list entity`.
- Validator từ chối form `edit` bind vào cột là `field` của máy mà một kanban hoặc list tham chiếu (`state machine field changes only through its transitions`): trạng thái chỉ đổi qua cạnh của máy.
- `movingMachineName(view)`: tên máy mà view kanban hoặc list `moveWith` tham chiếu; view khác giữ `moveWith` là metadata trơ. Bản ghi máy chỉ được view `detail`/`form` nhắc tới vẫn không bị kiểm.
- `workspaceSchemaOutput`: khối `board` (cột, cạnh được phép theo quyền và cấu hình) có cả trên view `list` khai `moveWith`, `field` là cột của máy. List không khai `moveWith` không có khối này.

## K01-P5: khoá hộp lệnh (titleKey, tone, bodyKey, prefill)

- Khối `form` (manifest 1.4, đều tuỳ chọn, #310, ADR-026 §6.3, `module-manifest.md` §3.7): `titleKey` (tiêu đề hộp, chỗ trống `{code}`/`{name}` là giá trị `titleField` của bản ghi nguồn), `bodyKey` (câu hậu quả đầu thân hộp, không chỗ trống), `tone: 'danger'` (giá trị khác bị từ chối), `prefill: Record<input, cột>` (giá trị đầu lấy từ cột của bản ghi nguồn). Bản ghi nguồn là bản ghi đang mở (form `action`) hoặc bản ghi cha (form có `parent`).
- Validator (`adminDialogProblems`): `titleKey`/`bodyKey`/`prefill` chỉ trên form `action` hoặc có `parent` (`requires action or parent form`); `tone` chỉ trên `action` (`requires action form`); `tone: 'danger'` bắt buộc `bodyKey` (`danger tone requires bodyKey`); `prefill` cần cha cùng module (`requires parent in this module`); khoá `prefill` phải là ô hiện trong form, không phải `idInput`, `parent.input`, `lines.input`, input đích/nguồn của cạnh (`requires a shown form field`); cột có trên entity nguồn (`unknown column <cột>`), kiểu hợp input (`input type incompatible with <kind>`, `compatibleWithKind`), có view chi tiết của entity nguồn đọc cột (`requires a detail view reading the field`).
- `workspaceSchemaOutput`: `form.titleKey`, `form.bodyKey`, `form.tone`, `form.prefill`, chỉ có khi module khai. Module không khai giữ nguyên metadata và `contract_hash`.
- Chữ của `titleKey`/`bodyKey` kiểm ở nền tảng (`formCopyProblems`), không ở SDK.

## K01-S01 · icon Sản phẩm

- `moduleIconNames` thêm `shopping-bag` (ADR-026 §8, KI8): minor, manifest cũ không đổi.

## K01-P4 · form thao tác và form tạo từ bản ghi cha

- Khối `form` (manifest 1.4, đều tuỳ chọn): `mode: 'action'` (nút trên trang chi tiết, gắn lệnh của module, bắt buộc `idInput` uuid cấp đầu và `key`; ô bắt buộc theo input lệnh, gửi đủ mọi ô), `parent: { input, entity }` (chỉ form `create`; `input` là uuid bắt buộc ngoài `fields`; `entity` là bảng của module hoặc của module trong `dependsOn`), `availableWhen: { field, in }` (chỉ `action`; cột của entity, giá trị enum hợp lệ, có trong truy vấn của view chi tiết), `labelKey` (nhãn nút và tiêu đề hộp lệnh; bắt buộc với form `action` và form có `parent`). ADR-026 §6.3.
- `StateMachineDef.transitions[i].form` (khoá của form `action` cùng entity, cùng lệnh, cùng `idInput`): cạnh có `form` không cần lệnh nhận đúng ba input; form không được hiện `toInput`/`expectedFromInput`; một form chỉ một cạnh trên mỗi trạng thái nguồn. Input đích và nguồn của các cạnh trỏ tới form được coi là admin tự điền khi kiểm "required input not bound".
- `workspaceSchemaOutput`: `formMode: 'action'`; `form.labelKey`, `form.parent`, `form.availableWhen`, `form.transitions` (cạnh đang bật mở form này, để trang chi tiết chọn cạnh theo trạng thái; danh sách rỗng khi mọi cạnh bị tắt); `board.transitions[i].form`.

## C16-S02 · ghi giá trị trường tự thêm

- `customValuesInput` (ADR-021 §4, ADR-025 §2): input tĩnh `custom?: Record<string, string | number | boolean | string[] | null>` cho lệnh tạo/sửa của bảng khai `custom`. `null`, chuỗi rỗng, mảng rỗng, Boolean `false` là xoá khoá; khoá không gửi giữ nguyên.
- `CommandContext.customFields(entity)` (bắt buộc với bộ chạy lệnh): đọc định nghĩa active của `<module>.<bảng>` thuộc chính module của lệnh, một câu SQL trong transaction của lệnh, RLS bật. Trả `CustomFieldsHelper` gồm `keys`, `validatePatch(patch, current?)`, `apply(current, patch)` và `write(current, patch)` (kiểm rồi áp; sai thì lệnh bị từ chối `command.invalid_input`, `paths: ['custom.<key>']`, `fieldCodes` `platform.custom_field.invalid_<kind>`).

## K01-P3 · form có dòng con và tính thử

- Khối `form` của view (manifest 1.4, đều tuỳ chọn): `key` (nhiều form cùng entity + mode, ADR-026 §6.4), `lines` (`input`, `entity`, `parentColumn`, `query`, `lineIdInput`, `fields`, `bindings`, `min`, `max` ≤ 100; ADR-026 §6.1), `quote` (truy vấn tính thử, ADR-026 §6.2). Validator kiểm binding dòng như ADR-019 §3 (cột có, không `readOnly`/`derived`/`autoNumber`, kiểu hợp), `parentColumn` là `ref` về entity của form và nằm trong `filters` của `lines.query`, phần tử phẳng, `lineIdInput` uuid không bắt buộc, mảng dòng không bắt buộc ở form sửa; `quote` là truy vấn của module, cùng khoá quyền với view, output `{ values, lines[{ values, defaults? }], issues[{ code, field }] }`.
- `workspaceSchemaOutput`: `form.key`, `form.lines` (trường dòng cùng dạng trường đầu), `form.quote` (`query`, `inputs`, `values`, `lineValues`). Form không có các khoá này giữ nguyên metadata.
- `planLineChanges`, `linePath`: hàm thuần cho lệnh chứng từ so mảng dòng (giữ theo id, thêm dòng không id, bỏ dòng vắng; id lạ hoặc trùng bị từ chối tại `lines.<i>.<lineIdInput>`).

## v0.4.0

### C05-S01 · khai báo collection

- Thêm khai báo collection danh sách: filters, sorts, defaultSort, search, countsBy và JSON Schema theo kiểu cột, có đánh dấu pii. Khai báo chỉ có fields giữ hợp đồng tra cứu ID; bộ chạy danh sách được bàn giao ở C05-S02.
- Kiểm liên kết query/command của admin view, kiểu lọc/sắp/đếm và đánh dấu pii của truy vấn tự viết.

### C06-S02 đến S04 · kiểu cột và tham chiếu

- Kiểu cột `date` (ngày lịch, ADR-018) và `member`; `ctx.query` gọi truy vấn công khai trong cùng workspace và transaction, theo quyền của actor; `ctx.references` và chi tiết từ chối `referencedBy`.

### C05-S02 · bộ chạy danh sách

- Output danh sách có kiểu `total`/`counts`. Không đổi khai báo.

### C05-S05 · metadata điều hướng

- `workspaceSchemaOutput` / `WorkspaceSchema`: kết quả của `platform.get_workspace_schema` (`schemaHash`, module, view, màn).

### C05-S06 · danh sách tự sinh

- Workspace schema có thêm tuỳ chọn `titleField`, `search`, `columns` (trường, kiểu) và `enumLabels` cho view. Validator từ chối cột danh sách có kiểu admin chưa hỗ trợ.

### C05-S12, S13 · icon module

- Manifest nhận `admin.icon?: ModuleIconName` (danh sách `moduleIconNames`, ADR-019 §7); workspace schema có `modules[].icon` khi manifest khai.

### C05-S08 · chi tiết bản ghi

- Workspace schema: view có `related` (entity, query, trường ref, `titleField`, nhãn, thứ tự), `formMode`, cột có `ref`. `AdminViewDef.form` nhận hình dạng ADR-019 §3 để phân biệt tạo/sửa (thực thi form ở C05-S09).

### C05-S07 · bộ lọc có tên

- Bổ sung tương thích minor `CollectionDefinition.namedFilters`, `AdminViewDef.namedFilters`, input `namedFilter`/`include.matches` và output dòng `matches` theo ADR-019 §1.
- Validator giữ toán tử ADR-009/018; metadata, JSON Schema và contract hash chứa khai báo mới. Điều kiện thường và có tên luôn AND; dấu dòng giữ PII khi điều kiện dùng cột PII.
- Không migration, lệnh hay sự kiện mới. Module dùng khả năng mới phải tăng minor; bỏ/đổi nghĩa bộ lọc cần major theo ADR-019 §6.

### C05-S10 · ô chọn bản ghi liên kết

- `platform.get_workspace_schema`: ô form kiểu `ref` có thêm `ref` (entity đích); admin dùng `references` của module đích để tìm và chọn. Không đổi hợp đồng module, lệnh hay sự kiện.

### C05-S09 · form tạo/sửa bản ghi

- Minor theo ADR-019 §3–§6: `AdminViewDef.form` (mode, bindings, idInput, idOutput) được kiểm đầy đủ khi khai; tên input dùng camelCase được. Validator từ chối binding thiếu/thừa/trùng cột, cột readOnly hoặc kiểu chưa hỗ trợ (`int`, `money`, `bool`, `address`, `json`, `id`), kiểu input không hợp với kiểu cột, ô sửa bắt buộc, input bắt buộc của lệnh tạo chưa có ô, `query.fields` thiếu cột đích, `idInput`/`idOutput` không phải UUID cấp đầu, hơn một form mỗi mode/entity.
- `admin.referenceQueries` (entity của module → collection query có `titleField`) và `RejectionDetails.field`/`reference`; `ctx.reject` nhận chi tiết có kiểu.
- `RejectionDetails.fieldCodes` (input cấp đầu → khoá copy của module) cho lỗi schema; module đặt khoá copy làm message của refine là đủ, không cần đổi lệnh. `ctx.reject` không nhận `fieldCodes`.
- `platform.get_workspace_schema`: view form có `form.fields` (input, cột, kiểu, nhãn, bắt buộc, nullable, maxLength, nhãn enum), module có `references` chỉ khi actor đọc được query. Form khai theo 1.1 (không có `form`) vẫn đăng ký được nhưng không được renderer dùng.
- Contract hash gồm forms và referenceQueries khi có khai; module không dùng khả năng mới giữ nguyên hash. Không migration, lệnh hay sự kiện mới.

### C05-S11 · bảng theo trạng thái

- Minor theo ADR-019 §2/§6: `StateMachineDef` (`entity`, `field`, `transitions[]` với `from`, `to`, `command`, `idInput`, `toInput`, `expectedFromInput`, `optional?`), `defineStateMachine`, `findTransition`/`transitionEnabled` để lệnh dùng chung một nguồn cạnh với manifest.
- Validator view `kanban`: bắt buộc `groupBy` là cột enum có trong `filters` và `countsBy` của query, tối đa 19 giá trị; cột thẻ theo allowlist kiểu admin. Máy được `moveWith` của kanban tham chiếu phải đúng kiểu: entity/field khớp view, cạnh duy nhất và khác nhau thuộc enum, lệnh public của chính module nhận nguồn admin, `risk: 'write'`, inverse dạng command, ba input cấp đầu khác nhau, lệnh nhận đúng `{id, đích, nguồn}` và từ chối id không phải UUID; `configDefaults.stateMachines.<máy>.optional.<khoá>` nếu khai phải là boolean. Bản ghi máy cũ không được kanban tham chiếu vẫn là metadata trơ.
- `CommandContext.config()`; workspace schema có `board` cho view kanban.

## Chưa phát hành

### K01-P2 · Lớp lệnh cho chứng từ (ADR-026 §3–§5)

- Minor. Cột manifest nhận `derived: true` (chỉ `int`, `money`, `bool`, `enum`, `date`, `datetime`), `autoNumber: true` (chỉ `text`) và kiểu `docref` với `docref: { entityColumn }` (cột `text` cùng bảng). `derived`/`autoNumber` kéo theo chỉ đọc: `readOnly: false` bị từ chối, form không được bind vào. Collection có cột `docref` phải có cả cột entity trong `fields`. `derivedColumnKinds` export để dùng chung.
- Lọc `docref` chỉ `eq` với `{ entity, id }` (`docRefFilterSchema`); `include.refs` trả `{ entity, id, title, hidden }` cho cột `docref`.
- `inverse: { kind: 'caller' }` cho lệnh `internal` (lệnh `public` bị `defineCommand` từ chối). `inverse.build` nhận thêm `nested: NestedRun[]` (`name`, `depth`, `input`, `output`, `changes` theo thứ tự chạy; `input`/`output` là trường nhật ký vô hướng theo `audit`).
- `CommandContext`: `callerModule` (module lệnh cha, `null` ở cấp trên cùng), `execute(call, { checkPermission })`, `nextNumber(series, { prefix })`. `docRefSchema`, `DocRef`, `checkDocRefSource(ctx, source)` (từ chối `command.invalid_source`).

### K01-P1 · tiền, số, đúng/sai trên admin tự sinh

- Minor theo ADR-026 §7 (bổ sung ADR-019 §5): `adminFieldKinds` thêm `int`, `money`, `bool`. Validator nhận ba kiểu này ở cột list, detail, kanban và ô form; `address`, `json` vẫn bị từ chối, nay kiểm cả cột của view detail (đúng ADR-019 §5). Ô form `int`/`money` phải là input số nguyên (`z.number().int()`), `bool` phải là input boolean.
- Cột `derived` (K01-P2) hiện chỉ đọc trên admin. Workspace schema có `columns[].readOnly: true` cho cột `readOnly`, `derived` hoặc `autoNumber`. Hợp đồng lệnh, truy vấn, sự kiện không đổi; không migration.

### C05-S16 · sắp xếp chữ tiếng Việt

- `textSortCollation` (`vi-x-icu`) là collation dùng chung cho bộ chạy danh sách và kiểm index của cột chữ trong `sorts` (ADR-024 §3).
- Workspace schema: view `list` có thêm `sorts` (`field`, `kind`, `labelKey`) và `defaultSort` (tuỳ chọn, tương thích). Thêm phần tử vào `collection.fields`/`sorts` là minor của module. Không migration, lệnh hay sự kiện mới.
