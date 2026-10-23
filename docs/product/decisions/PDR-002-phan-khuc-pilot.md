# PDR-002 · Phân khúc shop cho pilot

> Trạng thái: **đề xuất, chờ duyệt** · PM · 23/10/2026
> Nguồn: **[NT]** `docs/research/kien-truc-nen-tang.md` · **[KH]** `docs/research/ke-hoach-xay-dung.md` · **[PT]** prototype `docs/research/kitbase.html`.

## Bối cảnh

- Người dùng chung của Kitbase: shop nhỏ 1–10 người, bán qua Facebook, Zalo, Shopee [pm.md, NT §2].
- Pilot chỉ có 5–10 shop và 2 tuần [KH §5]. Shop quá khác nhau thì không rút ra được kết luận.
- MVP chỉ có kit Bán lẻ, một hãng vận chuyển GHN, không đồng bộ sàn (PDR-001, `non-goals.md`).

## Các phương án

| | Phân khúc | Được | Mất |
|---|---|---|---|
| A | Mọi shop nhỏ muốn thử | Dễ tuyển | Nhiều shop không khớp phạm vi (bán sàn, F&B, POS), chỉ số nhiễu |
| B | **Bán lẻ hàng có biến thể, bán chủ yếu qua chat FB/Zalo, gửi hàng qua GHN, 30–300 đơn/tháng, ở TP.HCM/Hà Nội** | Khớp phạm vi MVP, đủ đơn để đo trong 2 tuần | Khó tuyển hơn; kết luận chưa chắc đúng cho shop sàn |
| C | Shop chủ yếu bán trên Shopee | Thị trường lớn | Cần đồng bộ sàn, ngoài MVP |

## Quyết định

Chọn **B**. Hồ sơ chi tiết và danh sách loại trừ ở `prd-mvp.md` §3.

Ngưỡng 30–300 đơn/tháng là **giả định**: dưới 30 thì không đủ đơn để đo trong 2 tuần; trên 300 thì nhiều khả năng đã cần phần mềm đầy đủ.

## Hệ quả

- Kịch bản phỏng vấn GĐ0 dùng hồ sơ này để sàng lọc.
- Luồng đơn từ chat thành luồng chính (PDR-003).
- Nếu tuyển không đủ, nới theo thứ tự: ngành hàng → địa lý → số đơn. Không nới tiêu chí "bán chủ yếu qua chat" và "dùng được GHN".

## Khi nào xem lại

- Sau phỏng vấn GĐ0 nếu < 5 shop đủ điều kiện trong 10 shop gặp.
- Sau pilot, khi chọn phân khúc mở bán.
