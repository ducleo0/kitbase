# PDR-003 · Đơn chốt trong chat là luồng chính; website là kênh phụ

> Trạng thái: **đã duyệt (23/10/2026)** · PM · 23/10/2026
> Nguồn: **[NT]** `docs/research/kien-truc-nen-tang.md` · **[KH]** `docs/research/ke-hoach-xay-dung.md` · **[PT]** prototype `docs/research/kitbase.html`.

## Bối cảnh

- Kế hoạch gốc đo mốc GĐ2 bằng "khách đặt được đơn trên website" [KH §5].
- Shop mục tiêu chốt đơn chủ yếu trong chat Facebook/Zalo **(giả định G3)**; brainstorm cũng nêu rủi ro "shop nhỏ chưa chắc cần website" [NT §9].
- Nếu đơn chỉ vào được từ website, có thể pilot không có đơn thật nào đi trọn vòng.
- Prototype đã có hành động "shop tự giao" bên cạnh GHN [PT].

## Các phương án

| | Phương án | Được | Mất |
|---|---|---|---|
| A | Chỉ đơn từ website | Đơn giản | Pilot phụ thuộc việc khách chịu đặt trên web mới |
| B | Website + tạo đơn tay trên admin | Đơn nào cũng vào được | Chủ shop vẫn gõ lại từng ô, không dùng tới agent |
| C | **Website + tạo đơn tay + agent soạn đơn nháp từ đoạn chat dán vào** | Đúng việc J1, thể hiện giá trị agent rõ nhất | Agent có thể soạn sai địa chỉ, tiền COD |
| D | Như C nhưng đọc thẳng hộp thư Facebook/Zalo | Không phải dán | Quyền truy cập tin nhắn, rủi ro dữ liệu cá nhân, tốn công lớn |

## Quyết định

Chọn **C**, đưa vào E07. Chống sai bằng: luôn là bản nháp; agent hỏi lại khi thiếu hoặc không chắc, không đoán; eval có các đoạn chat lộn xộn thật (viết tắt, không dấu, nhiều sản phẩm). Có thêm lựa chọn shop tự giao, không bắt buộc GHN cho mọi đơn.

## Hệ quả

- E07 lớn hơn (L). Mốc GĐ2 thêm "tạo đơn từ đoạn chat dán vào".
- Chỉ số M5, M6 sẽ phần lớn đến từ việc này; cần phân loại riêng.
- D vào `non-goals.md` (N19).

## Khi nào xem lại

- Dữ liệu pilot cho thấy phần lớn đơn đến từ website/sàn, không qua chat → hạ ưu tiên.
- Trong pilot, dán đoạn chat là bước tốn thời gian nhất → xem lại D.
