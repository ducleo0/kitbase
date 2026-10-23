# PDR-001 · MVP chỉ có kit Bán lẻ, không kèm CRM và Công việc

> Trạng thái: **đã duyệt (23/10/2026)** · PM · 23/10/2026
> Nguồn: **[NT]** `docs/research/kien-truc-nen-tang.md` · **[KH]** `docs/research/ke-hoach-xay-dung.md` · **[PT]** prototype `docs/research/kitbase.html`.

## Bối cảnh

- Brainstorm khuyên làm một kit Bán lẻ thật tốt trước, CRM-lite là kit thứ 2, Công việc thứ 3 [NT §8].
- Prototype lại gộp kit "Bán lẻ online" = `retail + crm + tasks`, kèm luật mẫu "đơn đầu → gọi hỏi thăm", "2 đơn → Khách quen" [PT, `KITS`, `RECIPES`].
- Prototype cũng có kit Spa và kit Quán ăn ("sắp có").
- Chưa có dẫn chứng shop thật nào cần CRM hay Công việc.

## Các phương án

| | Phương án | Được | Mất |
|---|---|---|---|
| A | Kit Bán lẻ đầy đủ như prototype (Bán hàng + CRM + Công việc) | Kiểm chứng sớm bảng khách dùng chung, sự kiện xuyên app | Thêm 2 module, thêm thứ chủ shop phải học, chậm pilot khoảng 3–4 tuần (ước lượng) |
| B | **Chỉ Bán hàng** (sản phẩm, đơn, khách cơ bản, giao hàng, khuyến mãi, website) | Pilot nhanh hơn, tập trung câu hỏi chính | Chưa kiểm chứng sự kiện xuyên app trong MVP |
| C | Bán lẻ + kit thứ 2 | Kiểm chứng ranh giới nền tảng/kit sớm | Chia đôi sức, cả hai đều chưa đủ tốt |

## Quyết định

Chọn **B**. Kit Bán lẻ của MVP gồm: Danh mục, Đơn hàng (kèm khách cơ bản), Giá & khuyến mãi, Giao hàng, Thanh toán, ZNS, Website. Bảng khách vẫn là bảng chung của workspace để CRM gắn vào sau [NT §6].

Ranh giới nền tảng / kit vẫn giữ trong sản phẩm: phần chung không biết gì về "đơn hàng" hay "GHN" [NT §8].

## Hệ quả

- Tự động hoá mẫu (E13) chỉ còn các mẫu trong phạm vi Bán hàng, nên thu hẹp E13.
- CRM, Công việc, kit khác vào `non-goals.md` (N01–N04).
- Kiểm chứng "sự kiện xuyên app" dời sang sau pilot; rủi ro kiến trúc này Tech Lead cần giữ bằng test hợp đồng.

## Khi nào xem lại

- ≥ 3 shop pilot tự chăm khách quen bằng công cụ riêng → ưu tiên CRM-lite ngay sau pilot.
- Dữ liệu pilot cho thấy nhu cầu chăm khách lớn hơn nhu cầu website → cân nhắc đưa CRM-lite lên trước sau pilot.
