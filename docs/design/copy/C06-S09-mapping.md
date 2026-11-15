# C06-S09 · Ánh xạ copy và bàn giao UX core

Trạng thái: đã thêm khoá trường, trạng thái và lỗi riêng module vào `copy/vi.md`. UX core đã chốt cách xử lý lỗi số điện thoại trùng: lỗi cạnh trường phone; renderer C05 chỉ hiện tên và link sau khi resolve tham chiếu qua read gate. Fallback không tiết lộ tên dùng khoá chung `admin.reference_unavailable` do UX core sở hữu.

## Ánh xạ trường

| Nhóm | Trường trong module | Khoá copy cần có | Nguồn |
|---|---|---|---|
| Liên hệ | `name` | `contacts.field.name` | `packages/modules/contacts/src/manifest.ts` |
| Liên hệ | `phone` | `contacts.field.phone` | `packages/modules/contacts/src/manifest.ts` |
| Liên hệ | `email` | `contacts.field.email` | `packages/modules/contacts/src/manifest.ts` |
| Liên hệ | `note` | `contacts.field.note` | `packages/modules/contacts/src/manifest.ts` |
| Công việc | `title` | `tasks.field.title` | `packages/modules/tasks/src/manifest.ts` (`values.title`) |
| Công việc | `assignee_member_id` | `tasks.field.assignee` | `packages/modules/tasks/src/manifest.ts` (`values.assignee_member_id`) |
| Công việc | `contact_id` | `tasks.field.contact` | `packages/modules/tasks/src/manifest.ts` (`values.contact_id`) |
| Công việc | `due_date` | `tasks.field.due_date` | `packages/modules/tasks/src/manifest.ts` (`values.due_date`) |
| Công việc | `note` | `tasks.field.note` | `packages/modules/tasks/src/manifest.ts` (`values.note`) |

Khoá module và quyền đã có trong `docs/design/copy/vi.md`: `contacts.module.label`, `contacts.module.summary`, `tasks.module.label`, `tasks.module.summary`, cùng các khoá quyền `permissions.contacts.*` và `permissions.tasks.*`. Không cần tạo bản trùng.

`contacts` khai báo `labelKey` cho từng cột trong manifest. `tasks` hiện khai báo kiểu cột trong `values` nhưng chưa có `labelKey`; các khoá `tasks.field.*` bên trên cần được renderer C05 ánh xạ theo tên cột trước khi hiển thị.

## Ánh xạ trạng thái và lỗi

| Giá trị/hợp đồng | Khoá copy cần có | Nguồn |
|---|---|---|
| `todo` | `tasks.status.todo` | `packages/modules/tasks/src/fields.ts` |
| `doing` | `tasks.status.doing` | `packages/modules/tasks/src/fields.ts` |
| `done` | `tasks.status.done` | `packages/modules/tasks/src/fields.ts`; AC2 gọi trạng thái này là “Xong” |
| `cancelled` | `tasks.status.cancelled` | `packages/modules/tasks/src/fields.ts` |
| `contacts.phone_taken` | `contacts.error.phone_taken` cạnh `contacts.field.phone`; tên/link dùng `contacts.open_phone_owner` sau read gate; fallback `admin.reference_unavailable` | `packages/modules/contacts/src/contract.ts`, `commands/shared.ts`; quyết định UX core C05 |
| `contacts.contact_not_found` | `contacts.error.contact_not_found` | `packages/modules/contacts/src/contract.ts`; `commands/update-contact.ts` |
| `tasks.transition_not_allowed` | `tasks.error.transition_not_allowed` | `packages/modules/tasks/src/contract.ts`; `commands.ts` |
| `tasks.assignee_unavailable` | `tasks.error.assignee_unavailable` | `packages/modules/tasks/src/contract.ts`; `commands.ts` |
| `tasks.contact_unavailable` | `tasks.error.contact_unavailable` | `packages/modules/tasks/src/contract.ts`; `commands.ts` |
| `tasks.task_not_found` | `tasks.error.task_not_found` | `packages/modules/tasks/src/contract.ts`; `commands.ts` |

| Mã kiểm tra dữ liệu | Khoá copy | Nguồn |
|---|---|---|
| `contacts.name_required` | `contacts.error.name_required` | `packages/modules/contacts/src/contract.ts` |
| `contacts.name_too_long` | `contacts.error.name_too_long` | `packages/modules/contacts/src/contract.ts` |
| `contacts.invalid_phone` | `contacts.error.invalid_phone` | `packages/modules/contacts/src/contract.ts` |
| `contacts.invalid_email` | `contacts.error.invalid_email` | `packages/modules/contacts/src/contract.ts` |
| `contacts.note_too_long` | `contacts.error.note_too_long` | `packages/modules/contacts/src/contract.ts` |
| `contacts.nothing_to_update` | `contacts.error.nothing_to_update` | `packages/modules/contacts/src/contract.ts` |
| `tasks.title_required` | `tasks.error.title_required` | `packages/modules/tasks/src/contract.ts` |
| `tasks.title_too_long` | `tasks.error.title_too_long` | `packages/modules/tasks/src/contract.ts` |
| `tasks.note_too_long` | `tasks.error.note_too_long` | `packages/modules/tasks/src/contract.ts` |

Khoá validation tương ứng đã được thêm. C06-S09 không tạo câu lỗi cho form chung thuộc C05.

## Quyết định UX core cho số điện thoại trùng

- `packages/modules/contacts/src/commands/shared.ts` gọi `ctx.reject(contactsRejections.phoneTaken, ['phone', \`contacts.contact/${holder.id}\`])` khi số đã được dùng. Payload có mã `contacts.phone_taken`, trường `phone` và ID liên hệ; không có tên liên hệ.
- `packages/modules/contacts/src/contract.ts` khai báo `phoneTaken: 'contacts.phone_taken'`; không có schema output bổ sung danh tính liên hệ đang giữ số.
- `docs/product/epics/C06-lien-he-cong-viec/stories.md` AC3 yêu cầu người dùng “biết liên hệ nào đang dùng số đó”. UX core chốt C05 resolve tham chiếu bằng read gate; chỉ khi được phép xem mới hiện tên và liên kết “Mở liên hệ {name}”.
- Không suy ra tên từ rejection. Khi tham chiếu không đọc được, dùng `admin.reference_unavailable`; không phân biệt bản ghi không tồn tại, bị vô hiệu hoặc thuộc workspace khác.
- AC1 và AC4 giao renderer/form/trạng thái rỗng cho hợp đồng và mẫu C05. Chữ chung của list/detail/form/board thuộc C05; không tự định nghĩa thêm ở đây.

## Bàn giao

UX core đã chốt đủ cách hiển thị để AC3 đạt yêu cầu mà không thêm tên liên hệ vào rejection/contract. Khoá chung `admin.reference_unavailable` thuộc UX core; C06-S09 chỉ thêm thông báo lỗi và nhãn liên kết riêng module.

Không sửa luồng C05, màn hình hay component. Không chụp ảnh: chỉ thay đổi tài liệu copy; renderer C05 chịu trách nhiệm hiển thị thông báo cạnh trường phone và giữ nội dung gọn ở 360px.
