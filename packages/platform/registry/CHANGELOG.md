# Phiên bản manifest `platform`

Ghi chú đầy đủ theo story nằm ở [`packages/platform/CHANGELOG.md`](../CHANGELOG.md). File này chỉ giữ mục theo số phiên bản để kiểm hợp đồng khi phát hành (`checkContractRelease`).

## 1.6.0

- C16-S09 (#273): lệnh công khai `platform.reorder_custom_fields` (`{ entity, expectedFieldIds, fieldIds }` → `{ entity }`, hai mảng 2–30 UUID, quyền `platform.manage_custom_fields`, `agent: 'propose'`, nguồn `admin`/`agent`) và lệnh nội bộ `platform.revert_custom_field_order` (`{ snapshotIds }` → `{ entity }`, chỉ `undo`, `agent: 'forbidden'`), cùng thuộc tính lõi đã có. Chỉ thêm, minor. Không đổi lệnh, sự kiện, quyền hay truy vấn; không migration.

## 1.5.0

- C16-S05a (#328): truy vấn `platform.list_custom_fields` (`{ entity }` → `{ fields }`, quyền `platform.manage_custom_fields`, chỉ Chủ): mọi trường tự thêm của một thực thể, trường active (theo `position`, `key`) rồi trường `archived` (theo `key`), mỗi phần tử như metadata `customFields[]` thêm `status`. Chỉ thêm, minor. Không đổi lệnh, sự kiện, quyền; không migration.

## 1.4.0

- C16-S01: quyền `platform.manage_custom_fields` (`owner_only`), lệnh `platform.define_custom_field`, `platform.update_custom_field`, `platform.archive_custom_field`, `platform.restore_custom_field` (agent đề xuất), lệnh nội bộ `platform.revert_custom_field_update`, sự kiện v1 `platform.custom_field_defined|updated|archived|restored`. Chỉ thêm, minor.
