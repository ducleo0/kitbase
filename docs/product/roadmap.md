# Roadmap · lõi nền tảng

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026 · cập nhật sau mỗi epic xong.
> Quyết định nền: PDR-004 (lõi trước, kit ngành chọn sau). Kiến trúc: ADR-001–006. Không làm: `non-goals.md`.
> Roadmap kit Bán lẻ ngày 23/10 và task chi tiết của các epic chưa tới lượt đã bỏ (dọn repo 24/10); nội dung cũ còn trong lịch sử git.

## 1. Quy trình mỗi epic

Theo `CLAUDE.md` mục "Quy trình một epic". Mỗi epic đi qua đủ các cổng, bước sau chỉ bắt đầu khi bước trước đã duyệt:

1. spec (`brief.md`) và task (`stories.md`);
2. UI demo;
3. ADR nếu còn thiếu;
4. code;
5. bạn test trên máy;
6. merge;
7. release.

Spec làm tới đâu viết tới đó: epic chỉ có task khi tới lượt spec.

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

## 4. Danh sách epic

Task và tiêu chí nghiệm thu của mỗi epic chỉ viết khi bắt đầu spec epic đó (`docs/product/epics/<mã>-*/stories.md`). Epic chưa tới lượt chỉ có mục tiêu một dòng.

| Mã | Epic | Size | ADR | Mục tiêu | Spec |
|---|---|---|---|---|---|
| C01 | Tài khoản, workspace, thành viên | M | 003, 006 | Đăng nhập không mật khẩu, workspace riêng, mời thành viên, vai trò Chủ / Nhân viên, chứng minh không rò dữ liệu | `epics/C01-tai-khoan-workspace/` (đã duyệt) |
| C02 | Module, kit và manifest | M | 005 | Module và kit khai báo bằng manifest, cài/gỡ cho workspace mà không sửa lõi | chưa |
| C03 | Lớp lệnh | L | 002 | Mọi thay đổi qua một cửa: nháp, duyệt, nhật ký, hoàn tác, chống trùng | chưa |
| C04 | Sự kiện và việc nền | M | 004 | Sự kiện sau thay đổi, việc nền có thử lại, việc theo lịch, webhook vào | chưa |
| C05 | Truy vấn và admin tự sinh | L | cần 009 | Danh sách, chi tiết, form, kanban sinh từ manifest, dùng được trên điện thoại | chưa |
| C06 | Liên hệ, Công việc, kit "Khởi đầu" | M | | Hai module dùng chung cho mọi ngành và kit mẫu để kiểm lõi | chưa |
| C07 | Cổng LLM | M | cần 007 | Mọi lượt gọi LLM qua một cổng, đếm chi phí, hạn mức, che dữ liệu cá nhân | chưa |
| C08 | Agent v0 | L | | Chat đọc dữ liệu và soạn bản nháp trong quyền của người đang chat | chưa |
| C09 | Tự động hoá | M | cần 011 | Luật sự kiện → điều kiện → hành động do kit khai báo, bật/tắt được | chưa |
| C10 | Khung kết nối | M | cần 013 | Khung chung cho kết nối ra ngoài: bí mật, gọi ra, webhook vào, connector giả lập | chưa |
| C11 | Bộ dựng website | L | cần 010 | Website dựng từ dữ liệu và section của kit, publish có phiên bản | chưa |
| C12 | Onboarding qua chat | M | | Từ workspace trống tới kit chạy được bằng một cuộc trò chuyện | chưa |
| C13 | Dữ liệu cá nhân và tuân thủ | M | | Đánh dấu dữ liệu cá nhân, nhật ký xem, xuất/xoá theo yêu cầu | chưa |
| C14 | Vận hành nền tảng | M | cần 008, 012 | Log, theo dõi lỗi, staging, sao lưu và khôi phục; đăng nhập Google (C01-S02 dời sang) | chưa |

## 5. Câu hỏi cho product owner (đã trả lời)

| # | Câu hỏi | Đề xuất | Quyết định |
|---|---|---|---|
| R1 | Kiểm lõi bằng gì khi chưa có kit ngành? | Module Liên hệ + Công việc và kit "Khởi đầu" (C06), vì kit ngành nào cũng dùng lại được | Duyệt theo đề xuất · 24/10/2026 |
| R2 | Website (C11) và onboarding (C12) làm bây giờ hay sau khi chọn kit ngành? | Sau, ở đợt D, vì phụ thuộc nhu cầu của ngành | Duyệt theo đề xuất · 24/10/2026 |
| R3 | Tuân thủ (C13) và vận hành (C14) cần khi nào? | Đợt C, trước khi có khách thật đầu tiên | Duyệt theo đề xuất · 24/10/2026 |
| R4 | Brainstorm kit ngành khi nào? | Trong đợt B, để xong lõi là bắt tay vào kit ngay | Duyệt theo đề xuất · 24/10/2026 |
| R5 | Epic nào làm spec + UI demo đầu tiên? | C01, rồi C02 và C03; trình từng epic một | Duyệt theo đề xuất · 24/10/2026 |
