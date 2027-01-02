# Thay đổi hợp đồng module Liên hệ

## 1.10.0 · K01-S07

- Thêm lệnh nội bộ `contacts.ensure_contact` (`visibility: 'internal'`, `inverse: { kind: 'caller' }`, `sources: ['admin', 'agent']`, `agent: 'forbidden'`, quyền `contacts.edit_contacts`, ADR-026 §3.4): input `{ name, phone }` dùng cùng quy tắc với `contacts.create_contact` (SĐT bắt buộc, không null), output `{ contactId, created }`. Lấy khoá advisory theo SĐT trong workspace như `assertPhoneAvailable`; đã có liên hệ cùng SĐT thì trả `{ contactId, created: false }` không sửa dữ liệu và không phát sự kiện; chưa có thì tạo liên hệ (custom `{}`) và phát `contacts.contact_created`, `created: true`. Audit chỉ ghi `contactId`, `created`. Thêm lệnh nội bộ: minor.
- `contacts.resolve_contacts` trả thêm `name` và `phone` trong `items` (thêm output tuỳ chọn, cả hai mang `pii: true`): minor.
- `normalizePhone` chuyển sang SDK dùng chung (`@kitbase/sdk`); module dùng lại, không chép logic.

## 1.9.0 · #307

- Nới giới hạn độ dài giá trị `custom`: giá trị quá dài trả `invalid_<kind>` (ADR-025, #307). `contacts.create_contact` và `contacts.update_contact` nhận mọi độ dài giá trị, kiểm từng kiểu ở nền tảng trả `platform.custom_field.invalid_<kind>` tại `custom.<key>`. Nới input: minor.

## 1.8.0 · C16-S04

- Bảng `contacts.contact` khai `relationTarget: { resolve: 'contacts.resolve_contacts' }` (ADR-025 §3.1): trường Relation trỏ được tới Liên hệ. Migration `1008_contact_relation_target.sql` chỉ gọi `platform.register_relation_target('contacts.contact'::regclass)`, gắn trigger chặn xoá liên hệ còn được liên kết.
- `contacts.revert_contact_creation` không đổi chữ ký: liên hệ còn được trường Relation trỏ tới (kể cả trường lưu trữ, module nguồn đang tắt) → `contacts.contact_in_use` với `referencedBy` (ví dụ `['tasks.task']`); liên kết tới chính mình không chặn.
- `contacts.restore_contact` kiểm lại id Relation sẽ gắn lại (`validateRestore`). `contacts.search_contacts` nhận `include.refs` cho trường Relation (`refs['custom.<key>']`). Thêm khai báo và output tuỳ chọn: minor.

## 1.7.0 · C16-S03

- `contacts.search_contacts` (bảng `contacts.contact` khai `custom`) sinh thêm hợp đồng đọc trường tự thêm (ADR-021 §5, ADR-025 §2, §7): `include.custom` trả `custom: { [key]: giá trị }` của trường active; `filter['custom.<key>']` nhận `eq`, `in` (tối đa 20), `isNull` theo kiểu; `sort.field` nhận `custom.<key>` với kiểu sắp được. Không đổi lệnh, sự kiện; không migration (dùng index GIN của 1.6.0). Thêm input/output tuỳ chọn: minor.

## 1.6.0 · C16-S02

- Migration `1006_contact_custom.sql` (ADR-021 §8.3): `contacts.contact.custom jsonb NOT NULL DEFAULT '{}'`, ràng buộc object ≤ 16 KB (`NOT VALID` rồi `VALIDATE`), index `GIN (custom)`; `contacts.contact_snapshot.custom` cùng mặc định. Dòng cũ nhận `{}`; không backfill, không đọc hay sửa khoá trong `custom`.
- `contacts.create_contact` và `contacts.update_contact` nhận thêm input tuỳ chọn `custom` (`customValuesInput` của SDK), kiểm bằng `ctx.customFields('contacts.contact')`. Sửa chỉ đổi khoá gửi lên; giá trị của trường đã lưu trữ giữ nguyên. `update_contact` chỉ có `custom` (ít nhất một khoá) là đủ. Agent dùng cùng công cụ tạo/sửa, vẫn `propose`. Thêm input tuỳ chọn: minor.
- Snapshot và hoàn tác (`contacts.restore_contact`) mang theo `custom`. Nhật ký, kết quả lệnh và sự kiện không chứa giá trị; payload sự kiện giữ nguyên `{contactId}`.

## 1.5.0 · C16-S01

- Bảng `contacts.contact` khai `custom: true` (ADR-021 §3): Chủ tạo được trường tự thêm cho Liên hệ bằng `platform.define_custom_field`. Chưa có cột `custom` và chưa nhận giá trị: cột, migration và input `custom` của lệnh tạo/sửa thuộc C16-S02. Không đổi lệnh, truy vấn, sự kiện; không migration.

## 1.4.0 · C05-S16

- `contacts.search_contacts` thêm `sorts: ['name', 'updated_at']` (trước chỉ `updated_at`); mặc định vẫn `updated_at desc`. Sắp theo tên dùng collation ICU `vi-x-icu` nên xếp `Anh < Ánh < Ấn`, `Dũng < Duy < Đặng` (ADR-024 §3). Thêm sắp là minor (ADR-009 §9); công cụ đọc của agent nhận thêm `sort.field: 'name'` qua cùng schema.
- Migration `1003_contact_name_sort.sql` chỉ thêm index `(workspace_id, name COLLATE "vi-x-icu", id)`. Cột `updated_at` có nhãn `admin.updated_at` để admin hiện mục sắp "Lần cập nhật". Không đổi lệnh, sự kiện.

## 1.3.0 · C06-S09

- Khai màn admin tự sinh theo hợp đồng C05 (ADR-019): danh sách, chi tiết, form tạo/sửa trên `contacts.search_contacts`; `admin.referenceQueries` cho `contacts.contact` để form báo SĐT trùng mở được liên hệ đang dùng số và để picker chọn liên hệ; icon `contact-round`.
- Nhãn manifest dùng khoá đã khoá trong `copy/vi.md`: module và bảng `contacts.module.label`, quyền `permissions.contacts.view|edit`. Snapshot đã cài trước đó vẫn đọc qua bảng alias ở composition root. Không đổi lệnh, truy vấn, sự kiện, không migration.

## 1.2.0 · C06-S05

- Thêm `contacts.search_contacts` dùng collection chung cho danh sách và chi tiết (`ids`), trả tên/SĐT/email/ghi chú/thời gian, tìm không dấu và SĐT, keyset theo `updated_at desc`. Công cụ agent đọc dùng đúng truy vấn này; metadata cá nhân tiếp tục có `pii`. Giữ nguyên lookup `contacts.list_contacts` để tương thích hợp đồng C06-S04.
- Migration `1002_contact_search.sql` thêm cột sinh riêng tư `search_text`, GIN trigram và index `(workspace_id, updated_at)`; không đổi lệnh/sự kiện.

## 1.1.0 · C06-S04

- JSON Schema output của lookup lấy kiểu trường và `pii` từ manifest; tên liên hệ giữ `pii: true` theo ADR-009 §7.
- C06-S04: truy vấn công khai `contacts.resolve_contacts` chỉ trả id cùng workspace; `contacts.list_contacts` lookup tên theo ids. Hoàn tác tạo từ chối `contacts.contact_in_use` kèm `referencedBy` khi còn bản ghi tham chiếu, kể cả module đã tắt.

## 1.0.0 · C06-S01

- Module mới `contacts` (`@kitbase/mod-contacts`), không phải core. Bảng `contacts.contact` và `contacts.contact_snapshot` (migration `1001_contacts.sql`): có `workspace_id`, RLS, guard ghi qua lệnh và nhật ký; tên, SĐT, email, ghi chú khai `pii`. Nhật ký chỉ ghi `revision` (và `contact_id`/`revision` của bản chụp), không ghi dữ liệu cá nhân.
- Khoá quyền `contacts.view_contacts`, `contacts.edit_contacts`, đều do kit cấp.
- Lệnh công khai `contacts.create_contact({name, phone?, email?, note?}) → {contactId}` và `contacts.update_contact({contactId, name?, phone?, email?, note?}) → {contactId, snapshotId}`, `agent: propose`. SĐT chuẩn hoá về dạng trong nước (di động `0` + 9 số, cố định `02` + 9 số), duy nhất trong workspace; trùng thì từ chối `contacts.phone_taken` với paths `phone` và `contacts.contact/<id>`; định danh không có trong workspace thì `contacts.contact_not_found`.
- Lệnh nội bộ chỉ dùng khi hoàn tác: `contacts.restore_contact({contactId, snapshotId})`, `contacts.revert_contact_creation({contactId})`, `agent: forbidden`.
- Sự kiện v1 `contacts.contact_created`, `contacts.contact_updated`, `contacts.contact_removed`, aggregate `contact`, payload chỉ có `{contactId}`.
