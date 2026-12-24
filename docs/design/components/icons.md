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
| Liên hệ | `contact-round` | Dòng ứng dụng C06 |
| Công việc | `list-checks` | Dòng ứng dụng C06 |
| Sản phẩm | `shopping-bag` | Điều hướng K01 (#275, ADR-026 §8); vào danh sách icon manifest |
| Đơn hàng | `receipt` | Điều hướng, tiêu đề màn K01 |
| Kho (tồn kho) | `warehouse` | Điều hướng, tiêu đề màn K01 |
| Nhập hàng, nhà cung cấp | `truck` | Điều hướng, tiêu đề màn K01; chỉ khái niệm nhập hàng, việc "Giao đi" không dùng icon (KI4) |
| Thu chi (sổ quỹ) | `wallet` | Điều hướng, tiêu đề màn K01 |
| Bán tại quầy | `store` | Nút "Bán tại quầy" K01 |
| Khuyến mãi (kit Bán lẻ giả) | `ticket-percent` | Chỉ demo #232 vòng 2 |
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
| Sắp xếp | `arrow-up-down` | Nút Sắp xếp trên thanh chế độ xem (#232) |
| Mở trang đầy đủ | `maximize-2` | Đầu side panel xem nhanh (#232, KP14) |
| Mở điều hướng | `menu` | Nút mở điều hướng ở điện thoại (thay ký tự ☰ của prototype C05) |
| Mở liên kết ngoài | `external-link` | Cạnh giá trị Link ở panel, điện thoại (#232 vòng 3) |
| Quay về | `arrow-left` | "Về danh sách", nút lùi ở form (#232) |
| Chọn doanh nghiệp | `chevrons-up-down` | Nút doanh nghiệp đầu thanh bên (#232 vòng 2, KP18) |
| Cột (bật tắt, thứ tự) | `columns-3` | Nút Cột trên thanh chế độ xem, mục "Trường dữ liệu" trong "…" (KP17) |
| Kéo đổi thứ tự | `grip-vertical` | Tay kéo trong menu Cột (KP17) |
| Ẩn cột | `eye-off` | Menu tiêu đề cột |
| Sắp tăng dần / giảm dần | `arrow-up-narrow-wide` / `arrow-down-wide-narrow` | Menu tiêu đề cột |
| Sửa trường | `pencil` | Menu tiêu đề cột, "…" ở trang Trường dữ liệu |
| Lưu trữ, ẩn lựa chọn | `archive` | Lưu trữ trường, ẩn lựa chọn đã lưu |
| Khôi phục, hiện lại | `archive-restore` | Khôi phục trường, hiện lại lựa chọn |
| Chuyển lên / xuống | `arrow-up` / `arrow-down` | Thứ tự trường ở trang Trường dữ liệu |
| Giảm số lượng | `minus` | Nút trừ ở dòng chứng từ K01 (đi cặp `plus`) |
| Bỏ dòng | `trash-2` | Bỏ một dòng khỏi đơn, phiếu nhập K01 |
| Dữ liệu cá nhân | `shield` | Dấu ở trang Trường dữ liệu (cùng icon với thiếu quyền: cả hai là "được bảo vệ") |

## Kiểu trường (đầu cột bảng lưới, nhãn trường ở side panel)

Thêm 24/12/2026 (#232, KP2). Icon theo **kiểu trường** của manifest, không theo tên trường; module không chọn icon riêng cho cột. Cố ý khác icon việc làm cùng chủ đề để một icon không mang hai khái niệm (KI8): trường số điện thoại là `smartphone`, việc gọi điện là `phone`; trường email là `at-sign`, việc gửi thư là `mail`.

| Kiểu trường | Icon Lucide |
|---|---|
| Chữ ngắn (`text`), gồm cột tên | `type` |
| Chữ dài (`textarea`, `longtext`) | `align-left` |
| Số điện thoại (`tel`) | `smartphone` |
| Email (`email`) | `at-sign` |
| Lựa chọn, trạng thái (`choice`, trường của máy trạng thái) | `square-chevron-down` |
| Ngày (`date`) | `calendar` |
| Ngày giờ (`datetime`) | `calendar-clock` |
| Liên kết bản ghi (`ref`) | `link-2` |
| Thành viên (`member`) | `circle-user-round` |
| Number (`number`, `int`) | `hash` |
| Currency (`money`) | `banknote` |
| Boolean (`bool`) | `square-check` (giá trị Có); giá trị Không là `square` |
| Date and Time (`datetime`) | `calendar-clock` (cùng ngày giờ có sẵn) |
| Multi-select (`multi`) | `tags` |
| Link (`link`) | `globe` (không dùng `link`, dễ lẫn `link-2` của Relation) |
| Rating (`rating`) | `star`; giá trị là sao đặc/rỗng |
| Relation (`relation`) | `link-2` (cùng `ref`) |

## Thông báo và trạng thái

| Khái niệm | Icon Lucide | Ghi chú |
|---|---|---|
| Thông tin | `info` | Hộp lưu ý thông tin; dải "danh sách đã lệch" sau khi sửa ô (#232) |
| Lỗi, cần chú ý, quá hạn | `circle-alert` | Đi cùng tông KM5 |
| Xong | `circle-check` | Vòng tick (KM7) |
| Chưa làm, đang chờ | `circle` | Vòng rỗng (KM7) |
| Đang làm | `circle-dot` | Vòng có lõi (KM7) |
| Đã dừng, đã tắt, đã huỷ | `ban` | Vòng gạch chéo (KM7) |
| Hẹn giờ, sắp hết hạn, sắp hết hàng | `clock` | C06; "Sắp hết" ở Kho K01 (cùng ý: sắp chạm ngưỡng) |
| Đang giao | `circle-ellipsis` | Trạng thái đơn K01: đã rời shop, chưa có kết quả; khác `circle-dot` (Đã xác nhận) |
| Đã hoàn tiền, có trả hàng | `circle-arrow-left` | Trạng thái thanh toán "Đã hoàn tiền" K01 |
| Mất kết nối | `wifi-off` | Toast lỗi C06 |
| Chưa có quyền xem màn | `shield` | Màn thiếu quyền trong khung app C01 (KTT10) |
| Bị chặn, không vào được | `lock` | Email ngoài danh sách, đã bị gỡ khỏi doanh nghiệp C01 |
| Liên kết hỏng, hết hạn | `unlink` | Liên kết đăng nhập hết hạn C01 |

## Chỗ đã chỉnh theo quyết định đã duyệt

Người dùng duyệt ngày 22/12/2026 (issue #148). Prototype đã sửa; bước Dev đã xong (#156, #171).

| Chỗ | Trước | Nay | Trạng thái |
|---|---|---|---|
| Dòng ứng dụng Liên hệ, C06 (`screens/src/C06-demo.tpl.html`, `KIT.modules[0].icon`) | `users` | `contact-round` | Prototype đã sửa |
| Dòng "đã hoàn tác" trong nhật ký C03 (prototype C03 `↶`) | `arrow-left-right` | `undo-2` | Prototype và `HistoryIcon` trong `packages/ui/src/index.tsx` đã sửa (#171) |

## Còn mở

Không còn mục mở về khoá icon manifest hay icon mục lõi.

## Đã quyết

- **22/12/2026 · issue #150:** mục lõi của điều hướng admin giữ icon C01; không bỏ icon để đồng nhất cột. Khoá icon manifest do Tech Lead thêm ở ADR-019 §7 (đã có trong SDK, C05-S12).
