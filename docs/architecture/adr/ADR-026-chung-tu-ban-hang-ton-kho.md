# ADR-026 · Chứng từ bán hàng và tồn kho (K01)

Trạng thái: **đã duyệt** 24/12/2026 (product owner, trong chat; ghi ở #274). Q1–Q4 theo đề xuất
Sửa cho khớp code (24/12/2026, #281, PR #292): §3.1 (dấu vân tay), §3.2 (lệnh lồng kiểu `command` vẫn tự dựng lệnh ngược; quy ước tránh đảo hai lần), §3.4 (ví dụ tạo liên hệ). Không đổi lõi; quy ước cho module ở ADR-002 §8.
Làm rõ (25/12/2026, #283, PR #305): §6 thêm `form.labelKey`; `key` bắt buộc với form `action` (§6.3, §6.4, §6.6). Cùng khuôn đã duyệt, không đổi lõi hay hướng quyết định.
Làm rõ (25/12/2026, #310, người dùng chọn theo đề xuất UX): §6 thêm bốn khoá tuỳ chọn cho hộp lệnh `form.titleKey`, `form.tone`, `form.bodyKey`, `form.prefill` (§6, §6.3, §6.6, §7). Chỉ là metadata hiển thị của admin, thêm/đổi/bỏ đều minor; không đổi lệnh, quyền, dữ liệu hay hướng quyết định. Hiện thực: K01-P5 (#316).
Làm rõ (25/12/2026, #241, **đã duyệt** 25/12/2026, PR #325): §6.7 thêm **dòng giá trị** (`form.lines` không có bảng con) với kiểu ô `text_list`, `quote` trả thêm `notices`, `form.placement: 'menu'`; form `action` có `lines` mở thành trang (§6, §6.2, §6.6, §6.7). Cho form Thuộc tính của K01-S02 (demo đã duyệt ở PR #323). Thêm khoá tuỳ chọn vào khối `form` 1.4, không đổi Lớp lệnh, quyền, dữ liệu lõi hay form đã có.
Làm rõ (25/12/2026, soát trước K01-S04..S10): §2.5 thêm hình dạng `catalog.resolve_variants` và danh sách sự kiện bản chép nghe (§2.6); §7 thêm luật tra cứu chứng từ dưới RLS và thứ tự cột "số còn phải thu". Đọc rõ phần ADR đã duyệt, không đổi hướng quyết định. Các chỗ cần quyết định mới ghi ở issue story (#243, #245–#249), không nằm ở đây.
Làm rõ (25/12/2026, K01-P6; người dùng duyệt hướng nhóm C trên PR #334 theo đề xuất ở #245–#247 và `flows/K01.md` B1, B4, B5; chi tiết duyệt khi merge PR làm rõ): §6.8 thêm `lines.picker` (ô chọn hàng nhiều món), `defaults` cấp đầu của `quote`, `form.doneKey`, form sửa nhận `availableWhen` và `placement: 'menu'`, form `action` không ô chạy ngay kèm Hoàn tác (§6, §6.2, §6.6, §6.7, §6.8, §11). Chỉ là metadata của admin và một hình output của truy vấn module; không đổi Lớp lệnh, quyền, dữ liệu lõi hay form đã có.
Làm rõ (29/12/2026, soát trước K01-S11..S18, trả lời H1–H12 của UX ở PR #364; chi tiết duyệt khi merge PR làm rõ): §6.9 form có bản ghi cha và form tạo (`availableWhen`, `placement`, `lines.initial`, nút trên danh sách, giá trị sẵn khi mở); §9 chốt hợp đồng Tổng quan và dải số; §9.4 khối liên quan sang module khác; §13 hợp đồng giữa module cho S11–S18; §2.4 thêm chỗ khoá sản phẩm; §3.3, §6.6, §11 cập nhật theo. Chỉ thêm khoá tuỳ chọn cho admin và kit, không đổi Lớp lệnh, quyền hay form đã có.
Làm rõ (30/12/2026, #244, K01-S05; chat điều phối duyệt theo uỷ quyền của người dùng): §6.3 thêm khoá tuỳ chọn `form.labels` (nhãn ô riêng của form) và metadata `signed` (ô `int` nhận số âm khi input lệnh cho phép) (§6, §6.3, §6.6). Chỉ là hiển thị và cách đọc ô nhập của admin, thay đổi minor; không đổi lệnh, quyền, dữ liệu hay hướng quyết định.
Ngày: 2026-12-24
Nguồn: [issue #274](https://github.com/ducleo0/kitbase/issues/274), [brief K01](../../product/epics/K01-quan-ly-ban-hang/brief.md) mục "Cổng kỹ thuật" 1–6, [stories K01](../../product/epics/K01-quan-ly-ban-hang/stories.md); nền `origin/main` tại `877621b`.
Liên quan: [ADR-002](ADR-002-lop-lenh.md) §3/§4/§8 (bổ sung), [ADR-003](ADR-003-phan-tach-workspace.md), [ADR-004](ADR-004-outbox-su-kien-hang-doi.md)/[ADR-017](ADR-017-chuyen-phat-su-kien-viec-nen-c04.md) (subscriber), [ADR-005](ADR-005-manifest-module-kit.md) C3, [ADR-009](ADR-009-truy-van-api-doc.md) §6/§7, [ADR-015](ADR-015-khoa-quyen-loi.md), [ADR-016](ADR-016-registry-vong-doi-module-kit.md), [ADR-018](ADR-018-tham-chieu-module-kieu-ngay.md), [ADR-019](ADR-019-hop-dong-admin-tu-sinh.md) §2–§7 (bổ sung), [ADR-024](ADR-024-bang-luoi-admin-sua-tren-o.md), [ADR-025](ADR-025-kieu-truong-tu-them-mo-rong-relation.md).

## Bối cảnh

K01 thêm 5 module (Sản phẩm `catalog`, Kho `inventory`, Đơn hàng `orders`, Nhập hàng `purchasing`, Thu chi `cashbook`). Khác C06 ở ba điểm: **chứng từ có nhiều dòng** (đơn, phiếu trả, phiếu nhập), **số liệu dùng chung** bị nhiều chứng từ cùng chạm (tồn của một biến thể, tiền đã thu của một đơn, công nợ của một nhà cung cấp), và **tiền đi qua hai module** (đơn ghi thu, sổ quỹ hiện thu).

Hiện trạng trên `main` (đã đọc code):

| Chỗ | Hiện tại | Vấn đề với K01 |
|---|---|---|
| Kiểm xung đột khi hoàn tác (`packages/platform/command/undo.ts`) | So **mọi cột** đã đổi với giá trị hiện tại | Đơn A giữ 2 áo, đơn B giữ 1 áo cùng loại: hoàn tác xác nhận đơn A bị chặn vì cột "đang giữ" đã đổi do đơn B. Hoàn tác gần như luôn hỏng ở shop có nhiều đơn |
| Dựng lệnh ngược (`command/index.ts`, `undo`) | Dựng cho **mọi** lệnh trong lần chạy, kể cả lệnh lồng, theo thứ tự ghi giảm dần | Lệnh lồng của Kho thành lệnh cấp trên cùng của lô hoàn tác, nên Nhân viên hoàn tác xác nhận đơn phải có quyền Kho. Lệnh cha tạo dữ liệu **sau** lệnh con (tạo liên hệ rồi tạo đơn trỏ tới) thì thứ tự ngược bị sai khoá ngoại |
| Dấu vân tay bản nháp (`command/preview.ts`) | Băm trước/sau mọi cột trừ `created_at`, `updated_at` | Mã đơn tự tăng và số tồn đổi liên tục, nên bản nháp của agent hay phải duyệt lại dù điều người duyệt quan tâm không đổi |
| `ctx.execute` | Lệnh lồng không kiểm quyền | Đúng cho Kho, Thu chi; sai cho "tạo liên hệ từ người nhận" (S07 ca 8: Nhân viên không có quyền sửa liên hệ thì phải bị từ chối) |
| Form admin (ADR-019 §3) | Một form mỗi bảng và chế độ; input phẳng; lỗi theo ô cấp đầu | Không có dòng con; không có nút thao tác cần nhập thêm (giao đi, thu tiền, huỷ có lý do); đơn thường và bán tại quầy là hai form tạo cùng bảng |
| Kiểu cột trên admin (ADR-019 §5) | Từ chối `int`, `money`, `bool` | Mọi màn K01 có tiền, số lượng, đúng/sai. Lớp truy vấn đã có toán tử lọc/sắp cho ba kiểu này (`collection-schema.ts`); chỉ thiếu renderer và ô nhập |
| Quyền theo cột (ADR-009 §7) | Không có | Giá vốn phải nằm ở truy vấn riêng có khoá riêng (đúng hướng ADR-009 đã chốt) |
| Trường mở rộng bảng phụ (ADR-009 §6) | Đọc được, không lọc, không sắp | "Tồn kho" cần lọc Sắp hết/Hết hàng và tìm theo tên, SKU |

Quy mô dự kiến: shop 1–10 người, tối đa vài trăm đơn mỗi ngày, vài nghìn biến thể mỗi workspace, một chứng từ tối đa 100 dòng. Không có số liệu nào cần hạ tầng ngoài Postgres.

## Các phương án

### Cổng 1 · Chứng từ nhiều dòng trên admin

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A. Mở rộng form admin tự sinh: dòng con, truy vấn tính thử, form thao tác** | Một hợp đồng cho ba chứng từ K01 và mọi kit sau; agent và admin dùng cùng lệnh, cùng lỗi; giữ "lõi không biết ngành" | Việc lõi lớn (khoảng 3 story `core`); UX #275 phải thiết kế trong khuôn hợp đồng | Thấp: hợp đồng chỉ thêm trường optional |
| B. Màn làm tay của module (`admin.screens`, N46) | Giao diện tự do, tối ưu từng màn | Mỗi kit viết lại form; admin phải nạp component của module (cơ chế plugin, phiên bản, kiểm bảo mật chưa có); `apps/admin` dễ biết tên module ngành | Cao: sau này gom lại về hợp đồng chung phải viết lại màn |
| C. Tạo đầu chứng từ rồi thêm từng dòng bằng form con riêng | Không đổi hợp đồng form | Đơn nằm ở trạng thái dở dang; mỗi dòng một lần lưu, một dòng nhật ký; không đạt 2 phút trên điện thoại | Trung bình |

### Cổng 2 · Tồn kho dùng chung và hoàn tác

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A. Bảng tồn (`stock_level`) cộng dồn + sổ chỉ thêm; khoá dòng tồn theo thứ tự; cột cộng dồn khai `derived`, hoàn tác bỏ qua cột này và dùng lệnh ngược theo số chênh** | Đọc tồn một dòng; chặn bán trùng bằng khoá dòng như ADR-002 D1; hoàn tác không bị đơn khác chặn oan | Lõi thêm một khái niệm cột; lệnh ngược phải viết theo số chênh, không "đặt lại giá trị cũ" | Thấp |
| B. Không lưu tồn, luôn cộng sổ | Không có số dồn để lệch | Mỗi lần giữ hàng phải cộng cả lịch sử và vẫn cần khoá để chặn bán trùng; lọc Sắp hết chậm | Trung bình |
| C. Giữ kiểm xung đột mọi cột | Không sửa lõi | Hoàn tác hầu như không dùng được (xem Bối cảnh) | — |

### Cổng 3 · Số chứng từ

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A. Bảng đếm lõi `platform.document_sequence` theo (workspace, dãy), khoá dòng khi cấp, không ghi nhật ký** | Không trùng khi chạy song song; chạy thử không tiêu số (bị rollback); hoàn tác không vướng xung đột; dùng chung mọi module | Mọi lệnh tạo cùng dãy trong một workspace xếp hàng tại dòng đếm (vài mili giây, không đáng kể ở quy mô trên) | Thấp |
| B. Postgres `SEQUENCE` mỗi workspace | Không khoá | DDL lúc chạy (trái ADR-021 A1); chạy thử cũng tiêu số; không nằm trong RLS | Cao |
| C. `max(mã) + 1` | Đơn giản | Trùng khi song song, phải bắt lỗi unique rồi chạy lại | Thấp nhưng lỗi |
| D. Bảng đếm của từng module (bảng nghiệp vụ) | Module tự sở hữu | Có trigger nhật ký nên hoàn tác tạo đơn bị chặn mỗi khi có đơn mới sau đó | Trung bình |

### Cổng 4 · Ranh giới module và tiền

| Phương án | Ưu | Nhược |
|---|---|---|
| **A. Kho và Thu chi ở tầng dưới, không biết module chứng từ; Đơn hàng, Nhập hàng gọi lồng xuống; liên kết ngược lên chứng từ bằng cột `docref` (không khoá ngoại); Đơn hàng giữ dòng thanh toán của mình** | Không phụ thuộc vòng; Nhân viên thu tiền đơn mà không cần quyền sổ quỹ; trang đơn đọc tiền đã thu không cần quyền Thu chi | Số tiền một lần thu nằm ở hai nơi (dòng thanh toán của đơn và khoản thu của sổ quỹ), ghi cùng transaction, có test kiểm khớp |
| B. Thu chi trỏ `ref` tới đơn, phiếu nhập | Có khoá ngoại | Thu chi phụ thuộc Đơn hàng và Nhập hàng, mà hai module này lại gọi Thu chi: vòng phụ thuộc, CI chặn |
| C. Đơn đọc tiền đã thu bằng truy vấn của Thu chi | Không lặp dữ liệu | Nhân viên không có quyền sổ quỹ thì `ctx.query` bị từ chối (ADR-018 §2); lọc "Chưa thu đủ" phải đọc chéo module |

## Quyết định

**Nói gọn:**

- **Chứng từ nhiều dòng làm trên admin chung**, không làm màn riêng cho từng kit. Admin học thêm ba thứ: form có các dòng (đơn, phiếu trả, phiếu nhập), ô tổng tiền tính thử ngay khi đang gõ, và nút thao tác có hộp nhập (giao đi, thu tiền, huỷ có lý do). Kit sau (spa, quán ăn) dùng lại được.
- **Hai người cùng lấy món hàng cuối cùng thì đúng một người được.** Hệ thống khoá số tồn của món đó trong lúc lưu; người sau nhận "không đủ hàng".
- **Mọi lần tăng giảm tồn là một dòng trong sổ, không sửa, không xoá.** Hoàn tác thì ghi thêm dòng đảo.
- **Hoàn tác một đơn không bị đơn khác chặn oan.** Hệ thống chỉ chặn khi chính đơn đó đã đi tiếp (đã giao, đã thu thêm), hoặc khi luật của brief nói chặn (ví dụ hoàn tác khai tồn ban đầu khi đã có biến động sau).
- **Mã DH, TH, PN, PT, PC không bao giờ trùng**, kể cả khi hai người tạo cùng lúc. Bản nháp chưa duyệt không tiêu số. Hoàn tác thì số đó bỏ trống, không dùng lại (PM đã chấp nhận).
- **Thu tiền đơn nằm ở Đơn hàng và tự ghi vào sổ quỹ.** Nhân viên thu tiền được mà không xem được sổ quỹ. Khoản thu từ đơn không sửa được ở sổ quỹ; muốn sửa thì làm trên đơn.
- **Tiền, số, ô tích hiện và nhập trên mọi màn module** giống trường tự thêm của C16. Số tính ra (tổng tiền, có thể bán, còn nợ) lọc và sắp được.
- **Thêm icon module mới là việc nhỏ** theo ADR-019 §7.
- Lõi vẫn không có chữ "đơn hàng" hay "tồn kho": mọi phần thêm vào lõi đều dùng chung cho kit sau.

Chọn **cổng 1: A**, **cổng 2: A**, **cổng 3: A**, **cổng 4: A**. Chi tiết cho Dev bên dưới. Tên bảng, cột, lệnh là đề xuất; Dev được đổi tên miễn giữ hợp đồng.

### 1. Module và chiều phụ thuộc (cổng 4)

```mermaid
flowchart BT
  catalog["catalog · Sản phẩm"]
  inventory["inventory · Kho"] --> catalog
  cashbook["cashbook · Thu chi"]
  contacts["contacts · Liên hệ"]
  orders["orders · Đơn hàng"] --> catalog & inventory & cashbook & contacts
  purchasing["purchasing · Nhập hàng"] --> catalog & inventory & cashbook
```

Mũi tên = `dependsOn` (ADR-016). Không có vòng; `catalog`, `cashbook`, `contacts` không phụ thuộc module K01 nào.

| Module | Sở hữu bảng | Gọi lồng (cùng transaction) | Đọc qua truy vấn công khai | Nghe sự kiện |
|---|---|---|---|---|
| `catalog` | `category`, `product`, `variant` | — | — | — |
| `inventory` | `stock_level`, `stock_movement` | — | `catalog.resolve_variants` (cờ theo dõi tồn, cho đặt khi hết, trạng thái) | `catalog.*` để làm bản chép tên/SKU (mục 2.5) |
| `cashbook` | `cash_entry`, số dư đầu | — | — | — |
| `orders` | `sales_order`, `order_line`, `order_payment`, `sales_return`, `return_line`, `customer_stats` (bảng phụ C3 của `contacts.contact`) | `inventory.move_stock`, `cashbook.record_linked_entry`, `cashbook.remove_linked_entry`, `contacts.create_contact` (có kiểm quyền, mục 3.4) | `catalog.resolve_variants`, `contacts.resolve_contacts` | — |
| `purchasing` | `supplier`, `purchase_receipt`, `receipt_line`, `receipt_payment` | `inventory.move_stock`, `inventory.reverse_movements`, `cashbook.record_linked_entry`, `cashbook.remove_linked_entry`, `catalog.set_cost_from_receipt` | `catalog.resolve_variants` | — |

Quy tắc:

- **Tầng dưới không biết tầng trên.** `inventory` và `cashbook` không nhắc tên `orders`, `purchasing`. Chúng nhận liên kết ngược tới chứng từ dưới dạng `docref` (mục 5).
- **Lệnh dùng chung của tầng dưới** (`inventory.move_stock`, `cashbook.record_linked_entry`, …) là `visibility: 'internal'`, chỉ chạy lồng, `inverse: { kind: 'caller' }` (mục 3.2). Lệnh lồng không kiểm quyền (ADR-002 §3), nên Nhân viên có quyền thu tiền đơn ghi được khoản thu mà không có khoá xem sổ quỹ (S10 ca 6).
- **Đơn hàng giữ dòng thanh toán của chính nó** (`order_payment`: số tiền có dấu, phương thức, ngày, `cash_entry_id`) và cột `paid_amount` cộng dồn. Trang đơn, lọc "Chưa thu đủ" và trạng thái thanh toán chỉ đọc bảng của Đơn hàng. Nhập hàng làm tương tự với `receipt_payment`. Mỗi lần thu/chi gắn chứng từ = một dòng thanh toán ở module chứng từ + một khoản ở Thu chi, ghi trong **cùng một lệnh**.
- **Khoản thu chi có `docref`** chỉ sửa, xoá được qua lệnh của module chứng từ. Lệnh công khai của Thu chi từ chối `cashbook.entry_locked_by_document` (S16 ca 5).
- **Giá vốn:** Nhân viên không thấy giá vốn ở bất kỳ màn nào (S01 ca 7). Không thêm quyền theo cột (ADR-009 §7 giữ nguyên): `catalog` khai hai truy vấn danh sách biến thể, một không có cột giá vốn (khoá xem sản phẩm) và một có (khoá xem giá vốn, kit không cấp cho Nhân viên); view nào dùng truy vấn có giá vốn thì khai khoá đó. Truy vấn tính thử và `resolve` không trả giá vốn. Phiếu nhập ghi giá vốn qua lệnh lồng `catalog.set_cost_from_receipt`.
- **Bảng phụ `customer_stats`** theo ADR-005 C3: Đơn hàng cập nhật trong cùng lệnh làm đổi số liệu (hoàn thành, huỷ, trả hàng và lệnh ngược của chúng) bằng cách **tính lại** từ đơn của liên hệ đó, không cộng trừ.

### 2. Tồn kho: giữ hàng, chặn bán trùng, sổ biến động (cổng 2)

#### 2.1 Bảng

- `inventory.stock_level`: một dòng mỗi biến thể có theo dõi tồn. `on_hand`, `reserved` là cột cộng dồn khai `derived` (mục 3.1). `available` và `stock_status` là **cột sinh của Postgres** (`GENERATED ALWAYS AS … STORED`):
  - `available = on_hand - reserved`;
  - `stock_status` = `out` khi `available <= 0`, `low` khi `available <= low_threshold`, còn lại `ok`.
  - `low_threshold int NOT NULL`: điền từ cấu hình kit lúc tạo dòng; Chủ sửa riêng từng biến thể. Đổi ngưỡng mặc định của kit chỉ áp cho dòng tạo sau (đổi hàng loạt cho dòng cũ là lệnh riêng nếu cần).
  - Bộ lọc có tên "Sắp hết" = `stock_status eq 'low'`, "Hết hàng" = `stock_status eq 'out'`: so cột với hằng, nằm trong ADR-019 §1, không cần biểu thức so hai cột.
- `inventory.stock_movement`: chỉ thêm. Mỗi dòng: biến thể, `on_hand_delta`, `reserved_delta`, `on_hand_after`, `reserved_after`, lý do (enum theo brief), `docref` (mục 5), `reverses_movement_id` (dòng đảo), ghi chú (`pii: true` vì là chữ tự do), người làm, thời điểm. Trigger chặn `UPDATE`/`DELETE` với vai `kitbase_app` (vai migration được miễn, ADR-003), nên không lệnh nào sửa được sổ (S04 ca 8).
- Bất biến kiểm bằng test tích hợp trên dữ liệu ngẫu nhiên: với mọi biến thể, `on_hand = Σ on_hand_delta` và `reserved = Σ reserved_delta`.

#### 2.2 Lệnh dùng chung `inventory.move_stock`

```ts
// internal, chỉ chạy lồng; inverse: { kind: 'caller' }
input: {
  reason: StockReason;                       // enum lý do của brief
  source: DocRef | null;                     // mục 5; null với điều chỉnh tay
  check: 'available' | 'none';               // 'available': chặn khi không đủ hàng
  lines: Array<{ variantId: UUID; onHandDelta: int; reservedDelta: int }>;  // 1–100, gộp theo variantId
}
output: { movements: Array<{ variantId; movementId; onHand; reserved; available }>; skipped: UUID[]; negative: UUID[] }
```

1. Đọc cờ của biến thể bằng **một** lần `ctx.query('catalog.resolve_variants', { ids })` trong cùng transaction. Cờ luôn lấy từ `catalog`, không lấy từ bản chép (mục 2.5). Biến thể tắt theo dõi tồn → vào `skipped`, không ghi gì (S08 ca 3, S14 ca 3).
2. `INSERT … ON CONFLICT DO NOTHING` dòng `stock_level` còn thiếu, rồi `SELECT … FOR UPDATE` **mọi** dòng của lô theo `variant_id` tăng dần. Một câu cho cả lô, không truy vấn trong vòng lặp.
3. `check: 'available'`: với dòng làm giảm `available` mà biến thể không cho đặt khi hết hàng, `available` sau thay đổi phải ≥ 0; sai thì `ctx.reject('inventory.insufficient_stock', …, { lines: [{ variantId, available }] })` và cả lô không lưu (S04 ca 6–7, S08 ca 2). `check: 'none'` cho các bước brief cho phép âm (kiểm kho thấp hơn đang giữ, huỷ phiếu nhập): lệnh vẫn lưu và trả `negative`.
4. Cập nhật `on_hand`, `reserved`, ghi một dòng sổ mỗi biến thể, phát `inventory.stock_changed` (mục 8).

Lệnh tay của Kho (khai tồn ban đầu, điều chỉnh, kiểm kho) là lệnh công khai của `inventory`, dùng chung phần lõi trên trong module.

#### 2.3 Bảng ánh xạ bước nghiệp vụ → thay đổi tồn

| Bước | `on_hand` | `reserved` | `check` |
|---|---|---|---|
| Xác nhận đơn; sửa dòng khi Đã xác nhận (theo chênh lệch) | 0 | +n | `available` |
| Bỏ xác nhận, huỷ đơn Đã xác nhận | 0 | −n | `none` |
| Giao đi; khách nhận tại chỗ | −n | −n | `none` (đã giữ) |
| Giao lại từ Hoàn về; bán tại quầy | −n | 0 | `available` |
| Hoàn về | +n | 0 | `none` |
| Khách trả hàng có nhập lại | +n | 0 | `none` |
| Phiếu nhập Đã nhập | +n | 0 | `none` |
| Huỷ phiếu nhập | −n | 0 | `none` (báo âm, S14 ca 4) |
| Khai tồn ban đầu, điều chỉnh, kiểm kho | ±n | 0 | `none` (S05 ca 4) |

#### 2.4 Thứ tự khoá (chống deadlock)

Mọi lệnh K01 khoá theo đúng thứ tự: **(1)** bản ghi chứng từ gốc (`ctx.lock`) → **(2)** dãy số của chứng từ (DH, TH, PN) → **(3)** dòng `stock_level` theo `variant_id` tăng dần → **(3b)** với phiếu nhập: dòng `product` rồi `variant` của `catalog`, mỗi loại theo id tăng dần (làm rõ 29/12/2026, §13.4) → **(4)** dãy số thu chi (PT, PC) → **(5)** dòng tổng dồn khác (`supplier`, `customer_stats`). Cấp số PT/PC **sau** khi đổi tồn. Nếu vẫn có deadlock thì ADR-002 §3 bước 8 chạy lại cả lô; test song song phải chứng minh không có lỗi cho người dùng trong các cặp: hai đơn cùng biến thể, đơn + phiếu nhập cùng biến thể, bán tại quầy + thu tiền đơn khác.

#### 2.5 Màn "Tồn kho" và bản chép thông tin biến thể

Màn Tồn kho cần tìm theo tên, SKU, mã vạch và lọc Sắp hết/Hết hàng (S04 ca 4). Truy vấn của `inventory` không được đọc bảng `catalog` (luật 4), và trường bảng phụ không lọc được (ADR-009 §6). Vì vậy:

- `stock_level` giữ **bản chép chỉ để hiển thị và tìm**: tên hiển thị biến thể, SKU, mã vạch, trạng thái bán, `search_text`. Subscriber của `inventory` nghe sự kiện tạo/sửa biến thể và bật/tắt theo dõi tồn của `catalog` (ADR-017, `inventory` đã `dependsOn` `catalog`) rồi gọi lệnh nội bộ `inventory.sync_variant` (nguồn `system`) để tạo/cập nhật dòng.
- Bản chép **không bao giờ** dùng để quyết định nghiệp vụ; mọi kiểm đi qua `catalog.resolve_variants` (mục 2.2).
- Hệ quả: biến thể mới tạo hoặc đổi tên hiện ở màn Tồn kho sau vài giây (độ trễ chuyển phát ADR-017). Khai tồn ban đầu ngay sau khi tạo sản phẩm vẫn được, vì lệnh tự tạo dòng (bước 2 mục 2.2). Xem Q3.
- `stock_level` đồng thời khai `extends` vào `catalog.variant` (ADR-005 C3, khoá `variant_id`) để màn Sản phẩm hiện "Có thể bán" qua `include.ext`. Ô chọn hàng khi tạo đơn lấy số này qua truy vấn chọn của `orders` (làm rõ §6.8 A, K01-P6), không qua `include.ext`.

#### 2.6 Hợp đồng đọc của `catalog` cho Kho (làm rõ 25/12/2026)

Mục 2.2 và 2.5 dùng `catalog.resolve_variants` nhưng chưa ghi hình dạng. `catalog` chưa có truy vấn này (`main` có `search_variants`, `search_variants_with_cost`); story đầu tiên cần nó (S04) thêm vào `catalog`, là minor của `catalog`.

```ts
// catalog.resolve_variants · truy vấn công khai, không phải danh sách, quy ước ADR-018 §2
// quyền: khoá xem sản phẩm của catalog (actor system của subscriber đi qua như ADR-017)
input:  { ids: UUID[] }                       // 1–100, không trùng
output: { items: Array<{
  id: UUID; productId: UUID;
  status: 'active' | 'stopped';               // trạng thái bán của biến thể (và sản phẩm)
  trackStock: boolean; allowBackorder: boolean;
  displayName: string;                        // "Tên sản phẩm (Giá trị 1 / Giá trị 2)", S02 ca 6
  sku: string | null; barcode: string | null;
}> }                                          // id không có, khác workspace, đã xoá: không có trong items
```

- Không có giá vốn (§1), không có dữ liệu cá nhân. Thêm trường chữ (`displayName`, `sku`, `barcode`) vào truy vấn `resolve` là ngoại lệ có chủ ý của quy ước ADR-018 §2 ("id và trạng thái"): bản chép §2.5 cần chúng và chúng không phải dữ liệu cá nhân. `move_stock` và `quote` của chứng từ chỉ dùng cờ và trạng thái.
- Subscriber bản chép của `inventory` nghe bốn sự kiện biến thể: `catalog.variant_created`, `catalog.variant_updated`, `catalog.variant_tracking_changed`, `catalog.variant_removed`. Đổi tên sản phẩm phải phát `catalog.variant_updated` cho từng biến thể đổi tên hiển thị (nhánh K01-S02, PR #320, đã làm vậy); `catalog` giữ quy ước này để Kho không phải nghe sự kiện sản phẩm. Sự kiện chỉ có id (§10); subscriber đọc lại bằng `resolve_variants`. Biến thể không còn trong `items` thì subscriber không tạo dòng mới; xử lý dòng đã có xem quyết định ở #243.
- Sự kiện tới trễ hoặc không theo thứ tự là bình thường (ADR-017): subscriber luôn ghi theo kết quả `resolve_variants` đọc lúc chạy, không theo payload, nên chạy lại hay chạy muộn đều ra cùng bản chép.

### 3. Hoàn tác chứng từ (bổ sung ADR-002 §8)

#### 3.1 Cột suy ra `derived`

```ts
interface ColumnMeta { …; derived?: true }   // manifest 1.4; derived kéo theo readOnly
```

- Khai cho cột mà giá trị là **hàm của dòng khác hoặc của cột khác**, do lệnh của chính module duy trì: tồn và đang giữ, tiền hàng, tổng tiền, đã thu, trạng thái thanh toán, còn nợ, số liệu `customer_stats`, cột sinh của Postgres. Validator: `derived` chỉ trên `int`, `money`, `bool`, `enum`, `date`, `datetime`; không được làm đích binding của form.
- **Kiểm xung đột khi hoàn tác bỏ qua cột `derived`.** Các cột khác (trạng thái, dòng chứng từ, `revision`) vẫn kiểm như cũ. Lõi tra cột `derived` từ manifest trong registry theo tên bảng, không đọc thêm database.
- **Hệ quả bắt buộc cho người viết lệnh ngược:** lệnh ngược không được "đặt lại giá trị trước" cho cột `derived`; phải cộng trừ đúng số chênh (tồn, đã thu) hoặc tính lại từ nguồn (`customer_stats`, trạng thái thanh toán). Test bắt buộc: hoàn tác khi có lệnh khác chen vào cùng dòng tổng dồn vẫn ra đúng số.
- Lệnh chỉ đổi cột `derived` của một chứng từ (ví dụ ghi thu làm đổi `paid_amount`) **không** tăng `revision` của chứng từ đó, để hoàn tác một lần sửa đơn không bị chặn chỉ vì có người ghi thu sau.
- Dấu vân tay: Q2 (a), đã ghi vào ADR-002 §4. Bản nháp chỉ khác ở cột `derived` hoặc `autoNumber` thì duyệt được không cần nháp mới; lệnh vẫn kiểm lại điều kiện lúc áp dụng.

#### 3.2 Lệnh lồng `caller` do lệnh gọi nó dựng lệnh ngược

Tên cũ của mục là "Chỉ lệnh cấp trên cùng dựng lệnh ngược". Bản hiện thực (K01-P2) hẹp hơn: chỉ lệnh lồng khai `caller` mới để cấp trên dựng; lệnh lồng kiểu `command` vẫn tự dựng như ADR-002 gốc. Lý do: test C01-S05 (`tests/contract/command-undo.test.ts`, `undo.nested`) đã dựa vào việc lệnh lồng kiểu `command` tự dựng lệnh ngược, và tiêu chí 8 của K01-P2 đòi giữ nguyên test cũ. Câu "hiện chỉ `platform.install_kit` gọi lồng" ở bản trước không đúng với test đó. Chi tiết và quy tắc bắt buộc ở **ADR-002 §8, "Lệnh lồng khi hoàn tác"**; tóm tắt:

- Kiểu `inverse: { kind: 'caller' }`: "lệnh gọi tôi chịu trách nhiệm đảo ngược". Chỉ lệnh `visibility: 'internal'` (`defineCommand` từ chối lệnh `public`). Lệnh `caller` ở cấp trên cùng bị `command.caller_at_top_level` cả khi chạy lẫn khi hoàn tác. Lệnh lồng có `inverse: none` vẫn chặn hoàn tác cả lần chạy.
- Lệnh kiểu `command`, ở mọi độ sâu, tự dựng lệnh ngược và nhận `nested`: mọi lệnh con cháu theo thứ tự chạy, mỗi phần tử có `name`, `depth` (tính từ lệnh đang dựng, con = 1), `input`/`output` (chỉ trường vô hướng khai trong `audit`, ADR-002 §7) và `changes` (dòng chính lệnh đó ghi).
- Lệnh ngược của lệnh lồng tự dựng đứng **trước** lệnh ngược của cha trong lô.
- Cha chỉ dựng lệnh đảo cho con trực tiếp (`depth: 1`) khai `caller`; bỏ qua con kiểu `command`, nếu không sẽ đảo hai lần.
- Kiểm xung đột vẫn chạy trên **mọi** dòng `audit_change` của lần chạy, kể cả do lệnh lồng ghi.
- Lệnh ngược của cha là lệnh `internal`, `sources: ['undo']` của chính module (ADR-002 §8), nên người hoàn tác chỉ cần quyền của module chứng từ. Ví dụ `orders.revert_confirmation` đưa đơn về Mới và gọi lồng `inventory.move_stock` (`caller`) với `reserved −n`.

#### 3.3 Quy tắc hoàn tác theo luồng

| Lần chạy được hoàn tác | Lệnh ngược làm gì | Bị từ chối khi |
|---|---|---|
| Khai tồn ban đầu, điều chỉnh, kiểm kho; phiếu nhập Đã nhập | `inventory.reverse_movements`: ghi dòng đảo cho từng dòng sổ của lần chạy | Có dòng sổ **sau** trên cùng biến thể, không tính dòng đảo của chính lần hoàn tác (`inventory.later_movement_exists`, S04 ca 9, S05 ca 6, S14 ca 8) |
| Xác nhận, giao đi, hoàn về, giao lại, khách nhận, huỷ | Đưa trạng thái về như cũ và gọi `move_stock` với số chênh ngược; bước đảo làm giảm "có thể bán" dùng `check: 'available'` | Trạng thái đơn hoặc dòng đơn đã đổi sau đó (kiểm xung đột thường); hoặc không đủ hàng để giữ lại |
| Tạo đơn, tạo phiếu nhập | Xoá chứng từ (mã bỏ trống) | Chứng từ đã đổi (kiểm xung đột), hoặc còn `order_payment`/`receipt_payment` trỏ tới (khoá ngoại → `command.reference_conflict`, ADR-018 §4) |
| Ghi thu/chi gắn chứng từ | Xoá dòng thanh toán và gọi lồng `cashbook.remove_linked_entry`; tính lại `paid_amount`, trạng thái thanh toán | Khoản thu chi đã bị đổi (chỉ module chứng từ đổi được) |
| Bán tại quầy, phiếu trả | Đảo cả đơn/phiếu, khoản thu chi và dòng sổ trong một lô | Như hai dòng trên (S11 ca 6, S12 ca 7). Phiếu trả có nhập lại kho: đảo dùng `check: 'available'`, nên bị từ chối khi hàng nhập lại đã bán |
| Nhập kho phiếu nhập | Đảo dòng sổ như dòng đầu bảng, trả giá vốn cũ (§13.4), xoá khoản trả trước, phiếu về Nháp | Như dòng đầu bảng; hoặc sản phẩm, biến thể đã sửa sau đó; hoặc phiếu có lần trả tiền khác |

Mọi bước tạo `docref` ở module khác đều đồng thời đổi một cột không `derived` của chứng từ (trạng thái) hoặc tạo dòng con có khoá ngoại (dòng thanh toán). Nhờ vậy hoàn tác **tạo** chứng từ luôn bị chặn đúng lúc bằng cơ chế có sẵn, không cần dò `docref` ngược.

#### 3.4 Lệnh lồng có kiểm quyền

`ctx.execute(call, { checkPermission: true })`: lõi kiểm khoá quyền của lệnh lồng với actor như lệnh cấp trên cùng; thiếu thì `workspace.forbidden`, cả lô không lưu. Dùng khi module gọi lệnh của module khác thay mặt người dùng (S07 ca 2, 8). Cờ áp cho mọi lệnh lồng, công khai hay `internal`, theo khoá `permission` của lệnh đó. Mặc định giữ như ADR-002 §3 (không kiểm).

Tạo liên hệ kèm đơn (S07 ca 9: hoàn tác thì cả hai mất, xoá đơn trước rồi mới xoá liên hệ): **không** gọi lồng lệnh công khai `contacts.create_contact`. Lệnh công khai không thể là `caller`, nên lõi tự đảo nó **trước** lệnh ngược của `orders`, tức xoá liên hệ khi đơn còn trỏ tới (`contacts.contact_in_use`); nếu `orders` lại tự gọi `contacts.revert_contact_creation` thì còn đảo hai lần. Cách đúng theo ADR-002 §8 quy tắc 4: `contacts` khai một lệnh `internal`, `inverse: caller` để tạo liên hệ cho lệnh khác (cùng khoá quyền với `create_contact`), `orders` gọi nó kèm `checkPermission: true`; lệnh ngược của `orders` xoá đơn rồi gọi lồng `contacts.revert_contact_creation` (`internal`, `sources: ['undo']`). Tên lệnh do Dev S07 đặt; thêm lệnh `internal` là minor của `contacts`.

### 4. Số chứng từ tự tăng (cổng 3)

- Bảng lõi `platform.document_sequence (workspace_id, series, last_value bigint)`, khoá chính `(workspace_id, series)`, đăng ký bằng `register_tenant_table` (RLS, **không** trigger nhật ký, ADR-002 §7). `series` = `<module>.<tên dãy>`, ví dụ `orders.sales_order`, `cashbook.receipt`, `cashbook.payment`.
- `ctx.nextNumber(series, { prefix }): Promise<string>`: `INSERT … ON CONFLICT DO UPDATE SET last_value = last_value + 1 RETURNING`, trả `prefix` + số đệm 0 tới tối thiểu 6 chữ số (`DH000123`; qua `999999` thì tự dài thêm). Lõi kiểm `series` thuộc module của lệnh đang chạy. `prefix` lấy từ cấu hình module qua `ctx.config()`, chỉ chữ in hoa A–Z, 1–5 ký tự, nên không có hai mã trùng chữ khi đổi tiền tố.
- Chứng từ lưu mã vào cột `text` có unique `(workspace_id, code)`, khai `autoNumber: true` trong manifest (kéo theo `readOnly`).
- **Không trùng:** dòng đếm bị khoá tới khi transaction kết thúc, nên hai lệnh song song nhận hai số liên tiếp.
- **Chạy thử không tiêu số:** cập nhật bị rollback cùng bản nháp. Bản xem trước hiện mã tạm; admin ghi "mã cấp khi lưu" (khoá chữ UX).
- **Nhảy số:** chỉ khi hoàn tác tạo chứng từ. Làm lại (hoàn tác của hoàn tác) dựng lại chứng từ **với mã cũ** lấy từ nhật ký, không cấp số mới.
- **Dấu vân tay bỏ qua cột `autoNumber`**, như `created_at`: mã do máy cấp, người duyệt không chọn. Không có cột nào khác chép mã (mục 5), nên không phải dò chép.
- Sao lưu, khôi phục (ADR-023) đi kèm vì bảng nằm trong schema `platform`.

### 5. Liên kết tới chứng từ của module khác: `docref` (cổng 4)

```ts
interface ColumnMeta { kind: …| 'docref'; docref?: { entityColumn: string } }   // manifest 1.4
// Cột uuid `source_id` khai kind 'docref', entityColumn: 'source_entity' (cột text '<module>.<bảng>')
type DocRef = { entity: `${ModuleId}.${TableName}`; id: UUID };
```

- Dùng khi bảng ở **tầng dưới** cần trỏ lên chứng từ của module phụ thuộc vào nó: sổ biến động → đơn, phiếu trả, phiếu nhập; khoản thu chi → các chứng từ đó. Không có khoá ngoại (đích nằm ở module không được phụ thuộc). Toàn vẹn khi xoá đích giữ theo mục 3.3.
- **Ghi:** lệnh nhận `source` phải là lệnh `internal` chạy lồng. Lõi thêm `ctx.callerModule` (module của lệnh cha; `null` ở cấp trên cùng); handler từ chối khi `source.entity` không thuộc `callerModule`, nên một module không giả được liên kết tới chứng từ của module khác.
- **Đọc:** không chép mã chứng từ vào bảng tầng dưới. Bộ chạy truy vấn mở rộng `include.refs` (ADR-009 §6) cho `docref`: gom id theo `entity` (vài loại mỗi trang, mỗi loại một câu, không N+1), đọc `titleField` qua `admin.referenceQueries` của module sở hữu đích (ADR-019 §4) với quyền của người xem. Không quyền hoặc module tắt → `{ entity, id, title: null, hidden: true }` (ADR-020). Ví dụ Nhân viên xem sổ biến động thấy lý do "Nhập hàng" nhưng không thấy mã phiếu nhập, vì không có quyền Nhập hàng.
- **Lọc:** `docref` lọc `eq` theo cặp `{ entity, id }`; index `(workspace_id, source_entity, source_id)`.
- **Admin:** hiện tiêu đề, bấm mở route chi tiết chung entity/id khi metadata cho phép (giống `ref`).

### 6. Chứng từ nhiều dòng trên admin tự sinh (cổng 1, bổ sung ADR-019 §2–§4)

Phần thêm vào khối `form` của view (manifest 1.4, đều optional):

```ts
form?: {
  mode: 'create' | 'edit' | 'action';            // MỚI: 'action'
  key?: string;                                  // MỚI: phân biệt nhiều form cùng entity + mode; bắt buộc với 'action'
  labelKey?: I18nKey;                            // MỚI: nhãn nút và tiêu đề hộp; bắt buộc với 'action' và form có parent
  titleKey?: I18nKey;                            // MỚI (#310): tiêu đề hộp, chỗ trống chỉ {code}/{name}; chỉ 'action' hoặc có parent
  bodyKey?: I18nKey;                             // MỚI (#310): câu hậu quả đầu thân hộp, không chỗ trống; chỉ 'action' hoặc có parent
  tone?: 'danger';                               // MỚI (#310): tông nguy hiểm; chỉ 'action'; bắt buộc có bodyKey
  prefill?: Record<string, string>;              // MỚI (#310): input → cột của bản ghi đang mở/cha, giá trị đầu; chỉ 'action' hoặc có parent
  labels?: Record<string, I18nKey>;              // MỚI (#244): input → nhãn ô, ghi đè labelKey của cột; mọi mode, xem §6.3
  placement?: 'menu';                            // MỚI (#241): không bao giờ là nút chính, nằm trong "…"; 'action' hoặc 'edit' (K01-P6), không cùng tone
  doneKey?: I18nKey;                             // MỚI (K01-P6): chữ toast sau khi lệnh chạy xong, chỗ trống chỉ {code}/{name}; mọi mode, xem §6.8
  bindings; idInput?; idOutput;                  // như ADR-019 §3
  parent?: { input: string; entity: EntityName };          // MỚI: form tạo mở từ trang chi tiết của bản ghi cha
  lines?: {                                                // MỚI: dòng con
    input: string;                // tên input mảng của lệnh, ví dụ 'lines'
    entity: EntityName;           // bảng dòng, cùng module, có cột ref về entity của form
    parentColumn: string;         // cột ref đó
    query: QueryName;             // truy vấn danh sách dòng, lọc được theo parentColumn
    lineIdInput: string;          // id dòng có sẵn trong mỗi phần tử; vắng = dòng mới
    fields: string[];             // input trong phần tử, theo thứ tự
    bindings: Record<string, string>;   // input phần tử → cột dòng
    min: number; max: number;     // max ≤ 100
    picker?: LinePicker;          // MỚI (K01-P6): nút thêm dòng mở ô chọn nhiều món, xem §6.8
  } | ValueLines;                                          // MỚI (#241): dòng giá trị, không có bảng con, xem §6.7
  quote?: QueryName;                                       // MỚI: truy vấn tính thử
  availableWhen?: { field: string; in: string[] };         // MỚI, 'action' hoặc 'edit' (K01-P6): gợi ý hiện nút
};
// StateMachineDef.transitions[i].form?: string   // MỚI: thả thẻ sang cột đích thì mở form 'action' có key này
```

#### 6.1 Dòng con

- Phần tử của mảng chỉ có các ô phẳng thuộc allowlist kiểu (mục 7) và đúng một `lineIdInput`. Không lồng hai cấp.
- **Tạo:** gửi cả mảng. **Sửa:** ô đầu chứng từ vẫn gửi theo patch (ADR-019 §3); nếu có bất kỳ dòng nào thêm, bớt, đổi thì gửi **toàn bộ** mảng dòng hiện tại (dòng cũ mang id, dòng mới không id, dòng vắng mặt = bỏ). Lệnh tự so khác biệt và ghi; nhật ký `audit_change` ghi theo từng dòng (S06 ca 5).
- Form sửa nạp dòng bằng `lines.query` lọc theo `parentColumn`, một lượt đọc trong cùng lô với snapshot đầu chứng từ.
- Validator kiểm như ADR-019 §3 cho từng binding của dòng: cột tồn tại, không `readOnly`/`derived`, kiểu tương thích; `lines.query.fields` chứa mọi cột đích; `parentColumn` là `ref` về entity của form và nằm trong `filters` của `lines.query`.

#### 6.2 Truy vấn tính thử (`quote`)

- Truy vấn **công khai, chỉ đọc** của chính module, input **giống input của lệnh** (form tạo: cả input; form sửa: thêm id). Output theo hình cố định:

```ts
{
  values: Record<string, unknown>;      // cột đầu chứng từ chỉ đọc: tiền hàng, tổng tiền, tiền thối…
  lines: Array<{
    values: Record<string, unknown>;    // cột dòng chỉ đọc: tên hàng lúc bán, thành tiền, có thể bán
    defaults?: Record<string, unknown>; // giá trị gợi ý cho ô còn trống: đơn giá theo giá bán hiện tại
  }>;
  issues: Array<{ code: string; field: string }>;   // lỗi biết trước: không đủ hàng, biến thể ngừng bán
  notices?: Array<{ key: I18nKey; params?: Record<string, string | number> }>;  // MỚI (#241), tối đa 3: câu xem trước, xem §6.7
}
```

- Input của `quote` cùng **hình** JSON Schema với input của lệnh, nhưng kiểm tra theo nghĩa (trùng, vượt số lượng, thiếu giá trị) thì trả vào `issues`, không từ chối cả yêu cầu; nếu không, người dùng đang gõ dở sẽ không thấy gì (làm rõ #241).

- Admin gọi lại khi người dùng đổi ô có ảnh hưởng tới tiền hoặc dòng, chờ 300 ms sau lần gõ cuối, tối đa một yêu cầu đang chạy (yêu cầu cũ bị bỏ). Ô người dùng đã tự sửa không bị `defaults` ghi đè; khi chọn hàng, `defaults` điền đơn giá vào input thật để lệnh nhận đúng giá người dùng đã thấy (S06 ca 2).
- **`defaults` cấp đầu (K01-P6, §6.8):** output được thêm `defaults?: Record<input, value>` ngoài `lines`, cho ô đầu chứng từ của form tạo (người nhận, SĐT theo khách; kênh bán gần nhất). Khi form có `defaults` cấp đầu, admin gọi lại `quote` khi **bất kỳ** ô nào trong input đổi, không chỉ ô ảnh hưởng tiền.
- **Lệnh vẫn là nơi quyết định**: tính lại mọi thứ và kiểm lại mọi lỗi lúc lưu. Module viết **một** hàm tính dùng chung cho `quote` và lệnh, để hai nơi không lệch.
- Không ghi, không tạo bản nháp, không vào dấu vân tay. Khoá quyền là khoá xem của module; output không có giá vốn, đánh dấu `pii` như ADR-009 §7. Mục tiêu p95 < 150 ms cho đơn 20 dòng (một câu `resolve_variants`, một câu tồn).
- Agent dùng được `quote` như công cụ đọc ("báo giá đơn này").

#### 6.3 Form thao tác và form tạo từ bản ghi cha

- `mode: 'action'`: nút trên trang chi tiết (và panel xem nhanh), gắn với lệnh của chính module, có `idInput`. Khác form sửa: ô **được bắt buộc**, gửi đủ mọi ô, không tính patch. Dùng cho giao đi (hãng, mã vận đơn, tiền thu hộ), huỷ (lý do, ghi chú), giao thành công. `availableWhen` chỉ để ẩn nút cho gọn; lệnh vẫn kiểm trạng thái và trả lỗi.
- `parent`: form `create` của bảng con mở từ trang chi tiết của bản ghi cha, admin điền `parent.input` bằng id cha và không hiện ô đó. Dùng cho thu tiền đơn (bảng `order_payment`), lập phiếu trả từ đơn (`sales_return` có `lines`), khai tồn ban đầu từ trang biến thể (`inventory` tạo trên entity `catalog.variant`, hợp lệ vì `inventory` phụ thuộc `catalog`).
- Cạnh máy trạng thái cần nhập thêm (ví dụ Đã xác nhận → Đang giao) khai `form: '<key>'`: thả thẻ trên kanban hoặc đổi trạng thái trên dòng (ADR-024 §2) mở form thao tác đó với `toInput`, `expectedFromInput` điền sẵn. Cạnh không cần nhập thêm giữ đúng ADR-019 §2 (S08 ca 9).
- **Nhãn và khoá (làm rõ #283).** Form `action` bắt buộc `key` (cạnh máy trạng thái trỏ tới form bằng khoá này, và một entity thường có nhiều thao tác). Form `action` và form có `parent` bắt buộc `labelKey`: khoá copy làm chữ trên nút và tiêu đề hộp lệnh, module tự trỏ vào khoá có trong `copy/vi.md` như mọi `labelKey` khác của manifest. Lõi **không** suy nhãn từ tên lệnh hay `key` (không có quy ước ngầm kiểu `<module>.cmd.<key>`): copy hiện có không theo một mẫu (`orders.cmd.collect` cho nút, `orders.pay.title` cho hộp, `inventory.opening` cho form cha), và quy ước ngầm thì validator không bắt được khi sai. Form `create`/`edit` không `parent` được khai `labelKey` tuỳ chọn; vắng thì dùng nhãn như ADR-019.
- **Hộp lệnh: tiêu đề, tông, câu hậu quả, số điền sẵn (làm rõ #310).** Bốn khoá tuỳ chọn để hộp lệnh khớp màn đã duyệt (`docs/design/components/K01.md` §7.1); luật validator đầy đủ ở `module-manifest.md` §3.7. "Bản ghi nguồn" là bản ghi đang mở với form `action` (trang chi tiết, panel xem nhanh, thẻ kanban khi mở từ cạnh) và bản ghi cha với form có `parent`.
  - `titleKey`: tiêu đề hộp (hoặc tiêu đề trang khi form cha có `lines` mở thành trang). Chỗ trống chỉ được là `{code}` hoặc `{name}`; admin điền cả hai bằng giá trị `titleField` của bản ghi nguồn (cùng giá trị P4 đang hiện ở dòng phụ). Có `titleKey` thì bỏ dòng phụ; vắng thì giữ cách P4 (tiêu đề `labelKey`, dòng phụ là tên bản ghi). `labelKey` vẫn là chữ nút mở hộp, mục "…" và nút chính trong hộp.
  - `tone: 'danger'`: khai trên form, không trên cạnh máy trạng thái (cùng một form mở từ nhiều nơi) và không dùng `destructive` của lệnh (ADR-002: nghĩa là xoá, giới hạn lô agent). Chỉ form `action`. Admin: không bao giờ là thao tác chính; luôn cuối menu "…" sau vạch ngăn, chữ và icon `--kb-danger`; nút chính trong hộp dạng Nguy hiểm; cùng tông khi mở từ cạnh kanban. Bắt buộc có `bodyKey`.
  - `bodyKey`: câu hậu quả, đoạn đầu thân hộp sau hộp lỗi (nếu có), trước các ô. Không chỗ trống. Câu có điều kiện (đơn đã thu, `{n}` phiếu) không thuộc khoá này; xét cùng S08/S15 khi cần.
  - `prefill`: input → cột của bản ghi nguồn. Admin lấy từ dòng đã đọc sẵn (trang chi tiết, panel, thẻ), không gọi thêm yêu cầu. Chỉ là giá trị đầu: người dùng sửa được, không tính là "đã sửa"; lệnh vẫn kiểm giới hạn và trả lỗi theo ô. Dòng không có cột đó (truy vấn không đọc, giá trị rỗng) thì để ô trống, không báo lỗi. Cột đích thường là cột lưu thật `derived` (mục 7); lõi không tính số nào.
  - Chưa có nguồn manifest, theo quyết định người dùng trên #310: chữ gợi ý có `{max}` không hiện; nút chính dùng `labelKey`, không ghép số tiền vào nút. Admin không tự ghép chữ.
- **Nhãn ô riêng của form: `labels` (làm rõ #244).** Input → khoá copy, cùng khuôn `lines.labels` (§6.7) nhưng tuỳ chọn từng ô: ô không khai giữ `labelKey` của cột. Cần khi nhiều form bind vào cùng một cột với nghĩa khác nhau: "Số đếm được" (kiểm kho) và "Thêm hoặc bớt" (cộng trừ) đều bind `on_hand_delta`. Khoá ngoài `fields` là lỗi `<view>.labels.<ô>: unknown field`. Đây là nhãn module khai trong manifest của chính nó, không phải ghi đè nhãn từ kit hay workspace (G9, ADR-019 §5, vẫn hoãn).
- **Ô số nhận dấu trừ: `signed` (làm rõ #244).** Module không khai khoá này. Lõi suy từ input của lệnh: ô của `fields` bind cột `int` mà input khai cận dưới âm (`.min(-1_000_000)`) thì metadata workspace có `signed: true`, và admin nhận dấu trừ ở đầu. Không khai cận dưới, hoặc cận dưới ≥ 0, thì admin vẫn từ chối dấu trừ như trước. Không áp cho `money` và ô trong `lines`. Lệnh vẫn là nơi kiểm giới hạn.

#### 6.4 Nhiều form cùng entity

`key` cho phép nhiều form cùng `entity` + `mode` (ví dụ form tạo đơn thường và form bán tại quầy gắn lệnh `orders.create_counter_sale`; nhiều form thao tác trên đơn). Khi có `key`, hợp đồng nhận diện form bằng `entity + mode + key`. Form không `key` giữ nhận diện cũ (ADR-019 §6.1) nên module hiện có không đổi.

#### 6.5 Lỗi theo dòng

`details.field` (ADR-019 §4) và `paths`, `fieldCodes` (ADR-019 §8.1) nhận đường dẫn `<lines.input>.<chỉ số>.<input phần tử>`, ví dụ `lines.2.quantity`. Admin focus đúng ô của dòng; lỗi cấp dòng không có ô (ví dụ "không đủ hàng") dùng `lines.2` và hiện dưới dòng đó. `fieldCodes` chỉ có khoá ở cấp đầu và cấp dòng, không sâu hơn.

#### 6.6 Phiên bản hợp đồng

Mọi khoá mới vào phần admin của `contract_hash`. Bổ sung bảng ADR-019 §6.1:

| Phần | Minor | Major |
|---|---|---|
| Form | Thêm form có `key` mới; thêm `quote`; thêm ô vào `lines.fields` cùng binding; thêm `availableWhen`; thêm hoặc đổi `labelKey` (chữ, không phải hợp đồng); thêm, đổi hoặc bỏ `titleKey`, `bodyKey`, `tone`, `prefill` (hiển thị và giá trị đầu, lệnh không đổi); thêm, đổi hoặc bỏ `labels` (chữ, #244). `signed` không phải khoá manifest: đổi cận dưới của input theo luật semver của lệnh | Bỏ hoặc đổi `lines.input`, `lines.entity`, `parentColumn`, `lineIdInput`, binding dòng, `parent`, `quote` đã có; giảm `max` |
| Cạnh chuyển | Thêm `form` cho cạnh mới | Thêm, bỏ, đổi `form` của cạnh đã có |
| Dòng giá trị (§6.7) | Thêm form có dòng giá trị (form `key` mới); thêm ô tuỳ chọn vào `fields`; thêm, đổi, bỏ `labels`, `hints`, `keys` (chữ); thêm `notices` vào output `quote`; thêm hoặc bỏ `placement` | Bỏ hoặc đổi `lines.input`, `lines.query`; bỏ ô; đổi kiểu ô (`text` ↔ `text_list`); giảm `max` |
| Chọn hàng (§6.8) | Thêm `lines.picker`; thêm, đổi, bỏ `picker.columns`, `picker.status`, `picker.keys` (hiển thị) | Bỏ `picker`; đổi `picker.input`, `picker.quantityInput`, `picker.query` |
| Form có cha và form tạo (§6.9) | Thêm, đổi, bỏ `availableWhen`, `placement` của form có `parent`; thêm `lines.initial` vào form `key` mới | Bỏ `lines.initial`; đổi `initial.query`, `initial.input`, `initial.quantityInput` |
| Số và khối liên quan (§9) | Thêm, đổi, bỏ `admin.figures`, `figures` của danh sách, `relatedTo`, `openRef` (hiển thị). Kit chọn số nào thì bỏ số đó là đổi làm hỏng kit: bump major hoặc sửa kit cùng PR | Bỏ một khoá `admin.figures` mà kit đang dùng |
| Giá trị đầu, toast, sửa theo trạng thái, chạy ngay (§6.8) | Thêm hoặc bỏ `defaults` cấp đầu trong output `quote`; thêm, đổi, bỏ `doneKey`; thêm, đổi, bỏ `availableWhen`, `placement` của form `edit`; thêm form `action` có `key` mới không ô (chạy ngay); thêm hoặc bỏ ô, `bodyKey` của form `action` (chuyển giữa chạy ngay và mở hộp) | Không có khoá riêng: đổi input của lệnh theo luật semver của lệnh |

Trên điện thoại, dòng hiện thành thẻ xếp dọc, ô chọn hàng mở toàn màn. Cách trình bày do UX #275 quyết trong khuôn hợp đồng này; nhu cầu ngoài khuôn (quét mã vạch, kéo thả dòng) phải quay lại Tech Lead trước khi code.

#### 6.7 Dòng giá trị và ô danh sách chữ (làm rõ #241, đã duyệt 25/12/2026, PR #325)

**Vấn đề.** Form Thuộc tính của sản phẩm (K01-S02, `docs/design/components/K01.md` §8, `flows/K01.md` Luồng 10) gửi `catalog.set_product_options { productId, options: [{ name, values: string[] }] }`, tối đa 2 thuộc tính. Thuộc tính **không có bảng riêng**: tên nằm ở cột `option1_name`, `option2_name` của sản phẩm, giá trị nằm trên từng biến thể. Dòng con §6.1 lại cần bảng dòng có cột `ref` về cha, id dòng và binding vào cột, nên không dùng nguyên được. Admin cũng chưa có ô nhập một danh sách chữ.

**Các cách đã xét.**

| Cách | Ưu | Nhược |
|---|---|---|
| A. Thêm bảng `catalog.product_option` để dùng nguyên §6.1, thêm kiểu cột mảng chữ | Không thêm chế độ dòng mới | Chép dữ liệu đã có ở sản phẩm và biến thể (hai nơi phải khớp), thêm kiểu cột mới cho lưu, lọc, sắp; quá nặng cho một form |
| B. Lệnh nhận ô phẳng `option1Name`, `option1Values`, `option2Name`, `option2Values` | Chỉ thêm kiểu ô `text_list` | Mất khối "Thuộc tính {n}", nút Thêm/Bỏ thuộc tính của demo đã duyệt; input lệnh và công cụ agent xấu đi |
| **C. Dòng giá trị: `form.lines` không có bảng con, dữ liệu đầu lấy từ một truy vấn có cùng hình input** | Không đổi dữ liệu; demo đã duyệt dựng đủ; lõi chỉ biết "mảng phần tử gồm ô chữ và ô danh sách chữ" | Thêm một nhánh cho validator và admin |

Chọn **C**. Khối xem trước tính bằng `quote` (§6.2) chứ không tính ở trình duyệt: cách lệnh khớp biến thể (thuộc tính theo tên rồi theo vị trí, giá trị không phân biệt hoa thường, biến thể đã xoá không tự quay lại khi thêm giá trị khác, gộp biến thể khi bỏ thuộc tính) là luật của `catalog` (`planOptions`). Tính ở trình duyệt thì lõi phải chép luật đó, và hai bản sẽ lệch. Không dùng chạy thử lệnh (ADR-002) cho xem trước: mỗi lần gõ mở một transaction có khoá, kết quả là bản nháp chung, không ra câu "thêm 2, giữ nguyên 4".

**Hình dạng.** Nhận diện bằng việc **không có** `entity`:

```ts
type ValueLines = {
  input: string;                      // input mảng của lệnh, ví dụ 'options'
  fields: string[];                   // ô trong phần tử, theo thứ tự. Kiểu ô suy từ JSON Schema của phần tử:
                                      //   chuỗi → 'text'; mảng chuỗi → 'text_list'. Không kiểu nào khác
  labels: Record<string, I18nKey>;    // nhãn từng ô, đủ mọi field (không có cột để lấy labelKey)
  hints?: Record<string, I18nKey>;    // gợi ý dưới ô
  keys: {
    line: I18nKey;                    // tiêu đề khối, chỗ trống {n}: catalog.option.legend "Thuộc tính {n}"
    add: I18nKey;                     // nút thêm dòng: catalog.option.add
    remove: I18nKey;                  // nút bỏ dòng, {n}: catalog.option.remove
    value?: I18nKey;                  // bắt buộc khi có text_list. Nhãn một giá trị, {n}: catalog.option.value_label
    addValue?: I18nKey;               // bắt buộc khi có text_list: catalog.option.add_value
    removeValue?: I18nKey;            // bắt buộc khi có text_list, {value}: catalog.option.remove_value
    savedHint?: I18nKey;              // bắt buộc khi có text_list: catalog.option.saved_hint
  };
  query: QueryName;                   // dữ liệu đầu, xem dưới
  min: number; max: number;           // max ≤ 100; form Thuộc tính: 0 và 2
};
```

**Luật hợp đồng** (validator đầy đủ ở `module-manifest.md` §3.8):

- Chỉ form `mode: 'action'` (cần `idInput`). Form tạo, form sửa có dòng giá trị chưa cần, thêm sau là minor.
- Phần tử phẳng: chỉ ô `text` và **tối đa một** ô `text_list`. Không `lineIdInput`: dòng khớp theo **vị trí** và lệnh tự quyết khớp ra sao. `text_list` chỉ có trong dòng giá trị, không phải kiểu cột (không lưu, không lọc, không sắp), không dùng cho ô đầu form hay dòng bảng §6.1.
- `query`: truy vấn công khai, không phải danh sách, của chính module, cùng khoá quyền với view form (như `quote`). Input có `idInput`; output có `[input]` là mảng phần tử cùng tên ô và cùng loại (chuỗi, mảng chuỗi) với input lệnh. Ví dụ `catalog.get_product_options({ productId }) → { options: [{ name, values }] }`. Agent dùng được như công cụ đọc.

**Admin dựng thế nào** (màn đã duyệt `components/K01.md` §8):

- **Mở:** form `action` có `lines` (dòng bảng hay dòng giá trị) mở thành **trang**, không phải hộp, như form cha có `lines`. Tiêu đề theo §6.3 (vắng `titleKey`: tiêu đề `labelKey`, dòng phụ là tên bản ghi). Nút chính là `labelKey` (quyết định #310).
- **Dữ liệu đầu:** gọi `query` với `{ [idInput]: id }` cùng lô với lần đọc bản ghi. Giá trị của `text_list` có trong dữ liệu đầu là **đã lưu**: hiện chữ chỉ đọc (`role=textbox aria-readonly`), chỉ có nút bỏ, không sửa chữ. Giá trị thêm trong form là ô nhập. Bỏ một giá trị đã lưu rồi gõ lại đúng chữ đó thì là giá trị mới; lệnh tự khớp. `query` trả mảng rỗng thì form mở sẵn một dòng trống.
- **Khối dòng:** mỗi dòng là `fieldset`, tiêu đề `keys.line` với {n}, nút `keys.remove`. Nút `keys.add` ẩn khi đủ `max`. Gợi ý `hints` của ô `text` chỉ ở dòng đầu; gợi ý của ô `text_list` ở dòng chung của nhóm mọi dòng, đổi thành `keys.savedHint` khi dòng có giá trị đã lưu, và nhường chỗ cho lỗi.
- **Ô `text_list`:** mỗi giá trị một dòng nhập + nút `keys.removeValue`; nút `keys.addValue`. Gõ hoặc dán dấu phẩy thì tách thành nhiều dòng, bỏ khoảng trắng đầu cuối, nên admin không nhập được giá trị có dấu phẩy. Enter ở dòng cuối có chữ thì thêm dòng, ở dòng khác thì xuống dòng sau. Bỏ dòng cuối của nhóm thì còn một dòng trống. Thứ tự là thứ tự gửi; v1 không kéo đổi thứ tự. **Admin không tự kiểm trùng**: luật trùng (ví dụ không phân biệt hoa thường) là của module, báo qua `quote.issues`.
- **Gửi:** như form `action` (§6.3) gửi đủ mọi ô, cộng `[input]`: bỏ giá trị trống trong `text_list`; bỏ dòng mà mọi ô trống; dòng còn lại gửi `text` đã cắt khoảng trắng và `text_list` theo thứ tự. Lệnh vẫn kiểm mọi thứ.
- **Xem trước (`quote`):** gọi khi mở và sau mỗi thay đổi theo nhịp §6.2. `notices` hiện trong khối xem trước dưới các dòng (nền `--kb-surface-2`, `info`, `aria-live=polite`), mỗi câu một dòng, theo thứ tự trả về. Admin chỉ nhận khoá trong namespace của module sở hữu form, có trong bảng chữ; khoá khác thì bỏ, không hiện chữ thô. `params` số định dạng như cột `int`, chuỗi chèn như chữ thường. Đang tính thì giữ câu cũ. `quote` lỗi mà form không có cột `values` (chỉ `notices`) thì ẩn khối, không dùng câu "Chưa tính được tiền".
- **Đường dẫn lỗi** (mở rộng §6.5, chỉ cho `quote.issues`): `field` có thể là `''` (cả form), `<input>` (cả mảng), `<input>.<i>`, `<input>.<i>.<ô>`, và với `text_list` thêm `<input>.<i>.<ô>.<k>` để viền đỏ đúng giá trị thứ `k`. Chỉ số theo mảng **đã gửi** (sau khi bỏ dòng, giá trị trống); admin tự giữ ánh xạ về dòng trên màn. Lỗi của ô `text_list` hiện ở dòng chung nhóm. `fieldCodes` của lệnh giữ ba cấp như §6.5 (lõi đã cắt `options.0.values.3` về `options.0.values`).
- **Lỗi khi lưu:** lỗi cấp `<input>` và lời từ chối không gắn ô thay chỗ khối xem trước (nền `--kb-danger-soft`, `circle-alert`, `role=alert`, nhận focus). `schemaFieldCodes` luôn kèm khoá cấp đầu `<input>` khi có lỗi cấp dòng, nên lỗi cấp `<input>` chỉ hiện khi **không** có lỗi cấp dòng nào; có thì focus ô sai đầu tiên.
- **Sau khi lưu:** như form `action` hiện có: toast kèm Hoàn tác. Toast riêng (`catalog.done.options`, `catalog.done.options_saved`) khai bằng `form.doneKey` (§6.8, K01-P6); chưa khai thì toast chung. Chữ nút "Lưu thuộc tính" vẫn chưa có nguồn (nút chính là `labelKey`, quyết định #310).

**`placement: 'menu'`.** Form `action` có cờ này không bao giờ là nút chính của trang chi tiết hay panel: nằm trong "…", sau các thao tác thường, trước nhóm `tone: 'danger'`. Form `action` hoặc form `edit` (K01-P6, §6.8); khai cùng `tone` là lỗi (danger đã ở cuối "…"). Dùng cho Thêm/Sửa thuộc tính để nút chính vẫn là Sửa bản ghi (Luồng 10 bước 1).

**Hai nhãn Thêm/Sửa thuộc tính** không cần khoá lõi mới: `catalog` khai hai form `action` cùng lệnh, cùng khối `lines`, khác `key`, `labelKey` và `availableWhen` trên một cột `enum` của sản phẩm cho biết sản phẩm đã có thuộc tính chưa (cột lưu sinh từ `option1_name`, tên do Dev đặt). Đây là việc của module.

**Không thuộc hợp đồng này:** đổi tên giá trị mà giữ biến thể (Q-S02a, để sau), kéo đổi thứ tự giá trị.

#### 6.8 Chọn hàng, giá trị đầu chứng từ, toast riêng, sửa theo trạng thái, lệnh chạy ngay (làm rõ K01-P6; hướng đã duyệt 25/12/2026 trên PR #334, chi tiết duyệt khi merge PR làm rõ này)

**Vấn đề.** Soát trước K01-S06 đến S10 (#245–#247, `docs/design/flows/K01.md` mục "Soát trước S04 đến S10" B1, B4, B5) thấy năm chỗ màn đã duyệt cần mà hợp đồng form chưa có: ô chọn hàng nhiều món, điền sẵn ô đầu đơn, toast riêng từng lệnh, lối sửa đơn chỉ hiện ở trạng thái còn sửa được, lệnh không có ô chạy ngay. Người dùng duyệt nhóm C (comment quyết định trên PR #334): gộp thành một story lõi **K01-P6** đứng trước S06. Phần dưới là hợp đồng; luật validator và chuỗi lỗi ở `module-manifest.md` §3.9.

##### A. Ô chọn hàng `lines.picker`

Chỉ cho dòng bảng (§6.1, có `entity`), không cho dòng giá trị (§6.7).

```ts
type LinePicker = {
  input: string;            // ô `ref` của phần tử dòng nhận id món đã chọn, ví dụ 'variantId'
  quantityInput: string;    // ô số nguyên của phần tử dòng; chọn thêm thì cộng vào ô này, ví dụ 'quantity'
  query: QueryName;         // truy vấn chọn của CHÍNH module sở hữu form (hình cố định dưới)
  columns: Array<{          // 0–3 cột phụ dưới tên món, theo thứ tự
    field: string;          // khoá trong items[].values
    kind: 'text' | 'code' | 'int' | 'money';   // 'code' = chữ mono (mã hàng)
    labelKey?: I18nKey;     // chữ ngắn đi sau giá trị, không chỗ trống: inventory.available_short "có thể bán"
  }>;
  status?: {                // tối đa một nhãn trạng thái trên dòng (Sắp hết, Hết hàng)
    field: string;          // khoá trong items[].values, giá trị chuỗi
    values: Record<string, { key: I18nKey; tone: 'warning' | 'danger' }>;  // giá trị khác: không nhãn
  };
  keys: {
    title: I18nKey;         // nút mở và tiêu đề picker: orders.pick_items
    hint: I18nKey;          // khi chưa chọn món nào: orders.pick_none
    picked: I18nKey;        // vùng aria-live, {n} = số đã chọn của món vừa chạm: orders.picked
    submit: I18nKey;        // nút thêm vào chứng từ, {n} = tổng số đã chọn: orders.pick_submit
    empty?: I18nKey;        // không có món nào khi chưa tìm: catalog.empty
    emptyBody?: I18nKey;    // catalog.empty_body
  };
};

// Truy vấn chọn: defineQuery (không phải truy vấn danh sách) của chính module, cùng khoá quyền với view form.
input:  { q?: string; cursor?: string | null; limit?: number }   // q theo ADR-009 §5; limit 1–50, mặc định 25
output: {
  items: Array<{ id: UUID; title: string; values: Record<string, string | number | null> }>;
  nextCursor: string | null;
}
```

**Nguồn "số có thể bán" (và vì sao là truy vấn của chính module).**

- Lõi không biết "biến thể", "tồn", "ngừng bán". Module chứng từ viết truy vấn chọn. Với Đơn hàng (`orders.pick_variants`, tên do Dev đặt): đọc trang biến thể **đang bán** của `catalog` (tìm `q`, phân trang, đã gộp trạng thái sản phẩm và biến thể), rồi đọc **một lần** số có thể bán của các id đó từ truy vấn công khai của `inventory` (cùng truy vấn `quote` dùng, §6.2), ghép thành `values` (giá bán, mã hàng, có thể bán, trạng thái tồn). Biến thể ngừng bán không có trong `items`. Biến thể theo dõi tồn mà **chưa có dòng tồn** (quyết định nhóm A: dòng tồn tạo ở biến động đầu tiên) có thể bán = 0, trạng thái Hết hàng. Biến thể không theo dõi tồn: `null`, admin để trống, không nhãn.
- Không dùng thẳng truy vấn danh sách của `catalog` với `include.ext` (hướng ghi ngắn trong comment #245): `ext` vắng khi chưa có dòng tồn, nên lõi không phân biệt được "chưa có dòng = 0" với "không theo dõi tồn" nếu không biết nghĩa ngành; validator của một module cũng không kiểm được cột của module khác. Truy vấn của chính module thì validator kiểm đủ, như `quote` (§6.2) và `query` của dòng giá trị (§6.7). Câu "ô chọn hàng hiện Có thể bán qua `include.ext`" ở §2.5 thay bằng mục này; `extends` vẫn dùng cho màn Sản phẩm.
- Truy vấn chọn gọi truy vấn của module khác theo luật `ctx.query` của ADR-018 (A3): kiểm quyền của người xem, actor `system` đi qua. Người xem không có quyền đọc tồn thì cột đó là `null`, không làm hỏng cả picker. Bối cảnh của truy vấn tự viết hiện chưa có `query(name, input)` (chỉ lệnh có); `quote` của S06 cũng cần đúng thứ này (§6.2 "một câu `resolve_variants`, một câu tồn"), nên P6 thêm, cùng luật kiểm quyền và cùng transaction đọc như lệnh. Không phải quyết định mới: hiện thực phần ADR-018 A3 và §6.2 đã duyệt.
- Không giá vốn, không dữ liệu cá nhân trong picker của đơn. Picker của phiếu nhập (S14) là truy vấn chọn riêng của `purchasing` (có thể có giá vốn, khoá quyền của phiếu nhập).
- Hiệu năng: p95 < 150 ms có `q` trên 5.000 biến thể, đo dưới vai `kitbase_app` (hai câu đọc; tìm dưới RLS quét theo workspace, ADR-009 §5, §8).

**Admin dựng thế nào** (màn đã duyệt: `components/K01.md` §2, `flows/K01.md` Luồng 1 bước 2–3):

- Khối dòng có `picker` hiện nút `keys.title` thay cho nút thêm dòng trống. Ô `input` trên từng dòng không còn là ô chọn riêng mà là chữ chỉ đọc: tên món lấy từ `title` khi vừa chọn; dòng đã lưu lấy theo `include.refs` của `lines.query` như hiện có, nên món đã ngừng bán trên đơn cũ vẫn có tên. Đổi món là bỏ dòng rồi chọn lại. Ô `quantityInput` hiện dạng bớt / ô số / thêm (nút 44px); lệnh vẫn kiểm giới hạn.
- Picker: điện thoại là sheet toàn màn, từ 768px là hộp thoại. Ô tìm tự focus. Gọi truy vấn chọn khi mở (không `q`) và sau mỗi lần gõ theo nhịp §6.2 (300 ms, tối đa một yêu cầu đang chạy). Chỉ gửi `q` khi chữ gõ hợp luật ADR-009 §5 (có ít nhất một từ từ 2 ký tự); chưa hợp thì giữ danh sách không lọc. Cuộn tới cuối thì đọc tiếp bằng `nextCursor`.
- Mỗi dòng picker: `title`; các `columns` theo renderer của `kind` (`money` theo đồng, `int` nhóm số kiểu vi-VN, `code` chữ mono; giá trị `null` hoặc thiếu thì bỏ cột đó, kể cả `labelKey`); nhãn `status` là chữ + icon + tông KM5 (`warning`: `clock`, `--kb-warning`; `danger`: `circle-alert`, `--kb-danger`). Mọi món trả về đều chọn được (hết hàng vẫn chọn, lệnh xác nhận chặn sau).
- Chạm hoặc Enter: món đó +1, số đã chọn hiện ở phải dòng, vùng `aria-live` đọc `keys.picked`; picker không đóng (KO11, cố ý). Nút `keys.submit` có `{n}` là tổng số đã chọn; khi 0 thì `aria-disabled` và hiện `keys.hint`.
- Bấm thêm: duyệt các món theo thứ tự chạm lần đầu. Form đã có dòng cùng id ở ô `input` thì cộng số đã chọn vào `quantityInput` của dòng đầu tiên đó; chưa có thì thêm dòng `{ [input]: id, [quantityInput]: số đã chọn }`, ô khác để trống cho `quote.lines[].defaults` điền (đơn giá, §6.2). Nếu số dòng sau khi thêm vượt `max` thì không thêm gì, picker giữ nguyên lựa chọn và hiện `admin.lines_max`. Đóng picker mà không bấm thêm thì bỏ lựa chọn.
- Trạng thái: đang tải là khung xương; tìm không ra `admin.pick_empty`; không có món nào khi chưa tìm thì `keys.empty` + `keys.emptyBody` (vắng thì `admin.pick_empty`); lỗi tải `admin.load_error` + Thử lại, trong khung picker.

##### B. `defaults` cấp đầu của `quote`

- Output `quote` (§6.2) thêm `defaults?: Record<string, unknown>` cùng cấp `values`, `lines`: giá trị gợi ý cho **ô đầu chứng từ**. Khoá là ô hiện trong form (`fields`, không gồm `idInput`, `parent.input`, `lines.input`); giá trị cùng kiểu với input lệnh.
- Chỉ form `create` (có hoặc không `parent`) dùng. Form `edit`, `action` bỏ qua `defaults` cấp đầu, nên một `quote` dùng chung cho tạo và sửa vẫn hợp lệ. `lines[].defaults` giữ như §6.2.
- Mỗi ô đầu ở một trong ba trạng thái: **trống**, **do `defaults` điền**, **người dùng nhập** (kể cả xoá trắng). Khi có output mới: ô trống hoặc ô do `defaults` điền nhận giá trị mới; output không còn khoá đó thì ô do `defaults` điền về trống (bỏ khách thì người nhận đã điền theo khách cũ không ở lại); ô người dùng nhập không bao giờ bị đổi. Ô có `prefill` (§6.3) coi như người dùng nhập với luật này, và vẫn không tính là "đã sửa" khi hỏi bỏ thay đổi.
- Khi form có `defaults` cấp đầu, admin gọi lại `quote` khi **bất kỳ** ô nào trong input đổi (§6.2), cùng nhịp 300 ms.
- Dữ liệu cá nhân: output `quote` đã đánh dấu `pii` (§6.2); không ghi log. `quote` của đơn đọc tên, SĐT liên hệ qua truy vấn công khai của `contacts` với quyền người xem; không có quyền thì không có khoá đó trong `defaults`, không báo lỗi (#246 mục 3).

##### C. Toast riêng `form.doneKey` (B1)

- Khoá chữ cho toast sau khi lệnh của form chạy xong, thay `admin.saved`, `admin.parent_done`, `admin.changed`. Mọi mode. Nút Hoàn tác giữ nguyên.
- Chỗ trống chỉ `{code}` hoặc `{name}`, cả hai điền bằng `titleField` của: **bản ghi nguồn** với form `action` và form có `parent` (cùng nguồn với `titleKey`, §6.3); **bản ghi vừa lưu** với form `create` không `parent` (bản ghi admin đọc khi mở trang chi tiết sau khi tạo) và form `edit`. Chưa có giá trị (đọc lỗi, rỗng) thì dùng toast chung; không bao giờ hiện chỗ trống thô.
- Không chỗ trống nào khác. Chữ có `{amount}` (`orders.done.collect`, `orders.done.refund`) và câu có điều kiện (`orders.done.cancel_paid`) phải đổi thành câu không số trước khi khai (UX, theo quyết định nhóm B và D).
- Cạnh kanban hoặc list có `form` dùng `doneKey` của form đó; cạnh không `form` giữ `admin.changed`. Sửa trên ô (ADR-024) giữ toast hiện có, không dùng `doneKey`.

##### D. Form sửa theo trạng thái: `availableWhen`, `placement: 'menu'` trên form `edit` (B4)

- Form `edit` nhận `availableWhen` cùng luật với form `action` (cột của entity; giá trị `enum` hợp lệ; có view `detail` đọc cột đó), thêm một luật: `query` của form sửa cũng đọc cột đó (để lưới sửa trên ô có giá trị mà quyết định). `labelKey` vẫn tuỳ chọn; vắng thì `admin.edit`.
- Không thoả `availableWhen`: ẩn lối sửa ở trang chi tiết và panel xem nhanh; ô của dòng đó trên lưới hiện như chỉ đọc (ADR-024). Mở thẳng route sửa vẫn được; lệnh quyết định và trả lỗi (ví dụ `orders.error.status_locked`) như mọi lần. `availableWhen` chỉ để gọn trang, không phải kiểm quyền.
- `placement: 'menu'` trên form `edit`: lối sửa vào "…" thay cho liên kết riêng ở đầu trang, chung nhóm với form `action` có `placement: 'menu'`, theo thứ tự khai trong `admin.views`, trước nhóm `tone: 'danger'`. Vắng: giữ liên kết "Sửa bản ghi" như hiện nay.

##### E. Lệnh không có ô chạy ngay (B5)

- Form `action` có `fields` rỗng, không `lines`, không `bodyKey`, không `tone` thì bấm là chạy: **không mở hộp**. Áp ở nút chính, mục "…", panel xem nhanh, và khi thả thẻ hoặc đổi trạng thái trên dòng qua cạnh có `form` trỏ tới form đó (khi đó giống cạnh không `form`).
- Đang chạy: nút `aria-disabled`, chữ `admin.saving`, chặn bấm lần hai. Xong: đọc lại bản ghi, toast (`doneKey` hoặc chung) kèm Hoàn tác (KO8). Bị từ chối: hộp lỗi đầu trang (`role=alert`) với lời từ chối theo bảng chữ, cộng câu `admin.action_conflict` khi trạng thái đã đổi (§6.3); trên kanban như hiện có (`admin.board_reverted`).
- Form có `bodyKey` hoặc `tone: 'danger'` vẫn mở hộp dù không có ô, vì có câu hậu quả người dùng phải đọc.
- Chỉ form `action` được có `fields` rỗng; form `create`, `edit` vẫn bắt buộc có ô. Mọi input bắt buộc của lệnh ngoài `idInput` phải do admin tự điền (`toInput`, `expectedFromInput` của cạnh mở form), như luật hiện có.
- Lệnh không đổi: agent, API vẫn đi qua Lớp lệnh với chạy thử và áp dụng như mọi lệnh. Chỉ admin bỏ bước hộp.

**Không thuộc P6:** toast có số (nhóm D: S08 ca 7 kiểm ở kết quả lệnh); lời từ chối có tham số (nhóm B chọn phương án b); tông và icon cho cột `enum` nói chung (chip trạng thái đơn, danh sách Kho). `status` ở đây chỉ dùng trong picker; tông trạng thái chung nếu cần thì là làm rõ riêng.

#### 6.9 Form có bản ghi cha và form tạo (làm rõ 29/12/2026, lõi K01-P7)

**Vấn đề.** Soát trước S11–S18 (UX, PR #364, H2–H8) thấy cùng một nhóm thiếu lặp ở S10, S11, S12, S14, S15, S16. Gom vào **một** story lõi K01-P7. Luật validator ở `module-manifest.md` §3.10.

**A. `availableWhen`, `placement: 'menu'` cho form `create` có `parent` (H5).** Cùng nghĩa với form `action` (§6.3, §6.8 D), nhưng `availableWhen.field` là cột `enum` của **bản ghi cha**. Chỉ khai được khi bảng cha thuộc chính module và view `detail` của bảng cha đọc cột đó. Lệnh vẫn kiểm trạng thái. Dùng cho Thu tiền (S10), Trả hàng và Hoàn tiền (S12), Trả tiền (S15).

**B. Dòng dựng sẵn `lines.initial` (H7).** Cho form `create` có `parent` và dòng bảng (§6.1): form mở ra với đủ các dòng lấy từ một truy vấn, người dùng chỉ sửa số.

```ts
initial?: {
  query: QueryName;        // truy vấn công khai, không phải danh sách, của chính module, cùng khoá quyền với view
  input: string;           // ô của phần tử dòng giữ id dòng gốc, ví dụ 'orderLineId'; hiện title, chỉ đọc
  quantityInput: string;   // ô số nguyên, dạng bớt / ô số / thêm, từ 0
};
// Truy vấn: input { [parent.input]: UUID }
// output { lines: Array<{ title: string; values: Record<ô của phần tử, giá trị> }> }   // 0–100 dòng
```

- Không thêm, không bỏ dòng; không dùng chung với `picker`. Admin gửi **mọi** dòng, kể cả số 0; **lệnh** bỏ dòng 0 và từ chối khi không còn dòng nào. Nhờ vậy chỉ số dòng trong lỗi (§6.5) luôn khớp màn.
- Số chỉ đọc của dòng (đã mua, đã trả, còn trả được) đi qua `quote.lines[].values` như §6.2.
- Truy vấn trả mảng rỗng: hiện `admin.lines_empty`, nút lưu vẫn bấm được và lệnh trả lý do (ví dụ `orders.return_done`).
- Ô `bool` trong dòng dựng thành ô chọn, như ô đầu form (H8).

**C. Nút cho form tạo có `key` (H3).** Trang danh sách của bảng có một nút cho mỗi form `create` không `parent`: form không `key` là nút chính, form có `key` là nút viền cạnh nó, theo thứ tự khai trong `admin.views`, chữ là `labelKey` (form không khai thì chữ chung như nay). Form `create` có `key` và không `parent` vì vậy **bắt buộc** `labelKey`. Nút lưu của trang tạo cũng dùng `labelKey` khi có.

**D. Giá trị sẵn khi mở form (H4).** Form `create` mà output `quote` có khai `defaults` cấp đầu (§6.8 B) thì admin gọi `quote` ngay khi mở, không đợi lần sửa đầu. Ngày hôm nay, Tiền mặt, tiền hoàn đi đường này; không thêm khoá "giá trị mặc định" riêng.

**E. Khối liên quan hiện cột (H2).** Mỗi dòng của khối liên quan hiện `columns` của view `list` của bảng con (điện thoại: dòng hai tầng), thay cho chỉ một chữ `titleField`. Không thêm khoá manifest; metadata `related[]` thêm `columns`.

**F. Ô không phải thông tin của chứng từ (H6): lưu cột, không thêm loại ô mới.** Khách đưa, tiền thối, trả trước, phương thức là cột thật của đơn hoặc phiếu (tên ở §13.2, §13.5). Lý do: đó là việc đã xảy ra, cần xem lại và in lại được; hợp đồng form giữ một luật "mỗi ô gắn một cột".

**G. Hạng mục chỉ hiện giá trị chọn được (H10): không cần việc lõi.** Admin đã lấy danh sách lựa chọn từ `enum` của **input lệnh**, không phải của cột. Lệnh khai đúng tập được chọn là đủ.

### 7. Tiền, số, đúng/sai và cột suy ra trên admin (cổng 5, bổ sung ADR-019 §5)

- Allowlist admin thêm `int`, `money`, `bool` cho cột module: hiển thị, ô nhập, lọc, sắp. Dùng **chung renderer và ô nhập** với trường tự thêm Number (`scale` 0), Currency, Boolean của C16 (ADR-025 bước 6); story nào làm trước thì dựng, story sau dùng lại. Tiền là số nguyên đồng (luật 7), hiển thị theo mẫu UX của C16.
- Lọc và sắp theo toán tử đã có trong `collection-schema.ts` (`eq`, `gt`, `gte`, `lt`, `lte`, `isNull` cho `int`/`money`; `eq` cho `bool`); mỗi cột trong `sorts` cần index như ADR-009 §8.
- **Cột tính ra** (tổng tiền, có thể bán, còn nợ, trạng thái thanh toán) là **cột lưu thật**, khai `derived` (mục 3.1): cột sinh của Postgres khi chỉ dựa vào cùng dòng, hoặc do lệnh duy trì khi dựa vào dòng khác. Vì là cột thật nên lọc, sắp, bộ lọc có tên dùng như cột thường; không thêm biểu thức tính lúc đọc.
- Điều kiện so hai cột hoặc so với cấu hình (sắp hết, chưa thu đủ, thu thừa) được lưu sẵn thành cột `enum`/`bool` `derived`, để bộ lọc có tên vẫn chỉ so cột với hằng (ADR-019 §1 giữ nguyên).
- **Nguồn cho `form.prefill` (làm rõ #310).** Số điền sẵn của hộp lệnh lấy từ cột lưu thật như trên, do module khai và duy trì. Cột "số còn phải thu" của Đơn hàng (= tổng tiền − đã thu, `money`, `derived`, lệnh của `orders` duy trì) thuộc story đơn hàng: S07 (tổng tiền) và S10 (đã thu, trạng thái thanh toán, ca "Chưa thu đủ"); tên cột đặt ở story đó. "Còn nợ" của phiếu nhập thuộc S15. Lõi (K01-P5) không thêm cột hay phép tính nào.
- **Thứ tự cột "số còn phải thu" (làm rõ 25/12/2026).** Giao đi (S09) dùng `prefill` tiền thu hộ ← số còn phải thu, nên cột này phải có trước khi S09 code. Đề xuất cho PM: S06 tạo cột `payment` (mặc định Chưa thanh toán, vì S06 ca 1 và ca 9 đã cần); S10 thêm `paid_amount` và cột còn phải thu (`derived`; công thức đầy đủ gồm trả hàng, huỷ, thu thừa ở §13.2, chốt 29/12/2026, thay cho `total − paid`); S10 làm **trước** S09 (hai story cùng sửa module `orders` nên vốn phải nối tiếp). Nếu PM giữ S09 trước S10 thì S09 tạo hai cột đó với `paid_amount = 0`, S10 duy trì.
- **Tra cứu chứng từ dưới RLS (làm rõ 25/12/2026, cùng nguyên nhân làm rõ GIN ở ADR-021).** Dưới vai `kitbase_app`, điều kiện `LIKE` của tìm `q` và `@>` không được đưa vào index; phép `=` trên `text`, `uuid` thì có (hàm `LEAKPROOF`). Bảng đơn của shop vài trăm đơn mỗi ngày vượt 50.000 dòng/workspace (fixture ADR-009) trong khoảng nửa năm tới một năm. Vì vậy: tra theo **mã chứng từ** và **mã vận đơn** phải có đường lọc `eq` trên cột có index btree `(workspace_id, <cột>)` (mã chứng từ đã unique); `q` chỉ là đường phụ cho tên, SĐT. Story có `q` trên chứng từ (S06 ca 9, S09 ca 7) đo p95 bằng câu SQL thật của bộ chạy dưới `kitbase_app` ở 200.000 đơn/workspace, ghi số vào PR; vượt mục tiêu ADR-009 §8 thì báo Tech Lead trước khi merge. Không dùng index trigram để biện minh hiệu năng (không dùng được dưới RLS).
- `address`, `json` vẫn bị từ chối.

### 8. Icon module (cổng 6)

Thêm `shopping-bag`, `receipt`, `warehouse`, `truck`, `wallet` vào union `ModuleIconName` là **minor** theo ADR-019 §7, không cần ADR. Thứ tự: UX thêm vào KI8 (`docs/design/components/icons.md`) trước, Dev cập nhật union và test SDK trong cùng PR với module đầu tiên dùng icon đó.

### 9. Dải số, Tổng quan và khối liên quan sang module khác (chốt 29/12/2026; thay bản "hướng, chưa chốt")

Bản trước định thêm kiểu view `kind: 'summary'`. Bản chốt nhẹ hơn: module khai **từng con số** một lần, rồi con số đó dùng được ở hai chỗ là đầu danh sách (S16) và Trang chính do kit xếp (S18). Luật validator ở `module-manifest.md` §3.11, §6.2.

#### 9.1 Module khai con số

```ts
admin.figures?: Record<string, {
  labelKey: I18nKey; hintKey?: I18nKey;
  kind: 'int' | 'money';
  query: QueryName;        // truy vấn công khai tự viết của chính module; quyền của số = quyền của truy vấn
  field: string;           // trường số nguyên trong output
  period?: true;           // có: input { from?, to? }; không: input {}
  open?: { entity: EntityName; namedFilter?: string };   // danh sách mở ra khi bấm, cùng module
}>;
```

- Một truy vấn được phục vụ nhiều số; admin gộp, mỗi truy vấn chạy một lần cho một kỳ.
- `from`, `to` là ngày `YYYY-MM-DD` **theo giờ Việt Nam**, gồm cả hai đầu. Truy vấn đổi sang nửa khoảng UTC `[from 00:00 +07, to + 1 ngày 00:00 +07)`, dùng một hàm chung của SDK (§13.7).
- Người xem thiếu quyền, hoặc module tắt: số đó **không có** trong metadata, không phải bằng 0. Không có dữ liệu: truy vấn trả 0, không trả `null`.

#### 9.2 Đầu danh sách và lọc theo ngày (H9, lõi K01-P8)

- View `list` nhận `figures?: { keys: string[]; dateField?: string; prompt?: { query, field, bodyKey, form: { entity, key? } } }`. Dải số hiện trên danh sách. Số có `period` theo khoảng ngày **đang lọc trên `dateField`**; không lọc ngày thì tính mọi ngày. Các bộ lọc khác không đổi dải số.
- `prompt`: khi trường đúng/sai `field` của truy vấn là `true` thì hiện câu `bodyKey` và một nút mở form `create` đó, chỉ với người có quyền chạy lệnh. Dùng cho "Khai số dư đầu".
- Lọc danh sách nhận cột `date`, `datetime`: Hôm nay, 7 ngày (hôm nay và 6 ngày trước), Tháng này, Chọn khoảng ngày. Admin dịch ra `gte`/`lte` đã có trong lớp truy vấn (cột `datetime` theo ngày Việt Nam), giữ trong đường dẫn như bộ lọc khác. Không thêm toán tử.

#### 9.3 Trang chính do kit xếp (H12, làm trong S18)

```ts
// manifest kit
home?: {
  titleKey: I18nKey; emptyKey?: I18nKey;
  actions?: Array<{ entity: EntityName; key?: string }>;     // tối đa 3 form 'create' không parent: Tạo đơn, Bán tại quầy
  blocks: Array<{ labelKey: I18nKey; layout: 'tiles' | 'list'; period?: true; figures: `${ModuleId}.${string}`[] }>;
};
```

- Kit chỉ chọn và xếp, không có logic. Đọc từ kit **trong bản code đang chạy**, như `moduleOrder` (`module-manifest.md` §6.1), nên workspace đã cài nhận được sau khi cập nhật.
- Khối `period` có bộ chọn Hôm nay (mặc định), 7 ngày, Tháng này; đổi kỳ chỉ tải lại khối đó. Mỗi khối tải và báo lỗi riêng. Khối không còn số nào thì ẩn. Không còn khối nào, hoặc kit không khai `home`: giữ Trang chính hiện nay.
- S18 ca 5 đạt nhờ quyền của từng truy vấn, không có luật riêng cho Nhân viên. Doanh thu, tiền đã thu dùng khoá riêng `orders.view_revenue`, vì Nhân viên đã có khoá xem đơn.

#### 9.4 Khối liên quan sang module khác (H11, lõi K01-P8)

- `admin.relatedTo?: Array<{ entity: EntityName; table: string; labelKey?: I18nKey }>`: module phụ thuộc gắn danh sách **của mình** vào trang chi tiết của bảng thuộc module nó `dependsOn`. Ví dụ Đơn hàng gắn `sales_order` vào `contacts.contact`. Module đích không biết gì; người xem thiếu quyền xem danh sách đó, hoặc module tắt, thì khối không có.
- View `list` nhận `openRef?: <cột ref>`: tiêu đề dòng là tiêu đề của bản ghi được trỏ và bấm dòng mở bản ghi đó, không mở dòng thống kê. Dùng cho "Khách đã mua" (`contact_id`); bảng này không cần `titleField`.

### 10. Sự kiện tối thiểu

Payload chỉ có id, số lượng, số tiền, trạng thái; không tên, SĐT, địa chỉ, ghi chú. Bắt đầu ở `version: 1`.

| Sự kiện | Bản ghi gốc | Ai nghe (dự kiến) |
|---|---|---|
| `catalog.variant_created`, `catalog.variant_updated`, `catalog.variant_tracking_changed` | `product` | `inventory` (bản chép), website C11 |
| `inventory.stock_changed` (`variantId`, các delta, `onHand`, `reserved`, `reason`, `source`) | `stock_level` | luật C09, website C11 |
| `orders.order_created`, `orders.order_status_changed` (`from`, `to`), `orders.payment_recorded`, `orders.return_created` | `sales_order` | luật C09, agent C08 |
| `purchasing.receipt_posted`, `purchasing.receipt_cancelled`, `purchasing.supplier_paid` | `purchase_receipt` | — |
| `cashbook.entry_recorded`, `cashbook.entry_removed` | `cash_entry` | — |

Story được thêm sự kiện; đổi payload không tương thích cần phiên bản mới và ghi `CHANGELOG.md` của module.

### 11. Trình tự hiện thực và story lõi đề xuất

Phần lõi tách thành story riêng đứng trước story K01 dùng nó (brief cho phép ở mục Rủi ro). **PM tạo story và issue**; bảng dưới là đề xuất phạm vi.

| Story lõi | Nội dung | Chặn | Size |
|---|---|---|---|
| **K01-P1** · Tiền, số, đúng/sai trên admin | Mục 7: allowlist, renderer, ô nhập, lọc/sắp; dùng chung với C16 bước 6 | S01 | core |
| **K01-P2** · Lớp lệnh cho chứng từ | Mục 3.1 `derived`, 3.2 `caller` + `nested`, 3.4 `checkPermission`, mục 4 `document_sequence` + `ctx.nextNumber` + `autoNumber`, mục 5 `docref` + `ctx.callerModule` + `include.refs`; migration bảng lõi mới, không backfill | S04, S06 | core |
| **K01-P3** · Form có dòng con và tính thử | Mục 6.1, 6.2, 6.4, 6.5 | S06, S12, S14 | core |
| **K01-P4** · Form thao tác, form tạo từ bản ghi cha | Mục 6.3 | S08, S09, S10 | core |
| **K01-P6** · Chọn hàng, giá trị đầu chứng từ, toast riêng, sửa theo trạng thái, lệnh chạy ngay (thêm 25/12/2026) | Mục 6.8 | S06 (picker, `doneKey`), S07 (`defaults` cấp đầu), S08–S10 (form sửa theo trạng thái, lệnh chạy ngay, `doneKey`) | core |
| **K01-P7** · Form có bản ghi cha và form tạo (thêm 29/12/2026) | Mục 6.9 A–E | S07 (D: kênh gần nhất có sẵn khi mở form), S10 (A: Thu tiền theo trạng thái; D: ngày, phương thức), S11, S12, S15; S14, S16 dùng C, D, E | core |
| **K01-P8** · Dải số, lọc theo ngày, khối liên quan sang module khác (thêm 29/12/2026) | Mục 9.1, 9.2, 9.4 | S16, S17, S18 | core |

P7 và P8 cùng sửa `apps/admin` và metadata workspace nên làm nối tiếp. Mục 9.3 làm trong S18. P7 làm **ngay sau S06, trước S07**: S07 và S10 cũng gặp các thiếu này, và cả ba cùng sửa `record-form.tsx`. S06 không chờ P7: trong lúc chưa có, nút tạo dùng chữ chung và khối dòng đơn chỉ hiện tên món. Thứ tự đề xuất cho đợt 2–4: S06 → P7 → S07 → S08 → S10 → S09 → S11 → S12 và S13 → S14 → S15 (hai nhánh song song, khác module) → P8 → S16, S17 → S18.

Thứ tự: P1 → S01–S03 (song song P2) → S04 sau P2 → P3 → S06, S07 → P4 → S08–S11. P3 làm được song song S04, S05. UX #275 thiết kế theo mục 6 trước khi P3 code. P6 đứng trước S06; P6 sửa cùng `record-picker.tsx`, `record-lines.tsx`, `record-form.tsx` với C16-S07 (#271) nên hai story làm nối tiếp, không song song. Tech Lead cập nhật `module-manifest.md` (chuẩn 1.4: `derived`, `autoNumber`, `docref`, khối `form` mới) khi P2/P3 bắt đầu.

Migration: chỉ thêm (bảng `platform.document_sequence`; schema module mới). Không đổi bảng đã có, không backfill; nâng cấp bản tự host an toàn theo ADR-023. Ngoại lệ (29/12/2026): migration tạo `customer_stats` của S17 điền số liệu từ đơn đã có (§13.6).

### 12. Bằng chứng bắt buộc (Dev/QA, Postgres thật)

- **Bán trùng:** hai kết nối giữ hàng song song trên biến thể còn 1: đúng một thành công, tồn không âm. Cặp khoá chéo ở mục 2.4: không deadlock lọt ra người dùng.
- **Phương trình tồn:** chuỗi thao tác ngẫu nhiên (xác nhận, giao, hoàn về, trả, nhập, huỷ, điều chỉnh, kèm hoàn tác xen kẽ): `on_hand = Σ delta`, `reserved = Σ delta` cho mọi biến thể; sổ không có `UPDATE`/`DELETE`.
- **Phương trình tiền:** `paid_amount = Σ order_payment`; mỗi `order_payment`/`receipt_payment` có đúng một `cash_entry` cùng số tiền; tồn quỹ = số dư đầu + thu − chi theo phương thức.
- **Hoàn tác:** hoàn tác xác nhận đơn A sau khi đơn B giữ cùng biến thể → được, số đúng; hoàn tác khai tồn ban đầu khi có dòng sổ sau → `later_movement_exists`; Nhân viên hoàn tác xác nhận của mình mà không có khoá Kho → được; lệnh `caller` ở cấp trên cùng → bị từ chối; tạo liên hệ + đơn rồi hoàn tác → cả hai mất, đúng thứ tự khoá ngoại.
- **Số chứng từ:** 20 lần tạo song song → 20 mã khác nhau liên tiếp; chạy thử không tiêu số; hoàn tác rồi làm lại giữ mã cũ; RLS A↔B dãy số độc lập.
- **`docref`:** module không giả được `source` của module khác; người không quyền thấy `hidden: true`; không N+1.
- **Quyền:** Nhân viên ghi thu tiền đơn được, gọi truy vấn sổ quỹ bị từ chối; truy vấn, `quote`, `resolve` không trả giá vốn cho Nhân viên; `checkPermission` chặn tạo liên hệ khi thiếu quyền.
- **Log:** không có tên người nhận, SĐT, địa chỉ, ghi chú, người nộp/nhận của fixture (luật 6).
- **Hiệu năng:** `quote` p95 < 150 ms (đơn 20 dòng); xác nhận đơn 20 dòng < 300 ms; danh sách Tồn kho p95 theo ADR-009 §8 trên 5.000 biến thể.

### 13. Hợp đồng chốt cho S11 đến S18 (làm rõ 29/12/2026)

Tên lệnh, bảng, cột là đề xuất; Dev được đổi tên miễn giữ hợp đồng. Riêng cột `enum` phải đúng tên vì chữ tra theo tên cột (`flows/K01.md`, PR #364). Mọi lệnh ngược đi theo §3.

#### 13.1 Khoản thu chi gắn chứng từ (dựng ở S10, dùng lại ở S11, S12, S15)

```ts
// cashbook.record_linked_entry · internal, inverse: caller
input:  { direction: 'in' | 'out'; category: 'order' | 'refund' | 'supplier'; method: 'cash' | 'bank';
          amount: int /* > 0 */; entryDate: Date; source: DocRef; party?: string;
          restore?: { entryId: UUID; code: string } }   // chỉ khi ctx.source.kind === 'undo': làm lại giữ mã PT/PC cũ
output: { entryId: UUID; code: string }                 // cả hai nằm trong audit.output
// cashbook.remove_linked_entry · internal, inverse: caller
input:  { entryId: UUID }                               // từ chối khi source của khoản không thuộc ctx.callerModule
```

Mỗi lần gọi đi đôi với một dòng thanh toán ở module chứng từ, `cash_entry_id` trỏ về khoản (§1).

#### 13.2 Tiền của đơn sau khi trả hàng (S10, S12) và bán tại quầy (S11)

Mục 12 đã chốt `paid_amount = Σ order_payment`, và §1 chốt dòng hoàn tiền mang dấu âm. Vậy "đã thu" là số **ròng**, sau khi trừ mọi lần hoàn (S12 ca 1: 320.000 ₫ hoàn 150.000 ₫, còn 170.000 ₫). Phần dưới là phần ADR chưa ghi: trả hàng làm số phải thu đổi ra sao. Một hàm của `orders` tính tất cả; mọi lệnh đổi tiền của đơn gọi hàm đó.

**Các cột** (`money`, `derived`, không cột nào âm):

| Cột | Cách tính |
|---|---|
| `returned_amount` | `least(total, greatest(V, R − O))` ở đơn Hoàn thành, 0 ở trạng thái khác; V, R, O ở dưới. Mặc định 0, **tạo sẵn ở S10** để công thức không phải viết lại ở S12 |
| `refunded_amount` | Tổng tiền đã hoàn = Σ phần âm của `order_payment`, ghi số dương |
| Phải trả thật `net` (không cần lưu) | 0 khi đơn Đã huỷ; còn lại `total − returned_amount` |
| Còn phải thu | `greatest(0, net − paid_amount)`; riêng khi `payment = refunded` thì 0 |
| Thu thừa (cột của S10 ca 4) | `greatest(0, paid_amount − net)` |
| `settlement` (`enum`) | `owing` khi còn phải thu > 0; `refund_due` khi thu thừa > 0 **và** đơn Hoàn thành hoặc Đã huỷ; còn lại `settled` |

- Hiệu âm **không** lưu và không hiện thành số âm: Còn phải thu hiện 0 ₫, phần dư nằm ở Thu thừa.
- `settlement` cần có vì `availableWhen` và bộ lọc có tên chỉ so một cột với hằng: Thu tiền hiện khi `owing`, Hoàn tiền khi `refund_due`, "Chưa thu đủ" là `owing`.
- Đơn Mới, Đã xác nhận, Đang giao, Hoàn về có thu thừa: Thu thừa vẫn hiện số, nhưng `settlement = settled` nên không có nút Hoàn tiền rồi bị từ chối. **Chưa cho hoàn sớm** vì đơn còn sửa được: hoàn 80.000 ₫ xong rồi thêm hàng thì khách lại nợ, và phần đã hoàn bị hiểu nhầm là giảm giá khi trả hàng. Cần trả tiền ngay thì hoàn tác lần thu rồi ghi lại đúng số.

**`payment`** (trạng thái thanh toán của đơn, tên cột theo S06, nhãn `orders.payment.*`), xét từ trên xuống: `refunded` khi đã thu = 0, từng hoàn tiền, **và** đơn Đã huỷ, hoặc đã trả hết mọi dòng, hoặc không còn phải thu; `unpaid` khi đã thu = 0; `paid` khi đã thu ≥ `total − returned_amount`; còn lại `partial`. Đơn Đã huỷ vì vậy giữ trạng thái đúng số đã thu trước khi huỷ, không tự thành "Đã thanh toán".

**`returned_amount` (chốt 29/12/2026).** Ba số, đều tính trên cả đơn:

- **V**, giá trị hàng đã trả sau giảm giá. Gọi S là tiền hàng, D là giảm giá cả đơn (giảm theo % dùng số tiền đã tính), G là tiền hàng theo đơn giá của **mọi** món đã trả. `V = G − floor(D × G / S)`; **S = 0** (mọi món giá 0 ₫) thì V = 0, không chia. Nhân trước rồi mới chia, bằng số nguyên lớn. Tính cộng dồn nên trả bao nhiêu lần cũng không lệch đồng nào: ba món 100.000 ₫, giảm 100.000 ₫, trả từng món ra 66.667, 66.667, 66.666.
- **R**, **mọi** tiền đã hoàn, trên phiếu trả lẫn `refund_order` (= `refunded_amount`).
- **O**, tiền khách trả thừa từ trước = `greatest(0, Σ tiền thu gộp − total)`. Hoàn phần này không phải là giảm giá cho khách.

Nghĩa: người bán hoàn nhiều hơn giá trị hàng trả (làm tròn, hoàn cả phí giao, xin lỗi khách) thì phần hơn coi như bớt tiền cho khách, khách không nợ lại. Hoàn ít hơn thì khách còn được nhận tiếp. V không gồm phí giao; hoàn phí giao vào `returned_amount` qua R. `refund_order` không bao giờ làm đổi `returned_amount`.

**Giá trị của từng phiếu trả** (lưu trên `sales_return`, `derived`) = phần `returned_amount` tăng thêm khi lập phiếu, không âm. Tổng các phiếu còn hiệu lực luôn bằng `returned_amount`.

Hai cách đã xét và bỏ: lấy số lớn hơn theo **từng phiếu** (đếm trùng khi phiếu 1 hoàn 0, phiếu 2 hoàn cho cả hai); chỉ cộng tiền hoàn **trên phiếu trả** và không trừ O (hai dòng "phản ví dụ" ở bảng dưới).

**Kiểm bằng ví dụ** (nghìn đồng). Trừ khi ghi khác: 2 × 150, không giảm giá, phí giao 20, tổng 320.

| Trường hợp | Đã thu | `returned_amount` | Còn phải thu | Thu thừa | `payment` | `settlement` |
|---|---|---|---|---|---|---|
| Thu đủ, trả 1, hoàn 0 | 320 | 150 | 0 | 150 | `paid` | `refund_due` |
| Thu đủ, trả 1, hoàn 100 | 220 | 150 | 0 | 50 | `paid` | `refund_due` |
| Thu đủ, trả 1, hoàn 150 | 170 | 150 | 0 | 0 | `paid` | `settled` |
| Thu đủ, trả 1, hoàn 320 | 0 | 320 | 0 | 0 | `refunded` | `settled` |
| Thu đủ, trả hết, hoàn 300 (giữ phí giao) | 20 | 300 | 0 | 0 | `paid` | `settled` |
| Thu đủ, trả hết, hoàn 320 (như S12 ca 6) | 0 | 320 | 0 | 0 | `refunded` | `settled` |
| Chưa thu, trả hết | 0 | 300 | 20 (phí giao) | 0 | `unpaid` | `owing` |
| Chưa thu, trả hết, đơn không phí giao | 0 | 300 | 0 | 0 | `unpaid` | `settled` |
| Thu 100, trả 1, hoàn 0 | 100 | 150 | 70 | 0 | `partial` | `owing` |
| Thu 200, trả 1, hoàn 0 | 200 | 150 | 0 | 30 | `paid` | `refund_due` |
| Thu 100 rồi huỷ đơn | 100 | 0 | 0 | 100 | `partial` | `refund_due` |
| Huỷ rồi hoàn 100 (S12 ca 9) | 0 | 0 | 0 | 0 | `refunded` | `settled` |
| Đơn DH000012 của brief: giảm 10, phí giao 30, tổng 320; trả 1, hoàn 150 (S12 ca 1). V = 145 | 170 | 150 | 0 | 0 | `paid` | `settled` |
| Hai phiếu: trả 1 hoàn 0, rồi trả 1 hoàn 300 | 20 | 300 | 0 | 0 | `paid` | `settled` |
| Đã thu 400, sửa đơn còn 320, **chưa** hoàn thành | 400 | 0 | 0 | 80 | `paid` | `settled` |
| Phản ví dụ 1: đơn trên hoàn thành, trả 1, hoàn 230 (150 + 80 thừa). Không trừ O thì ra 230 và Thu thừa ảo 80 | 170 | 150 | 0 | 0 | `paid` | `settled` |
| Phản ví dụ 2: 3 × 100, thu 300; trả 1 hoàn 0, `refund_order` 100, trả 1 hoàn 130. Bỏ sót `refund_order` thì ra 200 và nợ ảo 30 | 70 | 230 | 0 | 0 | `paid` | `settled` |
| Mọi món giá 0, phí giao 20, chưa thu, trả hết | 0 | 0 | 20 (phí giao) | 0 | `unpaid` | `owing` |

**Hoàn tác, từ mới tới cũ.** Bỏ dòng liên quan rồi **tính lại** bằng cùng hàm. Không cộng trừ ngược. Bị từ chối khi:

| Hoàn tác | Đơn đã có sau bước đó | Mã từ chối |
|---|---|---|
| Phiếu trả | Phiếu trả hoặc lần hoàn tiền | `orders.later_return_exists` |
| Lần thu tiền | Lần hoàn tiền > 0 (trên phiếu trả hoặc `refund_order`) | `orders.payment_refunded` |
| `refund_order` | Phiếu trả hoặc lần hoàn tiền | `orders.later_refund_exists` |
| Bước Hoàn thành (giao thành công, khách nhận tại chỗ), bước Huỷ | Phiếu trả hoặc lần hoàn tiền | `orders.later_refund_exists` |

Lần thu ghi sau không chặn. Phiếu trả có hàng nhập lại đã bán: `inventory.insufficient_stock` (§3.3). Các luật này bắt buộc: bỏ chúng thì tổng giá trị phiếu không còn khớp `returned_amount`. Hai mã đầu có chữ ở PR #364; `orders.later_refund_exists` cần UX thêm.

- **Bán tại quầy** `orders.create_counter_sale`: `sales_order` thêm cột `method`, `tendered_amount` (khách đưa), `change_amount` (`derived`). Thực thu = `min(khách đưa, tổng)`; để trống khách đưa = thu đủ; 0 = nợ cả, không tạo dòng thanh toán. Chuyển khoản lớn hơn tổng thì từ chối. Khoá: DH → tồn (`check: 'available'`, lý do bán tại quầy) → PT → `customer_stats` (từ khi có S17).

#### 13.3 Phiếu trả và hoàn tiền (S12)

- Bảng `sales_return` (đơn gốc, `return_reason`, `refund_amount`, `method`, ghi chú `pii`), `return_line` (dòng đơn, số lượng, nhập lại kho, thành tiền theo đơn giá; `derived`: đã mua, đã trả trước đó, còn trả được). Lệnh khoá **đơn** trước rồi mới cấp TH, nên hai phiếu trả cùng đơn không vượt số đã mua.
- Khoá: đơn → TH → tồn (`check: 'none'`, chỉ dòng có nhập lại kho) → PC → `customer_stats`. Khoản chi có `source` là phiếu trả; đơn mở được từ phiếu trả (ca 1 "gắn phiếu trả và đơn"). Dòng `order_payment` âm có `return_id`.
- `refund_order` chỉ chạy ở đơn Hoàn thành hoặc Đã huỷ; trạng thái khác trả `orders.refund_not_closed` (chỉ gặp qua API, agent, vì nút không hiện; cần UX thêm chữ). Tiền hoàn trên phiếu trả tối đa bằng số đã thu (S12 ca 4).
- Hoàn tiền không kèm trả hàng là lệnh riêng `orders.refund_order` (form có cha trên `order_payment`, `key: 'refund'`), `source` là đơn, tối đa bằng Thu thừa. **Đã chốt 29/12/2026:** làm được ở đơn Hoàn thành khi khách trả thừa hoặc "hoàn sau", không chỉ đơn Đã huỷ. Form khai `availableWhen: { field: 'settlement', in: ['refund_due'] }` và `prefill` số tiền ← Thu thừa. Một điều kiện phủ cả hai: đơn Đã huỷ có phải trả thật = 0 nên Thu thừa = toàn bộ số đã thu.
- Hai lệnh dùng khoá quyền mới `orders.refund`, kit không cấp cho Nhân viên.

#### 13.4 Nhập kho và giá vốn (S14)

- `catalog.set_cost_from_receipt` · internal, `inverse: caller`: `{ lines: Array<{ variantId, unitCost }> }` (đã gộp, dòng cuối thắng) → `{ snapshotId }`. Khoá `product` rồi `variant` theo id tăng dần, lưu giá cũ vào `variant_snapshot`, ghi giá mới ở biến thể và bản chép trên sản phẩm, **tăng `revision`**. Lệnh ngược dùng `catalog.restore_cost_from_receipt { snapshotId }`.
- Tăng `revision` là bắt buộc: giá vốn cố ý không nằm trong nhật ký, nên kiểm xung đột hoàn tác chỉ thấy lần sửa sau nhờ `revision`.
- Giá nhập, tổng tiền hàng của phiếu cũng không khai trong `audit.input`/`output` và cột nhật ký của `catalog`.
- Khoá của Nhập kho: phiếu → tồn → sản phẩm, biến thể (3b) → PC (S15) → nhà cung cấp. Lập phiếu: PN.
- Huỷ phiếu đã nhập gọi `move_stock` số âm, `check: 'none'`; output lệnh có `negativeVariantIds` cho ca 4. Phiếu có lần trả tiền thì từ chối.
- Picker `purchasing.pick_variants` bọc `catalog.pick_variants` và đọc giá vốn qua `catalog.search_variants_with_cost` (quyền người xem). Người lập phiếu vì vậy cần khoá xem giá vốn.

#### 13.5 Công nợ nhà cung cấp (S13–S15)

- `purchase_receipt`: `paid_amount`, còn nợ, và `payment_status` (`none`, `owing`, `paid`; cột sinh) tạo ở **S14** với đã trả = 0; S15 chỉ duy trì. `supplier.owing_amount` (`derived`, tạo ở S13) **tính lại** từ các phiếu của nhà cung cấp trong mọi lệnh đổi phiếu đã nhập, sau khi khoá dòng nhà cung cấp.
- Trả trước: S15 thêm cột `prepaid_amount`, `method` và hai ô vào form Nhập kho. Một lần lưu tạo cả dòng `receipt_payment` và khoản chi.

#### 13.6 Sổ quỹ (S16) và số liệu khách (S17)

- `cash_entry.entry_kind` (`manual`, `linked`; cột sinh theo `source_id`) quyết định lối sửa. Một lệnh `cashbook.record_entry`: hạng mục quyết định Thu hay Chi, input chỉ nhận hạng mục ghi tay (§6.9 G). Bỏ khoản ghi tay bằng Hoàn tác; v1 không có lệnh xoá.
- `opening_balance`: một dòng mỗi workspace (unique `workspace_id`), khai lần hai bị chặn kể cả khi hai người bấm cùng lúc.
- `cashbook.balances` cộng trực tiếp từ sổ (số dư đầu + thu − chi). Chỉ chuyển sang bảng cộng dồn khi p95 > 300 ms ở 200.000 khoản.
- `orders.customer_stats`: khoá là `contact_id`; số đơn Hoàn thành, tổng mua = Σ(`total − returned_amount`) của các đơn đó (§13.7), lần mua gần nhất = `max(completed_at)`. Mọi lệnh đổi các số này gọi **một** hàm: tạo dòng nếu thiếu, khoá dòng, rồi mới tính lại (đọc trước khi khoá sẽ mất cập nhật khi hai đơn cùng khách hoàn thành cùng lúc). Không xoá dòng khi về 0; danh sách "Khách đã mua" chỉ lấy dòng có số đơn > 0. Đổi khách của đơn thì tính lại cả hai khách, khoá theo id tăng dần. Lệnh ngược tạo đơn kèm liên hệ mới xoá dòng 0 trước khi xoá liên hệ.
- Migration S17 điền số liệu từ đơn đã có, một câu `INSERT … SELECT`, vì workspace dùng S09 trước S17 đã có đơn hoàn thành.

#### 13.7 Truy vấn số và hàm dùng chung

| Truy vấn | Quyền | Trả |
|---|---|---|
| `orders.sales_summary { from?, to? }` | `orders.view_revenue` (mới, kit không cấp cho Nhân viên) | doanh thu, số đơn Hoàn thành, tiền đã thu |
| `orders.todo_counts {}` | xem đơn | Chờ xác nhận, Đang giao, Hoàn về, Chưa thu đủ |
| `inventory.stock_counts {}` | xem tồn | Sắp hết, Hết hàng |
| `cashbook.balances {}`, `cashbook.period_totals { from?, to? }` | xem sổ quỹ | tồn tiền mặt, chuyển khoản, đã khai số dư đầu; tổng thu, tổng chi |
| `purchasing.debt_total {}` | xem nhập hàng | tổng còn nợ |

- **Đã chốt 29/12/2026** (quyết định ở PR #364): doanh thu của kỳ = Σ(`total − returned_amount`) của đơn Hoàn thành có `completed_at` trong kỳ, cùng công thức với "tổng mua" ở S17. Trả hàng sau này làm giảm doanh thu của kỳ đơn hoàn thành, không phải kỳ trả hàng. Doanh thu của một đơn không bao giờ âm. Tiền đã thu = tổng có dấu các dòng thanh toán đơn có ngày trong kỳ.
- **Phí giao:** `total` gồm phí giao, khớp tiêu chí: S18 ca 1 lấy "tổng tiền đơn", S17 ca 1 cộng 320.000 ₫ (đã gồm phí giao 30.000 ₫ của DH000012). Trả hết hàng mà giữ phí giao thì doanh thu còn phí giao; hoàn cả phí giao thì còn 0.
- **Khớp ví dụ của tiêu chí:** DH000012 trả một áo, hoàn 150.000 ₫, tổng mua và doanh thu của đơn còn 170.000 ₫ (S17 ca 2, S18 ca 1). Khác chữ "trừ số đã hoàn" ở hai trường hợp có chủ ý: hàng trả mà chưa hoàn đủ tiền vẫn trừ đủ giá trị hàng; hoàn tiền khách trả thừa thì không trừ.
- **Hai hàm chuyển vào SDK một lần**, story nào cần trước thì làm: chuẩn hoá SĐT Việt Nam (đang nằm riêng trong `contacts`; S13 dùng, S07 nếu cần), và ngày Việt Nam (`hôm nay`, khoảng ngày → nửa khoảng UTC; S10, S15, S16, S18). Không module nào chép lại.
- Workspace cài kit từ phiên bản cũ không tự có module mới (ADR-016): thử S13–S18 trên workspace mới, hoặc bật từng module.

#### 13.8 Test bắt buộc thêm vào mục 12

- Mọi dòng của bảng ví dụ §13.2, gồm đơn DH000012 và hai phản ví dụ.
- Chuỗi ngẫu nhiên sửa đơn, thu, hoàn thành, huỷ, trả, hoàn, hoàn tác, có giảm giá và phí giao. Sau mỗi bước: không cột nào âm; Còn phải thu và Thu thừa không cùng dương; tổng hoàn không vượt tổng thu; `total − returned_amount ≥ 0`; tổng giá trị phiếu = `returned_amount`; `refund_order` và lần thu không đổi `returned_amount`; `refund_due` chỉ ở đơn Hoàn thành, Đã huỷ. Hoàn tác bước mới nhất ra lại đúng mọi số trước đó.
- Mỗi dòng của bảng hoàn tác §13.2: bị từ chối đúng mã; hoàn tác từ mới tới cũ thì được.
- Đơn mọi món giá 0 ₫ (S = 0), có và không có phí giao: trả một phần, trả hết, hoàn tác đều không lỗi chia cho 0, `returned_amount = 0` khi không hoàn tiền.
- Hoàn tiền: hiện và làm được ở đơn Đã huỷ còn đã thu, và đơn Hoàn thành có Thu thừa; ẩn khi Thu thừa = 0 và ở đơn Mới, Đã xác nhận, Đang giao, Hoàn về dù có Thu thừa; gọi thẳng lệnh ở các trạng thái đó, hoặc nhập quá Thu thừa, thì bị từ chối.
- Hai phiếu trả song song cùng dòng đơn: tổng trả không vượt số đã mua. Hai lần trả tiền song song cùng phiếu nhập: không vượt còn nợ. Hai lần khai số dư đầu song song: đúng một.
- Bán tại quầy + nhập kho cùng biến thể, nhập kho + sửa sản phẩm: không deadlock lọt ra người dùng.
- Chuỗi ngẫu nhiên bán, trả, hoàn, huỷ, nhập, trả nợ, hoàn tác: `customer_stats`, `owing_amount`, tồn quỹ bằng số tính lại từ đầu.
- Giá vốn, giá nhập của fixture không có trong nhật ký, sự kiện và truy vấn Nhân viên gọi được.
- Đơn 23:59 và 00:00 giờ Việt Nam rơi đúng ngày.

#### 13.9 Trả lời H1–H12 của UX (`flows/K01.md`, PR #364)

| # | Quyết định | Ở đâu |
|---|---|---|
| H1 | Làm, đúng luật UX đề xuất, không thêm khoá manifest | `module-manifest.md` §3.12, việc của #360 |
| H2 | Làm. Khối liên quan hiện `columns` của view `list` bảng con. Sửa cả metadata workspace, không chỉ admin | §6.9 E, P7 |
| H3 | Làm. Form `create` có `key`, không `parent` bắt buộc `labelKey` | §6.9 C, P7 |
| H4 | Làm, chỉ khi output `quote` có khai `defaults` cấp đầu | §6.9 D, P7 |
| H5 | Làm. Bảng cha phải thuộc cùng module | §6.9 A, P7 |
| H6 | Làm cách khác: lưu cột thật, không thêm loại ô không cột | §6.9 F, §13.2, §13.5; S11, S15 |
| H7 | Làm: `lines.initial`. Khác UX một chỗ: dòng để 0 **vẫn gửi**, lệnh tự bỏ, để chỉ số lỗi khớp dòng trên màn | §6.9 B, P7 |
| H8 | Làm, chỉ admin | §6.9 B, P7 |
| H9 | Làm: lọc `date`/`datetime`, `figures`, `prompt` của view `list`. Dải số theo khoảng ngày, không theo các bộ lọc khác | §9.1, §9.2, P8 |
| H10 | Không cần làm: lõi đã lấy lựa chọn từ `enum` của input lệnh | §6.9 G |
| H11 | Làm cách khác: `admin.relatedTo` tách khỏi `extends`, `openRef` cho dòng danh sách | §9.4, P8 |
| H12 | Làm cách khác: `admin.figures` và `home` của kit, không thêm `kind: 'summary'`. Đủ ba khối, theo kỳ, lối đi tới danh sách, ẩn theo quyền, lỗi theo khối, hai nút đầu trang | §9.1, §9.3, S18 |

Nhóm B của UX: B11–B17, B19 dựng được nguyên như đề xuất. **B18 (tiền sau trả hàng) theo §13.2:** Còn phải thu không âm, phần dư là Thu thừa; giá trị hàng trả đã trừ giảm giá, và nếu hoàn nhiều hơn thì tính theo số hoàn; "Đã hoàn tiền" khi đã thu về 0 ₫, từng hoàn, và đơn đã huỷ, đã trả hết hàng hoặc không còn phải thu.

## Hệ quả

**Với product owner:**

- Tạo đơn, phiếu nhập, phiếu trả nằm trên cùng kiểu màn admin như Liên hệ, Công việc; kit sau có chứng từ nhiều dòng mà không phải làm lại.
- Có thêm 4 story lõi trước khi các story K01 tương ứng code được (mục 11). Đợt 1 bắt đầu sau P1 (S01) và P2 (S04). Đợt 2–4 thêm hai story lõi P7, P8 (29/12/2026) thay cho sửa lẻ ở từng story S10–S18.
- Tồn và tiền luôn khớp sổ; hoàn tác một đơn không bị đơn khác chặn, nhưng vẫn bị chặn nếu chính đơn đó đã đi tiếp hoặc hoàn tác làm thiếu hàng cho đơn khác.
- Biến thể mới hiện ở màn Tồn kho sau vài giây (Q3). Ngưỡng sắp hết mặc định của kit chỉ áp cho biến thể tạo sau khi đổi.
- Không tắt riêng được Thu chi khi còn dùng Đơn hàng hoặc Nhập hàng (phụ thuộc cứng, ADR-016).
- Nhân viên thấy lý do của dòng sổ biến động nhưng không thấy mã phiếu nhập, vì không có quyền Nhập hàng.

**Với đội:**

- Dễ: kit sau chỉ khai bảng, lệnh, form; lõi lo khoá, số chứng từ, liên kết ngược, hoàn tác.
- Khó hơn: lệnh ngược phải viết theo số chênh cho cột `derived`; mỗi chứng từ viết một hàm tính dùng chung cho `quote` và lệnh; mọi lệnh K01 theo đúng thứ tự khoá mục 2.4.
- K01-P6 (§6.8): mỗi module chứng từ có ô chọn hàng tự viết một truy vấn chọn (đơn: biến thể đang bán + số có thể bán; phiếu nhập: biến thể + giá vốn). Lõi chỉ dựng picker, cộng số lượng, điền giá trị đầu, toast, lối sửa theo trạng thái và lệnh chạy ngay; không biết nghĩa của các cột.
- Rủi ro chấp nhận: số tiền một lần thu nằm ở hai bảng (có test khớp); bản chép biến thể trong Kho có thể trễ vài giây (không dùng để quyết định).
- Việc thêm: UX #275 theo mục 6; UX-lite khoá chữ cho lỗi mới (`inventory.insufficient_stock`, `inventory.later_movement_exists`, `cashbook.entry_locked_by_document`, "mã cấp khi lưu"); PM tạo P1–P4; Tech Lead cập nhật `module-manifest.md` và danh mục ADR.

## Cần product owner quyết

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| Q1 | Chứng từ nhiều dòng làm thế nào, và có tách phần lõi thành story riêng? | (a) Mở rộng admin chung (mục 6) + 4 story lõi P1–P4 đứng trước; (b) màn làm tay cho từng chứng từ (N46) | **(a)**. Đúng hướng PM nghiêng; tốn thêm khoảng 4 story lõi bây giờ nhưng kit sau không phải làm lại |
| Q2 | Bản nháp (chủ yếu của agent ở M3) có phải duyệt lại khi chỉ **số dồn** đổi (tồn, đã thu), còn điều mình duyệt (giữ 2 áo cho đơn DH12) không đổi? | (a) Không: dấu vân tay bỏ cột `derived`, như đã bỏ thời gian; lệnh vẫn kiểm lại đủ hàng lúc duyệt; (b) Có: giữ ADR-002 như hiện tại | **(a)**. Shop có đơn liên tục thì (b) làm gần như mọi bản nháp đổi tồn phải duyệt lại; mất đủ hàng vẫn bị từ chối rõ ràng. Đây là sửa một câu ở ADR-002 §4 ("tồn kho đổi → duyệt lại") |
| Q3 | Màn Tồn kho thấy biến thể mới sau vài giây có chấp nhận được? | (a) Chấp nhận (mục 2.5); (b) gộp Sản phẩm và Kho thành một module, thanh bên bớt một mục | **(a)**. Giữ đúng 7 mục của brief; khai tồn ban đầu vẫn làm ngay được |
| Q4 | S17 ca 4 (lọc "Đã từng mua", sắp theo tổng mua **trên danh sách Liên hệ**) vướng ADR-009 §6: trường bảng phụ không lọc, sắp được | (a) Danh sách "Khách đã mua" nằm trong Đơn hàng, lọc và sắp theo số đơn, tổng mua, lần mua gần nhất; danh sách Liên hệ chỉ hiện các số đó; (b) mở rộng ADR-009 cho lọc/sắp trường bảng phụ (ADR bổ sung, đổi bộ chạy truy vấn) | **(a)** cho K01; PM sửa ca 4 của S17. (b) làm sau nếu kit khác cũng cần |

## Khi nào xem lại

- Xác nhận đơn p95 > 300 ms, hoặc tỷ lệ chạy lại vì deadlock > 1% số lô đổi tồn: xem lại thứ tự khoá, cân nhắc gom giữ hàng theo hàng đợi.
- Một workspace > 2.000 chứng từ cùng dãy mỗi giờ: xem lại khoá dòng đếm (cấp số theo khối).
- Độ trễ bản chép biến thể p95 > 10 giây, hoặc người dùng báo lẫn tên cũ/mới: xem lại cách đồng bộ hoặc mở lọc trường bảng phụ (Q4 b).
- Kit thứ hai cần dòng con hai cấp, hoặc màn không diễn đạt được bằng mục 6: viết ADR cho `admin.screens` (N46).
- Có nhiều kho (N66): `stock_level` thêm kho vào khoá; `move_stock` thêm `locationId`; hợp đồng mục 2 đổi major.
