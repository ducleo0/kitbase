# Từ điển icon Kitbase

> UX · 20/11/2026 · **Chờ người dùng duyệt** (issue #145, Twenty T6). Luật: KI1, KI2, KI5, KI8 trong `principles.md`.
> Bộ icon: Lucide, nét 2, `currentColor` (KI1). Tên trong bảng là tên Lucide hiện hành; Dev dùng đúng tên này.

## Cách dùng

- **Một khái niệm một icon, một icon một khái niệm.** Gặp khái niệm chưa có thì thêm dòng vào bảng trước khi vẽ. Hai khái niệm đang dùng chung một icon là lỗi cần sửa (mục "Chỗ đang lệch").
- **Icon theo khái niệm, không theo chỗ đặt.** Liên hệ có cùng icon ở điều hướng, thẻ ứng dụng, tiêu đề màn, ô chọn.
- **Icon việc làm chỉ đặt trong nút khi glyph gọi đúng việc** (KI4). Nút gửi form, nút xác nhận chỉ có chữ.
- **Trạng thái dùng bộ vòng của KM7**, không lấy icon khái niệm làm icon trạng thái.
- **Module chọn icon trong bảng này**, không gửi SVG riêng: khai `admin.icon` trong manifest (ADR-019 §7), validator từ chối tên ngoài cột "Khung và ứng dụng". Module không khai thì mục điều hướng không có icon.
- **Điều hướng admin (C05):** mục lõi Trang chính, Ứng dụng, Thành viên, Cài đặt giữ icon C01 (quyết định người dùng 22/12/2026, issue #150). Mục module có icon khi manifest khai, không có khi không khai. Nhật ký chưa có icon cho tới khi có quyết định riêng.

## Khung và ứng dụng

| Khái niệm | Icon Lucide | Đang dùng ở |
|---|---|---|
| Trang chính | `house` | Điều hướng C01 |
| Ứng dụng (danh sách ứng dụng đã cài) | `layout-grid` | Điều hướng C01, màn rỗng Trang chính |
| Bộ ứng dụng | `package` | Thẻ bộ ứng dụng C06 |
| Thành viên | `users` | Điều hướng C01, lời mời C01 |
| Liên hệ | `contact-round` | Dòng ứng dụng C06 (**đang lệch**, xem dưới) |
| Công việc | `list-checks` | Dòng ứng dụng C06 |
| Nhật ký | `history` | Chưa dùng: mục Nhật ký ở điều hướng hiện chưa có icon |
| Cài đặt | `settings` | Điều hướng C01 |
| Tài khoản, phiên đăng nhập | `monitor-smartphone` | Đăng xuất mọi thiết bị C01 |
| Bản nháp | `file-pen-line` | Dành cho thẻ bản nháp khi có chat (C08); C03 chưa dùng icon |

## Việc làm

| Khái niệm | Icon Lucide | Ghi chú |
|---|---|---|
| Thêm | `plus` | "Thêm bản ghi", "Mời thành viên" |
| Thêm việc khác ("…") | `ellipsis` | Nút mở menu lệnh phụ (KP3, KP13) |
| Đóng | `x` | Toast, sheet, hộp thoại |
| Thử lại, làm mới | `rotate-cw` | "Thử lại" (KTT9) và "Làm mới danh sách" là cùng một ý: tải lại |
| Hoàn tác | `undo-2` | Nút Hoàn tác và dòng "đã hoàn tác" trong nhật ký |
| Đổi vai trò | `arrow-left-right` | Menu thành viên C01 |
| Gỡ khỏi doanh nghiệp | `user-minus` | C01 |
| Đăng xuất | `log-out` | C01 |
| Gửi thư | `mail` | Email trên chi tiết, lời mời |
| Gọi điện | `phone` | Số điện thoại trên chi tiết |
| Sao chép | `copy` | Cạnh giá trị (KP0) |
| Tìm | `search` | Ô tìm |
| Lọc | `list-filter` | Nút lọc |
| Mở, đi tiếp | `arrow-right` | Dòng dẫn sang màn khác |
| Mở rộng, chọn trong danh sách | `chevron-down` | Ô chọn, menu |
| Đã chọn trong menu | `check` | KO11 |

## Thông báo và trạng thái

| Khái niệm | Icon Lucide | Ghi chú |
|---|---|---|
| Thông tin | `info` | Hộp lưu ý thông tin |
| Lỗi, cần chú ý, quá hạn | `circle-alert` | Đi cùng tông KM5 |
| Xong | `circle-check` | Vòng tick (KM7) |
| Chưa làm, đang chờ | `circle` | Vòng rỗng (KM7) |
| Đang làm | `circle-dot` | Vòng có lõi (KM7) |
| Đã dừng, đã tắt, đã huỷ | `ban` | Vòng gạch chéo (KM7) |
| Hẹn giờ, sắp hết hạn | `clock` | C06 |
| Mất kết nối | `wifi-off` | Toast lỗi C06 |
| Chưa có quyền xem màn | `shield` | Màn thiếu quyền trong khung app C01 (KTT10) |
| Bị chặn, không vào được | `lock` | Email ngoài danh sách, đã bị gỡ khỏi doanh nghiệp C01 |
| Liên kết hỏng, hết hạn | `unlink` | Liên kết đăng nhập hết hạn C01 |

## Chỗ đang lệch (cần người dùng duyệt trước khi Dev sửa)

Hai chỗ nằm trong thiết kế **đã duyệt**, nên UX không tự sửa prototype hay mở việc cho Dev khi chưa được đồng ý.

| Chỗ | Đang dùng | Theo từ điển | Vì sao |
|---|---|---|---|
| Dòng ứng dụng Liên hệ, C06 (`screens/src/C06-demo.tpl.html`, `KIT.modules[0].icon`) | `users` | `contact-round` | `users` đã là Thành viên ở điều hướng C01; liên hệ là người ngoài doanh nghiệp, không phải thành viên |
| Dòng "đã hoàn tác" trong nhật ký C03 (`HistoryIcon` trong `packages/ui/src/index.tsx`, prototype C03 `↶`) | `arrow-left-right` | `undo-2` | `arrow-left-right` đã là Đổi vai trò ở menu thành viên C01 |

## Còn mở

Không còn mục mở về khoá icon manifest hay icon mục lõi.

## Đã quyết

- **22/12/2026 · issue #150:** mục lõi của điều hướng admin giữ icon C01; không bỏ icon để đồng nhất cột. Khoá icon manifest do Tech Lead thêm ở ADR-019 §7 (đã có trong SDK, C05-S12).
