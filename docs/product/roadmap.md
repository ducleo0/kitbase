# Roadmap · lõi nền tảng, bản tự host

> Trạng thái: **đã duyệt 22/12/2026** (Q1–Q6 theo đề xuất) (đổi hướng sang tự host, PDR-005) · PM · cập nhật 23/12/2026 (tách M1, chờ product owner duyệt) · cập nhật sau mỗi epic xong.
> Bản đã duyệt trước đó: 24/10/2026 (lõi trước, PDR-004), cập nhật tới 03/11/2026. Nội dung cũ còn trong lịch sử git.
> **22/12/2026:** product owner quyết Kitbase là phần mềm khách tự cài (self-host), không làm SaaS; một bản cài vẫn chia nhiều workspace. Ưu tiên số 1: mốc **M1 Dùng cơ bản**. Thêm epic C15 (cài đặt tự host), C14 đổi thành vận hành bản tự host. Xem PDR-005.
> **23/12/2026:** product owner quyết tạm dừng phần tự host (ADR-021 ở PR #172, C15-S02–S05) để làm xong phần dùng cơ bản trước và tự dùng (comment ở #166). M1 tách thành **M1a** dùng cơ bản (đích `v0.4.0`) và **M1b** cài lên máy chủ thật (làm sau).
> Quyết định nền: PDR-004, PDR-005. Kiến trúc: ADR-001–006, 009, 014–020. Không làm: `non-goals.md`.

## 1. Quy trình mỗi epic

Theo `CLAUDE.md` mục "Quy trình một epic": spec → UI demo (nếu có thiết kế mới) → ADR (nếu thiếu) → code → bạn test trên máy → merge → release. Spec làm tới đâu viết tới đó.

## 2. Ba mốc tiếp theo

### Đã có (tới 23/12/2026)

C01–C04 (v0.1.0–v0.3.0): đăng nhập email, workspace, mời thành viên, vai trò, Lớp lệnh (nháp, duyệt, nhật ký, hoàn tác), sự kiện và việc nền. C05-S01–S12: truy vấn, điều hướng, danh sách, lọc, trang chi tiết, form tạo và sửa bản ghi, chọn liên hệ và người phụ trách trong form, bảng theo trạng thái và đổi trạng thái. C06-S01–S08: module Liên hệ, Công việc, kit "Khởi đầu", màn Ứng dụng. C15-S01: chạy local không vướng.

**Còn thiếu để dùng:** Liên hệ và Công việc chưa gom thành luồng dùng thật trên admin (C06-S09, M1a); điều hướng admin chưa có icon (C05-S13). Chưa cài được lên máy chủ nào ngoài máy dev (M1b, tạm dừng).

### M1 · Dùng cơ bản

**Định nghĩa.** Một người cài Kitbase lên máy chủ theo hướng dẫn. Sau đó, trên **cả máy tính và điện thoại**:

1. Chủ đăng nhập bằng email (email gửi bằng máy chủ email của khách).
2. Chủ tạo workspace, mời Nhân viên; Nhân viên nhận lời mời và vào được.
3. Chủ cài kit "Khởi đầu" ở màn Ứng dụng.
4. Chủ và Nhân viên tạo, sửa, xem, tìm liên hệ.
5. Tạo, sửa, xem việc; giao việc cho một thành viên; gắn việc với một liên hệ.
6. Chuyển trạng thái việc (Cần làm → Đang làm → Xong); nhận ra việc trễ hạn.
7. Mọi thay đổi có nhật ký, hoàn tác được.
8. Hai workspace trong cùng bản cài không thấy dữ liệu của nhau.

**Ví dụ nghiệm thu.** Anh Tuấn (người cài) dựng Kitbase trên máy chủ của tiệm, tên miền `app.tiemlan.vn`, mất dưới 60 phút. Chị Lan (Chủ) nhận email đăng nhập, tạo workspace "Tiệm Lan", mời bạn Hoa (Nhân viên), cài kit "Khởi đầu". Trên điện thoại, Lan thêm liên hệ "Anh Minh – 0901 234 567", tạo việc "Gọi lại báo giá" hạn thứ Sáu, giao cho Hoa, gắn với anh Minh. Hoa mở điện thoại, thấy việc trong "Việc của tôi", chuyển sang "Đang làm" rồi "Xong". Lan xem Nhật ký thấy đủ các bước.

> **23/12/2026:** product owner quyết tạm dừng phần tự host để làm xong phần dùng cơ bản trước và tự dùng (comment ở #166). M1 tách làm hai phần: **M1a** (làm ngay, release `v0.4.0`) và **M1b** (tạm dừng, làm sau M1a). Định nghĩa và ví dụ nghiệm thu ở trên giữ nguyên cho cả M1.

#### M1a · Dùng cơ bản trên bản chạy local (làm ngay, đích `v0.4.0`)

**Định nghĩa.** Trên bản chạy local (email xem ở Mailpit), product owner đi được bước 2–8 ở trên, trên cả máy tính và điện thoại. Bước 1 với máy chủ email của khách thuộc M1b.

**Thứ tự** (số nhỏ làm trước; cùng nhóm chữ cái chạy song song được):

| # | Mã | Việc | Issue | Trạng thái | Vì sao ở đây |
|---|---|---|---|---|---|
| — | C05-S09 | Form tạo và sửa bản ghi | #134 | **xong** (PR #159) | Thiếu nó thì không tạo/sửa được gì trên giao diện |
| — | C15-S01 | Chạy local không vướng: reset sạch, đủ biến | #161 | **xong** (PR #173) | Product owner đang vướng khi test; giữ trong M1a vì phục vụ dùng local |
| 1a | C05-S10 | Chọn liên hệ và người phụ trách trong form | #135 | **xong** (PR #179) | Cần để giao việc và gắn việc với liên hệ |
| 1b | C05-S11 | Bảng theo trạng thái, đổi trạng thái | #136 | **xong** (PR #180) | Cần để chuyển trạng thái việc trên điện thoại |
| 2a | C06-S09 | Liên hệ và Công việc trên admin tự sinh | #105 | đang code (nhánh `c06/s09-admin-lien-he-cong-viec`) | Gom mọi màn thành luồng dùng thật; xong thì release C05 + C06 |
| 2b | C05-S13 | Vẽ icon điều hướng admin | #183 | đang code, song song với 2a | Product owner yêu cầu 23/12/2026 (#150); nhỏ, theo mẫu đã duyệt |

Xen vào khi rảnh: đã xong hết. PR #157 (#148), PR #158 (#150) icon trong thiết kế; ADR-019 §8 (PR #182); khoá chữ C06-S09 (PR #176); #156 icon "đã hoàn tác" (PR #171); #169 CI e2e quá giờ (PR #170). Đầu mối theo dõi C05: #126.

**M1a xong khi:** C06-S09 và C05-S13 merge, release `v0.4.0` (C05 + C06), và product owner tự đi lại ví dụ nghiệm thu (bước 2–8) trên bản local, trên điện thoại, và báo "đạt".

#### M1b · Cài lên máy chủ thật (tạm dừng 23/12/2026, làm sau M1a)

| # | Mã | Việc | Issue | Trạng thái | Vì sao ở đây |
|---|---|---|---|---|---|
| 3 | C15-S02 | Gói cài một lệnh, có HTTPS | #162 | tạm dừng | Chờ ADR-021 (PR #172, chưa duyệt, để nguyên) |
| 4a | C15-S03 | Email bằng máy chủ email của khách, gửi thử | #163 | tạm dừng | Không có email thì không đăng nhập được |
| 4b | C15-S04 | Người quản trị đầu tiên, đăng ký đóng | #164 | tạm dừng | Không có thì người lạ biết địa chỉ cũng đăng ký được |
| 5 | C15-S05 | Hướng dẫn cài tiếng Việt, diễn tập cài | #165 | tạm dừng | Nghiệm thu cả mốc M1 trên máy chủ thật |

**Khi mở lại:** product owner duyệt ADR-021 (PR #172); PM sửa C15-S03 tiêu chí 5 và ghi máy chủ tối thiểu vào C15-S05 theo yêu cầu trong #166.

**M1 xong khi:** C15-S05 diễn tập đạt, và product owner tự đi lại ví dụ nghiệm thu ở trên trên máy chủ thật, trên điện thoại, và báo "đạt". Release `v0.5.0` (M1).

### M2 · Giao khách đầu tiên (ngay sau M1, trước khi khách nhập dữ liệu thật)

Epic **C14 · Vận hành bản tự host**, spec khi M1 gần xong:

- Cập nhật phiên bản bằng một lệnh, tự sao lưu trước khi nâng, migration an toàn trên dữ liệu thật.
- Sao lưu theo lịch và khôi phục, đã diễn tập khôi phục.
- Khi lỗi, người cài biết lỗi gì để báo (không có giám sát tập trung).
- Nhập liên hệ từ Excel (N35) chỉ xét khi khách đầu tiên có danh sách sẵn.

Lý do không gộp vào M1: M1 là để dùng thử và kiểm giả định; M2 là điều kiện để giữ dữ liệu thật. Tách ra giúp có bản dùng thử sớm hơn (Q6 hỏi lại).

### M3 · Trợ lý (agent)

C07 (cổng LLM, **khoá do khách tự cấp**, Q5) → C08 (agent đọc dữ liệu, soạn bản nháp). Trước C08: ADR trường do workspace tự thêm (#144) và chọn kit ngành đầu tiên (C06 Q5). Thứ tự M2 trước M3 là câu hỏi Q4.

### Sau ba mốc

C09 tự động hoá, C10 khung kết nối, C13 dữ liệu cá nhân và tuân thủ, C11 website, C12 onboarding qua chat, đăng nhập Google (C01-S02), kit ngành K01. Thứ tự chốt khi M3 xong và có phản hồi từ khách đầu tiên.

### Dời ra sau và lý do

| Việc | Trước đây | Giờ | Lý do |
|---|---|---|---|
| C07, C08 agent | Đợt B, ngay sau C05/C06 | M3 | Dùng cơ bản bằng tay trước; agent cần LLM khách tự cấp (Q5) |
| C14 vận hành | Đợt C, staging + sao lưu cho SaaS | M2, đổi nội dung | Không còn staging/giám sát tập trung; khách tự cập nhật, tự sao lưu |
| C13 tuân thủ | Đợt C, trước khách thật | Sau M3 | Khách tự host là bên giữ dữ liệu; lõi đã không ghi dữ liệu cá nhân ra log. Xem lại khi khách hỏi |
| C06-S10 dữ liệu mẫu | Hoãn tới kit ngành | Giữ hoãn | Không cần để dùng cơ bản; liên hệ giả lẫn khách thật là phiền |
| C01-S02 đăng nhập Google | Cùng C14 | Sau M3 | Mỗi bản cài phải tự đăng ký ứng dụng Google; email đủ dùng |
| #144 ADR trường tự thêm | Trước C08 | Giữ trước C08 | Không chặn M1 |

## 3. Lõi "xong" khi

- Một kit mới (module + kit) viết thêm được mà **không sửa code lõi**.
- Từ workspace trống: cài kit, agent tạo và sửa dữ liệu qua bản nháp, người duyệt, hoàn tác được, mọi thay đổi có nhật ký.
- Nhân viên không làm được việc ngoài quyền, kể cả qua agent.
- Không đọc được dữ liệu của workspace khác. CI chứng minh điều này.
- **Một người không viết code Kitbase cài được bản mới theo hướng dẫn** (C15-S05), **nâng phiên bản và khôi phục từ bản sao lưu đã diễn tập** (C14). Thay cho "có staging chạy thật" của bản SaaS.

## 4. Danh sách epic

| Mã | Epic | ADR | Mục tiêu | Mốc | Trạng thái |
|---|---|---|---|---|---|
| C01 | Tài khoản, workspace, thành viên | 003, 006, 014, 015 | Đăng nhập không mật khẩu, workspace, mời thành viên, vai trò, không rò dữ liệu. Với tự host, danh sách cho phép (S08) thành "đăng ký đóng" ở C15-S04 | — | **xong** (v0.1.0) |
| C02 | Module, kit và manifest | 005, 016 | Module/kit khai báo bằng manifest, cài/gỡ không sửa lõi | — | **xong** (v0.2.0) |
| C03 | Lớp lệnh | 002 | Nháp, duyệt, nhật ký, hoàn tác, chống trùng | — | **xong** (v0.1.0) |
| C04 | Sự kiện và việc nền | 004, 017 | Outbox, subscriber, việc nền thử lại, việc theo lịch | — | **xong** (v0.3.0) |
| C05 | Truy vấn và admin tự sinh | 009, 018, 019, 020 | Danh sách, chi tiết, form, bảng trạng thái sinh từ manifest, dùng được trên điện thoại | M1a | **đang làm**: S01–S12 xong (S10 PR #179, S11 PR #180); còn S13 (#183, đang code) |
| C06 | Liên hệ, Công việc, kit "Khởi đầu" | 005, 009, 015, 016, 018 | Hai module dùng chung và kit mẫu | M1a | **đang làm**: còn S09 (#105, đang code); S10 hoãn |
| C15 | **Cài đặt tự host (bản đầu)** | **ADR-021 đề xuất (PR #172, chưa duyệt)** | Gói cài một lệnh, HTTPS, email của khách, đăng ký đóng, hướng dẫn tiếng Việt | M1a (S01), M1b (S02–S05) | spec đã duyệt 22/12/2026 (`epics/C15-cai-dat-tu-host/`); S01 **xong** (PR #173); S02–S05 **tạm dừng 23/12/2026** (#166) |
| C14 | **Vận hành bản tự host** (đổi từ "vận hành nền tảng") | cần ADR (cập nhật, sao lưu) | Cập nhật phiên bản, sao lưu và khôi phục, dấu vết lỗi cho người cài | M2 | chưa |
| C07 | Cổng LLM | cần 007 | Mọi lượt gọi LLM qua một cổng; **khoá LLM do khách cấp**; đếm lượt dùng để khách biết chi phí; che dữ liệu cá nhân | M3 | chưa |
| C08 | Agent v0 | cần ADR trường tự thêm (#144) | Chat đọc dữ liệu và soạn bản nháp trong quyền người đang chat | M3 | chưa |
| C09 | Tự động hoá | cần 011 | Luật sự kiện → điều kiện → hành động do kit khai | Sau | chưa |
| C10 | Khung kết nối | cần 013 | Bí mật, gọi ra ngoài, webhook vào; với tự host, bí mật nằm trong bản cài của khách | Sau | chưa |
| C11 | Bộ dựng website | cần 010 | Website từ dữ liệu và section của kit | Sau | chưa |
| C12 | Onboarding qua chat | | Từ workspace trống tới kit chạy được bằng một cuộc trò chuyện | Sau | chưa |
| C13 | Dữ liệu cá nhân và tuân thủ | | Đánh dấu dữ liệu cá nhân, nhật ký xem, xuất/xoá theo yêu cầu | Sau | chưa |

## 5. Câu hỏi đã trả lời

| # | Câu hỏi | Quyết định |
|---|---|---|
| R1 | Kiểm lõi bằng gì khi chưa có kit ngành? | Liên hệ + Công việc + kit "Khởi đầu" (C06) · 24/10/2026 |
| R2 | Website, onboarding làm khi nào? | Sau khi chọn kit ngành · 24/10/2026 |
| R3 | Tuân thủ, vận hành cần khi nào? | Trước khách thật đầu tiên · 24/10/2026. **Sửa 22/12/2026** (PDR-005): vận hành (C14) ở M2, tuân thủ (C13) sau M3; product owner duyệt 22/12/2026 |
| R4 | Brainstorm kit ngành khi nào? | Trong đợt B · 24/10/2026; giữ: trước C08 |
| R5 | Epic nào spec đầu tiên? | C01, rồi C02, C03 · 24/10/2026 |
| R6 | SaaS hay tự host? | **Tự host**, một bản cài vẫn chia nhiều workspace · product owner 22/12/2026 (PDR-005) |

## 6. Câu hỏi cho product owner (đã trả lời 22/12/2026)

> **Quyết định 22/12/2026:** product owner chọn **theo đề xuất** cho Q1–Q6 (Q4: M1 → M2 → M3). Q7 giữ "chưa cần chốt", chốt trước khi giao khách đầu tiên.

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| Q1 | **Ai cài** Kitbase cho khách? | (a) Mình cài hộ trên máy chủ của khách. (b) Đội IT hoặc đối tác của khách tự cài theo hướng dẫn. (c) Chủ shop tự cài | **(a) trước, viết hướng dẫn đủ cho (b).** Chủ shop không rành kỹ thuật (vision §2) nên (c) không khả thi. Hướng dẫn C15-S05 nhắm người biết dùng máy chủ Linux cơ bản |
| Q2 | **Một bản cài phục vụ ai?** | (a) Một doanh nghiệp; nhiều workspace dùng cho chi nhánh, mảng kinh doanh. (b) Một bên hosting/đại lý cài một bản cho nhiều doanh nghiệp, mỗi doanh nghiệp một workspace | **Làm cho (a), không chặn (b).** Cách ly workspace đã có nên (b) vẫn chạy được, nhưng không làm tính năng riêng cho bên hosting (thu tiền, hạn mức từng khách) |
| Q3 | **Ai được tạo tài khoản và workspace** trong một bản cài? | (a) Chỉ người quản trị bản cài và người được mời có tài khoản; ai có tài khoản cũng tạo được workspace như hiện tại. (b) Như (a) nhưng chỉ người quản trị bản cài tạo được workspace. (c) Mở đăng ký như bản local | **(a).** Đóng cửa với người lạ mà không đổi C01 đã làm. (b) thêm một story core; xét khi gặp bên hosting (Q2b) |
| Q4 | **Agent (LLM) ở mốc nào?** | (a) M1 → M2 (cập nhật, sao lưu) → M3 agent. (b) M1 → M3 agent → M2. (c) Đưa agent vào M1 | **(a).** Agent là khác biệt chính, nhưng không được để khách mất dữ liệu thật. (b) hợp nếu chỉ cần demo agent, chưa giao khách |
| Q5 | **Khoá LLM** lấy ở đâu? | (a) Khách tự đăng ký nhà cung cấp LLM và khai khoá trong cấu hình bản cài. (b) Mình cấp một cổng LLM chung, tính tiền theo lượt. (c) Chạy mô hình ngay trên máy chủ khách | **(a).** Đúng tinh thần tự host, mình không giữ dữ liệu khách. Màn nhập khoá trên web để sau. Nhà cung cấp nào do Tech Lead đề xuất ở C07 |
| Q6 | **Sao lưu** nằm ở M1 hay M2? | (a) M2, nhưng M2 bắt buộc xong trước khi bất kỳ khách nào nhập dữ liệu thật. (b) Đưa sao lưu/khôi phục vào M1 | **(a).** M1 nhanh hơn để dùng thử; quy tắc "chưa có M2 thì chưa nhập dữ liệu thật" ghi vào hướng dẫn cài |
| Q7 | **Thu tiền thế nào** khi không còn thuê bao SaaS? | (a) Phí cài đặt + phí hỗ trợ, cập nhật theo năm. (b) Bán bản quyền theo bản cài. (c) Mở mã nguồn, thu tiền dịch vụ | **Chưa cần chốt; không chặn M1–M3.** Chốt trước khi giao khách đầu tiên. Đến lúc đó không làm khoá bản quyền trong phần mềm (N52) |

## 7. Câu hỏi cho Tech Lead (issue `role:tech-lead`)

PM không chốt kiến trúc. Ba issue mở 22/12/2026:

1. **#166 ADR self-host: đóng gói và cài đặt** (chặn C15-S02–S05; ADR-021 ở PR #172 chờ duyệt, **tạm dừng 23/12/2026** cùng M1b): gói chạy, máy chủ tối thiểu, HTTPS và tên miền, file cấu hình và bí mật, email SMTP, cách tạo người quản trị đầu tiên, đăng ký đóng.
2. **#167 ADR cập nhật phiên bản và sao lưu** (chặn C14, M2): khách tự nâng cấp thì migration, snapshot module (ADR-016 §5–§6), tương thích ngược, sao lưu trước khi nâng, khôi phục.
3. **#168 Rà ADR hiện có theo hướng tự host:** ADR-001 (H1/H2 nơi đặt máy chủ), ADR-003 (role database ở bản cài của khách), ADR-006 (email, Google), ADR-016 (pipeline deploy, role registry), C07 (khoá LLM khách cấp), C14 cũ (staging).

## 8. Issue theo mốc

Mô tả mọi issue đang mở đã viết lại theo khuôn dễ đọc ngày 22/12/2026 (Làm gì, Luồng sử dụng, Kết quả, Ví dụ, Thứ tự ưu tiên, Tiêu chí chấp nhận, Chi tiết kỹ thuật). Tiêu chí đã duyệt giữ nguyên nghĩa; bản gốc nằm trong mục "Chi tiết kỹ thuật" và là bản có hiệu lực nếu hai bản lệch nhau.

| Mốc | Issue |
|---|---|
| M1a · story | #135 C05-S10, #136 C05-S11, #105 C06-S09 |
| M1a · theo dõi, nhỏ | #126 đầu mối C05, #148, #150 (icon, PR #157, #158) |
| M1b · story (tạm dừng) | #162 C15-S02, #163 C15-S03, #164 C15-S04, #165 C15-S05 |
| M1b · Tech Lead (tạm dừng) | #166 ADR tự host (ADR-021, PR #172), #168 rà ADR hiện có |
| M2 · Tech Lead | #167 ADR cập nhật và sao lưu |
| M3 · Tech Lead | #144 ADR trường do workspace tự thêm (trước C08) |
| Đã đóng 22/12/2026 | #149 khoá icon trong manifest: ADR-019 §7 đã duyệt, C05-S12 merge PR #154 |
| Đã đóng 23/12/2026 | #134 C05-S09 (PR #159), #161 C15-S01 (PR #173), #156 icon "đã hoàn tác" (PR #171), #169 CI e2e quá giờ (PR #170) |
