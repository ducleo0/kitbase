# Kitbase · Tầm nhìn sản phẩm

> Trạng thái: **đã duyệt (23/10/2026)**; **sửa 22/12/2026 theo PDR-005 (tự host thay SaaS), product owner duyệt 22/12/2026** · PM · 22/12/2026
> Nguồn: `docs/research/kien-truc-nen-tang.md` (gọi tắt **[NT]**), `docs/research/ke-hoach-xay-dung.md` (**[KH]**).
> Chưa phỏng vấn shop thật nào. Mọi nhận định về nhu cầu không có nguồn đều đánh dấu **(giả định)** và được kiểm chứng trong pilot.

## 1. Một câu

Chủ shop nhỏ không rành kỹ thuật vẫn vận hành được việc bán hàng hằng ngày chỉ bằng cách nhắn cho agent; agent soạn thay đổi trên dữ liệu có cấu trúc, chủ shop duyệt, còn admin và website tự sinh ra từ chính dữ liệu đó. [NT §1]

## 1b. Cách giao sản phẩm: khách tự host (từ 22/12/2026)

Kitbase **không** là dịch vụ SaaS do đội Kitbase vận hành. Khách cài Kitbase lên máy chủ của mình (hoặc có người cài hộ) và giữ toàn bộ dữ liệu. Một bản cài vẫn chia nhiều workspace như cũ (PDR-005).

- **Người dùng hằng ngày** vẫn là chủ shop và nhân viên (§2), không phải người cài.
- **Người cài** là người biết dùng máy chủ Linux cơ bản: mình cài hộ, đội IT hoặc đối tác của khách (giả định, `roadmap.md` Q1). Chủ shop không phải tự cài.
- Vì khách tự vận hành, **cài đặt, cập nhật phiên bản, sao lưu, cấu hình email và khoá LLM** là một phần của sản phẩm, không phải việc nội bộ của đội.

## 2. Người dùng

**Chủ shop bán lẻ online ở Việt Nam, đội 1–10 người**, bán qua Facebook, Zalo, có thể có Shopee, và muốn có website riêng. [NT §2, pm.md]

- Hiện quản lý bằng Excel/Google Sheets, ghi chú Zalo hoặc nhớ trong đầu. [NT §2]
- Biết rõ mình muốn gì ("giảm 20% giày cuối tuần") nhưng không muốn học công cụ kéo thả. [NT §2]
- Dùng điện thoại nhiều hơn máy tính, làm việc vào buổi tối, ít thời gian **(giả định)**.
- Có thể có 1–3 nhân viên chốt đơn qua chat, cần phân việc nhưng không muốn họ sửa giá **(giả định, ví dụ từ [NT §7])**.

## 3. Vấn đề

Vấn đề chính **không nằm ở chỗ dựng web, mà ở vận hành hằng ngày**: giá, khuyến mãi, đơn, giao hàng, chăm sóc khách. [NT §2]

Cụ thể hơn (đều là **giả định** cần kiểm chứng):
- Đơn đến rải rác từ nhiều kênh chat, chép tay sang sheet rồi sang trang hãng vận chuyển: mất thời gian, dễ sai địa chỉ, sai số tiền COD.
- Không biết chắc đơn nào đã giao, tiền COD nào đã về.
- Muốn chạy khuyến mãi hay đổi giá hàng loạt nhưng mỗi lần phải sửa nhiều chỗ.
- Thử phần mềm quản lý bán hàng nhưng thấy nhiều màn hình, nhiều thuật ngữ, bỏ giữa chừng.

## 4. Sản phẩm

| Phần | Vai trò |
|---|---|
| **Agent** | Cửa chính. Nhận yêu cầu tiếng Việt, tự đọc dữ liệu để trả lời, và soạn **bản nháp** cho mọi thay đổi để chủ shop duyệt |
| **Admin** | Một phần mềm quản lý thật (đơn hàng, sản phẩm, khách). Làm tay vẫn được; là nguồn sự thật |
| **Website** | Kênh bán dựng từ dữ liệu và App Kit; đẹp nhờ giới hạn, agent chỉ cấu hình trong khung có sẵn |

Ba ý tạo nên sản phẩm:
1. **Agent-first nhưng không agent-only.** Chat là cửa chính, không phải cửa duy nhất. Mọi thay đổi đi qua Lớp lệnh: nháp → duyệt → nhật ký → hoàn tác. Thao tác gọi ra ngoài (tạo vận đơn, gửi ZNS) được cảnh báo là không hoàn tác được. [NT §3]
2. **Dữ liệu có cấu trúc là trung tâm.** Agent không viết code; admin và website sinh ra từ dữ liệu, nên một thay đổi hiện đúng ở mọi nơi. [NT §1, §3]
3. **App Kit theo ngành.** Kit đóng gói kinh nghiệm ngành mà agent không tự nghĩ ra đáng tin được: máy trạng thái đơn, luật giá, bảng quy đổi trạng thái hãng vận chuyển, luật kiểm tra. Mở ra là có app chạy được. Kit ngành đầu tiên chọn sau khi xây lõi (PDR-004, 24/10/2026); **đã chọn 24/12/2026: Quản lý bán hàng (K01)** (`roadmap.md` R7). [NT §5, §7]

## 5. Vì sao Kitbase có thể thắng

| Đang dùng | Họ giỏi ở | Chỗ hở Kitbase nhắm vào |
|---|---|---|
| **Facebook/Zalo + sheet** | Miễn phí, quen tay, không phải học | Chép tay nhiều lần, dễ sai, không có một nguồn sự thật, không tự động báo khách **(giả định)** |
| **Haravan / Sapo / KiotViet** | Nhiều tính năng, nhiều tích hợp, thương hiệu lâu năm | Phải học nhiều màn hình và tự cấu hình; khó với người không rành kỹ thuật **(giả định)** |
| **Trang shop trên Shopee** | Có sẵn lượng khách, có sẵn thanh toán và vận chuyển | Phí sàn, không sở hữu khách, không có thương hiệu riêng **(giả định)** |
| **Phần mềm thuê bao trên mây** (nói chung) | Không phải cài, không phải lo máy chủ | Dữ liệu khách nằm ở máy của bên khác; phí thuê bao hằng tháng. Kitbase tự host thì dữ liệu nằm trên máy của khách **(giả định: có khách coi trọng điều này, chưa kiểm)** |

Kitbase **không** thắng bằng số tính năng. Admin chỉ cần "đủ tốt". [NT §9] Lợi thế dự kiến:
- **Dựng shop bằng một cuộc trò chuyện**, không cần học công cụ. [NT §7]
- **Agent làm thay việc nhiều bước** (nhập đơn từ tin nhắn, đổi giá hàng loạt, tạo vận đơn) mà vẫn an toàn nhờ nháp/duyệt, hoàn tác và phân quyền. [NT §3, §4.1]
- **Kit đúng ngành**, nên thứ chủ shop thấy là thuật ngữ và quy trình của họ.

Đối thủ cũng có thể gắn thêm khung chat AI. Thứ khó sao chép là **lớp lệnh có nháp/duyệt bên dưới mọi thao tác** và **kit đóng gói sẵn**, không phải khung chat. Đây là giả thuyết chiến lược, cần pilot chứng minh.

## 6. Hướng đi 3 năm

| Khi nào | Trọng tâm |
|---|---|
| **Năm 1** | Sửa 22/12/2026: lõi + kit "Khởi đầu" **cài được và dùng được hằng ngày** (M1), giữ được dữ liệu thật (M2), có agent (M3); giao vài khách tự host đầu tiên; chọn kit ngành đầu tiên. Ranh giới nền tảng / kit giữ ngay trong sản phẩm |
| **Năm 2** | Module CRM-lite và Công việc dùng chung bảng khách; kênh bán thứ 2 (Zalo Mini App); kit ngành thứ 2 (Quán ăn hoặc Spa, chọn theo dữ liệu) [NT §8] |
| **Năm 3** | Mở cho đối tác/agency làm kit và module; agent bên ngoài vận hành được shop qua cùng lớp lệnh [NT §4.4, §8] |

Nguyên tắc: **làm xong ba lần mới trừu tượng hoá** cho bên thứ ba. [NT §8]

## 7. Nguyên tắc đánh đổi

Khi hai lựa chọn mâu thuẫn, chọn theo thứ tự ưu tiên dưới đây:

1. **An toàn hơn nhanh.** Không thay đổi nào của agent được áp dụng khi chủ shop chưa duyệt. Thà thêm một bước duyệt còn hơn mất tiền thật.
2. **Vận hành trước, website sau.** Website là một kênh; giá trị chính là vận hành đơn hằng ngày. [NT §9]
3. **Cắt trước, thêm khi có dẫn chứng.** Không làm vì "đối thủ có". Thứ bị cắt ghi vào `non-goals.md` kèm điều kiện xem xét lại.
4. **Một kit thật tốt trước nhiều kit.** Nhưng phần chung không được biết gì về "đơn hàng" hay "GHN". [NT §8]
5. **Ngôn ngữ của chủ shop.** Tiếng Việt, đúng thuật ngữ ngành, không thuật ngữ kỹ thuật.
6. **Dùng được trên điện thoại** cho mọi việc hằng ngày của chủ shop.
7. **Nhẹ và dễ cài.** Một bản cài chạy được trên một máy chủ nhỏ; cài, cập nhật, sao lưu làm theo hướng dẫn mà không cần dev. Tính năng làm việc cài đặt khó hơn phải có lý do rõ. (Thay "chi phí mỗi shop trong ngưỡng" của bản SaaS, 22/12/2026.)
8. **Đẹp nhờ giới hạn.** Agent chọn trong khung designer đặt sẵn, không tự thiết kế. [NT §3]

## 8. Không phải là

- Không phải trình dựng web kéo thả.
- Không phải ERP nhiều module như Odoo; module không dùng thì ẩn. [NT §9]
- Không phải chatbot trả lời khách mua hàng. Agent làm việc cho **chủ shop**, không nói chuyện với khách.
- Không phải dịch vụ SaaS do Kitbase vận hành: không đăng ký công khai, không gói cước trong phần mềm, không trang quản trị nhiều khách (PDR-005, N51–N54).
