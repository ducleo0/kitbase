# Changelog

Ghi các bản phát hành của Kitbase. Thay đổi hợp đồng nền tảng (lệnh, sự kiện, migration) ghi chi tiết ở `packages/platform/CHANGELOG.md`.

## v0.1.1 · 28/10/2026

Bản sửa lỗi cho v0.1.0.

- **C03-S06 · Nhật ký** hiện tên người làm (phần trước `@` của email, chỉ trong cùng doanh nghiệp) thay cho mã tài khoản, thêm dòng tóm tắt từng lệnh và bố cục dòng/chi tiết theo demo đã duyệt (#54, #55).

## v0.1.0 · 28/10/2026

Bản đầu tiên của lõi nền tảng: **C01 · Tài khoản, workspace, thành viên** và **C03 · Lớp lệnh**. Chưa có server hay staging (thuộc C14); bản này chạy trên máy theo hướng dẫn trong `README.md`.

### C01 · Tài khoản, workspace, thành viên

- **S00** Nền monorepo (API, Admin, platform, UI token) và tách dữ liệu theo workspace bằng RLS (#24).
- **S01** Đăng nhập bằng email, không mật khẩu, và quản lý phiên (#25).
- **S08** Chỉ cho đăng ký theo danh sách email được phép (#26).
- **S03** Tạo, đổi tên và chuyển qua lại giữa các doanh nghiệp (#37).
- **S07** Vai trò Chủ / Nhân viên và khoá quyền theo hợp đồng quyền dùng chung (#39).
- **S09** Test chứng minh không đọc chéo dữ liệu giữa các workspace (#41).
- **S04** Mời thành viên qua email, gửi lại và huỷ lời mời (#43).
- **S05** Nhận lời mời vào doanh nghiệp (#45).
- **S06** Đổi vai trò và gỡ thành viên (#48).

### C03 · Lớp lệnh

- **S01** Chạy lô lệnh nguyên tử, ghi sự kiện vào outbox cùng transaction (#34).
- **S02** Nhật ký lệnh và chặn mọi ghi bảng nghiệp vụ không đi qua lệnh (#36).
- **S03** Chạy thử thành bản nháp (ChangeSet) có thể xem (#49).
- **S04** Duyệt áp dụng hoặc bỏ bản nháp (#50).
- **S05** Hoàn tác lần chạy có thể đảo ngược, từ chối khi dữ liệu đã đổi (#51).
- **S06** Xem nhật ký lệnh của workspace (#52).

### Quy trình và công cụ

- Đội agent dùng chung cho Claude Code và Codex, hook giữ vùng ghi, `pnpm verify:story`, `pnpm ci:result`, `story:pack` (#23, #27, #35, #38, #40, #42, #44, #46, #47).

### Chưa có trong bản này

- Cài module/kit từ manifest (C02), chuyển phát sự kiện từ outbox và việc nền (C04): outbox đã ghi nhưng chưa có subscriber.
- Đăng nhập Google, staging, sao lưu, theo dõi lỗi (C14).
