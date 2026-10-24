# Roadmap · lõi nền tảng

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026 · cập nhật sau mỗi epic xong.
> Quyết định nền: PDR-004 (lõi trước, kit ngành chọn sau). Kiến trúc: ADR-001–006. Không làm: `non-goals.md`.
> Roadmap kit Bán lẻ ngày 23/10 đã thay bằng bản này; nội dung cũ còn trong lịch sử git.

## 1. Quy trình mỗi epic

Theo `CLAUDE.md` mục "Quy trình một epic". Mỗi epic đi qua đủ các cổng, bước sau chỉ bắt đầu khi bước trước đã duyệt:

1. spec (`brief.md`) và task (`stories.md`);
2. UI demo;
3. ADR nếu còn thiếu;
4. code;
5. bạn test trên máy;
6. merge;
7. release.

Task dưới đây là danh sách một dòng để chốt phạm vi; chi tiết và tiêu chí nghiệm thu viết ở bước spec.

## 2. Thứ tự

| Đợt | Epic | Xong đợt thì có gì |
|---|---|---|
| **A · Nền móng** | C01 → C02 ‖ C03 → C04 | Đăng nhập, workspace, thành viên. Một module cài được từ manifest. Mọi thay đổi đi qua Lớp lệnh: nháp, duyệt, nhật ký, hoàn tác. Sự kiện và việc nền chạy |
| **B · Dùng được** | C05 ‖ C06 → C07 → C08 | Kit mẫu "Khởi đầu" cài vào workspace trống; admin tự sinh; agent đọc dữ liệu và soạn nháp để duyệt. **Chọn kit ngành đầu tiên trong đợt này** |
| **C · Mở rộng** | C09 ‖ C10 ‖ C13 ‖ C14 | Tự động hoá, khung kết nối, tuân thủ dữ liệu cá nhân, vận hành (staging, sao lưu, theo dõi lỗi) |
| **D · Theo kit ngành** | C11 ‖ C12 | Bộ dựng website và onboarding qua chat, làm theo nhu cầu của kit ngành đã chọn |
| Sau lõi | K01… | Kit ngành đầu tiên (brainstorm riêng) |

`→` là phải xong trước, `‖` là chạy song song được.

```mermaid
flowchart LR
  C01 --> C02 & C03
  C03 --> C04
  C02 & C03 --> C05 & C06
  C05 & C06 --> C07 --> C08
  C04 --> C09 & C10
  C08 --> C09 & C12
  C07 --> C13
  C04 --> C14
  C05 & C10 --> C11
  C11 --> C12
```

## 3. Lõi "xong" khi

- Một kit mới (module + kit) viết thêm được mà **không sửa code lõi**.
- Từ workspace trống: cài kit, agent tạo và sửa dữ liệu qua bản nháp, người duyệt, hoàn tác được, mọi thay đổi có nhật ký.
- Nhân viên không làm được việc ngoài quyền, kể cả qua agent.
- Không đọc được dữ liệu của workspace khác. CI chứng minh điều này.
- Có staging chạy thật, sao lưu đã diễn tập khôi phục.

## 4. Danh sách epic và task

Kích thước: S ≈ dưới 1 tuần, M ≈ 1–2 tuần, L ≈ 2–3 tuần (ước lượng thô). "UI demo" là thứ bạn sẽ bấm thử ở bước 2.

### C01 · Tài khoản, workspace, thành viên · M · ADR-003, ADR-006 (có) · spec: `epics/C01-tai-khoan-workspace/`

| Task | Nội dung |
|---|---|
| S01 | Đăng nhập bằng email: liên kết + mã 6 số; đăng xuất; phiên 30 ngày |
| S02 | Đăng nhập bằng Google |
| S03 | Tạo workspace, đổi tên, chuyển giữa các workspace |
| S04 | Mời thành viên: gửi, gửi lại, huỷ lời mời |
| S05 | Nhận lời mời |
| S06 | Đổi vai trò, gỡ thành viên |
| S07 | Vai trò Chủ / Nhân viên và khoá quyền dùng chung cho lệnh và truy vấn |
| S08 | Chỉ cho đăng ký theo danh sách email (giai đoạn thử) |
| S09 | Test trong CI chứng minh không đọc chéo dữ liệu giữa workspace |

UI demo: đăng nhập, nhập mã, tạo workspace, mời và quản lý thành viên.

### C02 · Module, kit và manifest · M · ADR-005 (có)

| Task | Nội dung |
|---|---|
| S01 | Khai báo module: bảng, trường, lệnh, truy vấn, sự kiện, khoá quyền |
| S02 | Khai báo kit: chọn module, cấu hình, dữ liệu mẫu |
| S03 | Kiểm manifest và ranh giới import trong CI |
| S04 | Migration theo module, chạy lúc deploy |
| S05 | Cài / gỡ kit và module cho workspace (là lệnh, có nháp); gỡ = ẩn, giữ dữ liệu |
| S06 | Phụ thuộc giữa module |
| S07 | Workspace đổi nhãn hiển thị của trường |
| S08 | Màn "Ứng dụng": kit và module đã cài, cài thêm, gỡ |

UI demo: màn Ứng dụng, cài/gỡ, đổi nhãn.

### C03 · Lớp lệnh: nháp, duyệt, nhật ký, hoàn tác · L · ADR-002 (có)

| Task | Nội dung |
|---|---|
| S01 | Lô lệnh trong một transaction, kiểm quyền, lệnh lồng |
| S02 | Ghi nhật ký tự động và chặn mọi lối ghi ngoài Lớp lệnh |
| S03 | Bản nháp: chạy thử, duyệt, bỏ; dữ liệu đã đổi thì bắt duyệt lại |
| S04 | Chống trùng khi bấm hai lần, mạng chập chờn |
| S05 | Hoàn tác bằng lệnh đảo, báo khi có xung đột |
| S06 | Lệnh gọi ra ngoài: cảnh báo không hoàn tác được, chỉ gọi sau khi lưu |
| S07 | Bản nháp hết hạn sau 7 ngày |
| S08 | Thẻ duyệt bản nháp và màn Nhật ký (dùng chung cho admin và chat) |

UI demo: thẻ nháp ở mọi trạng thái, nhật ký, hoàn tác, xung đột.

### C04 · Sự kiện và việc nền · M · ADR-004 (có)

| Task | Nội dung |
|---|---|
| S01 | Outbox ghi cùng transaction, bộ chuyển phát |
| S02 | Tiến trình `workers` (pg-boss): subscriber của module, thử lại với khoảng chờ tăng dần |
| S03 | Việc theo lịch |
| S04 | Webhook vào qua hộp nhận, chống trùng |
| S05 | Xem việc nền lỗi và chạy lại tay |

UI demo: sơ đồ luồng thay cho màn hình; một màn nhỏ "Việc nền lỗi".

### C05 · Truy vấn và admin tự sinh · L · cần ADR-009

| Task | Nội dung |
|---|---|
| S01 | Lớp truy vấn: lọc, sắp xếp, phân trang, kiểm quyền |
| S02 | Tìm kiếm tiếng Việt không dấu |
| S03 | Danh sách tự sinh từ manifest |
| S04 | Chi tiết và form tạo/sửa tự sinh, kiểm dữ liệu |
| S05 | Kanban theo trạng thái |
| S06 | Bản nháp đang chờ hiện ngay trên dữ liệu; tự cập nhật khi dữ liệu đổi |
| S07 | Khung admin: menu theo module đã cài, dùng được trên điện thoại |

UI demo: khung admin với danh sách, chi tiết, form, kanban của một module mẫu.

### C06 · Module dùng chung: Liên hệ, Công việc, kit "Khởi đầu" · M

| Task | Nội dung |
|---|---|
| S01 | Module Liên hệ: người và tổ chức, chống trùng theo SĐT/email, dùng chung cho mọi kit |
| S02 | Module Công việc: giao việc, hạn, trạng thái, gắn vào bản ghi bất kỳ |
| S03 | Kit mẫu "Khởi đầu" = Liên hệ + Công việc, có dữ liệu mẫu |

UI demo: dùng khung của C05, thêm màn riêng nếu có.

### C07 · Cổng LLM · M · cần ADR-007

| Task | Nội dung |
|---|---|
| S01 | Mọi lượt gọi LLM đi qua một cổng; chọn model theo việc; cache prompt |
| S02 | Đếm token và chi phí theo workspace; hạn mức cứng, cảnh báo gần ngưỡng |
| S03 | Che dữ liệu cá nhân trước khi gửi (trường đánh dấu trong manifest) |
| S04 | Log lượt gọi, không lưu dữ liệu cá nhân |

UI demo: màn "Chi phí AI" của workspace.

### C08 · Agent v0 · L

| Task | Nội dung |
|---|---|
| S01 | Khung chat: hội thoại, lịch sử, dùng được trên điện thoại |
| S02 | Công cụ đọc sinh từ truy vấn của module đã cài |
| S03 | Đề xuất thay đổi thành bản nháp, trong quyền của người đang chat |
| S04 | Hỏi lại khi thiếu thông tin, không bịa dữ liệu |
| S05 | Bộ eval câu mẫu chạy trong CI |

UI demo: chat với thẻ nháp và các ca hỏi lại, thiếu quyền, hết hạn mức.

### C09 · Tự động hoá · M · cần ADR-011

| Task | Nội dung |
|---|---|
| S01 | Bộ chạy luật: sự kiện → điều kiện → hành động, đi qua Lớp lệnh |
| S02 | Chặn vòng lặp, giới hạn độ sâu và số lần chạy |
| S03 | Luật mẫu do kit khai báo; bật/tắt, sửa tham số |
| S04 | Lịch sử chạy luật |
| S05 | Agent bật/tắt luật qua bản nháp |

UI demo: màn Tự động hoá.

### C10 · Khung kết nối · M · cần ADR-013

| Task | Nội dung |
|---|---|
| S01 | Khe kết nối (vận chuyển, thanh toán, nhắn tin) và hợp đồng chung |
| S02 | Lưu bí mật đã mã hoá, xoay khoá |
| S03 | Gọi ra ngoài có chống trùng và thử lại (dùng C04) |
| S04 | Webhook vào: kiểm chữ ký, bảng quy đổi trạng thái |
| S05 | Connector giả lập để test và demo |
| S06 | Màn Kết nối: kết nối, kiểm tra, ngắt |

UI demo: màn Kết nối.

### C11 · Bộ dựng website · L · cần ADR-010

| Task | Nội dung |
|---|---|
| S01 | Dựng trang từ dữ liệu và section do kit khai báo |
| S02 | Giao diện trong khung: mood, màu nhấn, cặp font |
| S03 | Xem trước bản nháp trên website |
| S04 | Publish có phiên bản, quay lại bản cũ |
| S05 | Kiểm tra trước khi publish (bố cục, tốc độ, truy cập) |
| S06 | Địa chỉ riêng cho từng workspace |

UI demo: trình chỉnh website và trang mẫu.

### C12 · Onboarding qua chat · M

| Task | Nội dung |
|---|---|
| S01 | Workspace trống → "Bạn kinh doanh gì?" → gợi ý kit |
| S02 | Kit khai báo câu hỏi onboarding; câu trả lời thành bản nháp cấu hình |
| S03 | Nhập dữ liệu bằng dán văn bản hoặc file bảng tính → bản nháp |
| S04 | Danh sách việc còn thiếu để chạy được |

UI demo: luồng onboarding.

### C13 · Dữ liệu cá nhân và tuân thủ · M

| Task | Nội dung |
|---|---|
| S01 | Đánh dấu trường dữ liệu cá nhân trong manifest |
| S02 | Nhật ký ai xem dữ liệu cá nhân |
| S03 | Xuất / xoá dữ liệu của một người theo yêu cầu |
| S04 | Chính sách quyền riêng tư và điều khoản (cần luật sư, làm trước khi có khách thật) |

UI demo: màn yêu cầu xuất/xoá dữ liệu.

### C14 · Vận hành nền tảng · M · cần ADR-008, ADR-012

| Task | Nội dung |
|---|---|
| S01 | Log có cấu trúc, che dữ liệu cá nhân; theo dõi lỗi |
| S02 | Staging, deploy tự động sau khi merge |
| S03 | Sao lưu và diễn tập khôi phục |
| S04 | Màn quản trị nội bộ: workspace, chi phí, việc nền lỗi |

UI demo: màn quản trị nội bộ.

## 5. Kit Bán lẻ (hoãn, không lên lịch)

Sản phẩm và biến thể, đơn hàng và máy trạng thái đơn, giá và khuyến mãi, website bán hàng, kết nối GHN, VietQR/COD, Zalo ZNS, tự động hoá mẫu Bán lẻ. Spec cũ trong `prd-mvp.md` và lịch sử git của file này. Bản xem trước ở PR #5 có code tham khảo cho phần này.

## 6. Câu hỏi cho product owner (đã trả lời)

| # | Câu hỏi | Đề xuất | Quyết định |
|---|---|---|---|
| R1 | Kiểm lõi bằng gì khi chưa có kit ngành? | Module Liên hệ + Công việc và kit "Khởi đầu" (C06), vì kit ngành nào cũng dùng lại được | Duyệt theo đề xuất · 24/10/2026 |
| R2 | Website (C11) và onboarding (C12) làm bây giờ hay sau khi chọn kit ngành? | Sau, ở đợt D, vì phụ thuộc nhu cầu của ngành | Duyệt theo đề xuất · 24/10/2026 |
| R3 | Tuân thủ (C13) và vận hành (C14) cần khi nào? | Đợt C, trước khi có khách thật đầu tiên | Duyệt theo đề xuất · 24/10/2026 |
| R4 | Brainstorm kit ngành khi nào? | Trong đợt B, để xong lõi là bắt tay vào kit ngay | Duyệt theo đề xuất · 24/10/2026 |
| R5 | Epic nào làm spec + UI demo đầu tiên? | C01, rồi C02 và C03; trình từng epic một | Duyệt theo đề xuất · 24/10/2026 |
