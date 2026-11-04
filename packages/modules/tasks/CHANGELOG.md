# Công việc

## 2.0.0

- C06-S03: tạo/sửa/giao việc nhận `assigneeMemberId`, lệnh `tasks.assign_task`, sự kiện `tasks.task_assigned` chỉ chứa ID. Hoàn tác kiểm lại thành viên còn hoạt động qua `identity.resolve_members`.
- Migration 1002 bổ sung người phụ trách và snapshot, khóa ngoại workspace/member RESTRICT, index và nhật ký định danh; gỡ thành viên giữ nguyên việc.

## 1.0.0

- C06-S02: tạo, sửa và chuyển trạng thái việc; ngày hạn theo ADR-018.
- Lệnh công khai chỉ soạn bản nháp cho agent; sự kiện chỉ mang định danh và trạng thái.
- Migration 1001 thêm việc và snapshot riêng workspace để hoàn tác, không đưa tiêu đề/ghi chú vào nhật ký.
