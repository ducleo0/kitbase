## QA · C01-S01 · FAIL

SHA PR đã tự xác minh: `98bd0810964b163375b61e70b11cb2d776a5c6d7`; checkout đúng nhánh `c01/s01-email-login`.

### Chạy kiểm tra độc lập

- `pnpm lint` ✓; `pnpm typecheck` ✓; `pnpm test` ✓ (25/25, Postgres 18 thật); `pnpm e2e` ✓ (20/20, 1280px + 360px, 2.3 phút).
- Bổ sung vì review phát hiện nhánh chưa có test: `pnpm e2e --grep 'A5 recovery'` **đỏ 2/2** ở desktop/mobile. Test mới nằm `tests/e2e/email-login.spec.ts:227`; ESLint + TypeScript sau thêm test vẫn đạt.
- `pnpm build` ✓; `node apps/admin/scripts/generate-i18n.mjs --check` ✓.
- CI cùng SHA: [quality và repo-checks xanh](https://github.com/ducleo0/kitbase/actions/runs/40190048949). CI không thay lần chạy QA trên máy.

### Tiêu chí chấp nhận

| #   | Kết quả                                                | Bằng chứng QA đã đọc và tự chạy                                                                                                                 |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ✓                                                      | `tenancy/auth.test.ts` + `email-login.spec.ts`: một email Mailpit thật chứa mã/link; mã và link đều tạo phiên; UUIDv7.                          |
| 2   | ✓                                                      | `apps/api/src/auth.test.ts`: hoa/thường/khoảng trắng vào cùng ID; integration DB kiểm không tạo user thứ hai.                                   |
| 3   | ✓ phần backend; lỗi UI hồi phục bên dưới               | Integration fake Date vượt 15 phút trả OTP_EXPIRED; UI hết hạn có Gửi mã mới; link replay bị từ chối.                                           |
| 4   | ✓                                                      | Integration xác minh đồng thời chỉ một thành công; e2e mã → link và link → mã đều chặn replay; GET scanner không tiêu mã.                       |
| 5   | ✓ backend và luồng nhập mã ban đầu; lỗi nhánh hồi phục | Năm lần sai → mã đúng lần sáu vẫn bị chặn; integration mã mới dùng được. UI nhánh A5 → mã mới lại không cho sửa sau lần sai đầu.                |
| 6   | ✓                                                      | API integration cửa sổ trượt, địa chỉ chuẩn hóa, lần sáu 429 + retryAt/Retry-After; endpoint plugin gửi trực tiếp 404; e2e cooldown thật.       |
| 7   | ✓                                                      | Integration phiên 30 ngày, dùng sau 2 ngày gia hạn; sau 31 ngày không dùng phiên mất; config updateAge một ngày.                                |
| 8   | ✓                                                      | Integration logout một giữ phiên còn lại; e2e hai phiên ID độc lập, hủy/xác nhận logout-all rồi cả hai mất ngay; cookie cũ replay mất hiệu lực. |
| 9   | ✓                                                      | API/auth integration thu log thành công/thất bại, không email/mã/cookie; review HMAC theo địa chỉ, không log dữ liệu lỗi thư viện thô.          |

### Ca biên và review

- Tự kiểm UI sáng/tối 360/1280; không tràn ngang. Kiểm lỗi email, lỗi mạng, mã hết hạn, numeric/one-time-code, focus và dán mã. Menu ArrowDown/Escape, focus quay về trigger; hộp xác nhận focus Để sau.
- Ca lỗi mạng/hết hạn/hồi phục được kiểm bằng phản hồi API mô phỏng để cô lập UI; tính hết hạn, phiên và giới hạn thật đã kiểm riêng bằng integration Postgres và e2e SMTP.
- Origin thiếu/sai và content type text/plain/form bị chặn trên mọi mutation; payload rỗng/sai/emoji/dài/CRLF trả 400, không 500. Cookie HttpOnly/Lax/host-only, không lưu credential trong web storage; trang link no-referrer.
- Auth là bảng toàn cục theo ADR-006; chỉ sys DML, app không có USAGE/SELECT; RLS nền S00 vẫn xanh. Không có ghi bảng nghiệp vụ/lệnh/sự kiện mới để áp outbox hoặc hoàn tác; không có ca workspace/quyền S03 trong phạm vi S01.
- Không sửa code sản phẩm hoặc hạ tiêu chí. Preview API3014/admin5184/Mailpit8025 được giữ nguyên; test dùng tài nguyên riêng.

### Lỗi cần sửa trước bàn giao

**Nên sửa, chặn lần bàn giao này vì ca hồi quy đỏ:** nhánh hồi phục A5 → gửi mã mới vẫn bị nhận diện là đăng nhập bằng link cũ (`apps/admin/src/main.tsx:47`, nhánh `else if (link)` tại dòng 152; `changeEmail` dòng 192 không đặt lại chế độ).

Cách tái hiện:

1. Mở `/login/verify` với liên kết sai/đã dùng, bấm Đăng nhập → A5.
2. Bấm Nhận liên kết mới, gửi email mới và tới ô nhập mã.
3. Nhập sai một mã 6 số.

Thực tế: quay ngay về “Liên kết này không còn dùng được”, mất ô sửa mã; người dùng phải xin thêm mã và chịu cooldown/budget thay vì sửa mã còn hiệu lực.

Kỳ vọng theo `flows/C01.md` §1 và A2e/A2l: ở nhánh mã mới, hiện “Mã chưa đúng. Bạn còn 4 lần thử.”, giữ ô nhập để thử tiếp; chỉ khóa ở giới hạn thực. Ca `A5 recovery` đã tái hiện đỏ cả 360/1280. Cần đặt lại trạng thái chế độ link khi chuyển sang yêu cầu mã mới và giữ test hồi quy.

Sau Dev sửa/push, QA cần tự chạy lại bộ bắt buộc trên SHA mới trước PASS. Không merge.
