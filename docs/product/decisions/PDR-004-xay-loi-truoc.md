# PDR-004 · Xây lõi nền tảng trước, kit ngành chọn sau

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026
> Ngày 24/10/2026 đã xoá khỏi repo `prd-mvp.md`, PDR-001–003 (phạm vi kit Bán lẻ); còn trong lịch sử git.
> Thay một phần: PDR-001 (MVP là kit Bán lẻ), `vision.md` §4 ý 3 và §6 năm 1 ("bắt đầu với kit Bán lẻ"), phạm vi kit Bán lẻ trong `prd-mvp.md`.

## Bối cảnh

- Product owner quyết định ngày 24/10/2026: xây **lõi** trước. Bán lẻ chỉ là một kit. Kit ngành đầu tiên sẽ brainstorm và chọn sau, có thể không phải Bán lẻ.
- Roadmap cũ (23/10) trộn lõi và kit Bán lẻ: E06–E12 và một phần E09, E13, E14 chỉ có nghĩa với Bán lẻ.
- Kiến trúc đã duyệt (ADR-001–006) vốn trung lập với ngành. Luật kiến trúc số 4: lõi không biết gì về "đơn hàng" hay "GHN".

## Các phương án

| | Phương án | Được | Mất |
|---|---|---|---|
| A | Giữ roadmap cũ: lõi tối thiểu rồi làm ngay kit Bán lẻ | Có sản phẩm cho shop thật sớm nhất | Đi ngược quyết định của product owner; lõi dễ bị nặn theo Bán lẻ |
| B | **Lõi trước, kiểm bằng module dùng chung** (Liên hệ, Công việc) và kit mẫu trung tính; chọn kit ngành sau | Lõi tách sạch khỏi ngành; kit ngành nào cũng dựng trên cùng một lõi | Chưa có khách thật dùng trong thời gian xây lõi; giả định về nhu cầu chưa được kiểm |
| C | Lõi trước, kiểm bằng kit thử nội bộ không ai dùng thật | Lõi sạch nhất | Viết module bỏ đi; khó thấy lõi có dùng được không |

## Quyết định

Chọn **B**.

- Epic lõi mang mã `C01`–`C14` trong `roadmap.md`. Epic kit mang mã `K` khi chọn được ngành.
- Lõi được kiểm bằng **C06: module Liên hệ và Công việc** cộng **kit mẫu "Khởi đầu"**. Đây là module mọi ngành cần (vision năm 2 vốn đã có CRM-lite và Công việc dùng chung).
- Phần lõi tách khỏi các epic Bán lẻ cũ:
  - bộ dựng website (C11);
  - khung kết nối (C10);
  - bộ máy tự động hoá (C09);
  - onboarding qua chat (C12);
  - tuân thủ dữ liệu cá nhân (C13);
  - vận hành nền tảng (C14).
- Phần chỉ thuộc Bán lẻ được hoãn và **không lên lịch**: sản phẩm và biến thể, đơn hàng, khuyến mãi, GHN, VietQR, ZNS. Nội dung cũ vẫn còn trong lịch sử git và `prd-mvp.md`.
- Bỏ tên miền và thủ tục đối tác (GHN, PayOS, Zalo) khỏi Giai đoạn 0.

## Hệ quả

- `prd-mvp.md` (pilot kit Bán lẻ) không còn là phạm vi đang làm. Khi chọn kit ngành, PM viết PRD mới cho kit đó. Chỉ số pilot M1–M12 xem lại lúc đó.
- Mốc "xong" của lõi là mốc kỹ thuật, ghi ở `roadmap.md` §3; chưa có chỉ số người dùng thật.
- `non-goals.md` giữ nguyên. Các mục nhắc tới Bán lẻ vẫn đúng khi có kit Bán lẻ.
- Rủi ro mới: xây lõi lâu mà chưa có người dùng. Cách giảm: chọn kit ngành trước khi xong đợt B (`roadmap.md` §2), để C11 và C12 làm theo nhu cầu thật của ngành đó.

## Khi nào xem lại

- Xong đợt B mà vẫn chưa chọn được kit ngành.
- Thấy cần sửa lõi mỗi khi viết module mới: dấu hiệu ranh giới lõi/kit sai.
