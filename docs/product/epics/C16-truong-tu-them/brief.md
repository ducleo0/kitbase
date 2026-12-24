# C16 · Trường do doanh nghiệp tự thêm (thêm cột)

> Trạng thái: **phạm vi đã duyệt** (product owner, 24/12/2026, #232: "làm thêm cột luôn, định dạng kiểu dữ liệu sẵn"; 14 kiểu tên tiếng Anh; Relation; duyệt demo vòng 4) · PM · 24/12/2026 · Nguồn: `origin/main` tại `4343832`.
> Kỹ thuật: [ADR-021](../../../architecture/adr/ADR-021-truong-workspace-tu-them.md) (đã duyệt 23/12/2026), [ADR-025](../../../architecture/adr/ADR-025-kieu-truong-tu-them-mo-rong-relation.md) (đã duyệt 24/12/2026, PR #236). Thiết kế: [flows/C05.md](../../../design/flows/C05.md) T13–T31 (vòng 2–4, demo duyệt 24/12/2026, PR #234).
> Stories: [stories.md](stories.md) (9 story). Issue tạo 24/12/2026: S01 #265, S02 #266, S03 #267, S04 #268, S05 #269, S06 #270, S07 #271, S08 #272, S09 #273.

## Vấn đề

Mỗi doanh nghiệp cần ghi vài thông tin riêng mà kit không có (ngày sinh khách, hạng khách, trang mạng xã hội, khối lượng sản phẩm). Hiện chỉ ghi được vào ô ghi chú, không lọc, không sắp được. Product owner khi tự dùng hỏi "có thể thêm cột không" (#232) và quyết làm ngay cùng đợt admin kiểu Twenty, thay cho lịch cũ "cùng C12" (N55, roadmap Q9).

Dẫn chứng từ khách thật: chưa có (vẫn như N55). Lý do làm sớm: product owner tự dùng và quyết định; kit Bán hàng (K01) dựa vào trường tự thêm để không phải thêm cột cho từng ngành nhỏ.

## Mục tiêu

- Chủ thêm một cột mới từ bảng, chọn 1 trong 14 kiểu, nhập giá trị ngay trên ô, **dưới 1 phút**.
- Lọc và sắp được theo trường tự thêm như trường có sẵn (trong giới hạn ADR-025).
- Cập nhật phiên bản không bao giờ động tới trường khách tự thêm (ADR-021 §8).

## Trong phạm vi

- 14 kiểu: Text, Long text, Number (0–4 chữ số thập phân), Currency (đồng), Boolean, Date, Date and Time, Select, Multi-select (có màu), Phone, Email, Link, Rating, Relation (một hoặc nhiều bản ghi).
- Chủ thêm, sửa tên, ẩn lựa chọn, đổi thứ tự, lưu trữ, khôi phục trường; tối đa 30 trường mỗi loại dữ liệu; không xoá hẳn.
- Liên hệ và Công việc bật trường tự thêm; K01 bật thêm cho Sản phẩm, Đơn hàng, Nhà cung cấp (K01-S01 ca 9).
- Hiện, sửa trên ô, form, panel, trang chi tiết; điện thoại quản lý ở trang Trường dữ liệu.
- Mọi thao tác qua Lớp lệnh: nhật ký, hoàn tác.

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ghi ở |
|---|---|---|
| JSON, Array, Full Name, nhiều loại tiền, nhiều email/SĐT, Files, Address | Product owner bỏ (#232 vòng 3) | ADR-025 "Bối cảnh" |
| Relation tới thành viên | ADR-025 Q1 (a) | ADR-025 |
| Danh sách ngược "Được liên kết từ" trên bản ghi đích | ADR-025 Q3 (a) | ADR-025 |
| Tìm kiếm (`q`) theo trường tự thêm | ADR-021 §5 | ADR-021 |
| Agent đề xuất thêm trường | Cần C08 (bước 7 ADR-025 §5) | C12 |
| Xoá hẳn trường và dữ liệu | Làm cùng C13 | ADR-021 §1 |

## Phụ thuộc

- ADR-021, ADR-025 (đã duyệt); C05 S15 (bảng lưới, menu Cột), S18 (sửa trên ô) cho phần admin.
- Thứ tự theo ADR-025 §5: S01 → S02 → S03 → S04 (Relation) song song S05–S09 (admin).

## Rủi ro

- Relation tự giữ toàn vẹn thay khoá ngoại (ADR-025 R4): QA core, test chen nhau trên Postgres thật (ADR-025 §6).
- Lọc, sắp trên JSONB chậm khi nhiều bản ghi: đo p95 ở S03 theo fixture ADR-009.

## Sau khi làm

_(Điền khi epic xong.)_
