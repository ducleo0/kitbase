# PDR-005 · Khách tự host thay cho SaaS; làm xong mốc "Dùng cơ bản" trước

> Trạng thái: **hướng đi do product owner quyết (22/12/2026)**; mốc, thứ tự và Q1–Q6 **product owner duyệt 22/12/2026, theo đề xuất**; Q7 chưa chốt · PM · 22/12/2026
> Thay một phần: `vision.md` (Kitbase là SaaS), `roadmap.md` §2–§4 (thứ tự đợt B–D), `non-goals.md` N17, N32. Giữ nguyên: PDR-004 (lõi trước, kit ngành chọn sau), mọi ADR đã duyệt cho tới khi Tech Lead rà lại (issue Tech Lead ghi ở §6).

## Bối cảnh

Product owner yêu cầu ngày 22/12/2026, nguyên văn:

> "tôi cần bạn hoàn thiện trước nền tảng và bộ kit ban đầu để dùng cơ bản, review lại issue trên github để sắp lại ưu tiên theo hướng này [...] Định hướng lại sản phẩm ko làm saas mà sẽ cho khách hàng tự selfhost, vẫn chia workspace bình thường"

Trạng thái lúc quyết định (main `5d64971`):

- Xong: C01–C04 (v0.1.0–v0.3.0), C05-S01–S08, S12, C06-S01–S08.
- Còn thiếu để dùng hằng ngày: người dùng **chưa tự tạo, sửa liên hệ và công việc trên giao diện** được (form C05-S09 đang review ở PR #159; chọn liên kết S10, bảng trạng thái S11, C06-S09 chưa làm).
- Chạy trên máy còn vướng: `pnpm db:reset` không xoá việc nền đang chờ (schema `pgboss`); tài liệu chạy thiếu biến bắt buộc (`BUILD_SHA`, `DEPLOY_ACTOR` cho `db:migrate`; `INVITATION_TOKEN_SECRET` phải giống nhau ở API và worker). Product owner gặp lỗi mở bản local ngày 22/12/2026.
- Chưa có cách cài Kitbase lên một máy chủ khác ngoài máy dev.

## Quyết định

1. **Kitbase là phần mềm khách tự cài (self-host), không phải dịch vụ SaaS do mình vận hành.** Mỗi khách có một bản cài trên máy chủ của họ (hoặc máy chủ mình thuê hộ cho họ, xem Q1).
2. **Một bản cài vẫn chia nhiều workspace như hiện tại.** Workspace, thành viên, vai trò, cách ly dữ liệu bằng RLS (ADR-003) giữ nguyên. Không đổi luật kiến trúc 1–7.
3. **Ưu tiên số 1 là mốc "Dùng cơ bản"** (định nghĩa ở `roadmap.md` §2): nền tảng + kit "Khởi đầu" cài được trên một máy chủ và dùng được hằng ngày bằng tay, trên máy tính và điện thoại. Mọi việc không cần cho mốc dời ra sau.
4. Thêm epic **C15 · Cài đặt tự host** (bản đầu, nằm trong mốc). C14 đổi thành **vận hành bản tự host** (cập nhật phiên bản, sao lưu, theo dõi lỗi), nằm ở mốc thứ hai.

## Cái gì đổi so với SaaS

| Chủ đề | Khi là SaaS | Khi khách tự host |
|---|---|---|
| Ai chạy máy chủ | Đội Kitbase, một hệ thống cho mọi khách | Khách (hoặc người cài hộ), mỗi khách một bản cài |
| Đăng ký | Đăng ký công khai, danh sách cho phép để chặn tài khoản rác (C01-S08) | **Đóng mặc định**: chỉ người quản trị bản cài và người được mời vào được |
| Thu tiền | Thuê bao, gói cước, hoá đơn theo shop (N17) | **Không làm** gói cước trong phần mềm. Cách thu tiền là câu hỏi Q7, không chặn mốc |
| Vận hành nhiều khách | Staging, giám sát tập trung, hạn mức theo workspace để giữ chi phí | **Không còn là trọng tâm.** Không có trang quản trị cho nhiều khách |
| Cài đặt | Không cần | **Quan trọng nhất**: một gói, một file cấu hình, một lệnh chạy, hướng dẫn tiếng Việt |
| Cập nhật phiên bản | Đội deploy | **Người quản trị bản cài tự nâng**, migration phải chạy an toàn trên dữ liệu thật của khách |
| Sao lưu, khôi phục | Nhà cung cấp hạ tầng lo | **Khách tự làm**, nên phải có lệnh sao lưu/khôi phục và đã diễn tập |
| Email đăng nhập, lời mời | Dịch vụ email của Kitbase | **Khách tự cấp** máy chủ gửi email (SMTP); có cách gửi thử |
| LLM cho agent | Một khoá chung, đếm chi phí để tính phí | **Khách tự cấp khoá** (Q5); vẫn đếm lượt dùng để khách biết tiền |
| Nơi đặt dữ liệu | Phải chọn giữa máy chủ Singapore và trong nước (ADR-001) | Khách chọn; dữ liệu nằm trên máy của họ |
| Tên miền, HTTPS | Tên miền con của Kitbase | Khách tự có tên miền; gói cài phải hỗ trợ HTTPS để dùng trên điện thoại |

## Các phương án đã cân nhắc cho thứ tự làm

| | Phương án | Được | Mất |
|---|---|---|---|
| A | Làm tiếp roadmap cũ (C05, C06 → C07 LLM → C08 agent), lo cài đặt ở C14 | Agent sớm | Không ai cài được để dùng; trái yêu cầu "dùng cơ bản trước" |
| **B** | **Xong C05, C06 phần màn; song song làm gói cài bản đầu (C15); agent sau** | Có bản cài dùng được sớm nhất; kiểm được giả định với người dùng thật | Agent (khác biệt chính trong `vision.md`) đến muộn hơn |
| C | Làm gói cài trước, rồi mới xong màn | Cài được sớm | Cài xong vẫn chưa dùng được vì thiếu form |

Chọn **B**.

## Hệ quả

- `roadmap.md` viết lại theo ba mốc: **M1 Dùng cơ bản**, **M2 Giao khách đầu tiên**, **M3 Trợ lý (agent)**; phần còn lại để sau.
- Spec C15 ở `epics/C15-cai-dat-tu-host/` (5 story, đã duyệt 22/12/2026). C15-S01 làm được ngay, không cần ADR; S02–S05 chờ ADR của Tech Lead.
- `non-goals.md`: thêm mục SaaS không làm (N51–N54); N17 đổi lý do; N32 xem lại theo Q3.
- Các ADR nhắc tới hosting, staging, deploy (ADR-001 H1/H2, ADR-016 §5–§6, C14) cần Tech Lead rà lại. PM không quyết phần kiến trúc.
- Rủi ro mới: **mỗi khách một bản cài là mỗi khách một máy chủ có thể hỏng**. Lỗi migration hay mất dữ liệu ở máy khách khó sửa từ xa hơn SaaS. Vì vậy M2 (cập nhật, sao lưu) phải xong trước khi bất kỳ khách nào nhập dữ liệu thật.

## Câu hỏi chờ product owner

Ở `roadmap.md` §6 (Q1–Q7), mỗi câu có phương án và đề xuất.

## Khi nào xem lại

- Có ≥ 3 khách muốn dùng mà không chịu cài, hoặc người cài hộ quá tải: xem lại bản do mình vận hành (SaaS hoặc "cài hộ có quản lý").
- Một bên hosting muốn phục vụ nhiều doanh nghiệp trên một bản cài (Q2 phương án b) và cần tính năng riêng cho họ.
