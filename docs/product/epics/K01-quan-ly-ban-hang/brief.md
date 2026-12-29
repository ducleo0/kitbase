# K01 · Kit "Quản lý bán hàng"

> Trạng thái: **spec đã duyệt** (product owner, 24/12/2026, trong chat; Q1–Q9 theo đề xuất) · PM · 24/12/2026 · Nguồn: `origin/main` tại `cdcc100`.
> Quyết định gốc: product owner chọn **quản lý bán hàng cho shop nhỏ Việt Nam** làm kit ngành đầu tiên (chat 24/12/2026), tham khảo mô hình dữ liệu và nghiệp vụ của Haravan. Chỉ tham khảo cấu trúc dữ liệu và nghiệp vụ; không dùng tên, chữ hay giao diện của Haravan.
> Stories: [stories.md](stories.md) (18 story). Issue tạo 24/12/2026 sau khi duyệt: xem đầu `stories.md`.

## Vấn đề

Kitbase đã có lõi và kit "Khởi đầu" (Liên hệ, Công việc, `v0.4.0`), nhưng chủ shop chưa làm được việc chính hằng ngày trên Kitbase: ghi đơn, biết còn bao nhiêu hàng, biết đơn nào đã giao, tiền nào đã thu, hôm nay bán được bao nhiêu. Vision §3 nêu đúng chỗ này: "vấn đề chính không nằm ở chỗ dựng web, mà ở vận hành hằng ngày: giá, khuyến mãi, đơn, giao hàng".

Dẫn chứng:

- **Chưa phỏng vấn shop thật nào** (`docs/research/` không có ghi chép phỏng vấn). Mọi trường, trạng thái, quyền mặc định dưới đây là **giả định**, đối chiếu với nghiệp vụ Haravan (nền tảng bán hàng Việt Nam dùng rộng rãi) và với vision §2–§3.
- Product owner tự dùng Kitbase (M1a) và chọn bán hàng là ngành đầu tiên (24/12/2026).
- Bối cảnh pháp lý **cần kiểm lại trước khi giao khách**: hộ kinh doanh chuyển dần từ thuế khoán sang tự kê khai, và hộ có doanh thu lớn phải dùng hoá đơn điện tử từ máy tính tiền. Hai việc này làm nhu cầu "ghi lại mọi đơn và mọi khoản thu" rõ hơn, nhưng K01 **không** làm hoá đơn điện tử (N65).

## Mục tiêu

- Chủ hoặc Nhân viên ghi được một đơn bán online (khách nhắn Facebook/Zalo) **trên điện thoại trong 2 phút**: chọn khách, chọn 1–3 sản phẩm, phí giao, tiền thu hộ.
- Bán tại quầy một món, thu tiền mặt, **dưới 30 giây** từ lúc mở màn tạo đơn.
- Lúc nào cũng biết **tồn hiện tại và số đang giữ cho đơn** của từng sản phẩm; mọi lần tăng giảm tồn có lý do và chứng từ.
- Cuối ngày đối chiếu được: đơn nào chưa giao, đơn nào chưa thu đủ tiền, tiền mặt trong quỹ còn bao nhiêu, còn nợ nhà cung cấp bao nhiêu.
- Lõi vẫn không biết gì về "đơn hàng" hay "tồn kho": mọi thứ nằm trong module và kit (`roadmap.md` §3).

## Chỉ số thành công

- Product owner đi trọn **ví dụ nghiệm thu** (mục cuối) trên máy tính và điện thoại, báo "đạt".
- Tồn kho khớp: sau ví dụ nghiệm thu, tồn của mỗi biến thể = tồn ban đầu + nhập − xuất + trả về + điều chỉnh, kiểm bằng test tích hợp trên dữ liệu ngẫu nhiên.
- Tiền khớp: tổng thu − tổng chi trong sổ quỹ = tồn quỹ hiển thị; tiền đã thu của một đơn = tổng các khoản thu gắn đơn − hoàn tiền.
- Hai người cùng xác nhận hai đơn lấy món hàng cuối cùng: đúng một đơn được giữ hàng (khi sản phẩm không cho đặt khi hết hàng).
- `packages/platform` không chứa id module hay kit của K01. Số lần phải sửa lõi ghi vào mục "Sau khi làm" (như C06).

## Module và bảng

Kit `sales` ("Quản lý bán hàng") gồm **7 module**: 2 module đã có, 5 module mới. Demo #232 có 8 mục ở thanh bên; K01 gộp "Nhà cung cấp" vào Nhập hàng và **hoãn Khuyến mãi** (Q4).

| # | Module | Có chưa | Bảng chính | Tương ứng Haravan |
|---|---|---|---|---|
| 1 | Liên hệ (`contacts`) | Có (C06) | `contact` (+ bảng phụ thống kê mua do Đơn hàng sở hữu) | Customers |
| 2 | Công việc (`tasks`) | Có (C06) | `task` | Không có |
| 3 | Sản phẩm (`catalog`) | Mới | `category`, `product`, `variant` | Products, Product variants, product_type / Collections |
| 4 | Kho (`inventory`) | Mới | `stock_level`, `stock_movement` | Inventory location balance, Inventory adjustment |
| 5 | Đơn hàng (`orders`) | Mới | `sales_order`, `order_line`, `sales_return`, `return_line`, `customer_stats` | Orders, line_items, fulfillments, refunds |
| 6 | Nhập hàng (`purchasing`) | Mới | `supplier`, `purchase_receipt`, `receipt_line` | Inventory purchase receives (nhà cung cấp nằm trong phiếu) |
| 7 | Thu chi (`cashbook`) | Mới | `cash_entry` | Transactions của đơn; sổ quỹ không có trong API công khai của Haravan, theo nghiệp vụ sổ quỹ phổ biến ở phần mềm bán hàng Việt Nam |

Tên `id` module, tên bảng, tên cột dưới đây là **gợi ý để đọc spec**; Dev và Tech Lead đặt tên thật. **Ranh giới module và chiều phụ thuộc** (ai gọi ai, thu tiền đơn nằm ở Đơn hàng hay Thu chi) do Tech Lead chốt trong ADR (mục "Cổng kỹ thuật"). PM chỉ chốt hành vi.

Kiểu cột theo ADR-005, ADR-018: `text`, `longtext`, `int`, `money` (số nguyên đồng), `bool`, `enum`, `date`, `datetime`, `phone`, `email`, `ref`, `member`. "PII" = khai là dữ liệu cá nhân (luật 6).

### 3. Sản phẩm

**`category` (Nhóm hàng)**: một cấp, không lồng nhau. Tương ứng `product_type` của Haravan (mỗi sản phẩm một loại); Collections nhiều-nhiều của Haravan dùng cho website nên hoãn (N72).

| Trường | Kiểu | Ghi chú |
|---|---|---|
| Tên nhóm | `text` | Bắt buộc, duy nhất trong workspace (không phân biệt hoa thường, dấu) |

**`product` (Sản phẩm)**

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Tên sản phẩm | `text` | Bắt buộc · `title` |
| Nhóm hàng | `ref` → `category` | Không bắt buộc · `product_type` |
| Mô tả | `longtext` | Không bắt buộc · `body_html` (Kitbase lưu chữ thường) |
| Tên thuộc tính 1, 2 | `text` | Ví dụ "Màu", "Size"; trống = sản phẩm một loại · `options` (Haravan cho 3, K01 cho 2) |
| Trạng thái | `enum` | Đang bán · Ngừng bán · `published_at` / ẩn |
| Ghi chú nội bộ | `longtext` | Không bắt buộc · `tags` (K01 không có thẻ) |

**`variant` (Biến thể)**: sản phẩm một loại vẫn có đúng một biến thể ẩn (như "Default Title" của Haravan), để đơn, kho, nhập hàng luôn trỏ vào biến thể.

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Sản phẩm | `ref` → `product` | · `product_id` |
| Giá trị thuộc tính 1, 2 | `text` | "Đen", "M" · `option1`, `option2` |
| Mã hàng (SKU) | `text` | Không bắt buộc; có thì duy nhất trong workspace · `sku` |
| Mã vạch | `text` | Không bắt buộc; có thì duy nhất · `barcode` |
| Giá bán | `money` | Bắt buộc, ≥ 0 · `price` |
| Giá vốn | `money` | Không bắt buộc; Chủ nhập tay; phiếu nhập cập nhật thành giá nhập gần nhất (S14) · `cost` của phiếu nhập |
| Theo dõi tồn | `bool` | Mặc định bật; tắt cho dịch vụ, hàng không đếm · `inventory_management` |
| Cho đặt khi hết hàng | `bool` | Mặc định tắt (Q3) · `inventory_policy` = continue |
| Đang bán | `bool` | Ngừng bán riêng một biến thể |

Ngoài phạm vi so với Haravan: `compare_at_price` (giá gạch ngang, chỉ cho website), `grams` (cân nặng, cần khi nối hãng vận chuyển, N63), ảnh (N72), `vendor`, thuế (N76).

### 4. Kho

Bản đầu **một kho** cho mỗi workspace (Q2). Haravan tính tồn theo từng chi nhánh (`loc_id`); thêm chi nhánh sau là thêm cột kho mặc định (N66).

**`stock_level` (Tồn kho)**: một dòng mỗi biến thể có theo dõi tồn.

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Biến thể | `ref` → `variant` | · `variant_id` |
| Tồn thực | `int` | Hàng đang nằm trong kho · `qty_onhand` |
| Đang giữ | `int` | Đã xác nhận cho đơn nhưng chưa giao đi · `qty_commited` |
| Có thể bán | `int` (tính ra) | Tồn thực − Đang giữ · `qty_available` |
| Ngưỡng sắp hết | `int` | Không bắt buộc; mặc định theo cấu hình kit |

Haravan còn `qty_incoming` (hàng đặt nhà cung cấp chưa về): K01 không có đơn đặt nhà cung cấp (N67) nên không có.

**`stock_movement` (Sổ biến động tồn)**: chỉ thêm, không sửa. Mỗi thay đổi tồn thực hoặc đang giữ là một dòng.

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Biến thể | `ref` → `variant` | |
| Thay đổi tồn thực | `int` | Âm hoặc dương |
| Thay đổi đang giữ | `int` | Âm hoặc dương |
| Tồn thực sau | `int` | Để đọc lại lịch sử không cần cộng dồn |
| Lý do | `enum` | Tồn ban đầu · Nhập hàng · Huỷ phiếu nhập · Giữ cho đơn · Nhả giữ · Xuất giao đơn · Bán tại quầy · Hàng giao không thành công về kho · Khách trả hàng · Kiểm kho · Hàng hỏng · Hàng mất · Tặng/dùng nội bộ · Khác · tương ứng `reason` của Inventory adjustment (`newproduct`, `returned`, `damaged`, `shrinkage`, `promotion`) |
| Chứng từ | tham chiếu | Đơn, phiếu nhập, phiếu trả; trống với điều chỉnh tay. Cách trỏ sang module khác do Tech Lead chốt |
| Ghi chú | `text` | |
| Người làm, thời điểm | `member`, `datetime` | Lấy từ lệnh |

Kiểm kho kiểu Haravan (`type: set`: đặt số thực tế) và điều chỉnh (`type: adjust`: cộng trừ) đều ra một dòng sổ. Bản đầu điều chỉnh **từng biến thể một**; phiếu kiểm kho nhiều dòng hoãn (N66).

### 5. Đơn hàng

**`sales_order` (Đơn hàng)**

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Mã đơn | `text` | Tự tăng theo workspace, tiền tố theo cấu hình kit (mặc định "DH", ví dụ DH000123) · `order_number` |
| Kênh bán | `enum` | Tại quầy · Facebook · Zalo · Shopee · TikTok · Website · Điện thoại · Khác; danh sách do kit cấu hình · `source_name` |
| Khách | `ref` → `contacts.contact` | Không bắt buộc (khách lẻ tại quầy) · `customer` |
| Người nhận, SĐT người nhận | `text`, `phone` | PII; bắt buộc khi đơn cần giao · `shipping_address.name`, `.phone` |
| Địa chỉ giao | `longtext` | PII; một ô chữ tự do (N74) · `shipping_address` |
| Trạng thái đơn | `enum` | Xem máy trạng thái dưới · gộp `confirmed_status`, `fulfillment_status`, `cancelled_status`, `closed_status` |
| Trạng thái thanh toán | `enum` (tính ra) | Chưa thanh toán · Thanh toán một phần · Đã thanh toán · Đã hoàn tiền · `financial_status` (bỏ `authorized`, `voided`: không có cổng thanh toán, N63) |
| Tiền hàng | `money` (tính ra) | Tổng thành tiền các dòng · `subtotal_price` |
| Giảm giá đơn | `money` | Nhập tay, số tiền hoặc % quy ra tiền (Q4) · `total_discounts` |
| Phí giao thu khách | `money` | · `shipping_lines.price` |
| Tổng tiền | `money` (tính ra) | Tiền hàng − giảm giá + phí giao · `total_price` |
| Đã thu | `money` (tính ra) | Tổng thu − hoàn tiền gắn đơn · `transactions` |
| Hãng giao | `enum` | Tự giao · GHN · GHTK · Viettel Post · J&T · Ahamove · Khác; nhập tay, không nối API (N63) · `fulfillments.tracking_company` |
| Mã vận đơn | `text` | Nhập tay · `tracking_number` |
| Tiền thu hộ (COD) | `money` | Mặc định = Tổng tiền − Đã thu khi chuyển Đang giao · `gateway_code = COD` |
| Phí trả hãng giao | `money` | Không bắt buộc; ghi để biết chi phí (không tự tạo phiếu chi) |
| Người phụ trách | `member` | Nhân viên chốt đơn · `user_id` |
| Lý do huỷ | `enum` + `text` | Khách huỷ · Hết hàng · Không liên lạc được · Khác · `cancel_reason` |
| Ghi chú | `longtext` | PII (có thể chứa thông tin khách) · `note` |
| Thời điểm đặt, xác nhận, giao, hoàn thành, huỷ | `datetime` | · `created_at`, `confirmed_at`, `cancelled_at`, `closed_at` |

**Máy trạng thái đơn** (một trạng thái chính dễ hiểu cho chủ shop; Haravan tách 4 trạng thái riêng):

```mermaid
stateDiagram-v2
  [*] --> Moi: tạo đơn
  [*] --> HoanThanh: bán tại quầy
  Moi --> DaXacNhan: xác nhận (giữ hàng)
  Moi --> DaHuy: huỷ
  DaXacNhan --> Moi: bỏ xác nhận (nhả giữ)
  DaXacNhan --> DangGiao: giao đi (trừ tồn, nhả giữ)
  DaXacNhan --> HoanThanh: khách nhận tại chỗ (trừ tồn)
  DaXacNhan --> DaHuy: huỷ (nhả giữ)
  DangGiao --> HoanThanh: giao thành công
  DangGiao --> HoanVe: giao không thành công (hàng về kho)
  HoanVe --> DangGiao: giao lại (trừ tồn)
  HoanVe --> DaHuy: huỷ
```

Tên hiển thị: Mới · Đã xác nhận · Đang giao · Hoàn thành · Hoàn về · Đã huỷ (khoá chữ do UX-lite chốt). Trả hàng sau khi Hoàn thành **không đổi trạng thái đơn**; đơn có dấu "có trả hàng" và số tiền đã hoàn.

**`order_line` (Dòng đơn)**

| Trường | Kiểu | Ghi chú · Haravan |
|---|---|---|
| Đơn | `ref` → `sales_order` | |
| Biến thể | `ref` → `catalog.variant` | · `variant_id` |
| Tên hàng lúc bán | `text` | Chụp lại tên sản phẩm + thuộc tính · `title`, `variant_title` |
| Đơn giá | `money` | Chụp giá bán lúc thêm dòng, sửa được trên đơn · `price`, `price_original` |
| Số lượng | `int` | > 0 · `quantity` |
| Thành tiền | `money` (tính ra) | Đơn giá × số lượng |

Giảm giá từng dòng (`price_promotion`) không có ở bản đầu: giảm giá ở mức đơn.

**`sales_return` (Phiếu trả hàng)** + **`return_line`**: tương ứng Refunds của Haravan (`refund_line_items` có `restock`, `transactions`).

| Trường | Kiểu | Ghi chú |
|---|---|---|
| Mã phiếu | `text` | Tự tăng, tiền tố "TH" |
| Đơn gốc | `ref` → `sales_order` | Đơn Hoàn thành |
| Dòng trả | bảng `return_line`: dòng đơn gốc, số lượng trả, nhập lại kho (có/không) | Số lượng ≤ đã mua − đã trả trước đó |
| Tiền hoàn khách | `money` | Mặc định = giá trị hàng trả đã trừ phần giảm giá (ADR-026 §13.2), không quá số đã thu; sửa được, không vượt số đã thu |
| Lý do | `enum` + `text` | Lỗi hàng · Sai mẫu, size · Khách đổi ý · Khác |

Đổi hàng = phiếu trả + đơn mới; không có luồng đổi riêng (N73).

**`customer_stats` (bảng phụ gắn Liên hệ, ADR-005 C3)**: số đơn hoàn thành, tổng mua, lần mua gần nhất. Tương ứng `orders_count`, `total_spent`, `last_order_date` của Haravan Customers.

### 6. Nhập hàng

**`supplier` (Nhà cung cấp)**: Haravan nhúng nhà cung cấp trong phiếu nhập; K01 tách bảng để biết công nợ theo nhà cung cấp (Q8).

| Trường | Kiểu | Ghi chú |
|---|---|---|
| Tên | `text` | Bắt buộc |
| SĐT, email | `phone`, `email` | PII, không bắt buộc |
| Địa chỉ, ghi chú | `longtext` | PII |
| Còn nợ | `money` (tính ra) | Tổng còn nợ các phiếu nhập |

**`purchase_receipt` (Phiếu nhập)** + **`receipt_line`**: tương ứng Inventory purchase receives (trạng thái Nháp / Đã nhập hàng / Đã huỷ).

| Trường | Kiểu | Ghi chú |
|---|---|---|
| Mã phiếu | `text` | Tự tăng, tiền tố "PN" |
| Nhà cung cấp | `ref` → `supplier` | Không bắt buộc (mua lẻ ngoài chợ) |
| Ngày nhập | `date` | |
| Trạng thái | `enum` | Nháp · Đã nhập · Đã huỷ |
| Dòng | `receipt_line`: biến thể, số lượng, giá nhập, thành tiền | Giá nhập chụp vào giá vốn của biến thể khi nhập |
| Tổng tiền hàng | `money` (tính ra) | |
| Đã trả, còn nợ | `money` (tính ra) | Từ các khoản chi gắn phiếu |
| Ghi chú | `longtext` | |

Không có: đơn đặt hàng nhà cung cấp, trả hàng cho nhà cung cấp, lô và hạn dùng (Haravan có `lot_no`, `expire_date`), chiết khấu theo dòng (N67, N76).

### 7. Thu chi

**`cash_entry` (Khoản thu chi)**: mọi đồng tiền vào ra đều là một dòng; sổ quỹ là danh sách các dòng này.

| Trường | Kiểu | Ghi chú |
|---|---|---|
| Mã | `text` | Tự tăng, "PT" (thu), "PC" (chi) |
| Loại | `enum` | Thu · Chi |
| Hạng mục | `enum` | Thu tiền đơn · Thu khác · Hoàn tiền khách · Trả nhà cung cấp · Phí giao hàng · Quảng cáo · Lương · Mặt bằng · Chi khác; danh sách do kit cấu hình |
| Phương thức | `enum` | Tiền mặt · Chuyển khoản. COD về qua hãng ghi là Chuyển khoản hoặc Tiền mặt tuỳ cách hãng trả |
| Số tiền | `money` | > 0 |
| Gắn với | tham chiếu | Đơn, phiếu trả, phiếu nhập; trống với thu chi khác |
| Người nộp / người nhận | `text` | PII, không bắt buộc |
| Ngày | `date` | Mặc định hôm nay giờ Việt Nam |
| Ghi chú | `longtext` | |

Tồn quỹ tiền mặt và tiền chuyển khoản tính từ tổng thu − tổng chi theo phương thức, kèm **số dư đầu** Chủ khai một lần.

## Luồng nghiệp vụ chính

| Luồng | Các bước | Tồn kho | Tiền | Story |
|---|---|---|---|---|
| **Bán tại quầy** | Chọn hàng → (khách lẻ hoặc chọn khách) → thu tiền mặt/chuyển khoản → đơn Hoàn thành ngay | Tồn thực giảm ngay | Khoản thu "Thu tiền đơn" | S11 |
| **Đơn online** | Khách nhắn Facebook/Zalo → tạo đơn Mới (kênh, khách, người nhận, địa chỉ, dòng hàng, phí giao, giảm giá) → xác nhận | Xác nhận: Đang giữ tăng; không đủ "có thể bán" thì từ chối (trừ biến thể cho đặt khi hết) | Khách chuyển khoản trước: ghi khoản thu, đơn Thanh toán một phần/Đã thanh toán | S06–S08, S10 |
| **Giao hàng** | Đã xác nhận → giao đi (hãng, mã vận đơn, COD) → Hoàn thành; hoặc Hoàn về → giao lại hoặc huỷ | Giao đi: tồn thực giảm, đang giữ giảm. Hoàn về: tồn thực tăng | Tiền COD về: ghi khoản thu gắn đơn | S09, S10 |
| **Trả hàng** | Đơn Hoàn thành → phiếu trả (dòng, số lượng, nhập lại kho hay không) → hoàn tiền | Nhập lại: tồn thực tăng; hàng hỏng: không | Khoản chi "Hoàn tiền khách" gắn phiếu trả | S12 |
| **Nhập kho** | Phiếu nhập Nháp (nhà cung cấp, dòng, giá nhập) → Đã nhập → trả tiền một lần hoặc nhiều lần | Đã nhập: tồn thực tăng; huỷ phiếu đã nhập: giảm lại | Khoản chi "Trả nhà cung cấp" gắn phiếu; còn nợ = tổng − đã trả | S13–S15 |
| **Tồn kho** | Khai tồn ban đầu → xem tồn, có thể bán, sổ biến động → kiểm kho (đặt số thực tế) hoặc điều chỉnh (hỏng, mất, tặng) | Mỗi thay đổi một dòng sổ | Không | S04, S05 |
| **Thu chi khác** | Ghi chi quảng cáo, lương, mặt bằng; thu khác → xem sổ quỹ theo ngày, tồn quỹ | Không | Khoản thu/chi | S16 |

Mọi bước đi qua Lớp lệnh: có nhật ký, có chạy thử (bản nháp), hoàn tác được trong giới hạn C03. Hoàn tác một bước có đổi tồn hoặc tiền thì đổi ngược tồn và tiền trong cùng lần hoàn tác; nếu đã có bước sau dựa vào nó (ví dụ hoàn tác xác nhận khi đơn đã giao đi) thì từ chối vì xung đột.

## Quyền mặc định (kit cấu hình `roles.staff`)

Giả định từ vision §2 ("nhân viên chốt đơn, không sửa giá"). Chủ có mọi quyền.

| Việc | Nhân viên |
|---|---|
| Xem sản phẩm, tồn kho, có thể bán | Có |
| Thêm, sửa sản phẩm, **giá bán, giá vốn** | **Không** |
| Tạo, sửa, xác nhận, giao, huỷ đơn; bán tại quầy; thu tiền đơn | Có |
| Trả hàng, hoàn tiền | **Không** (tiền ra khỏi quỹ; vai trò tuỳ chỉnh chưa có, N27) |
| Kiểm kho, điều chỉnh tồn | **Không** |
| Nhập hàng, nhà cung cấp, công nợ | **Không** |
| Xem sổ quỹ, thu chi khác | **Không** |
| Liên hệ, Công việc | Như kit "Khởi đầu" (xem và sửa) |

Nhân viên **không thấy giá vốn** ở bất kỳ màn nào. Tên khoá quyền do Dev đặt theo ADR-005 §3.

## Trong phạm vi

- 5 module mới (Sản phẩm, Kho, Đơn hàng, Nhập hàng, Thu chi) với màn danh sách, chi tiết, form, bảng theo trạng thái trên admin tự sinh; dùng được trên điện thoại.
- Kit `sales` gồm 7 module, cấu hình (tiền tố mã, kênh bán, hãng giao, hạng mục thu chi, ngưỡng sắp hết), quyền Nhân viên.
- 7 luồng ở trên.
- Bộ lọc có tên: đơn chờ xác nhận, đơn đang giao, đơn chưa thu đủ, hàng sắp hết, hàng hết, phiếu nhập còn nợ.
- Tìm sản phẩm theo tên, SKU, mã vạch (gõ tay); tìm đơn theo mã đơn, SĐT, tên người nhận.
- Bảng Sản phẩm, Đơn hàng, Nhà cung cấp bật **trường tự thêm** (C16, ADR-021, ADR-025) khi C16 bước 1–4 đã có; thông tin riêng của từng shop (chất liệu, xuất xứ, mã nội bộ) để Chủ tự thêm, kit không thêm cột.
- **Agent (metadata):** mọi lệnh mới là công cụ soạn bản nháp (`agent: propose`), truy vấn là công cụ đọc; trường cá nhân khai `pii`. Agent chạy thật ở M3 (C08). Mỗi story ghi agent cần làm được gì.

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Epic sau | Ghi ở |
|---|---|---|---|
| Nối hãng vận chuyển (GHN, GHTK, Viettel Post): tạo vận đơn, tính phí, cập nhật trạng thái tự động, đối soát COD | Cần khung kết nối (C10), bí mật của khách, gọi ra ngoài ngoài transaction (luật 5). Ghi tay mã vận đơn và hãng đủ cho bản đầu | C10 + K02 (kết nối vận chuyển) | N63 |
| Đồng bộ sàn (Shopee, TikTok Shop), đơn tự vào từ Facebook/Zalo | Cần C10 và quyền API của từng sàn; agent dán đoạn chat tạo đơn ở M3 thay một phần | C10, C08 | N64, N19 |
| Hoá đơn điện tử, máy tính tiền nối cơ quan thuế | Mỗi nhà cung cấp hoá đơn một API; điều kiện bắt buộc theo doanh thu từng hộ | Sau C10 | N65 |
| Nhiều kho, chi nhánh, chuyển kho; phiếu kiểm kho nhiều dòng | Shop 1–10 người phần lớn một kho (giả định); Q2 | K01 bản sau | N66 |
| Đặt hàng nhà cung cấp, hàng đang về, trả hàng nhà cung cấp | Nhập kho trực tiếp đủ cho shop nhỏ; trả nhà cung cấp làm bằng điều chỉnh tồn + thu khác | K01 bản sau | N67 |
| Mã giảm giá, chương trình khuyến mãi tự áp, điểm thưởng, nhóm khách | Giảm giá tay trên đơn đủ dùng; khuyến mãi tự áp cần luật giá (Q4) | K01 bản sau hoặc cùng C11 | N68 |
| Giá vốn bình quân, lãi gộp, báo cáo bán hàng dựng sẵn, xuất Excel | Kế toán kho phức tạp; câu hỏi số liệu để agent trả lời (N15). Có tổng quan tối thiểu nếu Q5 = (b) | Sau M3 | N69, N15 |
| Màn bán quầy chuyên dụng: quét mã vạch bằng camera hay máy quét, ca thu ngân, két tiền | Bán quầy bản đầu dùng màn tạo đơn có lối tắt (S11) | Khi khách có quầy đông | N70 |
| In hoá đơn bán lẻ, phiếu giao hàng, tem mã vạch | Cần mẫu in và khổ giấy (K80, A5); Q6 | K01 bản sau | N71 |
| Ảnh sản phẩm, nhóm hàng nhiều-nhiều, mô tả cho website | Cần lưu tệp trên máy chủ khách (ADR mới); phục vụ website C11 | C11 | N72 |
| Giao nhiều lần, tách đơn, đơn đặt trước tách riêng, đổi hàng một bước, thuộc tính thứ 3, combo | Chưa có dẫn chứng; xoay xở bằng hai đơn, phiếu trả + đơn mới | Khi có dẫn chứng | N73 |
| Địa chỉ có cấu trúc (tỉnh, xã theo đơn vị hành chính mới) | Chỉ cần khi nối hãng vận chuyển; ô chữ tự do đủ để giao tay | Cùng N63 | N74 |
| Nhập sản phẩm, khách, đơn từ Excel hoặc từ phần mềm khác | Định dạng phụ thuộc khách đầu tiên | Trước khi giao khách đầu tiên nếu khách có dữ liệu sẵn | N75, N35 |
| Thuế trên đơn, nhiều đơn vị tính và quy đổi, lô và hạn dùng | Hộ kinh doanh nhỏ bán giá đã gồm thuế (giả định) | Khi có dẫn chứng | N76 |
| Chuyển workspace đang dùng kit "Khởi đầu" sang kit Bán hàng | ADR-016 §3: một kit mỗi workspace, không chuyển kit; Q1 | Khi khách đã có dữ liệu thật trên "Khởi đầu" | N77 |
| Đổi tên "Liên hệ" thành "Khách hàng" trong kit Bán hàng | Cần nhãn theo ngành ghi đè (N43, sửa lõi); Q7 | Khi có phản hồi | N43 |
| Dữ liệu mẫu khi cài kit | Liên hệ, đơn giả lẫn dữ liệu thật; C06-S10 hoãn | Khi làm onboarding C12 | C06 Q2 |

## Cổng kỹ thuật (cần Tech Lead, ADR mới)

**Đã chốt:** [ADR-026 · Chứng từ bán hàng và tồn kho](../../../architecture/adr/ADR-026-chung-tu-ban-hang-ton-kho.md) (#274), product owner duyệt 24/12/2026, Q1–Q4 theo đề xuất: chứng từ nhiều dòng làm trên admin chung, tách 4 story lõi K01-P1–P4 (#280–#283); dấu vân tay bỏ cột suy ra; Tồn kho thấy biến thể mới sau vài giây; danh sách "Khách đã mua" nằm trong Đơn hàng (K01-S17 ca 4). Các điểm dưới đây giữ làm lịch sử câu hỏi.

1. **Chứng từ có nhiều dòng** (S06, S12, S14): đơn hàng, phiếu trả, phiếu nhập gồm phần đầu và nhiều dòng, tạo và sửa trong một lệnh, trên điện thoại. Admin tự sinh hiện chỉ có form một bản ghi (ADR-019). Chọn: mở rộng hợp đồng form của admin tự sinh cho "dòng con" (dùng lại cho mọi kit sau) hay dùng màn làm tay của module (`admin.screens`, N46). PM nghiêng về mở rộng admin chung vì ba chứng từ của K01 và kit sau đều cần.
2. **Tồn kho đồng thời và giữ hàng** (S04, S07, S08): hai lệnh cùng lấy món cuối; lệnh Đơn hàng đổi tồn của Kho trong cùng transaction (lệnh lồng, ADR-002 §3); hoàn tác một bước có đổi tồn.
3. **Số chứng từ tự tăng theo workspace** (DH, TH, PN, PT, PC): không trùng khi chạy song song; hoàn tác tạo chứng từ có bỏ qua số đó hay không (PM chấp nhận nhảy số).
4. **Ranh giới module và chiều phụ thuộc**: thu tiền đơn, hoàn tiền, trả nhà cung cấp ghi vào Thu chi mà Nhân viên có quyền thu tiền đơn vẫn không xem được sổ quỹ; khoản thu chi trỏ được tới đơn, phiếu nhập; sổ biến động tồn trỏ tới chứng từ của module khác.
5. **Kiểu tiền, số, đúng/sai trên cột của module** (N45): #232 / ADR-025 làm cho trường tự thêm; xác nhận cột module dùng lại cùng cách hiển thị, nhập, lọc, sắp. Cột "tính ra" (tổng tiền, có thể bán, còn nợ) đọc và lọc được.
6. **Icon module mới** (`shopping-bag`, `receipt`, `warehouse`, `truck`, `wallet`: #232 Q5): thêm khoá icon là minor (ADR-019 §7).

Không cần ADR mới: module và kit theo ADR-005, 015, 016; tham chiếu `ref`/`member` theo ADR-018; bảng lưới, sửa trên ô theo ADR-024; trường tự thêm theo ADR-021, ADR-025.

## Giao diện (cần UX)

| Việc | Ai | Ghi chú |
|---|---|---|
| Luồng K01 (`docs/design/flows/K01.md`) và demo bấm thử (#275) | `ux` | Tạo đơn nhiều dòng trên điện thoại; chi tiết đơn với các bước (xác nhận, giao, thu tiền, huỷ, trả hàng); bán tại quầy; phiếu nhập; điều chỉnh tồn; sổ quỹ; cách hiện tồn/có thể bán/đang giữ |
| Khoá chữ (tên module, trường, trạng thái, lý do, lỗi) (#276) | `ux-lite` | Vào `docs/design/copy/vi.md` |
| Màn danh sách, chi tiết theo mẫu C05 / #232 đã duyệt | Không cần prototype | Story ghi trường, bộ lọc, khoá chữ |

## Phụ thuộc

- **Đã có:** C01–C06 (`v0.4.0`), ADR-005, 009, 015, 016, 018, 019, 020.
- **Đang làm song song:** #232 (bảng lưới kiểu Twenty, ADR-024 đã duyệt), C16 trường tự thêm (ADR-025, PR #236). K01 dùng bảng lưới và kiểu tiền/số/đúng sai của đợt này.
- **Cần trước khi code:** ADR-026 (cổng kỹ thuật), UX luồng K01, khoá chữ.
- **Trước khi khách nhập dữ liệu bán hàng thật:** M2 (C14 sao lưu, khôi phục). Đơn và tiền là dữ liệu không được mất.
- **Bên nhận:** C08 agent (soạn đơn từ đoạn chat, hỏi tồn, hỏi doanh thu), C09 tự động hoá (sự kiện đơn), C10 kết nối (khe hãng vận chuyển), C11 website (sản phẩm, giá, tồn).

## Rủi ro

- **Epic lớn nhất từ trước tới nay** (18 story, 16 `core`). Giảm: chia 4 đợt (stories.md), mỗi đợt dùng được riêng; product owner test sau mỗi đợt.
- **Chứng từ nhiều dòng chưa có trong admin tự sinh** (cổng 1). Nếu chọn mở rộng admin chung, S06 có thể vượt 2 ngày công; Tech Lead tách phần lõi thành story riêng khi viết ADR.
- **Sai tồn, sai tiền** khi hoàn tác hoặc khi hai người thao tác cùng lúc. Giảm: sổ biến động chỉ thêm, test tích hợp kiểm phương trình tồn và phương trình tiền (mục "Chỉ số thành công"), QA core.
- **Giả định nghiệp vụ chưa kiểm với shop thật**: trạng thái đơn, quyền Nhân viên, bán âm. Giảm: hỏi 3–5 shop trước đợt 2 nếu có thể; trạng thái và quyền đều nằm trong cấu hình kit, đổi được không sửa lõi.
- **Dữ liệu cá nhân** (Nghị định 13/2023): người nhận, SĐT, địa chỉ, ghi chú đơn, người nộp tiền. Mọi story chạm các trường này là `core`, kiểm log.

## Quyết định (product owner duyệt 24/12/2026: cả Q1–Q9 theo cột "Đề xuất")

| # | Câu hỏi | Đề xuất | Phương án khác |
|---|---|---|---|
| Q1 | Workspace đang cài "Khởi đầu" có lên được kit Bán hàng không? | **Không, bản đầu dùng workspace mới.** Kit Bán hàng có sẵn Liên hệ, Công việc. Chưa khách nào có dữ liệu thật (M2 chưa xong) nên không mất gì. ADR-016 giữ nguyên | Cho chuyển kit: ADR mới sửa ADR-016 §3, +1 story core |
| Q2 | Một kho hay nhiều kho/chi nhánh? | **Một kho.** Đội 1–10 người; chi nhánh xa thì dùng workspace riêng | Nhiều kho ngay: +3 story (kho, chuyển kho, chọn kho trên đơn) |
| Q3 | Bán khi không đủ hàng? | **Chặn xác nhận khi "có thể bán" không đủ, trừ biến thể Chủ bật "cho đặt khi hết hàng"** (giống Haravan) | Luôn cho, chỉ cảnh báo; hoặc chặn hẳn |
| Q4 | Khuyến mãi ở bản đầu? | **Chỉ giảm giá tay trên đơn** (số tiền hoặc %). Hoãn module Khuyến mãi (N68) | Thêm mã giảm giá (%, số tiền, đơn tối thiểu, hạn dùng, giới hạn lượt): +2 story |
| Q5 | Màn tổng quan (doanh thu hôm nay/tháng, đơn cần xử lý, hàng sắp hết, tồn quỹ)? | **Có, một màn tối thiểu ở đợt cuối (S18)**, vì "hôm nay bán được bao nhiêu" là câu hỏi hằng ngày và agent (M3) chưa có. Cần UX | Hoãn tới M3, agent trả lời |
| Q6 | In hoá đơn bán lẻ, phiếu giao hàng? | **Hoãn** (N71); mở lại khi khách đầu tiên bán quầy cần in | Thêm in một mẫu K80 và A5: +1 story, cần UX |
| Q7 | Trong kit Bán hàng gọi "Liên hệ" hay "Khách hàng"? | **Giữ "Liên hệ"** ở bản đầu; đổi nhãn theo ngành cần sửa lõi (N43) | Làm N43 trong K01: +1 story core |
| Q8 | Nhà cung cấp là bảng riêng hay dùng chung Liên hệ? | **Bảng riêng trong Nhập hàng**: danh sách khách không lẫn nhà cung cấp, có công nợ riêng | Liên hệ thêm "loại" (khách / nhà cung cấp): sửa module Liên hệ, lọc ở mọi nơi chọn khách |
| Q9 | K01 xếp ở đâu so với M1b, M2, M3? | **Chạy song song M1b/M2, xong trước M3.** Code ở module, ít đụng phần cài đặt; agent M3 viết công cụ cho đúng ngành (C06 Q5). Khách chỉ nhập đơn thật khi M2 xong | Làm sau M2; hoặc dừng M1b/M2 để làm K01 trước |

## Ví dụ nghiệm thu

Shop "Tiệm Lan" bán áo. Chị Lan (Chủ), bạn Hoa (Nhân viên). Dữ liệu giả.

1. Lan tạo workspace mới, cài kit "Quản lý bán hàng"; thanh điều hướng có 7 module.
2. Lan thêm sản phẩm "Áo thun basic", thuộc tính Màu (Trắng, Đen) × Size (M, L), giá bán 150.000đ, giá vốn 80.000đ; khai tồn ban đầu 10 cho mỗi biến thể.
3. Anh Minh nhắn Zalo đặt 2 áo Đen M. Trên điện thoại, Hoa tạo đơn kênh Zalo, khách anh Minh (đã có), phí giao 30.000đ, giảm 10.000đ; tổng 320.000đ. Xác nhận: Đen M có thể bán còn 8, đang giữ 2.
4. Hoa giao đi bằng GHTK, mã vận đơn tay, COD 320.000đ: Đen M tồn thực 8, đang giữ 0. Hai ngày sau giao thành công: đơn Hoàn thành, chưa thanh toán.
5. Tiền COD về tài khoản: Lan ghi thu 320.000đ chuyển khoản gắn đơn → Đã thanh toán.
6. Khách vãng lai mua 1 áo Trắng L tại quầy, trả tiền mặt: đơn Hoàn thành ngay, tồn Trắng L 9, quỹ tiền mặt +150.000đ.
7. Anh Minh trả 1 áo vì lỗi: Lan lập phiếu trả, không nhập lại kho (hỏng), hoàn 150.000đ chuyển khoản. Đơn gốc có dấu "có trả hàng"; tồn Đen M vẫn 8.
8. Lan nhập 20 áo Đen M từ "Xưởng may Bình", giá nhập 85.000đ, trả trước 1.000.000đ tiền mặt: tồn Đen M 28, giá vốn 85.000đ, còn nợ 700.000đ.
9. Lan kiểm kho thấy Trắng M còn 9 (mất 1): đặt số thực tế 9, lý do Hàng mất; sổ biến động có dòng −1.
10. Lan chi 200.000đ quảng cáo tiền mặt. Sổ quỹ: tiền mặt = số dư đầu + 150.000 − 1.000.000 − 200.000; chuyển khoản = số dư đầu + 320.000 − 150.000.
11. Hoa thử mở giá vốn, phiếu nhập, sổ quỹ: không thấy. Hoa thử sửa giá bán: bị từ chối.
12. Lan hoàn tác bước 9: Trắng M về 10, sổ biến động có dòng đảo.

## Bàn giao

- **25 story** trong [stories.md](stories.md): 18 story nghiệp vụ (16 `size:core`, 2 `size:routine`: S05, S13) và 7 story lõi P1–P4, P6–P8 (`size:core`, ADR-026 §11). S18 giữ (Q5 = b).
- Cần: ADR-026 (Tech Lead), UX luồng K01, UX-lite khoá chữ.
- Issue: tạo 24/12/2026 (danh sách ở đầu `stories.md`). Story `status:draft` tới khi ADR-026, UX luồng K01 và khoá chữ tương ứng xong.

## Sau khi làm

_(Điền khi epic xong: số lần phải sửa lõi, chỗ sửa, phản hồi từ shop thật, bài học cho kit sau.)_
