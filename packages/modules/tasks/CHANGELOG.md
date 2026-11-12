# Công việc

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
