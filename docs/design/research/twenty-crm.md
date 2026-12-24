# Nghiên cứu UI/UX: Twenty CRM

> Trạng thái: **tài liệu tham khảo, chưa phải luật.** Viết ngày 20/11/2026.
> Mục đích: xem Twenty bố trí giao diện, component, màu, chữ, icon thế nào, rồi lọc ra những gì hợp với Kitbase.
> **Thứ tự ưu tiên khi vênh nhau:** `CLAUDE.md` và `.claude/agents/ux.md` > `principles.md` > file này.
> Đề xuất ở mục 6 chỉ thành luật khi UX đưa vào `principles.md` (kèm mã nguồn `Twenty …`) và người dùng duyệt.

**Nguồn**

- Mã nguồn `twentyhq/twenty`, nhánh `main`, commit `63733f37`:
  - `DESIGN.md` ở gốc repo (luật UI sản phẩm của Twenty);
  - `packages/twenty-ui/src/icon/icon-dictionary.md` (khái niệm → icon);
  - `packages/twenty-ui/design-tokens/` (token).
- Bản chạy thử trên máy: image Docker `twentycrm/twenty:latest` ngày 20/11/2026, dữ liệu mẫu của Twenty. Ảnh chụp ở `research/twenty-crm/`.

**Giấy phép.** `DESIGN.md` nằm ngoài các package MIT nên thuộc AGPL: file này **viết lại bằng lời của Kitbase**, không chép nguyên văn. `twenty-ui` là MIT nhưng Kitbase không dùng code của nó (khác stack: Twenty dùng Linaria và token riêng). Không dùng tên, logo Twenty.

---

## 1. Twenty là kiểu giao diện gì

- **Một không gian làm việc yên tĩnh, dày thông tin.** Gần Notion hơn Salesforce. Chữ 13px, xám trung tính, **một màu nhấn xanh**. Thứ bậc tạo bằng độ đậm và các bậc xám trước, rồi mới tới cỡ chữ hay màu.
- **Bàn phím trước.** Mọi thao tác là một lệnh gọi được từ ⌘K.
- **Bốn "mốc" luôn nhận ra được:** danh sách bản ghi, trang bản ghi, cài đặt, trang đứng riêng.
- **Máy tính trước.** Điện thoại dùng được nhưng là bản thu nhỏ (xem ảnh 8).
- **App bên thứ ba không có phòng riêng.** App chỉ góp object, field, lệnh, widget vào cùng một khung; không có điều hướng riêng.

Điểm cuối cùng rất gần ý "admin tự sinh từ manifest" của Kitbase: module góp vào khung chung, không vẽ màn riêng.

## 2. Tám màn đã bấm thử

Ảnh chụp ở 1280×800 (ảnh 8 ở 375px), tên workspace đã làm mờ.

### 2.1 Danh sách

![Danh sách](twenty-crm/01-danh-sach.jpg)

- Bảng sát mép, mỗi đầu cột có icon theo kiểu trường.
- Thanh trên bảng: tên view + số đếm bên trái; Filter, Sort, Options bên phải.
- Một nút chính **Create** màu nhấn ở header trang.
- Cuối bảng là hàng tính (Count all, % trống) và dòng "Add New".

### 2.2 Side panel xem nhanh

![Side panel](twenty-crm/02-side-panel.jpg)

- Bấm tên bản ghi **không rời danh sách**: side panel mở bên phải (~400px).
- Panel có tab (Home, Timeline, Tasks, +4 More); trường chia nhóm thu gọn được; bản ghi liên quan là chip.
- Cuối panel là thanh lệnh (Send Email…). Nút phóng to ở góc mở trang đầy đủ.

### 2.3 Trang bản ghi

![Trang bản ghi](twenty-crm/03-trang-ban-ghi.jpg)

- Cột trái là định danh + trường; bên phải là hàng tab (Timeline, Tasks, Notes, Files…).
- Header: breadcrumb `Companies / Airbnb (1/5)` + mũi tên lên/xuống để sang bản ghi kế tiếp mà không quay về danh sách.
- Màn rỗng là hình minh hoạ + một câu.

### 2.4 Command menu (⌘K)

![Command menu](twenty-crm/04-command-menu.jpg)

- ⌘K mở **trong side panel**, không phải hộp thoại giữa màn.
- Nhóm theo thứ tự: lệnh cho bản ghi đang chọn → lệnh của object → Hỏi và tìm (Ask AI, Search, New chat) → Tạo bản ghi → …

### 2.5 Kanban

![Kanban](twenty-crm/05-kanban.jpg)

- Đầu cột là tag màu + tổng tiền, không tô nền cột.
- Thẻ là card viền mảnh, mỗi dòng một icon kiểu trường + giá trị; công ty và người là chip có logo hoặc chữ cái.
- Cuối cột có "+ New".

### 2.6 Bộ lọc

![Bộ lọc](twenty-crm/06-bo-loc.jpg)

- Lọc bắt đầu bằng **chọn trường**, có ô tìm trường.
- Chia "Trường đang hiện" và "Trường ẩn"; cuối menu là "Tìm mọi trường" và "Lọc nâng cao".

### 2.7 Cài đặt

![Cài đặt](twenty-crm/07-cai-dat-data-model.jpg)

- Cài đặt có sidebar riêng, chia nhóm User / Workspace / Other.
- Trang là các khối: tiêu đề + mô tả một dòng + bảng có ô tìm. Nút chính ở header trang.

### 2.8 Điện thoại (375px)

<img src="twenty-crm/08-dien-thoai.jpg" alt="Điện thoại" width="280">

- **Bảng vẫn cuộn ngang**, cột thứ hai bị cắt.
- Điều hướng là thanh nổi ở đáy với 3 nút: Trang chính, Tìm, Chat mới.

## 3. Hệ thống thiết kế, đặt cạnh Kitbase

| Phần | Twenty | Kitbase hiện có | Nhận xét |
|---|---|---|---|
| Màu | Chọn theo **vai** (nền trang, nền phụ, khung app, rê dòng, dòng đang chọn, chữ 4 bậc, đường chia, viền). Màu nhấn chỉ có 4 nghĩa: việc chính, focus, đang chọn, giá trị vừa đổi. Rê chuột luôn xám | Token theo vai trong `tokens.css`; KC7 một tín hiệu cho một ý; KD8 màu chính phải xuất hiện | Cùng tinh thần. Đáng lấy: **danh sách đóng 4 nghĩa của màu nhấn** |
| Chữ | Inter, gốc 13px; 3 độ đậm; thông tin phụ đặt **cùng dòng bên phải, bậc nhạt hơn** trước khi xuống dòng thứ hai | Be Vietnam Pro, mặc định 14px, tối thiểu 12px, ô nhập 16px trên điện thoại | Giữ cỡ Kitbase (chủ shop, điện thoại). Lấy quy tắc "phụ cùng dòng, bên phải" cho máy tính |
| Lưới | 4px; ô nhập, nút, dòng menu cao 32px; nút nhỏ 24px | Lưới 4px; `--kb-touch` 44px | Giữ 44px (KS4, chạm bằng ngón tay) |
| Khung | Khung app nền xám, trang và side panel là "tấm" nền trắng; header trang, header sidebar, header panel **cùng cao 48px** | Sidebar 240px ở máy tính; điện thoại mở điều hướng dọc (C05) | Lấy quy tắc **các thanh đứng cạnh nhau cùng chiều cao** |
| Độ nổi | Gần như phẳng; card trong trang dùng viền, không bóng; bóng chỉ cho lớp nổi | KTT3 không nhấc lên, không thêm bóng | Trùng |
| Đường kẻ | Mỗi đường một chủ: header giữ đường dưới, mỗi dòng giữ đường dưới trừ dòng cuối; hai đường chạm nhau là lỗi | KS6 | Trùng |
| Bo góc | Squircle khi trình duyệt hỗ trợ; bo lồng nhau đồng tâm = bo ngoài trừ khe | KS3 công thức bo lồng | Trùng phần đồng tâm; squircle không cần |
| Chuyển động | Nhanh, êm, đối xứng; mở thế nào đóng thế ấy; không nảy, không nhấp nháy; tắt khi giảm chuyển động | KTT13, KA | Trùng |
| Icon | Tabler, nét 1,6; 16px mặc định, 14px trong dòng dày; **từ điển icon theo khái niệm** (object, field, view, bộ lọc…), một khái niệm một icon; object giữ màu riêng, icon hành động đơn sắc | Lucide nét 2 (KI1); cỡ theo token (KI2); KI5 | Giữ Lucide. Lấy **ý từ điển khái niệm** (đề xuất T6) |

## 4. Component đặt ở đâu

### 4.1 Lệnh và trường

Twenty tách hai thứ trước khi đặt lên màn:

- **Lệnh** là việc làm: Chia sẻ, Hoãn, Xong, Xoá. Lệnh nằm ở **header** và trong **⌘K**.
- **Trường** là dữ liệu của bản ghi: Trạng thái, Người phụ trách. Trường nằm ở **thân** (thanh trường, khối trường).
- Một lệnh ghi vào trường (Xong ghi Trạng thái) được đặt ở header, còn trường vẫn ở thân.
- Lệnh ghim lên header phải có trong ⌘K. Lệnh ghim cùng một hình (viền trung tính), chỉ lệnh chính màu nhấn, kể cả Xoá.
- **Lệnh không chạy được thì ẩn, không làm mờ.**

Ở Kitbase, lệnh đã khai trong manifest (`commands`, có `permission`), trường khai trong bảng. Cách tách này áp thẳng được vào admin tự sinh (đề xuất T4).

### 4.2 Side panel

- Là chỗ của **việc phụ**: xem nhanh bản ghi, chat AI, mọi luồng cần nhập hay duyệt.
- Rộng mặc định 400px, kéo được trong khoảng 320–600px, nhớ độ rộng người dùng chọn.
- Đóng bằng nút thu gọn cạnh breadcrumb, Esc hoặc lệnh "Đóng side panel".
- Thân panel ghép từ phần có sẵn: tiêu đề có số đếm ("25 đã chọn"), form, công tắc hai lựa chọn, banner chặn ở trên cùng, **chân panel có Huỷ (viền) + việc chính (màu nhấn) kèm phím tắt ⌘Enter**.
- **Hộp thoại chỉ cho câu hỏi có/không ngắn.** Thứ gì có nội dung (người nhận, cài đặt, form) là một trang trong side panel.

### 4.3 Command menu (⌘K)

- Mỗi lệnh một dòng: icon, nhãn, phím tắt. Lên/xuống di chuyển, Enter chạy; → mở nhóm con, ← quay ra.
- Thứ tự nhóm: lệnh ghim → lệnh cho bản ghi đang chọn → lệnh của object hiện tại → Hỏi và tìm → Tạo bản ghi → workspace → Đi tới → **Hỏi AI là lối cuối** khi không lệnh nào khớp.
- **Mọi lệnh tới được từ mọi trang**, kể cả cài đặt; lệnh ít liên quan thì xuống thấp, không ẩn.
- Bên phải dòng chỉ có phím tắt và mũi tên nhóm con.
- Lệnh của app đã cài nằm chung một nhóm riêng, sau lệnh chuẩn.

### 4.4 Menu

- Mở ra là thấy mục ngay (hoặc tiêu đề khi cần). **Mục đầu được trỏ sẵn**, Enter là chạy.
- Menu dài cắt ở khoảng **5,5 dòng**, để dòng bị cắt báo là còn cuộn được.
- Phím mũi tên bị giữ trong menu đang mở. Menu thêm một mục thì đóng sau khi thêm; chọn nhiều thì giữ mở.
- Chọn một: dấu tích. Chọn nhiều: ô tích màu nhấn.

### 4.5 Trang bản ghi và bảng

- Thanh định danh tách khỏi hàng tab.
- Trường **sửa tại chỗ bằng ô nhập thật**; trường nhiều giá trị đang rỗng hiện sẵn ô nhập, đã có giá trị thì có dòng "Thêm".
- Bảng: rê dòng xám, dòng đang chọn tô nhạt màu nhấn, icon 14px (cột đầu 16px), giá trị lựa chọn là tag.
- Bản ghi trỏ tới luôn là **chip bản ghi** (avatar tròn cho người, vuông cho công ty + tên), không phải chữ đậm hay "@tên".
- Breadcrumb có vị trí `(1/5)` và mũi tên đi bản ghi trước/sau.

### 4.6 Cài đặt

- Trang là chồng các khối. Mỗi khối: tiêu đề + mô tả một dòng, rồi một bảng hoặc một card.
- 16px trong khối, 32px giữa các khối.
- **Nút thêm, sửa nằm dưới thân khối, không ở tiêu đề khối.** Bảng luôn là phần cuối trang.
- Tab của trang nằm ngay dưới header, không nằm trong nội dung.
- Bảng rỗng là một dòng chữ nhạt, không hình.

### 4.7 Form

- Mỗi ô có nhãn riêng, kể cả trong danh sách lặp (Lựa chọn 1, Lựa chọn 2).
- Trường tuỳ chọn hiện thẳng, không giấu sau nút "Thêm".
- Nút xoá cạnh ô **giữ chỗ** dù đang ẩn hay hiện, để ô không co giãn.
- Bấm vào ô sửa tại chỗ thì chọn sẵn chữ; gõ không bao giờ làm mất focus.
- Bấm để bôi chữ hay kéo **không mở panel**. Làm xong một việc, người dùng vẫn đứng ở chính mục vừa làm.

### 4.8 Chat AI

- Ngoài hộp thư, chat mở trong side panel. Nội dung chat căn giữa, rộng tối đa 768px.
- Mỗi tin: avatar, tên, giờ ở trên; nội dung căn mép trái.
- **Bước gọi công cụ không chen vào câu trả lời:** gom thành dòng đơn sắc "Đã làm trong 12 giây", kết quả hiện thành chip.
- Header câu trả lời nói ai đang làm ("Ada đang nghĩ").
- **Câu hỏi hay yêu cầu duyệt đang chờ thì thay chỗ ô soạn tin** cho tới khi được trả lời.
- Chat mới: avatar agent, một câu "Bạn cần giúp gì?" và 3 nút gợi ý viền.
- Không có nút thích/không thích dưới câu trả lời.

### 4.9 Trạng thái

- Ẩn thứ không có gì để hiện hay làm: khối rỗng, nút "Thêm nữa" không có gì phía sau, nút đóng trên thông báo không đóng được.
- Dấu hiệu chỉ đi cùng hành động: mũi tên chỉ trên mục mở ra được; rê chỉ trên thứ bấm hay sửa được.
- Trong picker, lựa chọn không dùng được **vẫn hiện, mờ, xếp sau**, kèm lý do ngắn.

### 4.10 Chữ

- Viết hoa đầu câu, ngắn, cụ thể: "Mở công ty", không "Mở".
- Một khái niệm một tên ở mọi nơi.
- Ô gợi ý (placeholder) là một ví dụ cụ thể, không có "vd.".
- Nối tên với phần bổ nghĩa bằng dấu chấm giữa, phần bổ nghĩa nhạt hơn: `Tên view · 5`.
- Thiếu dữ liệu thì để trống, không bao giờ "undefined" hay số 0 giả.
- Ảnh chụp, mẫu, story dùng dữ liệu trung tính, không dùng tên khách thật.

## 5. Không lấy (trái luật Kitbase)

> Cập nhật 24/12/2026: product owner lấy **sửa mọi ô trên bảng** và **side panel xem nhanh (T1)** từ 768px (issue #232, ADR-024). Luật mới ở `principles.md` KP14, KP15; dòng tương ứng dưới đây chỉ còn đúng cho khổ dưới 768px.

| Twenty làm | Vì sao không lấy | Luật Kitbase |
|---|---|---|
| Chữ 13px, nút và ô 32px | Chủ shop dùng điện thoại là chính, cần vùng chạm 44px | KS4, KS8, `ux.md` |
| Máy tính trước; bảng cuộn ngang trên điện thoại (ảnh 8) | Ảnh 8 chính là thứ Kitbase tránh: dưới 768px là dòng hai tầng | KC2, KP1 |
| Thao tác trên dòng chỉ hiện khi rê chuột | Điện thoại không có rê | KP3, KTT2 |
| Side panel không có nút ✕ | Người mới không đoán được cách đóng | KC4 |
| Tabler, nét 1,6 | Kitbase đã chốt Lucide nét 2 | KI1 |
| Inter | Kitbase đã chốt Be Vietnam Pro (Q1) | KT, Q1 |
| Squircle (`corner-shape`) | Chỉ Chromium mới hỗ trợ; không đem lại gì cho chủ shop | KS3 |
| Sửa mọi ô ngay trên bảng | C05 đã chọn form trang riêng, lưu qua Lớp lệnh có Hoàn tác (C05 Q4). Sửa trên bảng để sau, khi có số đo cần | C05 flow bước 5–6 |

## 6. Đề xuất cho Kitbase

Mỗi đề xuất ghi chỗ áp dụng và luật liên quan. **Chưa đề xuất nào đổi thiết kế đã duyệt**; UX quyết có đưa vào `principles.md` hay không, người dùng duyệt.

| Mã | Đề xuất | Áp vào | Luật liên quan |
|---|---|---|---|
| **T1** | **Side panel xem nhanh ở máy tính (≥1280px).** Bấm dòng mở chi tiết ở panel phải 400px, danh sách đứng yên; nút "Mở trang đầy đủ" ở đầu panel. Điện thoại và 768px giữ trang chi tiết riêng như C05 | C05-S08, C06-S09 | KP7, KO, KR |
| **T2** | **Lệnh và trường tách chỗ trên chi tiết.** Header chứa lệnh lấy từ `commands` của manifest (một lệnh chính, còn lại vào "…"); thân chứa trường. Lệnh actor không được làm thì ẩn | C05-S08, mẫu chi tiết | KP7, KTT10, KC3 |
| **T3** | **Một ô lệnh chung (⌘K ở máy tính, nút Tìm ở điện thoại)** gom: lệnh từ manifest theo quyền, tìm bản ghi, tạo bản ghi, đi tới module; **không khớp gì thì đưa câu đó sang agent**. Ô này chính là lối vào agent cho người quen gõ | C08, C12 | KC1, KN |
| **T4** | **Chat agent: gom bước gọi công cụ** thành một dòng thu gọn "Đã xem 3 liên hệ · 4 giây", kết quả là chip bản ghi. **Bản nháp chờ duyệt thay chỗ ô soạn tin** cho tới khi Duyệt hoặc Bỏ | C08 | KN (bản nháp), KC1 |
| **T5** | **Chip bản ghi** cho mọi tham chiếu (`kind: 'ref'`, `'member'`): chữ cái đầu hoặc avatar + tên, bấm mở chi tiết (T1 ở máy tính). Thay cho "link" trong bảng KP0 | C05-S08, S10 | KP0, KI7, ADR-018 |
| **T6** | **Từ điển icon Kitbase:** bảng khái niệm → icon Lucide (Liên hệ, Công việc, Module, Kit, Bản nháp, Nhật ký, Bộ lọc, Trạng thái…), một khái niệm một icon. Manifest chỉ chọn icon trong từ điển | C05 điều hướng, mọi module | KI1, KI5, KD7 |
| **T7** | **Các thanh đứng cạnh nhau cùng chiều cao** (header sidebar, header trang, header panel) và **đầu bảng thẳng cột với thân** | Khung admin | KD6, KS |
| **T8** | **Menu dài cắt ở 5,5 dòng; mục đầu trỏ sẵn**, Enter là chọn | Picker C05-S10, menu "…" | KO, KTT4 |
| **T9** | **Cài đặt:** nút thêm/sửa đặt dưới thân khối, không ở tiêu đề khối; tab của trang ngay dưới header | Màn cài đặt, Thành viên, Ứng dụng | KP10 |
| **T10** | **Picker giữ lựa chọn không dùng được**, mờ, xếp cuối, có lý do một dòng (ví dụ người đã rời) | C05-S10 | KTT11 |
| **T11** | **Màu nhấn có danh sách nghĩa đóng:** việc chính, focus, đang chọn, giá trị vừa đổi. Rê luôn xám | Toàn app | KC7, KD8, KM |

**Thứ tự gợi ý:** T5, T6, T2 (rẻ, dùng ngay cho C05/C06) → T1 (cần UX vẽ thêm khổ máy tính) → T3, T4 (cùng lúc với C08).

**Củng cố quyết định đã có:**

- Ảnh 8 cho thấy bảng cuộn ngang trên điện thoại khó dùng thế nào. KP1 của Kitbase đúng.
- Thanh nổi ở đáy với nút Chat mới của Twenty ủng hộ quyết định Q2 (thanh dưới có chat, áp dụng từ epic có khung chat).

## 7. Xem lại bản chạy thử

Bản Twenty dùng để chụp là bản chạy thử ngoài repo Kitbase, chỉ trên máy. Muốn tự chạy:

```bash
git clone --depth 1 https://github.com/twentyhq/twenty.git
cd twenty/packages/twenty-docker
# tạo .env theo .env.example (SERVER_URL, ENCRYPTION_KEY), rồi:
docker compose up -d
```

Màn nên xem: danh sách Companies, bấm một dòng (side panel), ⌘K, Opportunities (kanban), Filter, Settings → Data model, và thu cửa sổ về 375px.
