# Roadmap · lõi nền tảng

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026 · cập nhật sau mỗi epic xong.
> Cập nhật 24/10/2026 theo quyết định ở bước kỹ thuật C01 (PR #12): C01 chia hai đợt quanh C03; bảng sự kiện chờ phát chuyển từ C04 sang C03; thêm ADR-014, 015.
> Quyết định nền: PDR-004 (lõi trước, kit ngành chọn sau). Kiến trúc: ADR-001–006, 014–017. Không làm: `non-goals.md`.
> Roadmap kit Bán lẻ ngày 23/10 và task chi tiết của các epic chưa tới lượt đã bỏ (dọn repo 24/10); nội dung cũ còn trong lịch sử git.
> Người dùng duyệt 28/10/2026 (spec PR #57, ADR-016 PR #58): C02 gồm S01–S07 + S10, nghiệm thu API/test, không cần UX; thực thi seed (S08) và màn quản lý cài đặt (S09) chuyển sang C06 cùng kit thật.
> Cập nhật 03/11/2026: C04 đã xong (S01–S06, PR #88–#93, release v0.3.0). Người dùng duyệt spec C06 (PR #96) và ADR-009 (PR #95) ngày 03/11/2026, chọn mọi câu hỏi theo đề xuất: hoãn thực thi dữ liệu mẫu (C02-S08, S10 của C06) tới kit ngành, màn Ứng dụng chỉ xem và cài kit, brainstorm kit ngành khi đợt 1 C06 merge.
> Cập nhật 03/11/2026 (sau duyệt): issue C06 #97–#105; ADR-018 (tham chiếu giữa module, kiểu ngày, PR #106) và UX màn Ứng dụng C06-S08 (PR #107) đã duyệt.
> Cập nhật 30/10/2026: C01 và C03 đã xong (release v0.1.0); C02 đã xong (S01–S07 + S10, PR #68–#75, release v0.2.0 ngày 30/10/2026). Người dùng chốt Q1–Q3 ngày 30/10/2026: không thêm trạng thái "chưa gửi được" cho lời mời, giữ email đăng nhập và thu hồi phiên như hiện tại, dời webhook vào sang C10. Người dùng duyệt spec C04 (PR #77) và ADR-017 bổ sung ADR-004 (PR #79) ngày 30/10/2026; issue C04 #81–#86.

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
| **A · Nền móng** | C01 đợt 1 → C03-S01, S02 → C01 đợt 2 → C02; C03 → C04 | Đăng nhập, workspace, thành viên. Một module cài được từ manifest. Mọi thay đổi đi qua Lớp lệnh: nháp, duyệt, nhật ký, hoàn tác. Sự kiện và việc nền chạy |
| **B · Dùng được** | C05 ‖ C06 → C07 → C08 | Kit mẫu "Khởi đầu" cài vào workspace trống; admin tự sinh; agent đọc dữ liệu và soạn nháp để duyệt. **Chọn kit ngành đầu tiên trong đợt này** |
| **C · Mở rộng** | C09 ‖ C10 ‖ C13 ‖ C14 | Tự động hoá, khung kết nối, tuân thủ dữ liệu cá nhân, vận hành (staging, sao lưu, theo dõi lỗi) |
| **D · Theo kit ngành** | C11 ‖ C12 | Bộ dựng website và onboarding qua chat, làm theo nhu cầu của kit ngành đã chọn |
| Sau lõi | K01… | Kit ngành đầu tiên (brainstorm riêng) |

`→` là phải xong trước, `‖` là chạy song song được.

**C01 chia hai đợt** (brief C01, Q5 sửa 24/10/2026). Thay đổi workspace và thành viên phải đi qua Lớp lệnh, nên:
- **C01 đợt 1:** S00 (nền móng code), S01 (đăng nhập bằng email), S08 (danh sách cho phép). Không cần C03, code được ngay.
- **C03-S01, S02** (lô lệnh, nhật ký) làm tiếp, nên spec C03 trình trước C02.
- **C01 đợt 2:** S03, S07, S09, S04, S05, S06, sau khi C03-S01, S02 merge.
- C02 cần workspace và vai trò nên chờ C01 đợt 2. Phần còn lại của C03 chạy song song với C01 đợt 2 và C02.

```mermaid
flowchart LR
  C01a["C01 đợt 1: S00, S01, S08"] --> C03a["C03-S01, S02"]
  C03a --> C01b["C01 đợt 2: S03–S09"]
  C03a --> C03["C03 phần còn lại"]
  C01b --> C02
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
| C01 | Tài khoản, workspace, thành viên | M | 003, 006, 014, 015 | Đăng nhập không mật khẩu, workspace riêng, mời thành viên, vai trò Chủ / Nhân viên, chứng minh không rò dữ liệu. Hai đợt: S00, S01, S08 trước C03; S03–S07, S09 sau C03-S01, S02 | `epics/C01-tai-khoan-workspace/` · **đã xong** (v0.1.0) |
| C02 | Module, kit và manifest | M | 005, 016 | Module/kit khai báo bằng manifest, cài/gỡ cho workspace mà không sửa lõi; S01–S07 + S10, kiểm bằng API/test, không cần UX; seed thực thi và màn quản lý chuyển C06 | `epics/C02-module-kit/` · **đã xong** (v0.2.0) |
| C03 | Lớp lệnh | L | 002 | Mọi thay đổi qua một cửa: nháp, duyệt, nhật ký, hoàn tác, chống trùng. **C01 đợt 2 cần từ C03-S01, S02:** lệnh kiểm quyền theo `actor.permissions` (ADR-015 §4); endpoint lệnh chung từ chối lệnh của actor `account` (ADR-014 §1); `register_business_table` có biến thể cột phân tách `id` (cho `identity.workspace`); ghi nhật ký cả lần bị từ chối vì quyền; bảng `outbox_event` và `ctx.emit` ghi sự kiện cùng transaction | `epics/C03-lop-lenh/` · **đã xong** (v0.1.0) |
| C04 | Sự kiện và việc nền | M | 004, 017 | Chuyển phát sự kiện từ outbox (bảng outbox làm ở C03), subscriber, việc nền có thử lại, việc theo lịch (webhook vào dời sang C10, chốt 30/10/2026) | `epics/C04-su-kien-viec-nen/` · **đã xong** (v0.3.0) |
| C05 | Truy vấn và admin tự sinh | L | 009, 018; cần ADR bổ sung 009 (tìm kiếm, bộ lọc có tên, chuyển trạng thái, form) | Danh sách, chi tiết, form, kanban sinh từ manifest, dùng được trên điện thoại. Bộ chạy truy vấn (S01–S04) mở khoá C06-S05, S06; màn mở khoá C06-S09 | `epics/C05-admin-tu-sinh/` · **spec đã duyệt** (11 story; Q1–Q5 theo đề xuất) |
| C06 | Liên hệ, Công việc, kit "Khởi đầu" | M | 005, 009, 015, 016, 018 | Hai module dùng chung cho mọi ngành và kit mẫu để kiểm lõi; nhận thực thi seed tuỳ chọn và màn quản lý cài đặt từ C02-S08/S09, kiểm cùng kit thật. Đợt 1 nghiệm thu bằng API, không chờ C05 | `epics/C06-lien-he-cong-viec/` · **spec, ADR-018, UX S08 đã duyệt; đang làm** (9 story, issue #97–#105; S10 hoãn theo Q2) |
| C07 | Cổng LLM | M | cần 007 | Mọi lượt gọi LLM qua một cổng, đếm chi phí, hạn mức, che dữ liệu cá nhân | chưa |
| C08 | Agent v0 | L | | Chat đọc dữ liệu và soạn bản nháp trong quyền của người đang chat | chưa |
| C09 | Tự động hoá | M | cần 011 | Luật sự kiện → điều kiện → hành động do kit khai báo, bật/tắt được | chưa |
| C10 | Khung kết nối | M | cần 013 | Khung chung cho kết nối ra ngoài: bí mật, gọi ra, webhook vào (nhận từ C04), connector giả lập | chưa |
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
