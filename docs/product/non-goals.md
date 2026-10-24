# Những gì MVP không làm

> Trạng thái: **đã duyệt (23/10/2026)** · PM · 23/10/2026
> MVP = Giai đoạn 0–4, hết pilot. Xem `prd-mvp.md`, `roadmap.md`.
> Không xoá ý tưởng, chỉ hoãn có ghi chép. Mỗi mục có lý do và **điều kiện xem xét lại**. "Shop pilot" = 5–10 shop trong pilot. **[NT]** = `docs/research/kien-truc-nen-tang.md`.

Quy tắc chung để mở lại một mục: có dẫn chứng từ shop thật (phỏng vấn hoặc pilot), trả lời được "nếu không làm, chủ shop xoay xở thế nào?", và không làm chậm mốc pilot.

## 1. Module, kit và kênh bán

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N01 | **Module CRM** (giai đoạn khách, người phụ trách, lịch sử chăm sóc) | Prototype gộp CRM vào kit Bán lẻ, nhưng chưa có dẫn chứng shop pilot cần. MVP chỉ giữ **bảng khách cơ bản** (tên, SĐT, địa chỉ, lịch sử đơn, tổng đã mua) vì đơn hàng cần. Xem PDR-001 | ≥ 3 shop pilot tự chăm khách quen bằng sheet/ghi chú riêng, hoặc yêu cầu phân loại khách. Là ứng viên số 1 sau pilot [NT §8] |
| N02 | **Module Công việc** (việc, giao người, gắn vào bản ghi) | Đội 1–5 người giao việc qua Zalo được. Thêm module là thêm thứ phải học | ≥ 3 shop pilot có ≥ 2 nhân viên và than phiền quên việc sau đơn (gọi hỏi thăm, đổi hàng) |
| N03 | **Kit Quán ăn (F&B)** và section hiệu ứng **"Từ nguyên liệu đến món"** | Ngành khác hẳn (đơn tại bàn, topping, giao nội thành). Hiệu ứng cần ảnh nguyên liệu tách nền, tốn công designer [NT §5.4] | Kit Bán lẻ đạt chỉ số pilot, và phỏng vấn ≥ 5 quán cho thấy nhu cầu website có hiệu ứng |
| N04 | **Kit Spa, Đặt lịch, kit ngành khác** | Một kit thật tốt trước. Prototype có kit Spa nhưng chưa có dẫn chứng | Như N03 |
| N05 | **Zalo Mini App** | Kênh bán thứ 2; cần website chạy tốt trước. Thủ tục duyệt Mini App thêm rủi ro tiến độ | Website pilot có đơn thật; ≥ 3 shop pilot nói khách của họ muốn đặt trong Zalo |
| N06 | **Đồng bộ sàn Shopee / TikTok Shop** | Rất tốn công (đơn, tồn kho, trạng thái hai chiều); shop chủ yếu bán trên sàn không phải phân khúc pilot (PDR-002) | ≥ 40% shop pilot có > 30% đơn từ sàn và than phiền lệch tồn kho |
| N07 | **Bảng tự tạo** (agent dựng bảng cho nhu cầu lẻ như "theo dõi nhà cung cấp") | Mở rộng bề mặt lớn, khó kiểm thử, dễ thành Odoo [NT §7, §9] | Sau pilot, khi ≥ 3 shop xin cùng loại dữ liệu ngoài kit |
| N08 | **Tên miền riêng cho website** | Tên miền con của Kitbase đủ để có đơn trong pilot | ≥ 3 shop pilot coi đây là lý do không gửi link website cho khách |

## 2. Vận hành bán hàng

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N09 | **Nhiều kho / chuyển kho** | Shop 1–10 người thường có một chỗ để hàng **(giả định)**. MVP: mỗi biến thể một số tồn, trừ khi có đơn, trả lại khi huỷ | ≥ 2 shop pilot có hơn một nơi để hàng |
| N10 | **POS bán tại quầy, chạy offline** | Phân khúc pilot bán online; POS là sân của KiotViet/Sapo | Phỏng vấn cho thấy phần lớn shop mục tiêu có cửa hàng và bán tại quầy hằng ngày |
| N11 | **Hãng vận chuyển khác GHN** (GHTK, Ahamove, Viettel Post…) | Mỗi hãng là một connector. Kiến trúc cho phép đổi hãng không sửa kit [NT §4.3]. MVP có thêm lựa chọn **shop tự giao** | ≥ 30% shop đủ điều kiện pilot từ chối vì không dùng GHN; Ahamove khi có shop giao nội thành nhiều |
| N12 | **Khuyến mãi nâng cao**: combo, mã giảm giá, mua X tặng Y, theo bậc, flash sale đếm ngược, điểm tích luỹ | MVP chỉ giảm % hoặc số tiền theo sản phẩm/danh mục/toàn shop, có thời gian. Đủ cho ví dụ chuẩn "giảm 20% giày cuối tuần" [NT §2] | ≥ 3 shop pilot xin cùng một loại khuyến mãi |
| N13 | **Hoá đơn điện tử** | Chưa rõ yêu cầu pháp lý với hộ kinh doanh ở quy mô pilot [NT §10] | Luật sư xác nhận shop mục tiêu bắt buộc phải xuất; hoặc shop pilot yêu cầu |
| N14 | **Đối soát COD chi tiết với sao kê ngân hàng** | MVP chỉ cho thấy đơn COD nào đã thu, tổng tiền chờ GHN chuyển | Shop pilot phát hiện lệch tiền mà màn hiện có không giúp tìm ra |
| N15 | **Báo cáo nâng cao, xuất Excel tuỳ chỉnh** | Agent trả lời câu hỏi số liệu thay cho báo cáo dựng sẵn; MVP có tổng quan đơn và doanh thu cơ bản | Câu hỏi số liệu agent không trả lời được lặp lại ≥ 10 lần trong pilot |
| N16 | **Nhập dữ liệu từ Haravan/Sapo/KiotViet/Shopee** | MVP nhập sản phẩm bằng dán văn bản hoặc file bảng tính qua agent | ≥ 3 shop pilot đang dùng một phần mềm cụ thể và kẹt ở bước chuyển dữ liệu |
| N17 | **Thu tiền thuê bao, gói cước, hoá đơn cho shop** | Pilot miễn phí (đề xuất, chờ duyệt). MVP chỉ đo lượng dùng và có hạn mức cứng | Trước khi mở bán sau pilot |

## 3. Agent

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N18 | **Agent nói chuyện với khách mua hàng** (chatbot trên Messenger/Zalo/website) | Rủi ro sai giá, sai cam kết với khách; agent của Kitbase làm việc cho chủ shop | Sau pilot, khi có dữ liệu agent soạn đúng ≥ 95% trên bộ eval kit |
| N19 | **Đọc hộp thư Facebook/Zalo của shop** | Cần quyền truy cập tin nhắn, rủi ro dữ liệu cá nhân cao. MVP: chủ shop **dán** đoạn chat, agent soạn đơn nháp | Dán tay là chỗ tốn thời gian nhất trong pilot (đo được) |
| N20 | **Agent tự chạy không cần duyệt** (kể cả ghi "an toàn", việc theo lịch) | Nguyên tắc an toàn hơn nhanh; chưa đo được độ chính xác | Bản nháp loại đó được duyệt không sửa ≥ 95% qua ≥ 200 lần trong pilot |
| N21 | **Soạn luật tự động tuỳ ý** (từ câu nói hoặc khung soạn luật), sự kiện theo lịch | MVP chỉ có **tự động hoá mẫu của kit**: bật/tắt, sửa tham số. Luật mẫu của prototype phần lớn cần CRM/Công việc (đã cắt) | ≥ 3 shop pilot muốn tự động hoá mà mẫu không có |
| N22 | **Agent đọc ảnh để tạo sản phẩm**; tách nền, đồng bộ tông ảnh | Tốn chi phí, khó đo chất lượng. MVP: ảnh sản phẩm tải lên được dùng như hiện có | Nhập sản phẩm là bước gây bỏ cuộc lớn nhất khi onboarding |
| N23 | **Nhiều nhà cung cấp LLM** | Một nhà cung cấp mạnh để đi nhanh; giữ định dạng trung lập để đổi sau [NT §4.4] | Chi phí hoặc độ trễ vượt ngưỡng ở `prd-mvp.md` §9, hoặc nhà cung cấp gặp sự cố kéo dài |
| N24 | **MCP server / API mở cho agent và hệ thống ngoài** | Chưa có người dùng cần; thêm bề mặt bảo mật | Có đối tác hoặc shop cụ thể cần tích hợp |
| N25 | **Nhập bằng giọng nói** | Chưa có dẫn chứng | Phỏng vấn cho thấy chủ shop thường nhắn thoại khi làm việc |

## 4. Nền tảng, bề mặt, thị trường

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N26 | **SDK module, marketplace kit cho đối tác/agency** | Làm xong ba lần mới trừu tượng hoá [NT §8] | Đã có ≥ 2 kit và ≥ 2 module ngoài Bán lẻ chạy thật |
| N27 | **Vai trò, quyền tuỳ chỉnh** | MVP có 2 vai trò cố định: Chủ shop, Nhân viên | Shop pilot cần chia quyền mà 2 vai trò không đáp ứng |
| N28 | **Tuỳ biến website ngoài khung** (sửa vùng khoá: giỏ hàng, checkout, khối giá + nút mua) | Đẹp nhờ giới hạn; vùng khoá do đội thiết kế [NT §5.3] | Không xem xét lại trong năm 1 |
| N29 | **Giao diện tiếng Anh**, đa ngôn ngữ cho website | Người dùng là shop Việt bán cho khách Việt | Có shop bán cho khách nước ngoài, hoặc mở thị trường khác |
| N30 | **App di động gốc** (iOS/Android) | Admin và agent phải dùng tốt trên **trình duyệt điện thoại**; app gốc tốn gấp đôi công | Thông báo đẩy/ dùng offline thành lý do bỏ cuộc trong pilot |
| N31 | **Nhiều workspace trên một tài khoản** như tính năng chính thức | Kiến trúc hỗ trợ, nhưng pilot chỉ cần 1 shop/1 workspace | Có shop pilot có 2 doanh nghiệp tách biệt |
