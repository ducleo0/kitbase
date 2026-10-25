# QA chuẩn bị test · C01-S01 · issue #14

Trạng thái: **chuẩn bị test, chưa nghiệm thu**. QA chỉ ghi `tests/`.

Nguồn: story C01-S01, brief đã duyệt, `docs/design/flows/C01.md` §1 và B5/B5c,
`docs/design/screens/C01-demo.html`, ADR-001/003/006/014,
`docs/architecture/epics/C01.md` §6 S01. Kết quả Dev/CI không thay thế lần QA chạy độc lập.

## Ma trận kiểm thử

| AC  | Bằng chứng cần có                                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | UI nhập email → một thư Mailpit chứa mã 6 số và liên kết; hai email mới độc lập chứng minh gõ mã và bấm link đều tạo phiên, tài khoản UUID.                    |
| 2   | Đăng nhập lại bằng chữ hoa/khoảng trắng; ID tài khoản giữ nguyên, DB chỉ một user.                                                                             |
| 3   | Postgres thật + thời gian kiểm soát: sau 15 phút, mã/link bị từ chối; UI có gửi mới; kiểm mốc trước và sau hết hạn.                                            |
| 4   | Dùng mã rồi link, dùng link rồi mã, dùng lại link; không cách nào tạo phiên thứ hai từ bí mật đã tiêu thụ; thêm hai request xác minh đồng thời.                |
| 5   | Năm mã sai → khóa; lần sáu dùng đúng mã vẫn bị từ chối; gửi mã mới phục hồi được.                                                                              |
| 6   | Kiểm cooldown 60 giây và 5 email/cửa sổ trượt một giờ theo địa chỉ chuẩn hóa; lần sáu có thời điểm gửi lại; địa chỉ khác độc lập.                              |
| 7   | Không hoạt động >30 ngày → phiên mất; hoạt động qua mốc updateAge → hạn tăng; sau hạn cũ nhưng trước hạn mới vẫn dùng được.                                    |
| 8   | Hai browser context/cookie độc lập: logout một chỉ thu hồi phiên đó; logout-all xác nhận rồi thu hồi cả hai, kể cả replay cookie cũ.                           |
| 9   | Thu log luồng thành công, thất bại, limiter, xác minh và logout: không có email/mã/token/cookie/header Authorization; HMAC thay SHA-256 trần khi ghi email lạ. |

## UI và bảo mật

- Playwright chạy 360×800 và 1280×800, chọn theo role/label, thao tác keyboard, dán mã đủ 6 số, inputmode numeric, autocomplete one-time-code, không tràn ngang.
- A1/A1e/A1r/A2/A2g/A2e/A2l/A2x/A5/B5/B5c: loading, cooldown, lỗi mạng, focus/error association, xác nhận logout-all và hủy xác nhận.
- Cookie HttpOnly, SameSite=Lax, host-only; Secure ngoài localhost; không token trong localStorage/sessionStorage.
- Request ghi thiếu/sai Origin, text/plain và form-encoded bị từ chối; origin đúng + JSON dùng được.
- GET xác minh không tiêu thụ mã (trình quét thư); xác minh bằng POST; returnTo ngoài origin bị chặn; trang link có Referrer-Policy no-referrer.
- Email rỗng/sai/chuỗi dài/Unicode/emoji bị validate, không 500; query và body không cho vượt endpoint start để bỏ limiter.
- Bảng auth là global theo ADR; không áp workspace/permission tests lên chức năng S03 chưa hiện thực. Test bảo vệ cookie/session của tài khoản khác vẫn bắt buộc.

## Hợp đồng test (issue #14, comment 6397002762)

- POST `/api/auth/login/start` `{email}` → `{ok:true,resendAt}`.
- POST `/api/auth/sign-in/email-otp` `{email,otp}`; GET `/api/auth/get-session`; POST `/api/auth/sign-out`; POST `/api/auth/revoke-sessions`.
- Request ghi bắt buộc JSON và Origin của admin; e2e API 3001/admin 5174, Mailpit e2e 8026 (`E2E_MAILPIT_URL`), giữ inbox preview 8025; giữ preview 3014/5184.
- Link `/login/verify?email=…&code=…`: GET chỉ mở trang, người dùng bấm Đăng nhập mới POST. Thành công tới `/` có Trang chính và menu Tài khoản.
- Dev sở hữu unit/integration Postgres thật AC1–9, fake clock và log capture trong `packages/platform/auth`. QA đọc test và tự chạy khi nghiệm thu.
- QA sở hữu e2e SMTP thật, mã/link/replay, 5 lần sai, keyboard/viewport, cookie, CSRF, logout và logout-all có xác nhận. Ca logout-all đợi cooldown thật và tạo hai phiên có ID khác nhau.
- Bộ kiểm thử chưa chạy runtime khi API/admin đang triển khai; kiểm tĩnh không thay thế nghiệm thu.

## Cổng nghiệm thu khi PR có SHA ổn định

QA tự đọc mô tả/diff PR; xác nhận checkout SHA PR. Chạy đủ `pnpm lint`,
`pnpm typecheck`, `pnpm test`, `pnpm e2e`; script thiếu hoặc lệnh đỏ là FAIL.
Ghi SHA, kết quả từng lệnh, tên test/ảnh/log của từng AC; review kiến trúc và UI thật.
Chỉ comment PASS/FAIL và đổi labels sau lần chạy này; không merge.
