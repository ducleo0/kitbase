# Changelog

Ghi các bản phát hành của Kitbase. Thay đổi hợp đồng nền tảng (lệnh, sự kiện, migration) ghi chi tiết ở `packages/platform/CHANGELOG.md`.

## v0.2.0 · 30/10/2026

**C02 · Module, kit và manifest**: lõi nền tảng biết khai báo, kiểm, đăng ký, cài, vô hiệu hoá và cài lại module/kit bằng hợp đồng công khai, mọi thay đổi đi qua Lớp lệnh (C03). Nghiệm thu bằng API và test, chưa có màn hình mới; chạy trên máy theo `README.md`. Spec ở PR #57, ADR-016 ở PR #58.

### C02 · Module, kit và manifest

- **S01** Khai báo và kiểm một module bằng hợp đồng công khai: lệnh, truy vấn, quyền, sự kiện, tool suy ra rủi ro; lỗi chỉ rõ module và trường (#68).
- **S02** Khai báo kit dữ liệu thuần (module, cấu hình, quyền staff, seed, preset), bắt tham chiếu sai và vòng luật tĩnh, không chạy mã (#69).
- **S03** Registry lưu snapshot bất biến theo phiên bản, tra cứu cấu hình theo workspace (cấu hình mặc định, kit, rồi overlay) qua `platform.get_workspace_registry`; migration `0010_registry.sql` (#70).
- **S04** Chứng minh bảng, metadata và kiểu của module khớp nhau; sinh kiểu Kysely theo schema module và kiểm SQL migration của module (#71).
- **S05** Chủ cài module qua bản nháp và duyệt (`platform.install_module`), nguyên tử, có hoàn tác (#72).
- **S06** Vô hiệu hoá module (`platform.uninstall_module`), chặn lệnh/truy vấn của module đã tắt, cài lại giữ nguyên dữ liệu (#73).
- **S07** Cài kit cùng cấu hình và quyền mặc định bằng một lần duyệt (`platform.install_kit`); chưa thực thi seed (#74).
- **S10** Chặn phá ranh giới module và thay đổi hợp đồng không khai báo: luật import, kiểm phiên bản/ghi chú so với lịch sử trên CI (#75).
- **S08, S09** (thực thi seed, màn quản lý cài đặt) chuyển sang C06 cùng kit thật.

### Chưa có trong bản này

- Thực thi seed và màn quản lý cài đặt (C06), chuyển phát sự kiện từ outbox (C04), kit ngành đầu tiên.
- Gỡ/chuyển kit và nâng phiên bản module đã cài.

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
