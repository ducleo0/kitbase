# Kitbase: kiến trúc nền tảng (brainstorm)

> Tên tạm **Kitbase** (trước đây “Quầy Studio”): kit = App Kit theo ngành, base = nền tảng chung.

> Trạng thái: **brainstorm, chưa chốt**. Ghi lại từ các buổi trao đổi ngày 21–22/10/2026.
> Prototype đi kèm: xem [README.md](README.md).

---

## 1. Concept một câu

Chủ doanh nghiệp nhỏ không biết kỹ thuật vẫn dựng và vận hành được ứng dụng cho việc kinh doanh của mình, chỉ bằng cách chat. Agent làm việc trên dữ liệu có cấu trúc, còn giao diện quản trị và website tự sinh ra từ dữ liệu đó.

Ba phần người dùng nhìn thấy:

| Phần | Vai trò |
|---|---|
| **Agent** | Cửa chính: nhận yêu cầu bằng tiếng Việt, soạn thay đổi để duyệt |
| **Admin** | Một SaaS quản lý thật: đơn hàng, sản phẩm, khách hàng, công việc… Dùng tay vẫn được |
| **Bề mặt bán hàng** | Website, sau này có thêm Zalo Mini App, dựng từ dữ liệu và App Kit |

## 2. Người dùng và vấn đề (v1)

- Chủ shop hoặc doanh nghiệp nhỏ, đội 1–5 người. Hiện quản lý bằng Excel, ghi chú Zalo hoặc nhớ trong đầu.
- Họ biết rõ mình muốn gì ("giảm 20% giày cuối tuần") nhưng không muốn học công cụ kéo thả.
- Vấn đề không nằm ở chỗ dựng web, mà ở **vận hành hằng ngày**: giá, khuyến mãi, đơn, giao hàng, chăm sóc khách.

## 3. Nguyên tắc thiết kế (không thoả hiệp)

1. **Chat là cửa chính nhưng không phải cửa duy nhất.** Bảng dữ liệu và admin luôn hiện ra, là nguồn sự thật.
2. **Agent không viết code.** Agent chỉ đề xuất các thao tác có cấu trúc.
3. **Mọi thay đổi đều qua bước nháp → duyệt.** Bản nháp hiện ngay trên admin và website. Có hoàn tác.
4. **Thao tác gọi dịch vụ bên ngoài (tạo vận đơn, gửi ZNS) phải được cảnh báo là không hoàn tác được** trước khi duyệt.
5. **Đẹp nhờ giới hạn.** Agent cấu hình trong khung designer đã đặt sẵn, không tự thiết kế.

## 4. Kiến trúc: nền tảng và App Kit

```
NỀN TẢNG (không biết gì về ngành nghề)
 ├─ Dữ liệu: bảng, quan hệ, trường có kiểu, các kiểu xem (bảng, kanban, lịch, form, dashboard)
 ├─ Lớp lệnh: kiểm tra hợp lệ, phân quyền, nháp/duyệt, nhật ký, hoàn tác
 ├─ Logic: máy trạng thái, luật, tự động hoá, hàm viết sẵn chạy trong sandbox
 ├─ Sự kiện + connector: GHN, ZNS, VietQR…
 ├─ Bề mặt hiển thị: admin, website, Zalo Mini App, cổng cho khách
 └─ Agent: kho kỹ năng, bộ ghép ngữ cảnh

APP KIT = một bộ module được tuyển chọn và cấu hình sẵn
 ├─ Bán lẻ    = Danh mục + Đơn hàng + Giao hàng + Khuyến mãi + Website
 ├─ CRM       = Giai đoạn khách + Người phụ trách + Lịch sử chăm sóc
 └─ Công việc = Việc + Giao người + Gắn vào bất kỳ bản ghi nào
```

### 4.1 Lớp lệnh là xương sống

Mọi thay đổi, dù đến từ agent, thao tác tay trên admin, khách đặt hàng trên website, webhook của GHN hay API bên ngoài, **đều đi qua cùng một cửa**:

```
Agent ─────┐
Admin ─────┤
Website ───┼─▶ LỆNH ─▶ Dữ liệu + Luật + Máy trạng thái ─▶ Sự kiện ─▶ connector / tự động hoá / website
Webhook ───┤   (kiểm tra, phân quyền, nháp/duyệt, nhật ký)
API ───────┘
```

Lợi ích:
- Logic chỉ viết một lần.
- Agent không lách được luật. Ví dụ agent đề xuất huỷ một đơn đã giao xong thì lớp lệnh chặn lại và ghi rõ lý do.
- Có một nhật ký duy nhất ghi rõ ai làm gì, lúc nào: "agent đổi giá lúc 9:02, chị Lan duyệt".

### 4.2 Logic: khai báo là chính, code khi thật cần

- **Khoảng 80% viết dạng khai báo:** máy trạng thái đơn, luật khuyến mãi, tự động hoá kiểu "khi A thì B".
- **20% còn lại cần code thật** (tính giá phức tạp, tính hoa hồng). Code này do **người làm kit viết**, chạy trong sandbox. Agent không bao giờ viết code logic.

### 4.3 Connector

Tách rõ hai khái niệm:
- **Kit** quyết định doanh nghiệp *làm gì*.
- **Connector** quyết định doanh nghiệp *làm việc với ai*.

Kit chỉ khai báo "cần một đơn vị giao hàng", chủ shop tự chọn GHN hay GHTK.

Mỗi connector gồm 4 phần: **xác thực**, **hành động gọi ra** (tạo vận đơn, tính phí, huỷ), **sự kiện gọi vào** (webhook), **bảng quy đổi** trạng thái của hãng về trạng thái chuẩn của kit.

Webhook gọi vào phải có đủ: kiểm tra chữ ký, chống xử lý trùng (idempotency), hàng đợi thử lại, nơi giữ request lỗi, nhật ký cho chủ shop xem. Prototype đã giả lập đủ chuỗi này cho GHN.

**Máy trạng thái đơn chuẩn là hợp đồng giữa các bên.** Connector chỉ "dịch" trạng thái của hãng sang đó, nên đổi hãng không phải sửa automation hay prompt của agent.

Thứ tự ưu tiên ở Việt Nam:
1. GHN hoặc GHTK, thêm Ahamove cho giao nội thành
2. VietQR qua PayOS hoặc SePay, cộng màn đối soát COD
3. Zalo ZNS
4. Để sau: đồng bộ Shopee/TikTok Shop, hoá đơn điện tử

### 4.4 Agent

**Agent biết gì từ module.** Mỗi module khai báo cho agent 6 thứ, nền tảng ghép lại theo các module đang cài:

| Module khai báo | Ví dụ (module Bán hàng) | Trong prototype |
|---|---|---|
| Mô tả dữ liệu | Bảng sản phẩm, biến thể; giá nằm ở biến thể; enum trạng thái | `RULE_RETAIL` + `SCHEMA` |
| Công cụ / thao tác | `confirm_order`, `create_shipment`, kèm schema đầu vào và mức rủi ro | Phần ACTIONS trong prompt |
| Sự kiện, điều kiện, hành động cho luật | `order.delivered`, `contact.retail.spent`, `tasks.create` | `rulesAutomationText()` |
| Hướng dẫn nghiệp vụ (playbook) | "Xả hàng" nghĩa là gì; giá làm tròn 1.000đ | Một phần trong `RULE_RETAIL` |
| Bộ cung cấp ngữ cảnh | Đơn đang chọn, kết quả kiểm tra website | `stateBlock()` |
| Giới hạn | Không đổi trạng thái đơn sau khi đã có vận đơn; tạo vận đơn tốn phí | Lớp lệnh chặn + cảnh báo |

Thêm module thì agent có thêm kỹ năng, gỡ module thì kỹ năng đó biến mất. Không phải sửa agent.

**Cách thêm công cụ cho agent.** Có 3 nguồn:
- **Thao tác của module:** ghi dữ liệu, luôn tạo bản nháp chờ duyệt.
- **Công cụ của connector:** tra phí GHN, gửi ZNS, kiểm tra tiền về tài khoản.
- **Công cụ của nền tảng:** tìm bản ghi, thống kê doanh thu, chạy thử luật, kiểm tra website.

Mỗi công cụ được khai báo trong manifest: tên, mô tả, schema đầu vào/đầu ra, **mức rủi ro** (đọc / ghi / gọi ra ngoài), quyền cần có, và nơi thực thi (lệnh của nền tảng, connector, hoặc hàm trong sandbox của kit).
- Công cụ **đọc**: agent tự gọi, không cần duyệt.
- Công cụ **ghi**: luôn ra bản nháp.
- Công cụ **gọi ra ngoài**: có cảnh báo, không hoàn tác được.

Nên chuẩn hoá theo **MCP** theo cả hai chiều:
- Kitbase dùng được connector có sẵn dưới dạng MCP server (Google Sheets, sàn TMĐT…), luôn bọc qua phân quyền và bước duyệt.
- Kitbase tự mở một MCP server, để agent bên ngoài (ví dụ Claude trên máy chủ shop) vận hành được doanh nghiệp, vẫn qua cùng lớp lệnh.

*Prototype đang đơn giản hoá:* đưa toàn bộ dữ liệu vào prompt và nhận một lần JSON các thao tác. Bản thật nên chạy **vòng gọi công cụ**: agent dùng công cụ đọc để truy vấn đúng phần cần thiết, rồi mới đề xuất thao tác ghi. Cách này cũng giải quyết luôn vấn đề ngữ cảnh phình to khi có nhiều module.

**Kết nối nhiều LLM.** Được, nếu thiết kế một **lớp cổng LLM (LLM gateway)** đứng giữa agent và model:
- Công cụ và prompt viết theo module, ở định dạng trung lập (JSON schema, tương thích MCP). Cổng dịch sang định dạng gọi công cụ của từng nhà cung cấp.
- **Chọn model theo việc:**
  - Model nhanh, rẻ: phân loại tin nhắn, trả lời câu hỏi số liệu, trích xuất thông tin.
  - Model mạnh: lập kế hoạch nhiều bước, onboarding, soạn luật.
  - Model đọc ảnh: ảnh sản phẩm.
  - Tách nền ảnh: dùng công cụ chuyên dụng, không cần LLM.
- **Bộ eval của từng kit là cửa kiểm duyệt khi đổi hoặc nâng model.** Model mới phải qua eval mới được bật.
- **Model nào cũng chạy qua cùng lớp lệnh, kiểm tra hợp lệ và nháp/duyệt**, nên đổi model không làm mất các lớp an toàn.
- Cần thêm: dự phòng khi nhà cung cấp gặp sự cố, theo dõi chi phí theo workspace, che dữ liệu cá nhân trước khi gửi ra ngoài, và cân nhắc yêu cầu về bảo vệ dữ liệu cá nhân tại Việt Nam (Nghị định 13/2023).
- **Khuyến nghị:** giai đoạn đầu dùng một nhà cung cấp mạnh để đi nhanh, nhưng **giữ sẵn lớp cổng và định dạng trung lập** ngay từ đầu. Chỉ thêm nhà cung cấp thứ hai khi chi phí hoặc độ trễ đòi hỏi. Không nên làm nhiều LLM ngay từ ngày đầu.

**Phân mức rủi ro:** đọc thì agent tự chạy; ghi thì cần duyệt; thao tác tốn tiền hoặc không đảo ngược được thì có cảnh báo riêng.

### 4.5 Luật tự động (đã có trong prototype v4)

**Luật là dữ liệu, không phải code:** `khi <sự kiện> + nếu <điều kiện> → thì <hành động>`.

```json
{ "name": "Khách VIP đặt đơn → gọi cảm ơn",
  "when": "order.created",
  "if":   [{ "field": "contact.crm.stage", "op": "=", "value": "vip" }],
  "then": [{ "action": "tasks.create", "title": "Gọi cảm ơn {contact.name} · đơn {order.id}", "assignee": "m1", "due_days": 0, "link": "order" }] }
```

- **Sự kiện, trường điều kiện và hành động do module khai báo.** Ví dụ Bán hàng phát `order.delivered`, CRM cung cấp `crm.set_stage`. Luật nối các module với nhau, nên Bán hàng không cần biết CRM có tồn tại hay không.
- **Ba nguồn luật:**
  - Luật mẫu của kit: tự thêm khi đủ module; chỉ bật/tắt hoặc sửa tham số, không xoá được.
  - Agent tạo từ câu nói.
  - User tự tạo trong khung soạn luật.
- **Khi thêm một luật:**
  1. Kiểm tra: sự kiện, trường, hành động có tồn tại và đúng module đã cài không.
  2. Chặn vòng lặp tĩnh: lần theo các cạnh "hành động phát sự kiện → luật nghe sự kiện đó".
  3. Chạy thử trên dữ liệu 7 ngày qua.
  4. Duyệt.
- **Khi chạy:**
  - Mỗi lệnh áp dụng xong thì phát sự kiện.
  - Luật khớp sẽ biến hành động thành **lệnh mới**, đi qua cùng lớp lệnh (kiểm tra, nhật ký, hoàn tác).
  - Chuỗi luật kích hoạt nhau tối đa 3 tầng. Mỗi cặp (luật, bản ghi) chỉ chạy một lần cho mỗi sự kiện.
  - Luật tự tạm dừng khi thiếu module.
  - Kết quả của luật hiện ngay trong bản nháp: duyệt sửa tồn kho là thấy trước việc "nhập hàng" sẽ được tạo.
- **Ranh giới:** luật chỉ nối những gì module đã có. Cần logic mới thật sự (ví dụ công thức tính điểm tích luỹ riêng) thì đó là việc của module, viết bằng code trong sandbox.
- **Chưa làm trong prototype:** sự kiện theo lịch (8h sáng mỗi ngày), giới hạn số lần chạy mỗi ngày, hàng đợi thử lại khi hành động gọi ra ngoài lỗi.

## 5. App Kit

### 5.1 Kit và module

- **Module là khối chức năng làm đúng một việc và tự đủ.** Mỗi module mang theo đủ bộ: bảng, logic, màn hình, sự kiện phát ra, thao tác và kỹ năng cho agent, luật kiểm tra. Module có thể phụ thuộc module khác, ví dụ Giao hàng cần Đơn hàng.
- **Kit là bộ module tuyển chọn sẵn cho một ngành, cộng phần cấu hình.** Kit gồm: tên gọi theo ngành, cấu hình module, luật mẫu, section website, dữ liệu mẫu, câu hỏi onboarding. Kit gần như không có bảng riêng. Cài kit thực chất là cài các module bên dưới, rồi áp cấu hình.

| | Module | Kit |
|---|---|---|
| Ví dụ | Danh mục, Đơn hàng, Giao hàng, Khuyến mãi, Website, CRM, Công việc, Đặt lịch, Kho | Bán lẻ online, Spa & làm đẹp, Quán ăn & đồ uống |
| Ai làm | Đội nền tảng, đối tác kỹ thuật | Người hiểu ngành, designer, agency; có thể không cần code |
| User gặp ở đâu | Tab cài thêm lẻ | Lúc onboarding: "Bạn kinh doanh gì?" |

**Cùng một module, kit khác nhau cấu hình khác nhau.** Ví dụ module Đặt lịch:
- Kit Spa: dịch vụ 60–90 phút, kỹ thuật viên, gói liệu trình nhiều buổi.
- Kit Phòng khám: bác sĩ, phòng, lịch tái khám.
- Kit Studio ảnh: buổi chụp, nhiếp ảnh gia, việc hậu kỳ (dùng thêm module Công việc).

Module Danh mục + Đơn hàng cũng vậy: trong kit Quán ăn, danh mục gọi là "Thực đơn", biến thể là size/topping, đơn có loại tại bàn / mang về / giao.

```yaml
kit: ban-le@1.0
modules: [catalog, orders, shipping, promotions, storefront]
data:
  products: { fields: {...}, variants: [size, mau] }
rules:
  order_flow: moi → da_xac_nhan → cho_lay_hang → dang_giao → thanh_cong | hoan_hang | huy
  automations: ["order.thanh_cong → crm: nâng giai đoạn khách (nếu có CRM)"]
admin:
  screens: [dashboard, orders_board, product_editor]
storefront:
  tokens: { mood, accent, font_pair }          # hệ thống tự suy ra phần còn lại
  sections: [hero.split, product_grid, combo_strip, fnb.tu_nguyen_lieu_den_mon, ...]
  locked: [cart, checkout, product.buy_box]     # agent không được động vào
agent:
  tools: [create_flash_sale, restock, bulk_price_update]
  playbooks: "Khi chủ shop nói 'xả hàng' thì …"
slots:
  shipping: required
  payment: optional
extends:
  customers: { retail.orders: calc, retail.spent: calc }
seed: …
```

### 5.2 Ba tầng bảo vệ để build đúng

1. **Kiểu dữ liệu (chặn từ đầu).** Mỗi section khai báo nó cần dữ liệu gì, setting nào là enum, chữ tối đa bao nhiêu ký tự.
2. **Design linter (chặn khi lưu).** Tương phản màu, thứ tự khối, độ dài tiêu đề, sản phẩm thiếu giá, combo có món đã ẩn… Mục nào sửa tự động được thì có nút sửa.
3. **Kiểm tra lúc render (chặn trước khi publish).** Chụp trang ở cỡ điện thoại và máy tính, chạy axe và Lighthouse, có thể thêm một model nhìn ảnh để chấm.

Cộng thêm **bộ eval cho mỗi kit**: khoảng 50 câu yêu cầu mẫu kèm kết quả mong đợi, chạy lại mỗi lần sửa kit hoặc đổi model.

### 5.3 Đẹp: phần nhiều nằm ở dữ liệu

- **Token nhiều tầng.** Chủ shop chỉ chọn mood, 1 màu nhấn và 1 cặp font. Hệ thống tự sinh dải màu và thang chữ.
- **Mỗi section có vài biến thể do designer làm sẵn**, nên tổ hợp nào cũng ổn.
- **Pipeline xử lý ảnh** (tách nền, đưa về cùng tông, cảnh báo ảnh mờ) đáng đầu tư hơn thêm template.
- **Vùng khoá và vùng mở.** Giỏ hàng, checkout, khối giá + nút mua do mình thiết kế chuẩn. Agent chỉ được tự do ở trang chủ, landing page và banner.

### 5.4 Section có hiệu ứng (bài học từ demo F&B)

- **Agent chỉ chọn vai trò** cho nguyên liệu (nước dùng, thịt, rau, ăn kèm…). **Kit quyết định vị trí và chuyển động.** Thêm 3 hay 12 lát hành thì vẫn đẹp.
- Có 4 mức: animation 2D → chạy theo cuộn trang → video AI → 3D. **Nên làm mức 1 và 2 trước.**
- Bắt buộc có bản tĩnh cho người bật giảm chuyển động, và giới hạn số mảnh để giữ 60 khung hình/giây.
- Phần khó nhất là **ảnh nguyên liệu thật**: phải tách nền và chỉnh cùng tông.

## 6. Nhiều app, nhiều doanh nghiệp

```
Tài khoản (người dùng)
 └─ Workspace = một doanh nghiệp (dữ liệu tách biệt, thương hiệu riêng, thanh toán riêng, thành viên riêng)
     ├─ Thực thể dùng chung: Khách hàng · Thành viên · Sản phẩm/Dịch vụ · Tệp
     ├─ App đã cài: Bán lẻ, CRM, Công việc…
     ├─ Bảng tự tạo (agent dựng cho nhu cầu lẻ)
     └─ Connector, bộ màu thương hiệu, vai trò và quyền
```

| Tình huống | Cách xử lý |
|---|---|
| Một người có 2 doanh nghiệp (shop chạy bộ + spa) | **2 workspace**, tách hẳn dữ liệu, thương hiệu, nhân viên, hoá đơn |
| Một doanh nghiệp muốn bán hàng + CRM + công việc | **1 workspace, 3 app**, dùng chung bảng Khách hàng |

Các nguyên tắc khi một workspace có nhiều app:
- **Khách hàng là bảng chung của workspace.** Đơn hàng và CRM trỏ vào cùng một khách, không có hai danh sách lệch nhau.
- **App thêm trường vào bảng chung, có tên app phía trước:** `crm.stage`, `crm.owner`. Số liệu do app khác tính ra thì chỉ đọc, ví dụ `retail.spent`.
- **Việc liên kết được với bất kỳ bản ghi nào:** `orders:o9`, `customers:kh3`, `products:p4`.
- **Sự kiện chạy xuyên app.** Ví dụ khi đơn giao thành công thì CRM nâng giai đoạn khách, Công việc tạo việc "gọi hỏi thăm".
- **Bản gốc của kit tách khỏi phần workspace tự chỉnh.** Phần tự chỉnh nằm ở lớp riêng chồng lên trên, nên kit lên phiên bản mới không ghi đè chỉnh sửa của user.

## 7. Onboarding: bắt đầu từ kit qua một cuộc trò chuyện

**Kết luận: nên bắt đầu từ kit.** Trang trắng vẫn có, dành cho người dùng thành thạo.

Lý do:
1. Người không biết kỹ thuật không đánh giá được cấu trúc dữ liệu.
2. Kit đóng gói kinh nghiệm ngành mà agent không tự nghĩ ra đáng tin được: luật giá, máy trạng thái, bảng quy đổi trạng thái, luật kiểm tra.
3. User thấy giá trị ngay vì mở ra là có app chạy được.
4. Sửa lỗi một lần là xong cho mọi workspace dùng kit đó.

Cuộc onboarding có thể như sau:

> **Agent:** Bạn kinh doanh gì?
> **User:** Bán đồ chạy bộ online, có 2 nhân viên chốt đơn qua Zalo.
> **Agent:** Mình đề xuất kit Bán lẻ và module Khách hàng. Có 2 nhân viên nên mình bật thêm phân quyền: nhân viên được xác nhận đơn nhưng không được sửa giá.

**Ba mức linh hoạt.** Agent luôn ưu tiên mức cao nhất đáp ứng được nhu cầu:

| Mức | Là gì | Ví dụ |
|---|---|---|
| Kit | Gói module đã tuyển chọn | Bán lẻ |
| Module | Khối có logic, ghép thêm được | Thêm CRM vào shop |
| Bảng tự tạo | Chỉ có dữ liệu, kiểu xem chung, tự động hoá đơn giản | "Theo dõi nhà cung cấp" |

## 8. Lộ trình đề xuất

1. **Bây giờ:** làm kit Bán lẻ thật tốt, nhưng giữ ranh giới nền tảng / kit ngay trong code. Phần chung không được nhắc tới "đơn hàng" hay "GHN".
2. **Kit thứ 2: CRM-lite.** Đây là nhu cầu sát nhất của chính các shop. Kit này kiểm chứng: bảng khách dùng chung, sự kiện xuyên app, agent chạy qua nhiều app.
3. **Kit thứ 3: Công việc.** Kiểm chứng việc liên kết tới bất kỳ bản ghi nào.
4. **Sau đó mới tách framework kit** cho bên thứ ba. Nguyên tắc: làm xong ba lần mới trừu tượng hoá.
5. Kênh bán thứ 2: **Zalo Mini App**, dùng chung dữ liệu với website.

**Phạm vi v1:**
- 1 kit Bán lẻ, có biến thể sản phẩm
- GHN
- VietQR/PayOS
- ZNS
- Admin: 3 màn làm tay, còn lại tự sinh
- Lớp lệnh + nhật ký làm chắc ngay từ đầu

## 9. Rủi ro và bẫy

| Rủi ro | Cách giảm |
|---|---|
| Phạm vi phình thành cỡ Haravan/Sapo | Giữ phạm vi v1 như trên, chờ khoảng 10 shop dùng thật rồi mới mở rộng |
| Thành Odoo: quá nhiều module, user lạc | Kit tuyển chọn sẵn, onboarding qua chat, ẩn module không dùng |
| Agent sửa sai gây mất tiền thật | Nháp/duyệt, hoàn tác, cảnh báo thao tác không đảo ngược được, phân quyền |
| Ngữ cảnh của agent phình to khi nhiều app | Chỉ lấy dữ liệu liên quan theo câu hỏi, nạp kỹ năng theo app |
| Đua tính năng admin với đối thủ | Admin chỉ cần "đủ tốt"; khác biệt nằm ở agent + nháp/duyệt + kit |
| Shop nhỏ chưa chắc cần website | Kiểm chứng sớm; giá trị chính là vận hành, website là một kênh |
| Kit lên phiên bản mới phá chỉnh sửa của user | Tách bản gốc kit khỏi lớp tự chỉnh, có công cụ chuyển đổi dữ liệu (migration) |

## 10. Câu hỏi còn mở

- [ ] Định giá: theo workspace, theo app đã cài, hay theo lượt dùng agent?
- [ ] Phân quyền chi tiết: nhân viên được duyệt những loại thay đổi nào của agent?
- [ ] Bảng tự tạo có được gắn logic không, hay chỉ dữ liệu + tự động hoá đơn giản?
- [ ] Marketplace kit cho designer/agency: khi nào mở, kiểm duyệt thế nào?
- [ ] Hoá đơn điện tử: làm trong v1 hay để sau? Cần kiểm tra yêu cầu pháp lý với hộ kinh doanh.
- [ ] Kiểm chứng với 5–10 shop thật: họ dùng agent để vận hành hay để dựng web nhiều hơn?
