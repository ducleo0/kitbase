# Phiên bản manifest `platform`

Ghi chú đầy đủ theo story nằm ở [`packages/platform/CHANGELOG.md`](../CHANGELOG.md). File này chỉ giữ mục theo số phiên bản để kiểm hợp đồng khi phát hành (`checkContractRelease`).

## 1.4.0

- C16-S01: quyền `platform.manage_custom_fields` (`owner_only`), lệnh `platform.define_custom_field`, `platform.update_custom_field`, `platform.archive_custom_field`, `platform.restore_custom_field` (agent đề xuất), lệnh nội bộ `platform.revert_custom_field_update`, sự kiện v1 `platform.custom_field_defined|updated|archived|restored`. Chỉ thêm, minor.
