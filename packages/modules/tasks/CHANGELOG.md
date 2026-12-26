# Công việc

## 4.8.0 · #307

- Nới giới hạn độ dài giá trị `custom`: giá trị quá dài trả `invalid_<kind>` (ADR-025, #307). `tasks.create_task` và `tasks.update_task` nhận mọi độ dài giá trị, kiểm từng kiểu ở nền tảng trả `platform.custom_field.invalid_<kind>` tại `custom.<key>`. Nới input: minor.

## 4.7.0 · C16-S04

- Truy vấn công khai mới `tasks.resolve_tasks` (`{ ids }` → `{ items: { id }[] }`, quyền `tasks.view_tasks`, không dữ liệu cá nhân) theo ADR-018 §2.
- Bảng `tasks.task` khai `relationTarget: { resolve: 'tasks.resolve_tasks' }` (ADR-025 §3.1): trường Relation trỏ được tới Công việc. Migration `1009_task_relation_target.sql` chỉ gọi `platform.register_relation_target('tasks.task'::regclass)`.
- `tasks.revert_task_creation` gọi `ctx.references` sau khi khoá dòng: việc còn được liên kết → từ chối mới `tasks.task_in_use` với `referencedBy`. `tasks.restore_task` kiểm lại id Relation sẽ gắn lại (`validateRestore`). `tasks.list_tasks`, `tasks.list_contact_tasks` nhận `refs['custom.<key>']` cho trường Relation. Thêm truy vấn, khai báo và output tuỳ chọn: minor.

## 4.6.0 · C05-S19

- View danh sách `tasks.task` khai `moveWith: 'stateMachine:status'`, dùng lại máy trạng thái của bảng theo trạng thái (ADR-024 §2): từ 768px, bấm ô trạng thái trên bảng mở menu các chuyển hợp lệ và chạy đúng lệnh `tasks.change_task_status` với `{ taskId, status, expectedStatus }`, có Hoàn tác. Thêm list `moveWith` là minor (ADR-024 §2, ADR-019 §6.1); bỏ hoặc đổi `query`/`moveWith`/`entity` của list này về sau là major. Không đổi lệnh, sự kiện, truy vấn hay migration.

## 4.5.0 · C16-S03

- `tasks.list_tasks` và `tasks.list_contact_tasks` (bảng `tasks.task` khai `custom`) sinh thêm hợp đồng đọc trường tự thêm (ADR-021 §5, ADR-025 §2, §7): `include.custom`, `filter['custom.<key>']` (`eq`, `in` tối đa 20, `isNull` theo kiểu), `sort.field: 'custom.<key>'` với kiểu sắp được. Không đổi lệnh, sự kiện; không migration (dùng index GIN của 4.4.0). Thêm input/output tuỳ chọn: minor.

## 4.4.0 · C16-S02

- Bảng `tasks.task` khai `custom: true` (ADR-021 §3): Chủ tạo được trường tự thêm cho Công việc.
- Migration `1007_task_custom.sql` (ADR-021 §8.3): `tasks.task.custom jsonb NOT NULL DEFAULT '{}'`, ràng buộc object ≤ 16 KB (`NOT VALID` rồi `VALIDATE`), index `GIN (custom)`; `tasks.task_snapshot.custom` cùng mặc định. Dòng cũ nhận `{}`; không backfill, không đọc hay sửa khoá trong `custom`.
- `tasks.create_task` và `tasks.update_task` nhận thêm input tuỳ chọn `custom`, kiểm bằng `ctx.customFields('tasks.task')`; chỉ khoá gửi lên đổi. `update_task` chỉ có `custom` là đủ. Đổi trạng thái, giao việc và hoàn tác giữ/khôi phục `custom` qua snapshot. Sự kiện không đổi, không chứa giá trị. Thêm input tuỳ chọn và cờ `custom`: minor.

## 4.3.0 · C05-S16

- `tasks.list_tasks` thêm `sorts` `title` và `updated_at` (giữ `queue_rank`, `due_date`; mặc định vẫn `queue_rank asc`) và thêm `updated_at` vào `fields`. Sắp theo tiêu đề dùng collation ICU `vi-x-icu` (ADR-024 §3). Thêm trường/sắp là minor (ADR-009 §9); công cụ đọc của agent nhận thêm hai giá trị `sort.field`.
- Migration `1005_task_sorts.sql` chỉ thêm index `(workspace_id, title COLLATE "vi-x-icu", id)` và `(workspace_id, updated_at, id)`. Cột `updated_at` có nhãn `admin.updated_at`. Không đổi lệnh, sự kiện.

## 4.2.0 · C06 (#207)

- View danh sách `tasks.task` khai thêm cột `status`, `assignee_member_id`, `contact_id` (trước đó chỉ `title`, `due_date` do chờ #187). Thay đổi khai báo admin không phá vỡ nên tăng minor (ADR-019 §6.1). Không đổi lệnh, sự kiện, migration.

## 4.1.0 · C06-S09

- Khai màn admin tự sinh theo hợp đồng C05 (ADR-019): danh sách (bộ lọc có tên `mine`, `overdue` có dấu trên từng dòng), chi tiết, form tạo/sửa, bảng theo trạng thái `status` chuyển bằng máy trạng thái `status`; `admin.referenceQueries` cho `tasks.task`; icon `list-checks`. Bảng `task` có `titleField: 'title'`; các cột có `labelKey` `tasks.field.*`.
- Máy trạng thái là nguồn duy nhất của cạnh chuyển: `canTransition` và lệnh `tasks.change_task_status` đọc cùng định nghĩa; lệnh kiểm thêm cấu hình hiệu lực qua `ctx.config()`.
- `tasks.change_task_status` nhận thêm input **tuỳ chọn** `expectedStatus`. Khi có, lệnh so với trạng thái hiện tại dưới khoá bản ghi và từ chối `tasks.transition_not_allowed` nếu lệch, kể cả khi trạng thái mới cũng có cạnh tới cùng đích. Caller cũ không gửi trường này vẫn chạy như trước.
- `tasks.list_tasks` thêm `namedFilters` (`mine`, `overdue`). Không migration, không đổi sự kiện.

## 4.0.0 · C06-S06

- `tasks.list_tasks` trở thành collection chính và công cụ đọc của agent: lọc trạng thái, người phụ trách (`me`), liên hệ và ngày hạn (`today` theo giờ Việt Nam); phân trang và đếm trạng thái dùng ADR-009. Giữ lookup `ids/select/include.refs`.
- Tăng major vì declaration công khai của `tasks.list_tasks` đổi từ lookup sang list, bổ sung schema lọc, sắp xếp, đếm và trường `queue_rank`; hợp đồng 3.x không còn cùng schema. Các input lookup cũ vẫn được bộ chạy hỗ trợ.
- Migration 1004 thêm `queue_rank` sinh chỉ đọc và index hàng đợi/ngày hạn. Mặc định việc chưa xong đứng trước, hạn sớm trước và không hạn cuối mỗi nhóm. Không đổi lệnh/sự kiện.

## 3.1.0 · C06-S05

- Thêm collection/công cụ đọc `tasks.list_contact_tasks` lọc `contact_id eq` và trạng thái qua bộ chạy chung để đọc việc Cần làm/Đang làm từ chi tiết liên hệ. Tiếp tục yêu cầu quyền xem việc và module active; `tasks.list_tasks` giữ nguyên lookup/refs của C06-S04. Không đổi lệnh/sự kiện.

## 3.0.0 · C06-S04

- JSON Schema output của lookup giữ `pii` cho tiêu đề/ghi chú và `refs.*.title`; ngày hạn trả chuỗi ngày lịch. Endpoint query trả `query.unavailable` khi module tắt/chưa cài theo ADR-009 §2.
- C06-S04: tạo/sửa nhận `contactId` hoặc null, kiểm quyền xem liên hệ và tồn tại trong workspace qua hợp đồng công khai; FK RESTRICT ngăn liên kết mồ côi. Hoàn tác kiểm lại tham chiếu; snapshot giữ lịch sử định danh, không giữ FK tới liên hệ. `tasks.list_tasks` hỗ trợ lookup theo ids/select/include.refs, tên liên hệ che theo quyền truy vấn đích (ADR-009).

## 2.0.0

- C06-S03: tạo/sửa/giao việc nhận `assigneeMemberId`, lệnh `tasks.assign_task`, sự kiện `tasks.task_assigned` chỉ chứa ID. Hoàn tác kiểm lại thành viên còn hoạt động qua `identity.resolve_members`.
- Migration 1002 bổ sung người phụ trách và snapshot, khóa ngoại workspace/member RESTRICT, index và nhật ký định danh; gỡ thành viên giữ nguyên việc.

## 1.0.0

- C06-S02: tạo, sửa và chuyển trạng thái việc; ngày hạn theo ADR-018.
- Lệnh công khai chỉ soạn bản nháp cho agent; sự kiện chỉ mang định danh và trạng thái.
- Migration 1001 thêm việc và snapshot riêng workspace để hoàn tác, không đưa tiêu đề/ghi chú vào nhật ký.
