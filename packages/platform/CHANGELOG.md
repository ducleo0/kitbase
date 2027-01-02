# Thay đổi hợp đồng nền tảng

## K01-S07 · gợi ý dưới ô đầu form

- `platform.get_workspace_schema`: form `fields[]` có thêm `hintKey` khi form khai `hints` (§6.8 B); module không khai giữ nguyên metadata.
- `contract-check` (ADR-026 §6.6): thêm, đổi hoặc bỏ `form.hints` là minor (như `form.labels`).
- `formCopyProblems`: kiểm khoá chữ của `form.hints` như `lines.hints` (có trong copy, không chỗ trống).

## K01-P7 · khối liên quan có cột

- `platform.get_workspace_schema`: mỗi phần tử `related[]` của view `detail` có thêm `columns` dựng cùng hàm với `columns` của view, lấy cột từ view `list` của bảng con mà người xem được phép (không có view `list` được phép thì khối liên quan vẫn không có); không thêm khoá manifest, không đổi validator.

## K01-P7 · form có bản ghi cha và form tạo

- `platform.get_workspace_schema`: form `create` có `parent` phát `availableWhen`, `placement` như khai; form `create` có `quote` mà output khai `defaults` cấp đầu có thêm `quoteOnOpen: true` (§6.9 D). Module không khai khoá mới giữ nguyên metadata.
- `contract-check` (ADR-026 §6.6): thêm, đổi, bỏ `availableWhen` và `placement` của form `create` có `parent` là minor (§6.9); form `action` giữ nguyên (đổi hoặc bỏ `availableWhen` là major).
- `platform.get_workspace_schema`: `form.lines.initial { query, input, quantityInput }` như khai, chỉ khi form khai (§6.9 B).
- `contract-check` (ADR-026 §6.6): thêm `lines.initial` (kể cả trên form mới) là minor; bỏ `initial` hoặc đổi `initial.query`, `initial.input`, `initial.quantityInput` là major.

## K01-S05 · nhãn ô riêng của form, ô số âm và phân loại hợp đồng

- `platform.get_workspace_schema`: ô form (`form.fields[]`) có `labelKey` lấy từ `form.labels` nếu form khai nhãn riêng cho ô, và `signed: true` cho ô `int` khi input lệnh cho phép số âm (ADR-026 §6.3, #244). Module không khai giữ nguyên metadata.
- `contract-check` (ADR-026 §6.6): thêm, đổi hoặc bỏ `form.labels` là minor (như `titleKey`); trước đây tính là major.

## C16-S09 · đổi thứ tự trường tự thêm

- Lệnh công khai `platform.reorder_custom_fields` (manifest `platform` 1.6.0, ADR-021 §6 "Đổi thứ tự trường", làm rõ 29/12/2026, #273): input `{ entity, expectedFieldIds, fieldIds }`, mỗi mảng 2–30 UUID của **toàn bộ** trường active người gọi đang thấy và thứ tự muốn có; output `{ entity }`; `risk: 'write'`, `sources: ['admin', 'agent']`, `agent: 'propose'`, quyền `platform.manage_custom_fields`, kiểm lại Chủ. `fieldIds` có phần tử trùng hoặc khác tập `expectedFieldIds` → `command.invalid_input`, `fieldCodes.fieldIds = 'platform.custom_field.invalid_order'`; giống hệt → `platform.custom_field.nothing_to_update`; danh sách hiện tại khác `expectedFieldIds` (cả tập lẫn thứ tự, gồm `id` không tồn tại hoặc của workspace khác) → `platform.custom_field.order_changed`, `paths: ['expectedFieldIds']`; `entity` không khai `custom` hoặc module tắt → `entity_unavailable`; không phải Chủ → `workspace.forbidden`. Khoá: dòng active của `entity` theo `id` (FOR UPDATE), `assertEntity`, `lockEntity`, rồi **đọc lại** danh sách active (`ORDER BY position, key`), bỏ `kind` bản này chưa biết (không tính, không sửa). Ghi vị trí bằng hoán đổi chỗ: `q0 = p0`, `qi = max(pi, q(i-1)+1)`, `fieldIds[i]` nhận `qi`; chỉ dòng có `position` thật sự đổi mới lưu snapshot, đặt `position`, `revision + 1`, `updated_at` và phát `platform.custom_field_updated` v1. Một lần gọi là một lần chạy, một dòng nhật ký; `audit.input`/`audit.output` là `['entity']`.
- Lệnh nội bộ `platform.revert_custom_field_order` (`visibility: 'internal'`, `sources: ['undo']`, `agent: 'forbidden'`, output `{ entity }`): input `{ snapshotIds }`; các snapshot phải tồn tại và cùng một `entity`, thiếu hoặc khác → `platform.custom_field.snapshot_not_found`; khoá dòng theo `id` tăng dần rồi `assertEntity`, `lockEntity`; lưu snapshot mới, chỉ đặt lại `position`, phát `platform.custom_field_updated`. Lệnh ngược của `reorder_custom_fields` lấy `id` các dòng `insert` của `platform.custom_field_snapshot` trong `changes`; lệnh ngược của chính nó là nó.
- Không sửa `define`/`archive`/`restore`/`update`, không thêm sự kiện hay mã lỗi ngoài hai mã trên, không migration.

## #347 · Thứ tự migration khi nâng cấp

- `migrate`: bật `allowUnorderedMigrations` cho Kysely (ADR-023 §3.8) để migration lõi `0xxx` mới chạy được trước migration module `1xxx` đã chạy; Kysely vẫn từ chối khi database có migration mà bản code không có.
- `migrate plan`: so migration đã chạy theo tập tên thay vì vị trí; có tên lạ (kể cả khi còn thiếu migration khác) → `upgrade.data_newer`; phần đang chờ là tên của bản code chưa chạy, sắp theo mã ký tự.
- Không có migration mới.

## K01-S04 · metadata trường mở rộng

- `platform.get_workspace_schema`: `modules[].extends` (ADR-009 §6, ADR-005 C3, tuỳ chọn, minor): theo entity đích, mỗi phần mở rộng có `namespace`, `table`, `fields: [{ field, kind, labelKey?, enumValues? }]` của bảng mở rộng. Lọc theo `permission` của extension: actor thiếu quyền đọc của module mở rộng thì không có khối đó; vào `schemaHash`. Module không khai `extends` không có khoá này.
- `enumLabelKey` tách sang `packages/platform/registry/enum-label.ts` (hàm thuần, dùng chung cho platform và admin); `registry/schema.ts` vẫn xuất lại.

## K01-S04 · cột sinh và trigger append-only cho kho

- Migration `0027_append_only.sql`: hàm `platform.reject_row_change()` (`BEFORE UPDATE OR DELETE`, vai `kitbase_app` thì `RAISE EXCEPTION 'append_only'` mã `42501`, vai khác trả `OLD`/`NEW`; migration và mọi vai khác không bị chặn).
- Kiểm migration module nhận thêm ba mẫu đóng (ADR-026 §2.1): cột int sinh là hiệu hai cột int cùng bảng (`a - b`), cột enum text sinh theo ngưỡng (`CASE WHEN <int> <= <int32/col> THEN '<thành viên>' … ELSE … END`, 1–5 nhánh, `<=`/`<`), và trigger `CREATE TRIGGER … BEFORE UPDATE OR DELETE ON <owner>.<table> FOR EACH ROW EXECUTE FUNCTION platform.reject_row_change()` chỉ trên bảng đã khai. Mọi mẫu cũ giữ nguyên hành vi.

## #327 · Việc theo lịch `platform.custom_scale`

- `platform.custom_scale` (ADR-017 §6, ADR-021 làm rõ 27/12/2026): hằng ngày 20:30 UTC (03:30 giờ Việt Nam, sau `platform.cleanup`), `missed: skip`, không chạy bù. Với mỗi bảng khai `custom` trong registry của bản build: đọc `pg_class.reltuples` (ước lượng tổng dòng mọi workspace); ước lượng từ 0 tới dưới 200.000 thì bỏ qua bảng; chưa có ước lượng (`-1`) hoặc từ 200.000 trở lên thì lấy các workspace đã cài module của bảng từ `platform.module_install` (`kitbase_sys`) rồi với từng workspace đếm có chặn trên `LIMIT 200001` trong `withWorkspace` (vai `kitbase_app`, RLS bật).
- Có workspace đạt 200.001 dòng → mở hoặc giữ `ops_alert` key `custom.scale:<module>.<bảng>`, kind `custom.scale`, `details` `{ workspaces, threshold: 200000 }` (số workspace vượt ngưỡng). Log một dòng mức `warn` khi mở/đóng, với `alert: 'custom.scale'`, `module`, `table`, số đếm và ngưỡng; không tên workspace, trường hay giá trị dữ liệu. Không còn workspace vượt → đóng cảnh báo, log một lần; không nhắc lại theo giờ.
- Migration `0026_custom_scale_queue.sql` thêm queue `platform.custom_scale` (cùng retry của `internal`). Không thêm bảng, quyền, lệnh, sự kiện, truy vấn hay manifest.

## C14-S04 · migrate plan (chỉ đọc) và migrate list

- `migrate plan [--database <tên>]` (ADR-023 §2 bước 1): kết nối bằng login migration, không bootstrap, không tạo bảng Kysely, trong một transaction `read only` đọc `platform.kysely_migration` (bảng chưa có thì danh sách rỗng). Danh sách đã chạy phải là tiền tố của migration bản này (cùng thứ tự), lệch hoặc có tên lạ → `{ ok: false, code: 'upgrade.data_newer' }`; module đã cài không có code cùng major hoặc code cũ hơn → `{ ok: false, code: 'module.major_change_unsupported', module }`; đạt → `{ ok: true, applied, pending, pendingNames }`. In một dòng JSON, mã thoát 0 khi đạt, 3 khi không đạt. Không in tên workspace hay dữ liệu, không ghi bảng nào.
- `migrate list` (ADR-023 §1): không cần database và không đọc cấu hình database; in một dòng JSON `{ migrations, modules, kits }` cho `release.json`.
- `runner.ts` xuất `migrationNames(options)` (thứ tự Kysely chạy, dùng chung với `collectMigrations`), `planDatabase(options)` và `listRelease(options)`. `deployment.ts` tách `unsupportedInstalledModules(db, snapshots)` trả mảng; `assertInstalledModulesSupported` gọi lại hàm này.
- Kiểm migration lõi (ADR-023 §3.2): `collectMigrations` từ chối file lõi chứa `CREATE INDEX CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM`, `CREATE DATABASE`, `DROP DATABASE` (không phân biệt hoa thường, bỏ qua comment) bằng `assertCoreMigrationSafe(name, source)`.
- Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## K01-P6 · chọn hàng, giá trị đầu, toast riêng, sửa theo trạng thái, lệnh chạy ngay

- Bối cảnh truy vấn tự viết có `query(name, input)` (ADR-018 A3, ADR-026 §6.8 A): đọc truy vấn của module đang bật theo quyền người xem, cùng transaction đọc, sâu tối đa 3 tầng; thiếu quyền ném `workspace.forbidden`, không có truy vấn hoặc quá sâu ném `query.unavailable`. Có ở `executeQueries`, `executeQuery` và `ctx.query` của lệnh. `query.unavailable` vào danh sách lỗi trả về người gọi.
- `platform.get_workspace_schema`: `form.lines.picker` và `form.doneKey` như module khai; form `edit` trả `availableWhen`, `placement`. Module không khai khoá mới giữ nguyên metadata và hash phần form.
- `contract-check` (ADR-026 §6.6): thêm `picker`, đổi `columns`/`status`/`keys` là minor; bỏ `picker`, đổi `picker.input`, `picker.quantityInput`, `picker.query` là major. Thêm, bỏ, đổi `doneKey` là minor; đổi `availableWhen` của form `edit` là minor; form `action` không dòng chuyển sang `fields: []` không tính là bỏ ô. Thêm, bỏ hoặc đổi hình `defaults` (tuỳ chọn) trong output `quote` là minor.
- `formCopyProblems`: `doneKey` phải có trong `copy/vi.md`, chỉ chỗ trống `{code}`, `{name}`; khoá `picker.keys`, `labelKey` của cột và `status` phải có, chỉ `picked`, `submit` được `{n}`.
- Admin: khối dòng có `picker` mở picker (sheet toàn màn dưới 768px, hộp thoại từ 768px; tìm 300 ms, đọc tiếp bằng `nextCursor`; chạm cộng 1; thêm nhiều món một lần, gộp vào dòng sẵn có; vượt `max` thì giữ lựa chọn và báo `admin.lines_max`); ô món trên dòng là chữ chỉ đọc, ô số lượng có nút bớt/thêm 44px. Form `create` nhận `defaults` cấp đầu của `quote` (ô trống, ô do `defaults` điền, ô người dùng nhập). Toast dùng `doneKey` (dialog, trang thao tác, trang thêm từ cha, tạo, sửa, cạnh kanban/list có form). Form `edit` có `availableWhen` ẩn lối sửa và khoá ô của dòng ngoài trạng thái; `placement: 'menu'` đưa Sửa vào "…". Form `action` không ô, không dòng, không `bodyKey`, không `tone` chạy ngay ở nút chính, "…", panel xem nhanh và cạnh trỏ tới nó.
- `packages/ui`: `LineIcon` thêm `clock`, `minus`, `plus`.

## C16-S04 · Relation: liên kết tới bản ghi khác (lõi)

- Manifest chuẩn 1.3: `TableMeta.relationTarget?: { resolve }` (ADR-025 §3.1). Validator đòi bảng có `titleField`, có truy vấn danh sách của bảng chứa `titleField`, và `resolve` là truy vấn kiểm tham chiếu của chính module (`{ ids }` → `{ items: { id }[] }`, không trường nào khác). `relationTarget` vào `contract_hash` (`relationTargets`): thêm là minor, bỏ hoặc đổi `resolve` là major. `inspectModuleContract` kiểm hai chiều: khai `relationTarget` thì bảng có trigger `relation_target_guard`, có trigger thì phải khai.
- Migration `0025_relation_target.sql`: `platform.lock_relation_targets(regclass, uuid[])` (khoá `FOR KEY SHARE` dưới RLS, chỉ bảng đã đăng ký), `platform.relation_referencing_entities(regclass, workspace, id)` (một câu `EXISTS` cho mỗi thực thể nguồn, gộp mọi khoá Relation trỏ tới bảng đích, kể cả trường lưu trữ và trường của module nguồn đang tắt; liên kết tới chính mình không tính), `platform.referencing_entities` thay bằng `CREATE OR REPLACE` (giữ chữ ký, thêm nhánh Relation), trigger `platform.guard_relation_target()` (`BEFORE DELETE`, còn liên kết thì SQLSTATE `23503` → `command.reference_conflict`), và `platform.register_relation_target(regclass)` chỉ cho migration. Ngữ pháp migration module nhận thêm đúng một lời gọi `SELECT platform.register_relation_target('<schema>.<bảng>'::regclass)` cho bảng của chính module có khai `relationTarget`.
- `platform.define_custom_field` kiểu `relation`: `target` phải là bảng khai `relationTarget` của module đang bật (trước đó chỉ đòi `titleField`).
- SDK `ctx.customFields(entity)`: `validatePatch` và `write` thành **async**; thêm `validateRestore(current, snapshot)`. Giá trị Relation: một UUID (`multiple = false`) hoặc 1–20 UUID không trùng, lưu chữ thường; sai dạng → `platform.custom_field.invalid_relation`. Id mới gắn được khoá dòng đích rồi kiểm bằng `resolve` của đích theo quyền actor; không dùng được (khác workspace, đã xoá, không có quyền xem) → `command.invalid_input` với `fieldCodes['custom.<key>'] = 'platform.custom_field.relation_unavailable'`, không lặp id. Bỏ gắn không kiểm. Hoàn tác từ snapshot kiểm lại id sẽ gắn lại (mọi trường Relation, kể cả lưu trữ); không dùng được → từ chối `platform.custom_field.relation_unavailable`, `paths: ['custom.<key>']`.
- Module đích tắt: trường Relation trỏ tới nó ẩn khỏi `customFields` của `platform.get_workspace_schema`, khỏi `include.custom`, lọc/sắp và ghi (như trường lưu trữ); định nghĩa và giá trị giữ nguyên, bật lại thấy nguyên.
- Đọc: danh sách trên bảng khai `custom` nhận `include.refs` cho trường Relation active: `refs['custom.<key>'] = { id, title, hidden, missing? }` (mảng khi `multiple`). Tiêu đề đọc một câu cho mỗi bảng đích trên cả trang, dưới RLS, theo quyền truy vấn danh sách của đích; không có quyền hoặc module đích tắt → `hidden: true`, `title: null`; có quyền mà không thấy id → `missing: true`. `title` đánh dấu `pii`. `include.refs` không kèm `include.custom` vẫn trả `refs`, không trả giá trị. `contract-check`: mảnh `additionalProperties` sinh tự động của `refs` được so riêng (thêm là minor, bỏ là major).
- `platform.get_workspace_schema` thêm `modules[].relationTargets: { entity, labelKey }[]` cho module đang bật có bảng khai `relationTarget` (ADR-025 §3.2, làm rõ 25/12/2026): danh sách đích hợp lệ và nhãn đích cho form trường của admin. Không lọc theo quyền (chỉ cấu trúc, không dữ liệu), vào `schemaHash`; module không khai thì không có khoá. `define_custom_field` vẫn là nơi quyết định.
- Lô hoàn tác chạy READ COMMITTED như mọi lô (ADR-002 §3, §8), bỏ `SERIALIZABLE` có từ #51; vòng chạy lại 40P01/55P03/40001 giữ nguyên. Nhờ vậy liên kết Relation commit trong lúc hoàn tác chờ khoá vẫn chặn được xoá đích (ADR-025 §3.4).
- Không đổi sự kiện. `tasks.revert_task_creation` gọi `ctx.references` (module `tasks` 4.7.0).

## K01-S02 · dòng giá trị trên admin tự sinh

- `platform.get_workspace_schema`: form có dòng giá trị (ADR-026 §6.7) trả `form.valueLines` thay cho `form.lines`; form `action` khai `placement` trả `form.placement`. View form có dòng giá trị chỉ hiện khi actor chạy được truy vấn dữ liệu đầu (như form sửa có dòng bảng).
- `contract-check` (ADR-026 §6.6 hàng "Dòng giá trị"): thêm form có dòng giá trị với `key` mới, thêm ô, đổi `labels`/`hints`/`keys`, thêm hoặc bỏ `placement`, tăng `max` là minor; bỏ hoặc đổi `lines.input`, `lines.query`, bỏ ô, giảm `max` là major. Đổi kiểu ô (`text` ↔ `text_list`) nằm ở schema input của lệnh, so như lệnh. Đổi `min` của dòng (cả dòng bảng và dòng giá trị) vẫn tính là major, chặt hơn §6.6 (bảng không liệt kê `min`); giữ như vậy cho tới khi ADR nói rõ.
- `formCopyProblems`: khoá `labels`, `hints`, `keys` của dòng giá trị phải có trong `copy/vi.md`; chỗ trống chỉ `{n}` ở `keys.line`, `keys.remove`, `keys.value`, chỉ `{value}` ở `keys.removeValue`, các khoá khác không chỗ trống.
- Admin: form `action` có dòng (bảng hoặc giá trị) mở thành trang `<id>/act/<key>`, tiêu đề `labelKey` kèm dòng phụ tên bản ghi, nút chính là `labelKey`, lưu xong về trang chi tiết với toast chung kèm Hoàn tác. Khối dòng giá trị theo `components/K01.md` §8 (gõ hoặc dán dấu phẩy tách dòng, Enter, giá trị đã lưu chỉ đọc và chỉ bỏ được, focus sau khi bỏ). `quote` gọi khi mở và sau mỗi thay đổi; `notices` hiện trong khối xem trước (chỉ khoá của module sở hữu form có trong bảng chữ); `issues` tới từng giá trị (`<input>.<i>.<ô>.<k>`) theo mảng đã gửi. Lời từ chối không gắn dòng thay chỗ khối xem trước, nhận focus. `placement: 'menu'` không bao giờ là nút chính, nằm trong "…" trước nhóm `tone: 'danger'`.
- `packages/ui`: `Button` nhận `ref`; `LineIcon` thêm `info`.

## K01-S02 · tìm với từ 1 ký tự

- Tìm `q` của truy vấn collection (ADR-009 §5, làm rõ #241): từ 1 ký tự được nhận khi câu tìm có ít nhất một từ từ 2 ký tự, và khớp ở đầu một từ (đầu chuỗi hoặc sau ký tự không phải chữ, số) trên chuỗi đã gập dấu; ký tự đặc biệt của regex khớp như chữ thường. `m`, `a b` vẫn `query.invalid_input`. Câu tìm hợp lệ trước đây giữ kết quả cũ; nhánh SĐT không đổi. Không đổi manifest, `search_text`, index hay migration.

## C16-S05a · id của trường trong metadata và truy vấn danh sách trường

- `platform.get_workspace_schema`: mỗi phần tử `modules[].customFields[entity]` thêm `id` (uuid của `platform.custom_field`, là `fieldId` của bốn lệnh quản lý trường), cùng điều kiện hiện như các khoá khác (ai đọc được danh sách thực thể, kể cả Nhân viên). Chỉ thêm; vì `id` vào phần chiếu metadata nên `schemaHash` của workspace có trường tự thêm đổi một lần khi nâng cấp (admin và agent tải lại metadata một lần). Sau đó `schemaHash` vẫn chỉ đổi khi định nghĩa đổi. Theo "Làm rõ" 25/12/2026 ở đầu ADR-021 (#269).
- Truy vấn mới `platform.list_custom_fields` (manifest `platform` 1.5.0): input `{ entity }`, quyền `platform.manage_custom_fields` (`owner_only`, Nhân viên bị `workspace.forbidden`). Output `{ fields }`: trường active (theo `position`, `key`) rồi trường `archived` (theo `key`), mỗi phần tử như metadata thêm `status: 'active' | 'archived'`. Một câu SQL, vai `kitbase_app`, RLS bật (`readAllCustomFields`). `entity` không khai `custom`, không tồn tại hoặc thuộc module đang tắt → `query.invalid_input` với `paths: ['entity']` (cùng quy tắc lệnh §6). `kind` bản này chưa biết bị bỏ qua (§8.4). Không vào `schemaHash`; log chỉ có tên truy vấn, không có nhãn. Truy vấn cần danh sách module đang bật của bộ chạy truy vấn workspace; gọi qua `ctx.query` của lệnh (không có danh sách đó) báo `query.unavailable`.
- Phép chiếu metadata của một trường tách thành hàm thuần `customFieldMetadataItem` (`fields/metadata.ts`), dùng chung cho metadata và truy vấn mới.
- Không migration, không lệnh mới, không sự kiện mới, không đổi input của bốn lệnh quản lý trường.

## C05-S19 · đổi trạng thái ngay trên dòng

- `platform.get_workspace_schema` trả khối `board` cho view `list` khai `moveWith` (ADR-024 §2): `field` là cột của máy, `transitions` chỉ gồm cạnh người xem chạy được theo quyền lệnh, cấu hình hiệu lực và quyền mở form của cạnh (ADR-026 §6.3). Người chỉ xem nhận danh sách rỗng. Máy được list tham chiếu cũng tính là "được tham chiếu": cạnh có `form` của nó hiện ở trang chi tiết như máy của kanban.
- `contract_hash`: phần admin thêm `lists` (mỗi list `moveWith`, nhận diện theo `entity` + `query` + `moveWith`) và máy được list tham chiếu vào `stateMachines`, chỉ khi có list `moveWith`; module khác giữ nguyên hash.
- `contract-check` (#198): thêm list `moveWith` là minor; bỏ list đó, đổi `query`/`moveWith`/`entity` của nó là major; bỏ list duy nhất tham chiếu một máy là major (máy rời hợp đồng).
- Không đổi lệnh, sự kiện, truy vấn, quyền hay migration.

## C16-S03 · đọc, lọc, sắp theo trường tự thêm

- SDK `collectionInputSchema`/`bindCollectionOutput` nhận `{ custom }` của bảng (ADR-021 §5). Chỉ danh sách trên bảng khai `custom` đổi schema: `filter` nhận thêm khoá `custom.<key>` (`customFilterSchema`: `eq`, `in` 1–20, `isNull`, đánh dấu `pii`), `sort.field` nhận thêm `custom.<key>`, `include.custom`, mỗi item có `custom?: { [key]: string | number | boolean | string[] }` (đánh dấu `pii`). Bộ lọc có tên trong manifest vẫn không tham chiếu được trường tự thêm.
- Bộ chạy truy vấn (`query/list.ts`, `query/collection.ts`): đọc định nghĩa active một lần khi input có trường tự thêm (`readQueryCustomFields`), quy tắc thuần ở `fields/query.ts`. Lọc theo bảng ADR-025 §2: `eq`/`in` thành `custom @> …` (OR), `isNull` thành `custom ? key`, Boolean `eq: false` thành `NOT custom @> {key: true}`; giá trị được chuẩn hoá như khi ghi; toán tử không hợp kiểu, giá trị không thể lưu, trường lưu trữ hoặc không tồn tại → `query.invalid_input` với `paths: ['filter.custom.<key>']`. Sắp theo ADR-025 §7.1 (Text `vi-x-icu`, Number/Currency/Rating `numeric`, Date/Date and Time `collate "C"`, Select theo thứ tự lựa chọn, Boolean), trống cuối cả hai chiều, khoá phụ `id`; kiểu không sắp được hoặc trường lưu trữ → `query.invalid_input` với `paths: ['sort.field']`. Băm con trỏ gồm `revision` của trường đang sắp: đổi định nghĩa giữa hai trang → `query.cursor_expired`. `include.custom` chỉ trả khoá của trường active, đọc cùng câu SQL.
- `platform.get_workspace_schema`: mỗi module có thêm `customFields: { [entity]: [...] }` cho thực thể khai `custom` mà actor đọc được danh sách (mảng rỗng khi chưa có trường): `key`, `kind`, `label`, `pii`, `position`, `sortable`, `enumValues` (`value`, `label`, `archived`, `color`), `scale`, `target`, `multiple`. Định nghĩa đọc trong cùng transaction và vào `schemaHash`.
- `contract-check`: hai mảnh sinh tự động cho trường tự thêm (`additionalProperties` của `filter`, nhánh `anyOf` thứ hai của `sort.field`) được so riêng: thêm là minor, bỏ là major.
- Không đổi lệnh, sự kiện, manifest `platform`; không migration lõi.

## C05-S18 · sửa ngay trên ô

- `platform.get_workspace_schema` trả `form.undoable: true` cho form sửa (`mode: 'edit'`) khi lệnh của form có `inverse` dạng `command` (ADR-024 §1 điều kiện 5). Thiếu khoá này thì admin để mọi ô của view chỉ đọc. Trường optional, chỉ thêm. Không đổi manifest, lệnh, sự kiện, truy vấn hay migration.

## K01-P5: khoá hộp lệnh (titleKey, tone, bodyKey, prefill)

- `contract-check` (ADR-026 §6.6): thêm, đổi hoặc bỏ `form.titleKey`, `form.bodyKey`, `form.tone`, `form.prefill` là minor, không bao giờ major. Bốn khoá vào phần admin của `contract_hash`.
- Metadata workspace của form mang bốn khoá khi module khai.
- `i18n/form-copy.ts`: `formCopyProblems(manifest, copy)` kiểm `titleKey`, `bodyKey` có trong copy, chỗ trống của tiêu đề chỉ `{code}`, `{name}`, câu hậu quả không chỗ trống. Chạy trong test trên mọi module của repo.
- Không đổi lệnh, sự kiện, truy vấn, quyền hay migration.

## K01-S01 · nhãn giá trị enum dùng chung trong module

- `platform.get_workspace_schema`: khoá nhãn giá trị enum vẫn là `<entity>.<cột>.<giá trị>`; chỉ khi khoá đó không có trong `copy/vi.md` mà có `<module>.<cột>.<giá trị>` thì dùng khoá module (ví dụ `catalog.status.selling`). Metadata của module hiện có không đổi. Không đổi lệnh, sự kiện, migration.

## K01-P4 · form thao tác và form tạo từ bản ghi cha

- `contract-check` (ADR-026 §6.6): minor khi thêm form có `key` mới (gồm form `action`), thêm cạnh mới có `form`, thêm `availableWhen`, đổi `labelKey`. Major khi bỏ form, thêm/bỏ/đổi `form` của cạnh đã có, đổi hoặc bỏ `availableWhen` đã có, thêm/đổi/bỏ `parent`.
- Metadata workspace: form `action` và form có `parent` đi theo quyền như mọi view (quyền view, quyền lệnh). Cạnh kanban có `form` chỉ hiện khi người dùng mở được form đó.
- Không đổi lệnh, sự kiện, truy vấn hay migration của nền tảng.

## C16-S02 · ghi giá trị trường tự thêm

- Bộ chạy lệnh cấp `ctx.customFields(entity)` (ADR-021 §4): chỉ bảng của chính module lệnh có khai `custom` (khác thì `command.invalid_custom_entity`), đọc định nghĩa active bằng `readActiveCustomFields`. Kiểm 13 kiểu theo ADR-025 §2 bằng hàm thuần `fields/values.ts`: chuẩn hoá về dạng lưu (Number thành số JSON, tối đa `scale` chữ số thập phân và 15 chữ số có nghĩa; Currency số nguyên |x| ≤ 999.999.999.999.999; Boolean chỉ lưu `true`; Date and Time đổi về UTC `YYYY-MM-DDTHH:mm:ss.sssZ`, bắt buộc múi giờ; Multi-select 1–20 giá trị, không trùng, theo thứ tự lựa chọn; Link chỉ `http:`/`https:`, không `user:pass@`; SĐT về dạng trong nước như Liên hệ; Rating 1–5). Lựa chọn đã ẩn: giữ được nếu bản ghi đang có, không chọn mới được.
- Từ chối không ghi gì, không lặp lại giá trị: khoá lạ, trường lưu trữ hoặc kiểu bản này chưa biết → `command.invalid_input` với `paths: ['custom.<key>']`; sai kiểu → thêm `fieldCodes['custom.<key>'] = 'platform.custom_field.invalid_<kind>'`; Relation chưa ghi được (C16-S04) → `platform.custom_field.relation_unavailable`; cả object vượt 16 KB → `paths: ['custom']`, `fieldCodes.custom = 'platform.custom_field.too_large'`.
- Kiểm migration module (`module-migration.ts`): thêm ngữ pháp đóng cho ràng buộc `CHECK (jsonb_typeof(custom) = 'object' AND octet_length(custom::text) <= 16384) NOT VALID` và `CREATE INDEX … USING gin (custom)`, chỉ trên bảng khai `custom` của chính module.
- Kiểm hợp đồng module (`module-contract.ts`, ADR-021 §3): bảng khai `custom` phải có cột `custom jsonb NOT NULL`, ràng buộc trên đã validate và index GIN `jsonb_ops` trên `(custom)`; cột `custom` không khai trong `columns` (kể cả bảng snapshot của module đó).
- Không đổi manifest `platform`, lệnh, sự kiện, truy vấn; không migration lõi.

## C14-S03 · sao lưu theo lịch

- `checkInstallerConfig` nhận thêm `KITBASE_BACKUP_HOURS` (giờ Việt Nam 0–23, cách nhau dấu phẩy, không lặp; mặc định `3`) và `KITBASE_BACKUP_KEEP` (1–999, mặc định `14`), đều không bắt buộc (ADR-023 §6). Sai dạng báo `invalid_format`, giờ lặp báo `invalid_value`; dịch vụ `backup` kiểm cùng luật khi khởi động (`backup.config`).
- `platform.ops_run` không đổi schema. Dòng `backup` thêm khoá `slot` trong `details` cho lần sao lưu theo lịch, mã mới `backup.missed` (`details.missed` = số lần lỡ), `ops.busy`, `backup.dir_unwritable` cho lần theo lịch. Dòng không ghi được lúc database dừng được giữ ở `<thư mục sao lưu>/.ops_run-pending` và ghi lại khi database chạy lại (kèm `finished_at` gốc). Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## C14-S02 · khôi phục từ bản sao lưu

- CLI migrate (`apps/api/src/migrate.ts`, lệnh `migrate` của image): thêm thao tác `bootstrap` (tạo role còn thiếu bằng mật khẩu hiện tại và cấp quyền cấp database, không tạo schema, để `pg_restore` nạp bản sao lưu vào database rỗng; `bootstrapDatabase` trong `runner.ts`) và tuỳ chọn `--database <tên>` cho `migrate`, `bootstrap` (cùng máy chủ, cùng đăng nhập, chỉ đổi tên database; tên `[a-z][a-z0-9_]{0,62}`). `reset` không nhận `--database`; tuỳ chọn lạ bị từ chối.
- `migrate` qua CLI chạy thêm kiểm khởi động sau khi đăng ký snapshot (`startupCheck`): `assertDeploymentReady` và mới `assertInstalledModulesSupported` (ADR-023 §5: mỗi phiên bản module workspace đã cài phải có code cùng major, không cũ hơn; chỉ đếm theo module/phiên bản). Sai thì migrate dừng trước khi ghi dòng `migrate/ok`. Gọi `migrateDatabase` trực tiếp (test, `db:reset`) không đổi.
- Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## K01-P3 · form có dòng con và tính thử

- `contract-check` (ADR-026 §6.6): form nhận diện bằng `entity + mode + key` khi có `key`, form không `key` giữ nhận diện cũ. Minor: form có `key` mới, thêm `quote`, thêm ô `lines.fields` cùng binding, tăng `max`. Major: bỏ/đổi `lines.input`, `lines.entity`, `parentColumn`, `lineIdInput`, `lines.query`, `min`, binding dòng, `quote` đã có; giảm `max`; thêm `lines` vào form đã có.
- Chi tiết từ chối (ADR-026 §6.5): `details.field` nhận đường dẫn dòng `<lines>.<i>` và `<lines>.<i>.<input>`; `fieldCodes` thêm khoá cấp dòng từ lỗi schema, không sâu hơn. Khoá cấp đầu giữ như cũ.
- `platform.get_workspace_schema`: form sửa có dòng chỉ hiện khi actor đọc được `lines.query`; `quote` chỉ có khi actor chạy được truy vấn tính thử. Không migration, không đổi lệnh, sự kiện.

## C16-S01 · platform 1.4.0 · trường tự thêm: định nghĩa

- Migration `0024_custom_field`: bảng `platform.custom_field` (ADR-021 §1 + cột `scale`, `target`, `multiple` của ADR-025 §1, ràng buộc theo `kind`, unique `(workspace_id, entity, key)`, index theo thực thể và theo `target` của Relation) và `platform.custom_field_snapshot`. Cả hai có `workspace_id`, RLS, guard lệnh, nhật ký; danh sách ngoại lệ schema `platform` của `register_business_table` thêm hai bảng (theo cách `0010_registry.sql`). Cột nhật ký: `entity`, `key`, `kind`, `status`, `revision`, `target`, `multiple`, `scale`; nhãn và lựa chọn không vào nhật ký, hoàn tác lấy từ snapshot.
- Quyền mới `platform.manage_custom_fields`, `owner_only`: kit không cấp được cho Nhân viên.
- Lệnh công khai, `agent: propose`: `platform.define_custom_field({entity,label,kind,pii,enumValues?,scale?,target?,multiple?}) → {fieldId,key}`, `platform.update_custom_field({fieldId,label?,position?,pii?,enumValues?}) → {fieldId,snapshotId}`, `platform.archive_custom_field({fieldId})`, `platform.restore_custom_field({fieldId})`. Lệnh nội bộ chỉ dùng khi hoàn tác: `platform.revert_custom_field_update({fieldId,snapshotId})`. Đảo ngược: tạo → lưu trữ, lưu trữ ↔ khôi phục, sửa → về snapshot (lựa chọn thêm sau snapshot được giữ ở dạng ẩn).
- 14 kiểu ADR-025 §2. `key` sinh từ nhãn (bỏ dấu, `đ` → `d`, chữ thường, gạch dưới, hậu tố `_2`, `_3`… khi trùng), bất biến. Tối đa 30 trường active mỗi thực thể. Mã từ chối `platform.custom_field.*`; lỗi đầu vào theo trường trả `command.invalid_input` kèm `fieldCodes`.
- Sự kiện v1 `platform.custom_field_defined|updated|archived|restored`, aggregate `custom_field`, payload `{fieldId,entity,key,kind,pii,scale?,target?,multiple?}`, không có nhãn.
- SDK manifest: `TableMeta.custom?: true` (chuẩn 1.3, ADR-021 §3); validator đòi bảng có truy vấn danh sách. `contract_hash` gồm danh sách bảng `custom` khi có (module khác giữ hash cũ); thêm là minor, bỏ là major.

## C05-S16 · sắp xếp chữ theo thứ tự tiếng Việt

- Bộ chạy truy vấn danh sách sắp cột `kind: 'text'` bằng `COLLATE "vi-x-icu"` ở cả `ORDER BY` lẫn so sánh keyset (ADR-024 §3); cột khác giữ nguyên. Con trỏ không đổi dạng.
- `inspectModuleContract` bắt buộc index của cột chữ trong `sorts` là `(workspace_id, <cột> COLLATE "vi-x-icu")`; thiếu collation thì báo `requires btree index (workspace_id, <cột> COLLATE "vi-x-icu")`.
- `contract-check`: thêm phần tử vào `collection.fields`/`collection.sorts` (kèm đúng các giá trị mới ở enum `select`/`sort.field`) là minor; bỏ phần tử hoặc enum lệch khai báo vẫn là major (ADR-009 §9).
- Metadata admin (`platform.get_workspace_schema`): view `list` có thêm `sorts` (chỉ cột trong `sorts` của truy vấn có `labelKey`) và `defaultSort`. Thêm trường tuỳ chọn, tương thích.
- `tenancy/collation.ts`: `inspectCollationDrift` báo collation (ICU dùng trong index, và collation mặc định của database) có phiên bản lệch sau khi đổi image Postgres, kèm index bị ảnh hưởng; `collationRepairStatements` trả lệnh `REINDEX` rồi `REFRESH VERSION`. Công cụ nâng cấp (C14-S04) gọi trước khi chạy migration. Không migration nền tảng.

## K01-P2 · Lớp lệnh cho chứng từ

- Migration `0023_document_sequence`: bảng tenant `platform.document_sequence (workspace_id, series, last_value)`, khoá chính `(workspace_id, series)`, RLS qua `register_tenant_table`, không trigger nhật ký (ADR-026 §4). Chỉ thêm, không đổi bảng cũ, không backfill; sao lưu (`pg_dump` cả database, `kitbase_backup` đọc qua `pg_read_all_data`) có bảng mới.
- `ctx.nextNumber(series, { prefix })`: `series` phải là `<module của lệnh>.<tên>`, `prefix` A–Z 1–5 ký tự; sai thì `command.invalid_series` / `command.invalid_prefix`. Trả `prefix` + tối thiểu 6 chữ số (`documentNumber`). Chạy thử và lô bị rollback không tiêu số.
- Hoàn tác (ADR-026 §3.1, §3.2): kiểm xung đột bỏ qua cột `derived` của manifest (tra registry theo tên bảng), vẫn chạy trên mọi `audit_change` của lần chạy. Lệnh `inverse: caller` không tự dựng lệnh ngược; lệnh gọi nó nhận `nested`. Lệnh `caller` ở cấp trên cùng: `command.caller_at_top_level` (khi chạy và khi hoàn tác). Lệnh lồng kiểu `command` giữ hành vi cũ (tự dựng lệnh ngược) để test C01 hiện có đạt nguyên trạng; `none` vẫn chặn cả lần chạy.
- Dấu vân tay bản nháp (ADR-026 Q2 a): `previewFingerprint(preview, ignored?)` bỏ thêm cột `derived` và `autoNumber` theo bảng; `CommandBus` truyền từ registry.
- `ctx.execute(call, { checkPermission: true })` kiểm khoá quyền của lệnh lồng như lệnh cấp trên cùng; thiếu thì `workspace.forbidden`, cả lô không lưu. `ctx.callerModule`.
- Truy vấn: `include.refs` cho `docref` gom id theo entity, mỗi entity một câu đọc qua `admin.referenceQueries` của module sở hữu với quyền người xem; không quyền, module tắt hoặc không có truy vấn tham chiếu thì `{ hidden: true, title: null }`. Lọc `docref` `eq` theo `{ entity, id }`.
- `inspectModuleContract` đòi index unique `(workspace_id, <cột autoNumber>)` và index `(workspace_id, <cột entity>, <cột docref>)`.

## K01-P1 · tiền, số, đúng/sai trên admin tự sinh

- `platform.get_workspace_schema` trả `columns[].readOnly: true` cho cột khai `readOnly`, `derived` hoặc `autoNumber` (ADR-026 §3.1, §4, §7), để admin không mở ô sửa. Bộ chạy danh sách không đổi: lọc `eq`/`gt`/`gte`/`lt`/`lte`/`isNull` cho `int`/`money`, `eq` cho `bool`, sắp `int`/`money` đã có; tiền `bigint` ra số JSON qua `to_jsonb`. Không đổi lệnh, sự kiện, migration.

## C14-S01 · sao lưu một lệnh

- Migration `0022_ops_run`: bảng toàn cục `platform.ops_run` (ADR-023 §8; `global-tables.ts`, `system-tables.ts`). `kitbase_app` không có quyền, `kitbase_sys` `SELECT`, `kitbase_backup` `INSERT`. Chỉ ghi mã và số, không dữ liệu cá nhân. Dọn dòng quá 400 ngày chưa làm (cần `DELETE` cho `kitbase_sys`, để story sau).
- Role mới `kitbase_backup` (ADR-023 §6, ngoại lệ có giới hạn của ADR-003): `BYPASSRLS`, thành viên `pg_read_all_data`, không superuser/owner/DDL, chỉ ghi `platform.ops_run`. `migrateDatabase` tạo role một lần với mật khẩu trong `backupUrl` (`DATABASE_BACKUP_URL`); không có thì tạo `NOLOGIN` để quyền trong migration trỏ được. Role đã có mà thiếu `BYPASSRLS` hoặc có quyền quá mức thì migrate dừng.
- `migrateDatabase` ghi một dòng `migrate`/`ok` vào `platform.ops_run` sau mỗi lần chạy thành công, kèm `kitbaseVersion` (`KITBASE_VERSION`) và build: sao lưu lấy đây làm phiên bản dữ liệu.
- `loadMigrationConfig` nhận thêm `DATABASE_BACKUP_URL`, `KITBASE_VERSION` (không bắt buộc). `checkInstallerConfig` bắt buộc `KITBASE_BACKUP_DB_PASSWORD` (hex, `init` sinh), nhận `KITBASE_BACKUP_DIR` (đường dẫn tuyệt đối, không bắt buộc). Không đổi lệnh, sự kiện, truy vấn hay manifest.

## C15-S04 · người quản trị đầu tiên, đăng ký đóng

- Biến mới `KITBASE_ADMIN_EMAIL` (ADR-022 §4, §6): bắt buộc trong `kitbase.env` (`checkInstallerConfig`) và trong `loadMigrationConfig` khi `NODE_ENV=production`; tuỳ chọn khi dev. Thiếu thì báo `KITBASE_ADMIN_EMAIL: missing`, sai dạng thì `invalid_format`; không in giá trị. Chỉ dịch vụ `migrate` nhận biến này.
- `db:migrate` thêm email quản trị vào `identity.signup_allowlist` sau khi chạy migration và đăng ký snapshot (`runMigrationCli({ afterMigrate })`, `allowInstallAdmin` trong `identity/install-admin.ts`), cùng đường ghi hệ thống với `pnpm admin:allowlist add`. Chạy lại là no-op; đổi email thì email cũ vẫn giữ. Log chỉ in `Install admin: on the signup allowlist`, không có email.
- API ở production từ chối khởi động khi `SIGNUP_ALLOWLIST_ENABLED=false` (`not_allowed_in_production`); `signupAllowlistEnabled` luôn trả `true` khi `NODE_ENV=production`. Dev giữ như C01-S08.
- Từ chối đăng ký ở `/api/auth/login/start` ghi log `{ result: 'signup_not_allowed' }`, không có email kể cả dạng che hay băm. Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## C15-S02 · gói cài tự host

- Schema cấu hình dùng chung `config.ts` (`loadApiConfig`, `loadWorkerConfig`, `loadMigrationConfig`, `checkInstallerConfig`) thay cho ba schema rời ở API, worker và migration (ADR-022 §4). Chế độ dev (`NODE_ENV` khác `production`) giữ mặc định localhost, Mailpit, origin Vite như cũ. Chế độ production bắt buộc `APP_ORIGIN` (https, tên miền, không phải localhost/IP), `DATABASE_APP_URL`, `DATABASE_SYS_URL`, `AUTH_SECRET`, `SMTP_HOST`, `SMTP_PORT`, không còn giá trị mặc định; `INVITATION_TOKEN_SECRET` phải khác `AUTH_SECRET`.
- `EnvironmentError` in mã lỗi cố định thay cho câu tiếng Anh: `missing`, `invalid_format`, `invalid_value`, `too_short`, `too_long`, `out_of_range`, `not_allowed_in_production`, `must_differ`, `e2e_only`. Dòng cuối trỏ README khi dev, `HUONG-DAN-CAI.md` khi production. Vẫn không in giá trị.
- Lệnh mới `check-config` (`check-config-cli.ts`) đọc `kitbase.env` từ stdin. API phục vụ admin đã build khi `NODE_ENV=production` (`createApp({ adminRoot })`).
- Biến SMTP và người gửi của C15-S03 (`SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`) nằm trong schema chung: API, worker, `mail-test` (`loadMailTestConfig`) và `kitbase.env` (`checkInstallerConfig`). Bỏ `mailEnvironment`, `mailEnvironmentProblems`, `isPublicOrigin` của `mail/config.ts`; `smtpConfig` chỉ còn quy đổi cấu hình đã kiểm (mặc định Mailpit khi dev), kiểm origin công khai dùng `isPublicHttpsOrigin`. Mã lỗi giữ như S03 (`missing`, `not_allowed_in_production`).
- `tsx` chuyển từ phụ thuộc dev sang phụ thuộc chạy, ghim `4.23.15` (ADR-022 §1). Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## C15-S03 · email qua SMTP của khách

- `smtpMailer` nhận `SmtpConfig` (`host`, `port`, `security: plain|starttls|tls`, `auth?`, `from`) thay cho `{ host, port }`. `starttls` bắt buộc nâng TLS, `tls` mã hoá từ đầu, luôn kiểm chứng chỉ; `plain` chỉ ở dev. Lỗi gửi luôn là `MailDeliveryError` (`auth_failed` | `unreachable` | `rejected` + mã phản hồi SMTP), không mang chữ của nodemailer.
- Biến mới cho API và worker: `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` (`mail/config.ts`, ADR-022 §4). Production bắt buộc đủ biến SMTP và `APP_ORIGIN` https không phải localhost/IP; API gom mọi lỗi cấu hình vào một `EnvironmentError`. Worker nhận thêm `NODE_ENV`.
- Lệnh `pnpm mail:test <địa chỉ>` (`mail/mail-test-cli.ts`): gửi thẳng một thư, không qua hàng đợi, không ghi database (ADR-022 §5). S02 bọc thành `./kitbase mail-test`.
- Email đăng nhập lỗi SMTP: `withLoginReturnPath` ném lại lỗi Better Auth đã nuốt, API trả `EMAIL_SEND_FAILED` (503) thay vì báo đã gửi; log `login_email_failed` thêm `error` (vd `auth_failed:535`); lượt gửi lỗi không tính vào thời gian chờ gửi lại.
- Email mời hết lượt thử: `error_code` của `platform.job_failure` là `smtp.auth_failed|unreachable|rejected` khi lỗi từ máy chủ email (trước luôn `smtp.unavailable`). Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## v0.4.0

Bản phát hành gồm các mục từ "C06-S01 · điểm ghép module đầu tiên" trở lên.

## #189 · kiểm major ở phần admin

- Công cụ kiểm phiên bản hợp đồng (`registry/contract-check.ts`) so phần admin theo ADR-019 §6.1: thay đổi phá vỡ ở phần admin đòi tăng major, trước đây chỉ đòi minor. Export mới `adminContract`, `adminChange`, kiểu `JsonObject`. `contract_hash` không đổi; không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## #190 · thêm lệnh/truy vấn ra minor

- `contractChange` so JSON Schema input/output đệ quy: thuộc tính mới không bắt buộc, `namedFilters` mới và giá trị enum tương ứng là minor; bỏ hoặc đổi nghĩa vẫn là major. `events`, `permissions`, `operationAdapters` giữ so khớp tuyệt đối. Chỉ đổi công cụ kiểm (ADR-016 §5, ADR-019 §6).

## C05-S13 · icon điều hướng

- Đầu ra `platform.get_workspace_schema` thêm `modules[].icon` (tuỳ chọn). Không migration, lệnh hay sự kiện.

## C05-S11 · bảng theo trạng thái

- `platform.get_workspace_schema`: view `kanban` có `board` (`field`, `columns` theo thứ tự enum kèm `labelKey`, `transitions` actor được chạy: có quyền lệnh và khoá `optional` đang bật trong cấu hình hiệu lực). Người chỉ xem vẫn có cột, không có transition. View kanban cũng mang `titleField`, `search`, `filters`, `namedFilters`, `columns` như danh sách (ADR-019 §2).
- Truy vấn schema đọc cấu hình hiệu lực (mặc định của bản cài, kit, overlay workspace) qua `readModuleConfigs` trong cùng transaction đọc; `schemaHash` đổi khi transition bật/tắt.
- `CommandContext.config()` trả cấu hình hiệu lực của module sở hữu lệnh, đọc trong transaction của lệnh, để lệnh kiểm lại transition tuỳ chọn (ADR-019 §2: "Lệnh cũng phải kiểm cấu hình hiện tại").
- Contract hash thêm `admin.stateMachines` và `admin.boards` chỉ khi có view kanban `moveWith`; module khác giữ nguyên hash. Không migration, lệnh hay sự kiện mới của lõi.

## #174 · e2e chạy song song

- `createAuth` nhận thêm `rateLimitMax` (giới hạn chung của Better Auth theo IP, theo đường dẫn, mỗi 10 giây). Giới hạn production ghi tường minh qua `authRateLimits()`: chung 100/10 giây, OTP 30/60 giây; trước đây là mặc định ngầm của Better Auth, giá trị không đổi.
- API thêm biến `AUTH_RATE_LIMIT_MAX`. Cùng `AUTH_OTP_RATE_LIMIT_MAX`, biến này chỉ được nhận khi `APP_ORIGIN` là loopback và `NODE_ENV` khác `production`; ngược lại API dừng lúc khởi động với `EnvironmentError`. Chỉ máy chủ e2e đặt hai biến này. Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## C05-S09 · lỗi theo ô và bản ghi liên quan

- Kết quả `rejected` thêm tương thích `details.field` và `details.reference` (ADR-019 §4); `paths`/`referencedBy` giữ nguyên. Bus chuẩn hoá mẫu cũ `[field, '<entity>/<uuid>']` và chi tiết có kiểu; reference chỉ giữ khi trỏ bảng của module phát lỗi hoặc dependency đã khai, id là UUID, field là input cấp đầu.
- Nhật ký lệnh vẫn chỉ ghi mã từ chối; không ghi reference, paths hay giá trị.
- Lỗi schema đầu vào giữ `command.invalid_input` + `paths` (HTTP 400 như cũ) và thêm tương thích `details.fieldCodes`: input cấp đầu → khoá copy mà chính module của lệnh đặt ở kiểm tra bị trượt (message của refine/addIssue, ví dụ `contacts.name_too_long`). Chỉ nhận chuỗi đúng dạng khoá và cùng tiền tố module; message mặc định của zod, khoá module khác và mọi chuỗi khác bị bỏ nên không lộ giá trị. Lõi không biết module nào; admin và agent nói cùng một câu (ADR-002 §11, ADR-019 §4).

## C15-S01 · chạy local không vướng

- `resetLocalDatabase` xoá thêm schema `pgboss`: trước đây reset dừng ở migration 0012 (`type "job_state" already exists`) và để lại việc nền cũ cho worker. Từ chối thêm URL có tham số `host`/`hostaddr` (pg cho phép chúng thay host trong URL); thêm `isLocalDatabaseUrl`.
- Biến môi trường thiếu/sai ở migrate, API, worker ném `EnvironmentError` (`packages/platform/env.ts`): chỉ tên biến và lý do, không in giá trị, không gắn lỗi zod. Điểm vào gọi `exitOnEnvironmentError` để in một thông báo ngắn và thoát mã 1. `runMigrationCli` và `startWorkersFromEnvironment` nhận nguồn biến tuỳ chọn (mặc định `process.env`). Không đổi lệnh, sự kiện, truy vấn, manifest hay migration.

## C05-S08 · chi tiết và bản ghi liên quan

- `platform.get_workspace_schema`: view detail có `columns`, `titleField`; `related` có entity, query, bộ lọc ref, `titleField`, nhãn, thứ tự; cột ref chỉ có đường đích khi actor được xem detail đích. Không thêm lệnh, sự kiện, migration hay đường đọc mới (dùng collection query với `ids`).

## C05-S12 · icon module

- Manifest nhận `admin.icon` (tuỳ chọn, trong danh sách icon đã duyệt, ADR-019 §7); snapshot và contract hash gồm icon. Không thêm lệnh, sự kiện, truy vấn hay migration.

## C05-S06 · danh sách tự sinh

- Metadata workspace thêm tuỳ chọn `titleField`, `search`, `columns` và `enumLabels` (khoá `<table>.<column>.<value>`). Validator manifest từ chối kiểu cột admin chưa hỗ trợ. Không thêm lệnh, sự kiện hay migration.

## C05-S04 · trường mở rộng và đọc khi phụ thuộc tắt

- Collection hỗ trợ `include.ext`: metadata `extends.key/permission`, đọc bảng phụ theo id của trang trong transaction RLS; thiếu quyền hoặc module tắt thì bỏ namespace, vẫn trả bản ghi chính.
- ADR-020: module nguồn đang bật vẫn đọc được collection của dependency đã cài nhưng đang tắt, chỉ qua core runner, không chạy handler; ref tới đích không đủ điều kiện trả `{id, title: null, hidden: true}`. Lệnh, subscriber và quyền giữ điều kiện đầy đủ.

## C05-S05 · metadata điều hướng

- Truy vấn mới `platform.get_workspace_schema`: chỉ module đang bật và view/màn actor đủ quyền (kể cả quyền query/command được tham chiếu), kèm nhãn và thứ tự manifest. Đăng ký nội bộ trong gateway để dùng quyền `identity.view_workspace` (ADR-009). Không migration, lệnh hay sự kiện.

## C06-S08 · màn Ứng dụng

- API `GET /api/w/:workspaceId/applications` trả danh mục bản cài và trạng thái hiện tại qua RLS; không trả cấu hình, preset hay hash. Không đổi lệnh, sự kiện hay migration.

## C06-S07 · kit Khởi đầu

- Kit `starter@1.0.0` phụ thuộc `contacts@^1.0.0`, `tasks@^4.0.0`, cài qua `platform.install_kit`. Validator migration module nhận metadata bảng tuỳ chọn; cột sinh kiểu số nguyên bắt buộc có metadata đầy đủ (ADR-018 §7–8). Không thêm lệnh, sự kiện, truy vấn hay migration lõi.

## C05-S03 · tìm không dấu

- Migration 0021: extension `unaccent`, `pg_trgm` và hàm `platform.vn_fold`, `platform.vn_phone`, `platform.vn_search` cho cột sinh tìm kiếm của module khai `search`. Bộ chạy collection thực thi `search: true` và `q`. Không đổi lệnh, sự kiện.

## C05-S02 · bộ chạy danh sách

- Bộ chạy collection thực thi hợp đồng danh sách đã khai ở C05-S01 (lọc, sắp, keyset, `total`, `counts`); lỗi input trả đường dẫn trường, không trả giá trị. Không đổi manifest module, lệnh, sự kiện hay migration.

## C06-S04 · tham chiếu giữa module

- Migration 0020: `platform.referencing_entities` chạy với quyền người gọi và RLS, tìm bản ghi đang tham chiếu theo catalog FK (ADR-018). Lệnh bị từ chối có `referencedBy`; lỗi FK 23503 còn lại đổi thành `command.reference_conflict`, không trả thông báo DB.
- SDK `ctx.references`; collection lookup theo `ids`, `select`, `include.refs`; ref bị che trả `title: null, hidden: true`.

## C06-S01 · điểm ghép module đầu tiên

- `pnpm db:migrate` / `db:reset` chạy từ điểm ghép `apps/api/src/migrate.ts`; platform xuất `runMigrationCli({registry, moduleMigrations, argv})` qua `tenancy/index.ts`, không import module nào. Biến môi trường giữ nguyên.
- `resetLocalDatabase` xoá thêm schema của các module trong `moduleMigrations` (id đã kiểm theo manifest) để reset chạy lại được migration module.
- dependency-cruiser: module được import gói npm đã khai trong `package.json` của nó (zod, kysely); ranh giới module/platform/contract giữ nguyên. Không đổi manifest, lệnh, sự kiện hay migration của lõi.

## C04-S06 · identity 1.1.0

- Subscriber external `identity.send_invitation_email` dựng thư từ dữ liệu tenant lúc gửi, retry theo C04 và ghi processed_event sau SMTP; Message-ID cố định cho mỗi invitation/sequence. Migration 0019 thêm queue gửi lời mời.
- API mời/gửi lại bỏ emailFailed; admin giữ thông báo C01 sau commit. API và workers cần cùng INVITATION_TOKEN_SECRET; workers dùng cấu hình SMTP.

## C04-S05 · việc theo lịch

- Hai lịch nội bộ `platform.cleanup` (20:00 UTC mỗi ngày) và `platform.outbox_lag` (mỗi phút), `missed: skip`. Migration 0018 thêm DELETE outbox theo hạn giữ, policy khóa lệnh 30 ngày, index và ba queue provision lúc deploy. Không đổi lệnh, sự kiện, truy vấn hay manifest.

## C04-S04 · thứ tự sự kiện

- Consumer có thứ tự theo workspace/subscriber/aggregate, cursor cùng processed marker trong một transaction (migration 0016). Pin pg-boss 12.38.0, nâng schema 31 → 46 (migration 0017); giữ failed job 30 ngày, completed 7 ngày. Thêm `pnpm ops:jobs list|retry|skip`.

## C04-S03 · subscriber trong workspace

- Context subscriber chỉ có event, public query chỉ đọc và một lô execute qua CommandBus, giới hạn theo module, dependency, nguồn system và quyền. Migration 0015 thêm `processed_event` có RLS; sys chỉ dọn bản ghi quá 30 ngày.

## C04-S02 · chuyển phát sự kiện

- Migration 0014: trigger NOTIFY payload rỗng, con trỏ chuyển phát có RLS. Validator manifest chặn subscriber vào sự kiện ngoài module/dependency/lõi tin cậy, chặn external ở module thường và event version khác 1. Hàng đợi subscriber/DLQ tạo từ snapshot lúc deploy.

## C04-S01 · tiến trình nền

- Worker process riêng (pg-boss), migration 0011–0013 tạo bảng việc, schema pg-boss và queue; runtime role không có quyền DDL. Retry/backoff theo ADR-004 §7, hàng việc lỗi chỉ lưu metadata tối thiểu.

## C02-S07 · platform 1.3.0

- Thêm `platform.install_kit({kitId,version,executeSeed?})` (`owner_only` qua `platform.manage_modules`, `agent: propose`) và sự kiện v1 `platform.kit_installed({kitId,version})`. Kế hoạch C03 gồm module/phụ thuộc, cấu hình hiệu lực trước/sau, quyền staff và metadata chưa thực thi. Seed execution luôn bị từ chối ở C02.
- Cài module qua hợp đồng S05 và lưu tham chiếu snapshot kit trong cùng transaction; cùng kit/phiên bản là no-op, đổi kit/phiên bản bị từ chối. Không inverse vì C02 chưa hỗ trợ gỡ/chuyển kit hoặc hoàn tác cấu hình/quyền trọn gói. Rollback khi apply lỗi vẫn áp dụng.
- Request mới tính quyền theo module active và snapshot kit đã cài, lọc `owner_only`; overlay workspace giữ ưu tiên. Không migration, consumer hay UI mới.

## C02-S06 · platform 1.2.0

- Thêm `platform.uninstall_module` (qua C03 dry-run/approve, `owner_only`), inverse cài lại đúng phiên bản; dùng sự kiện `platform.module_uninstalled` đã khai báo. Preview lỗi trả `details.paths` là danh sách module phụ thuộc đang chặn.
- C03 kiểm trạng thái module trước mọi handler (kể cả lệnh lồng và undo); facade truy vấn/danh mục chỉ đưa ra module khả dụng. Bản đọc trạng thái cài dùng chung theo transaction và bị xoá sau mỗi ghi vòng đời. Không migration; giữ bảng, ID và cấu hình khi vô hiệu hoá.

## C02-S05 · platform 1.1.0

- Thêm lệnh `platform.install_module`, inverse nội bộ `platform.undo_install_modules`, sự kiện v1 `platform.module_installed` và `platform.module_uninstalled`, quyền `owner_only` `platform.manage_modules`. Agent chỉ đề xuất.
- SDK C03 thêm precondition JSON tuỳ chọn vào fingerprint của bản nháp (fingerprint cũ không đổi khi không dùng). Module core luôn sẵn, không tạo dòng cài (ADR-016 §2). Không migration.

## C02-S04 · hạ tầng triển khai

- `MigrationOptions.moduleMigrations` nhận manifest và thư mục SQL module từ composition root; thêm `inspectModuleContract`, `validateModuleMigration`, `generateModuleTypes`/`assertModuleTypes` và lệnh `pnpm --filter @kitbase/platform db:types <module-id> <output-file> [--check]`. Không đổi manifest/sự kiện, không migration sản phẩm mới.

## C02-S03 · registry

- Thêm truy vấn `platform.get_workspace_registry` (quyền `identity.view_workspace`), `configDefaults` tuỳ chọn trong manifest module, registry nhận thêm kit.
- Migration `0010_registry.sql`: hai bảng snapshot toàn nền tảng và ba bảng workspace (cài module, cài kit, overlay) có RLS, đăng ký qua C03. `pnpm db:migrate` yêu cầu `BUILD_SHA` và `DEPLOY_ACTOR`.

## C01-S04

- Migration `0007_invitations` thêm `identity.invitation` với RLS, guard/audit, email đánh dấu PII, unique `(workspace_id,email)` cho lời mời pending và quyền system chỉ SELECT. Hạn 7 ngày tính lại khi mời/gửi lại; lời mời pending quá hạn vẫn được dùng lại, nhưng không xuất hiện trong danh sách đang chờ.
- Ba lệnh admin, cấm agent: `identity.invite_member({email,role}) → {invitationId,expiresAt,reused,roleChanged}`, `identity.resend_invitation({invitationId}) → {expiresAt}`, `identity.revoke_invitation({invitationId}) → {}`. Mời/gửi lại là external với hiệu ứng email; cả ba không hoàn tác, chỉ có thao tác ngược huỷ/mời lại. `roleChanged` hỗ trợ thông báo C2v đã duyệt. Ba sự kiện v1: `identity.member_invited {invitationId,role,sendSeq,reused}`, `identity.invitation_resent {invitationId,sendSeq}`, `identity.invitation_revoked {invitationId}`; aggregate `invitation`; không có email/token trong payload.
- `identity.list_members` / `GET /api/w/:workspaceId/members` kiểm `identity.view_members`, trả active, pending và activeOwnerCount trong một transaction. Query kiểm thành viên đang hoạt động của workspace trước khi đọc. Danh sách hiển thị email đầy đủ; tên dùng phần trước `@`.
- Token HMAC-SHA256 theo ADR-014 §3 có số lần gửi và so sánh thời gian hằng; không lưu token hay băm. API dựng email từ intent outbox đúng run/sequence sau commit, không gửi lại khi replay; phản hồi lệnh thêm `emailFailed`. Mailer lỗi không rollback lời mời; Chủ gửi lại được. `INVITATION_TOKEN_SECRET` riêng mỗi môi trường; local bỏ trống dùng khoá tạm, khởi động lại làm liên kết cũ hết hiệu lực.
- SDK thêm `ctx.recordAuditInput(values)` và `audit.piiInput: ['email']`, chỉ cho phép khai ở đúng ba lệnh mời theo ADR-002 §7 / S04-7. Journal giữ email đã chuẩn hoá, vai trò và invitationId trong input cả gửi lại/huỷ, mặc định vẫn loại PII/secret và giá trị có cấu trúc. Không thay bộ lọc audit trigger hoặc log ứng dụng. Mã từ chối chấp nhận khoá i18n nhiều phân đoạn để trả đúng `invite.form.error_member`.
- Tách chuẩn hoá email vào `identity/email.ts` dùng chung backend/frontend; hợp đồng auth hiện có giữ nguyên. Admin dùng dialog/menu sẵn có theo demo C01 C1–C5; Escape qua handler đóng để không đóng dialog khi đang gửi.

## C01-S07

- SDK xuất `PermissionGrant`, `PermissionDeclaration`, schema quyền và `validatePermissionManifest`: kiểm quyền lệnh/truy vấn đã khai, namespace, danh sách `account` cố định, lệnh identity cấm agent, `all_members` chỉ ở nền tảng và kit không cấp `owner_only`. Các manifest nền tảng hiện có được kiểm trong bộ test; C02 dùng cùng validator khi đăng ký module/kit.
- `defineQuery` kiểm tên/quyền ngay lúc khai báo, kiểm actor trước handler, hỗ trợ `public` cho customer và giữ policy độc lập với object khai báo ban đầu. `resolvePermissions` dùng kiểu SDK chung và nhãn quyền đúng kho i18n. Không thêm migration, lệnh hay sự kiện.
- Admin dùng `can(key)` từ context hiện tại; mỗi lần đổi workspace hoặc nhận 403 tải lại tập quyền, bỏ phản hồi cũ khi chuyển workspace. Màn C7 theo demo C01 có biểu tượng khiên và đường về trang chính. Agent C08 phải dùng `UserActor.permissions` của người đang chat, không tự cấp quyền.

## C01-S03

- Migration `0006_workspaces`: `identity.workspace` phân tách theo `id`, `identity.member` theo `workspace_id`, đăng ký RLS/guard/audit; `identity.account_state` toàn cục chỉ system đọc/ghi. System chỉ đọc `(id,name)` của workspace và thành viên; không ghi dữ liệu nghiệp vụ. Trigger khóa workspace khi sửa thành viên và kiểm hoãn còn ít nhất một Chủ đang hoạt động.
- `identity.create_workspace({name}) → {workspaceId}` chạy bằng actor account qua CommandBus, tạo Chủ cùng transaction; không cài module hay tạo tên miền. ID tenant được nền tảng cấp trước khi vào RLS bằng UUIDv5 từ account ID và UUID thao tác của client để replay luôn vào cùng tenant; ID thành viên/sự kiện do `ctx.newId()` cấp. Schema tên và bộ đếm UI dùng chung chuẩn hóa NFC, trim và đếm code point.
- `identity.rename_workspace({name, expectedName?}) → {}` có inverse trả tên trước và điều kiện tên sau; điều kiện sai từ chối `command.undo_conflict`, không ghi đè. Nguồn admin/undo; cả hai lệnh cấm agent. Sự kiện phiên bản 1: `identity.workspace_created`, `identity.workspace_renamed`, `identity.member_joined`; payload chỉ định danh/vai trò, không có email/tên.
- Thêm `defineQuery` tối thiểu bắt buộc khai và kiểm quyền; `identity.get_account_overview` là truy vấn account duy nhất, `identity.get_workspace_context` cần `identity.view_workspace`. Khoá lõi và `resolvePermissions` theo ADR-015, tính lại từ thành viên trên mỗi request.
- API bật `/api/me`, `/api/me/last-workspace`, `/api/workspaces`, `/api/w/:id/me` và route lệnh chung với phiên Better Auth thật, kiểm thành viên trước mọi route workspace. Không phải thành viên trả 404, từng bị gỡ trả `workspace.removed`, thiếu phiên trả 401; middleware không nhận actor/quyền từ client. Workspace gần nhất lưu theo tài khoản; mất quyền thì overview chọn workspace tham gia gần nhất còn hoạt động.
- Fixture C03-S02 chuyển từ bảng `identity.workspace` giả sang schema migration thật; giữ nguyên kiểm tra số dòng/giá trị, cách ly và guard. Kiểm sau đăng nhập của S01 đổi từ trang tạm sang B1 theo S03-1; các kiểm phiên/OTP/đăng xuất giữ nguyên. QA cần review độc lập các thay đổi test này.

## C03-S02

- Migration mới `0005_command_audit` thêm `command_run`, `command_run_item`, `audit_change`; toàn bộ bật/ép RLS theo workspace, khóa ngoại gồm workspace và mã lần chạy. Nhật ký commit cùng nghiệp vụ/outbox; replay chống trùng không thêm lần chạy hay audit. Thiếu quyền ghi một lần `rejected` qua transaction app riêng sau rollback, không dùng quyền hệ thống.
- `platform.register_business_table(target regclass, workspace_column name = 'workspace_id', audit_columns text[] = '{}', id_column name = 'id')` chỉ dành cho migration: kiểm cột UUID NOT NULL, bật/ép RLS, policy đọc/ghi, gắn `require_command` BEFORE và `capture_change` AFTER. Dùng `workspace_column = 'id'` cho `identity.workspace`. `require_command` kiểm run/item của workspace và đúng transaction đang mở; mã run cũ hoặc chỉ tự đặt biến không cho phép ghi. Role migration được miễn guard/audit; FORCE RLS vẫn có hiệu lực với owner.
- Audit lưu định danh bảng/dòng, thao tác và các giá trị trước/sau đã đổi thuộc `audit_columns`; insert có `before = null`, delete có `after = null`, update không đổi bỏ qua. Danh sách rỗng chỉ lưu metadata; migration phải chọn các cột cần lịch sử/hoàn tác theo hợp đồng module. Cột tên liên quan bí mật/PII và kiểu JSON/JSONB/bytea không được đưa vào danh sách.
- SDK thêm `audit: { input?: string[], output?: string[] }`: mặc định không lưu dữ liệu input/output; chỉ lưu trường scalar được chọn, luôn loại trường bí mật/PII và object/array. Actor chỉ lưu loại, account ID, vai trò và agent run ID riêng; nguồn lưu kind và các UUID liên quan. Nhật ký chỉ lưu hash SHA-256 của khóa chống trùng, không lưu email actor hoặc tên job/connector tự do. Đây là hợp đồng tối thiểu hóa nhật ký, không phải masking log ứng dụng hay thay đổi response chống trùng S01.
- `ctx.execute(call)` gọi lệnh lồng từ registry đã cài, dùng cùng transaction/actor, kiểm schema, theo ADR-002 §3 quyền do lệnh cấp trên chịu trách nhiệm. Lưu ordinal, parent item ID, depth và quy đúng audit về item; giới hạn độ sâu 3 và tổng 500 item. Handler chờ từng lệnh lồng tuần tự. Không thêm bộ luật đồng bộ, API đọc nhật ký hoặc giao diện ở S02.
- `inspectBusinessTables` quét catalog của database đã migration trong bộ test/CI: mọi bảng module/identity ngoài danh sách toàn cục phải có cột tenant, RLS bật/ép, policy và hai trigger đúng loại/đang bật. `identity.workspace` được kiểm riêng theo `id`; kết quả chỉ rõ bảng và điều kiện thiếu.

### Sửa theo QA C03-S02

- Lỗi bất kỳ từ `ctx.execute` đánh dấu toàn bộ lần thử transaction không thể commit, kể cả khi lệnh cha catch và trả output hợp lệ; giữ nguyên lỗi đầu tiên để rollback, ghi `rejected` riêng nếu thiếu quyền hoặc retry cả lô nếu deadlock. Trạng thái lỗi được tạo mới mỗi lần retry.
- Chuẩn hóa tên trường trước bộ lọc nhật ký/audit: khóa API, private/access/auth/client/signing/encryption/SSH key bị loại ở cả camelCase, snake_case và dấu gạch, kể cả được chọn vào allowlist.
- Nối toàn bộ `tests/contract/**/*.test.ts` vào cấu hình Vitest sản phẩm trong `packages/config/`, dùng cùng dependency platform; entry cấu hình gốc và TypeScript include/paths được root cập nhật để các regression QA chạy trong `pnpm test` và `pnpm typecheck`. Giữ nguyên 5 regression của QA.

## C03-S01

- SDK công khai `defineCommand`, `CommandDef`, `CommandContext`, `CommandBatch`, `ApplyResult`, actor có tập quyền và các schema nguồn/actor. Khai báo bắt buộc được kiểm ngay khi đăng ký; quyền `account` giới hạn đúng hai lệnh ADR-014. Input transform chỉ chạy một lần, output và event payload phải tuần tự hoá JSON được.
- `CommandBus.applyDirect` chạy toàn bộ lô trong một transaction READ COMMITTED qua tenancy; kiểm nguồn/quyền hiện tại trước handler, thay `$ref`, khóa aggregate theo bảng đã đăng ký, cấp UUIDv7 lặp lại khi retry và trả lỗi có mã an toàn. Deadlock/serialization/lock timeout thử lại cả lô tối đa 3 lần.
- `ctx.emit` kiểm schema sự kiện và lưu outbox cùng transaction; số thứ tự tăng theo aggregate. Migration `0004_direct_commands` thêm `outbox_event`, `aggregate_seq`, `idempotency_key`, bật/ép RLS; system chỉ được dispatch outbox và dọn khóa theo ADR-003/004.
- Chống trùng `(workspace_id, key)` chờ unique index, trả kết quả đã commit hoặc từ chối xung đột. Hash gồm nội dung lô, nguồn và danh tính actor; quyền hiện tại vẫn được kiểm trước khi trả replay.
- Adapter `POST /api/w/:workspaceId/commands` nhận `commands` và `idempotencyKey`; từ chối actor/source/quyền từ client, lấy UserActor qua resolver phiên/thành viên phía máy chủ mỗi request. Adapter chỉ bật khi `createApp` được cấp bus và resolver; C01-S07 nối resolver thật. Replay trả `Idempotent-Replay: true`, xung đột trả 409; lệnh account và actor qua agent bị chặn.
- `forAgent()` chỉ trả capability rỗng, đóng băng; S03 bổ sung dry-run. Fetch và SMTP bị chặn theo async context trong handler; lint/dependency boundary cấm client HTTP, email, LLM và connector trong toàn bộ chuỗi import từ thư mục commands, kể cả qua helper thông thường. Regression kiểm chuỗi hai helper tới các client Node và helper thuần hợp lệ; cơ chế chặn client Node ở bước lint/CI theo ADR-002. Không chuyển phát outbox, tạo bản nháp, audit hay hoàn tác ở S01; các phần này thuộc story tiếp theo.

## C01-S08

- Thêm cổng `identity` với chính sách đăng ký dùng chung cho bước gửi mã và hook tạo tài khoản; tài khoản đã tồn tại tiếp tục đăng nhập được.
- Chính sách và quản trị đi qua `withSystem('signup.allowlist')`. `createSystemTenancy` tạo pool hệ thống riêng với vai hạn chế, ghi mục đích cố định; pool độc lập với transaction Better Auth để các hook chạy đồng thời không chờ lại chính pool của mình.
- Migration `0003_signup_allowlist` thêm bảng toàn cục `identity.signup_allowlist(email, created_at)`; chỉ `kitbase_sys` có `SELECT`, `INSERT`, `DELETE`, không cấp `UPDATE`, `TRUNCATE`, DDL hay quyền cho `kitbase_app`/PUBLIC.
- Khi S04 cung cấp bảng `identity.invitation` và quyền đọc ADR-014, chính sách nhận lời mời `pending` còn hạn ở mọi workspace. Không thêm bảng hay lệnh nhận lời mời trong S08.
- `SIGNUP_ALLOWLIST_ENABLED=true|false`: mặc định tắt ở localhost, bật ngoài localhost hoặc khi `NODE_ENV=staging|production`.
- Quản trị trên máy chủ: `pnpm admin:allowlist add <email>`, `remove <email>`, `list`. Hook pnpm đặt mức log `warn` riêng cho lệnh này để pnpm không in lại đối số, vẫn giữ stdout/stderr của CLI và cảnh báo/lỗi pnpm; các lệnh khác giữ cấu hình cũ. Kết quả và lỗi từ CLI không chứa email nguyên vẹn. Thêm/xoá lặp lại không gây lỗi, có thể đảo ngược bằng thao tác đối ứng.
- Không thêm lệnh nghiệp vụ, sự kiện hay manifest; allowlist là cấu hình hệ thống theo ADR-014 §4.

## C01-S00

- Thêm `createTenancy` với hai pool riêng, `withWorkspace(workspaceId, actor, fn)`, `withSystem(purpose, fn)`, `close()`.
- Workspace và actor chỉ có hiệu lực trong transaction; `withSystem` ghi mục đích bằng mã cố định, không có dữ liệu cá nhân.
- Migration nền tạo ba role không BYPASSRLS, ba schema và hai hàm SECURITY INVOKER: `current_workspace_id`, `register_tenant_table`.
- `register_tenant_table` chỉ dành cho migration, bật/ép RLS và tạo policy đọc/ghi; không cấp quyền hệ thống trên bảng nghiệp vụ.
- Chưa có lệnh, sự kiện, bảng nghiệp vụ hoặc `register_business_table` (C03-S02).
