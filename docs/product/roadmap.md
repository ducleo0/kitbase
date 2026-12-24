# Roadmap · lõi nền tảng, bản tự host

> Trạng thái: **đã duyệt 22/12/2026** (Q1–Q6 theo đề xuất) (đổi hướng sang tự host, PDR-005) · PM · cập nhật 23/12/2026 (tách M1; Q8, Q9 đã chốt; #187, #189 xong; `v0.4.0` đã release; #197 xong; mở lại M1b) · cập nhật sau mỗi epic xong.
> Bản đã duyệt trước đó: 24/10/2026 (lõi trước, PDR-004), cập nhật tới 03/11/2026. Nội dung cũ còn trong lịch sử git.
> **22/12/2026:** product owner quyết Kitbase là phần mềm khách tự cài (self-host), không làm SaaS; một bản cài vẫn chia nhiều workspace. Ưu tiên số 1: mốc **M1 Dùng cơ bản**. Thêm epic C15 (cài đặt tự host), C14 đổi thành vận hành bản tự host. Xem PDR-005.
> **23/12/2026:** product owner quyết tạm dừng phần tự host (ADR tự host ở PR #172, nay là ADR-022; C15-S02–S05) để làm xong phần dùng cơ bản trước và tự dùng (comment ở #166). M1 tách thành **M1a** dùng cơ bản (đích `v0.4.0`) và **M1b** cài lên máy chủ thật (làm sau).
> **23/12/2026 (tối):** đồng bộ trạng thái: C05-S10, S11, S13 xong; ghi việc xen vào #187, #189; thêm mục chuẩn bị release `v0.4.0` (§2, M1a); ADR-021 trường do workspace tự thêm đã duyệt (PR #186), PM đề xuất lịch hiện thực thành epic **C16** cùng C12 (**chờ product owner duyệt**, N55).
> **23/12/2026 (khuya):** product owner chốt **Q8** (#192 không chặn tag `v0.4.0`, comment ở #192) và **Q9** (đồng ý C16 cùng C12, comment ở #144). C06-S09 xong (PR #188, QA PASS); ADR-019 §6.1 merge (PR #193). Product owner gộp #187 và #189 vào `v0.4.0`. Còn trước tag: #187 (PR #195 đang QA), #189 (Dev).
> **23/12/2026 (đêm):** #187 xong (PR #195, QA PASS), #189 xong (PR #198), ADR-019 §6.1 làm rõ (PR #201), changelog `v0.4.0` merge (PR #202), `pnpm dev:lan` merge (PR #200, #192 còn chờ product owner thử trên điện thoại thật). Lỗi mới #197 (bảng trạng thái bỏ lượt chuyển thứ hai khi lệnh trước còn gửi): PM xếp **không chặn** tag `v0.4.0`. Còn lại trước khi M1a xong: tag `v0.4.0` và buổi đi lại.
> **23/12/2026 (sau release):** **`v0.4.0` đã release** (C05 + C06; tag trên commit changelog `3a6d952`, PR #202). #197 sửa theo phương án A, khoá điều khiển đổi trạng thái lúc lệnh đang gửi (thiết kế PR #204, code PR #205), **đã đóng**; bản sửa nằm trên `main`, chưa có trong `v0.4.0`. M1a chỉ còn buổi đi lại của product owner trên máy tính và điện thoại. Chat chính, được product owner uỷ quyền tự quyết thứ tự và duyệt (23/12/2026), **mở lại M1b** (C15-S02–S05) chạy song song với buổi đi lại. ADR tự host đã đổi số thành **ADR-022** (PR #172, đang soát). PM sửa C15-S03 tiêu chí 5 và ghi máy chủ tối thiểu vào C15-S05 theo #166.
> **23/12/2026 (đêm, sau):** PM viết spec **C14 · Vận hành bản tự host** (`epics/C14-van-hanh-tu-host/`, 8 story sau khi PM soát độc lập, PR #209) cùng N56–N62. C14-Q1–Q5 chốt theo đề xuất (chat chính duyệt theo uỷ quyền 23/12/2026 của product owner). ADR #167 Tech Lead viết song song. C14 chỉ code được sau C15-S02 (M1b mở lại 23/12/2026, C14-Q5).
>
> **24/12/2026:** spec C14 (PR #209) và ADR-023 (PR #212) đã duyệt. PM sửa S04 ca 2 (dừng → sao lưu) và ca 6 (bản đầu chỉ nâng thẳng từ bản ngay trước) theo ADR-023, tạo issue #217–#224 (PR #216).
> **24/12/2026 (chiều):** product owner chọn kit ngành đầu tiên là **K01 · Quản lý bán hàng** (chat 24/12/2026, tham khảo mô hình dữ liệu Haravan) và **kéo C16 lên** cùng đợt admin kiểu Twenty (#232; ADR-024 đã duyệt, ADR-025 duyệt 24/12/2026 ở PR #236). PM viết spec K01 (`epics/K01-quan-ly-ban-hang/`, 18 story); **product owner duyệt cùng ngày, K01-Q1–Q9 theo đề xuất** (K01 song song M1b/M2, xong trước M3). Issue story K01, C05 (#232) và C16 tạo 24/12/2026 (§8).
> Quyết định nền: PDR-004, PDR-005. Kiến trúc: ADR-001–006, 009, 014–021. Không làm: `non-goals.md`.
>
> **Lưu ý số ADR:** ADR-021 là "trường do workspace tự thêm" (PR #186, đã merge). ADR tự host ở PR #172 trước mang số 021, Tech Lead đã đổi thành **ADR-022** (23/12/2026, comment ở #166). Trong file này, "ADR tự host" là ADR-022 ở PR #172.

## 1. Quy trình mỗi epic

Theo `CLAUDE.md` mục "Quy trình một epic": spec → UI demo (nếu có thiết kế mới) → ADR (nếu thiếu) → code → bạn test trên máy → merge → release. Spec làm tới đâu viết tới đó.

## 2. Ba mốc tiếp theo

### Đã có (tới 23/12/2026)

C01–C04 (v0.1.0–v0.3.0): đăng nhập email, workspace, mời thành viên, vai trò, Lớp lệnh (nháp, duyệt, nhật ký, hoàn tác), sự kiện và việc nền. **C05 đủ 13 story** (S01–S13): truy vấn, điều hướng có icon, danh sách, lọc, trang chi tiết, form tạo và sửa bản ghi, chọn liên hệ và người phụ trách trong form, bảng theo trạng thái và đổi trạng thái. C06-S01–S09: module Liên hệ, Công việc, kit "Khởi đầu", màn Ứng dụng, Liên hệ và Công việc trên admin tự sinh (S09, PR #188). C15-S01: chạy local không vướng. Gộp vào `v0.4.0`: #187 dấu bộ lọc có tên (PR #195), #189 kiểm thay đổi phá vỡ phần admin (PR #198). `pnpm dev:lan` mở bản local từ điện thoại cùng Wi-Fi (PR #200).

**`v0.4.0` đã release** (23/12/2026): C05 + C06 cùng #187, #189. Sau tag, trên `main`: #197 bảng trạng thái khoá điều khiển lúc lệnh đang gửi (PR #205).

**Còn thiếu để dùng:** product owner chưa đi lại ví dụ nghiệm thu (M1a). Chưa cài được lên máy chủ nào ngoài máy dev (M1b, **đang làm**, mở lại 23/12/2026).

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

> **23/12/2026:** product owner quyết tạm dừng phần tự host để làm xong phần dùng cơ bản trước và tự dùng (comment ở #166). M1 tách làm hai phần: **M1a** (làm ngay, release `v0.4.0`) và **M1b** (tạm dừng, làm sau M1a). **Cập nhật 23/12/2026:** `v0.4.0` đã release; M1b mở lại, chạy song song với buổi đi lại M1a. Định nghĩa và ví dụ nghiệm thu ở trên giữ nguyên cho cả M1.

#### M1a · Dùng cơ bản trên bản chạy local (đích `v0.4.0`, **đã release 23/12/2026**; còn buổi đi lại)

**Định nghĩa.** Trên bản chạy local (email xem ở Mailpit), product owner đi được bước 2–8 ở trên, trên cả máy tính và điện thoại. Bước 1 với máy chủ email của khách thuộc M1b.

**Thứ tự** (số nhỏ làm trước; cùng nhóm chữ cái chạy song song được):

| # | Mã | Việc | Issue | Trạng thái | Vì sao ở đây |
|---|---|---|---|---|---|
| — | C05-S09 | Form tạo và sửa bản ghi | #134 | **xong** (PR #159) | Thiếu nó thì không tạo/sửa được gì trên giao diện |
| — | C15-S01 | Chạy local không vướng: reset sạch, đủ biến | #161 | **xong** (PR #173) | Product owner đang vướng khi test; giữ trong M1a vì phục vụ dùng local |
| 1a | C05-S10 | Chọn liên hệ và người phụ trách trong form | #135 | **xong** (PR #179) | Cần để giao việc và gắn việc với liên hệ |
| 1b | C05-S11 | Bảng theo trạng thái, đổi trạng thái | #136 | **xong** (PR #180) | Cần để chuyển trạng thái việc trên điện thoại |
| 2a | C06-S09 | Liên hệ và Công việc trên admin tự sinh | #105 | **xong** (PR #188, QA PASS) | Gom mọi màn thành luồng dùng thật; việc cuối của M1a, xong thì release C05 + C06 |
| 2b | C05-S13 | Vẽ icon điều hướng admin | #183 | **xong** (PR #184; nét icon sửa theo ở PR #191) | Product owner yêu cầu 23/12/2026 (#150); nhỏ, theo mẫu đã duyệt |

Xen vào đã xong: PR #157 (#148), PR #158 (#150) icon trong thiết kế; ADR-019 §8 (PR #182); khoá chữ C06-S09 (PR #176); #156 icon "đã hoàn tác" (PR #171); #169 CI e2e quá giờ (PR #170); e2e chạy song song (PR #178); test lịch chạy không chập chờn (PR #181); kiểm phiên bản hợp đồng: thêm lệnh/truy vấn ra minor (PR #190); e2e bảng trạng thái chờ xác nhận lượt chuyển và ca biên C06-S09 (PR #199); ADR-019 §6.1 làm rõ khác biệt không liệt kê, không phá vỡ là minor (PR #201). Đầu mối theo dõi C05: #126 **đã đóng** 23/12/2026 (S09–S11, S13 đã merge; bước product owner test trên máy gộp vào buổi đi lại `v0.4.0` dưới đây).

**Xen vào, product owner gộp vào `v0.4.0` (23/12/2026):**

| Issue | Việc | Ảnh hưởng nếu thiếu (lý do ban đầu không chặn) | Trạng thái |
|---|---|---|---|
| #187 | Dấu bộ lọc có tên (ví dụ "trễ hạn") bị ẩn trên danh sách khi view có từ 3 cột (điện thoại) hoặc 6 cột (máy tính) | Bước 6 "nhận ra việc trễ hạn" vẫn đạt: C06-S09 tránh lỗi bằng cách cho danh sách Công việc chỉ hai cột (tên, hạn), tiêu chí 7 của C06-S09 kiểm dấu trễ hạn hiện ở 360px. Cái mất: trên dòng danh sách chưa thấy trạng thái, người phụ trách; xem được ở bảng theo trạng thái, bộ lọc "Việc của tôi" và trang chi tiết | **xong** (PR #195, QA PASS, đã merge) |
| #189 | Kiểm phiên bản hợp đồng: phát hiện thay đổi phá vỡ ở phần admin (ADR-019 §6) | Chỉ ảnh hưởng khi nâng phiên bản module trên bản cài đã có dữ liệu; M1a chạy local, `db:reset` được. Tech Lead ghi không chặn C06-S09 (#105) | **xong** (PR #198, đã merge). ADR-019 §6.1 (PR #193, làm rõ ở PR #201) |

**Lỗi mới sau C06-S09, PM xếp (23/12/2026):**

| Issue | Lỗi | Xếp | Lý do | Trạng thái |
|---|---|---|---|---|
| #197 | Bảng theo trạng thái bỏ lặng lẽ lượt chuyển thẻ thứ hai khi lệnh chuyển trước còn đang gửi: menu đóng, thẻ đứng yên, không báo gì | **Không chặn** tag `v0.4.0` và không chặn M1a "đạt". **Phải sửa trước khi M1b xong** (máy chủ thật, mạng chậm hơn, nhiều người dùng cùng lúc). Đã sửa, nên không còn chặn M1b | (1) Chỉ xảy ra khi chuyển thẻ thứ hai trong lúc lệnh trước chưa trả về; trên bản local và mạng nhà lệnh trả về gần như ngay, phải giả lập mạng chậm mới thấy. (2) Không sai dữ liệu: lượt thứ hai không ghi gì, thẻ đứng ở cột cũ nên người dùng thấy và chuyển lại được; nhật ký và quyền không bị ảnh hưởng. (3) Bước 6a đi một việc, chuyển lần lượt; e2e đã chờ xác nhận giữa hai lượt (PR #199). (4) Sửa cần product owner chọn cách xử lý và UX bổ sung đặc tả trạng thái mới; giữ tag lại để chờ sẽ làm chậm M1a mà không đổi kết quả buổi đi lại | **xong**: product owner chọn A (khoá lúc đang gửi); thiết kế PR #204, code PR #205, đã merge sau `v0.4.0`; issue đóng 23/12/2026 |

**M1a xong khi:** C06-S09 merge (xong, PR #188), #187 và #189 merge (xong, PR #195, PR #198), release `v0.4.0` (C05 + C06), và product owner tự đi lại ví dụ nghiệm thu (bước 2–8) theo danh sách dưới đây, trên máy tính và điện thoại, và báo "đạt".

#### Chuẩn bị release `v0.4.0`

**Trước buổi đi lại:**

1. C06-S09 (PR #188): **xong**, đã merge sau QA PASS.
   - #187 (PR #195, QA PASS) và #189 (PR #198): **xong**, đã merge.
2. Tag `v0.4.0` + changelog C05 + C06 trên `main`: **xong** (changelog PR #202, release 23/12/2026).
3. **Mở bản local trên điện thoại thật:** `pnpm dev:lan` **đã merge** (PR #200, QA PASS tiêu chí 1–10): admin mở bằng HTTPS tự ký trên IP mạng nhà, điện thoại cùng Wi-Fi vào được. #192 còn mở chờ tiêu chí 11: product owner thử trên điện thoại thật, làm luôn trong buổi đi lại (danh sách kiểm trong comment QA trên PR #200). **Không chặn tag** (Q8). Nếu trên điện thoại thật không vào được, đi phần điện thoại bằng chế độ 360px của trình duyệt máy tính, ghi **chưa thử trên điện thoại thật** và báo lỗi trên #192.
4. Reset sạch dữ liệu local (`pnpm db:reset --confirm-local-reset`), chạy API, worker, admin theo README; Mailpit mở ở `http://localhost:8025`.

**Danh sách đi lại** (mỗi dòng đánh dấu riêng cho máy tính và điện thoại; tên người, số điện thoại lấy theo ví dụ nghiệm thu ở trên, dữ liệu giả):

| Bước | Làm gì | Đạt khi | Máy tính | Điện thoại |
|---|---|---|---|---|
| 2a | Chủ (Lan) đăng nhập bằng email, mã xem ở Mailpit; tạo workspace "Tiệm Lan" | Vào được workspace mới, thấy tên workspace | ☐ | ☐ |
| 2b | Lan mời Hoa (email khác) vai Nhân viên; Hoa mở thư lời mời ở Mailpit, đăng nhập, nhận lời mời | Hoa vào "Tiệm Lan" với vai Nhân viên; danh sách thành viên của Lan thấy Hoa | ☐ | ☐ |
| 3 | Lan vào màn Ứng dụng, cài kit "Khởi đầu" | Điều hướng có Liên hệ và Công việc, có icon | ☐ | ☐ |
| 4a | Lan thêm liên hệ "Anh Minh – 0901 234 567"; sửa thêm email | Liên hệ hiện trong danh sách, trang chi tiết đúng thông tin đã sửa | ☐ | ☐ |
| 4b | Thêm liên hệ thứ hai dùng lại số 0901 234 567 | Được báo số đã có, mở được liên hệ đang dùng số đó | ☐ | ☐ |
| 4c | Hoa tìm "Minh" và tìm "0901" | Cả hai lần đều ra anh Minh | ☐ | ☐ |
| 5a | Lan tạo việc "Gọi lại báo giá", hạn thứ Sáu, giao cho Hoa, gắn với anh Minh | Trang chi tiết việc thấy hạn, người phụ trách Hoa, liên hệ anh Minh; trang anh Minh thấy việc này | ☐ | ☐ |
| 5b | Lan sửa tên hoặc hạn của việc | Thay đổi lưu và hiện đúng | ☐ | ☐ |
| 6a | Hoa mở "Việc của tôi", chuyển việc Cần làm → Đang làm → Xong (điện thoại: bằng menu; máy tính: bảng theo trạng thái). Chờ thông báo đã đổi rồi mới chuyển lượt tiếp (lỗi đã biết #197 trong bản `v0.4.0`: chuyển quá nhanh thì lượt sau bị bỏ, thẻ đứng yên; gặp thì chuyển lại, không cần báo lỗi mới. Đã sửa trên `main`, PR #205: nếu đi lại trên `main` thì điều khiển bị khoá tới khi lượt trước xong) | Trạng thái đổi đúng thứ tự, Lan thấy trạng thái mới | ☐ | ☐ |
| 6b | Lan tạo một việc hạn hôm qua (chưa Xong) | Trên danh sách việc nhận ra việc này trễ hạn mà không mở từng việc; bộ lọc "trễ hạn" ra đúng việc này | ☐ | ☐ |
| 7a | Lan mở Nhật ký | Thấy đủ các bước 3–6 ở trên, ghi đúng người làm (Lan hay Hoa) | ☐ | ☐ |
| 7b | Lan hoàn tác lần sửa ở 5b | Việc quay lại như trước khi sửa; Nhật ký có dòng hoàn tác | ☐ | ☐ |
| 8 | Một email khác tạo workspace "Tiệm B", thêm một liên hệ; quay lại "Tiệm Lan" | "Tiệm B" không thấy anh Minh; "Tiệm Lan" không thấy liên hệ của "Tiệm B" | ☐ | ☐ |

Không cần đi lại bước 1 (email bằng máy chủ của khách, thuộc M1b). Gặp lỗi thì ghi bước, thiết bị, ảnh màn hình vào issue mới nhãn `bug`, `epic:C05` hoặc `epic:C06`; PM xếp lỗi đó chặn hay không chặn release.

#### M1b · Cài lên máy chủ thật (**đang làm, mở lại 23/12/2026**; tạm dừng cùng ngày trước đó)

| # | Mã | Việc | Issue | Trạng thái | Vì sao ở đây |
|---|---|---|---|---|---|
| 3 | C15-S02 | Gói cài một lệnh, có HTTPS | #162 | mở lại; chờ duyệt ADR-022 (PR #172, đang soát) | Việc đầu của M1b; S03, S04 dựa trên gói cài |
| 4a | C15-S03 | Email bằng máy chủ email của khách, gửi thử | #163 | mở lại; chờ S02, ADR-022. Tiêu chí 5 sửa, thêm 7 (23/12/2026) | Không có email thì không đăng nhập được |
| 4b | C15-S04 | Người quản trị đầu tiên, đăng ký đóng | #164 | mở lại; chờ S02, ADR-022, khoá chữ UX-lite | Không có thì người lạ biết địa chỉ cũng đăng ký được |
| 5 | C15-S05 | Hướng dẫn cài tiếng Việt, diễn tập cài | #165 | mở lại; chờ S03, S04. Thêm tiêu chí 7 máy chủ tối thiểu (23/12/2026) | Nghiệm thu cả mốc M1 trên máy chủ thật |

**Mở lại 23/12/2026:** Tech Lead đã đổi số thành ADR-022 (PR #172). PM đã sửa C15-S03 tiêu chí 5 (chỉ email mời thử lại theo C04, email đăng nhập lỗi thì báo và gửi lại, tiêu chí 7 mới) và ghi máy chủ tối thiểu vào C15-S05 (tiêu chí 7 mới) theo #166, ADR-022 §1, §5. Còn chờ: duyệt ADR-022 (cổng ADR); product owner chỉ định người diễn tập S05 (người không viết code Kitbase) và máy chủ, tên miền để diễn tập.

**M1 xong khi:** C15-S05 diễn tập đạt, và product owner tự đi lại ví dụ nghiệm thu ở trên trên máy chủ thật, trên điện thoại, và báo "đạt". Release `v0.5.0` (M1).

### M2 · Giao khách đầu tiên (ngay sau M1, trước khi khách nhập dữ liệu thật)

Epic **C14 · Vận hành bản tự host**. **Spec đã duyệt** (PR #209), **ADR-023 đã duyệt** (PR #212): [brief](epics/C14-van-hanh-tu-host/brief.md), [stories](epics/C14-van-hanh-tu-host/stories.md); C14-Q1–Q5 đã chốt (brief mục "Quyết định"). Issue 24/12/2026: #217–#224 (S01 `status:ready`, còn lại `status:draft`). Code sau khi C15-S02 (#162, PR #214) merge. Nội dung:

- Cập nhật phiên bản bằng một lệnh, tự sao lưu trước khi nâng, migration an toàn trên dữ liệu thật.
- Sao lưu theo lịch và khôi phục, đã diễn tập khôi phục.
- Khi lỗi, người cài biết lỗi gì để báo (không có giám sát tập trung).
- Nhập liên hệ từ Excel (N35) chỉ xét khi khách đầu tiên có danh sách sẵn.

Lý do không gộp vào M1: M1 là để dùng thử và kiểm giả định; M2 là điều kiện để giữ dữ liệu thật. Tách ra giúp có bản dùng thử sớm hơn (Q6 hỏi lại).

### M3 · Trợ lý (agent)

C07 (cổng LLM, **khoá do khách tự cấp**, Q5) → C08 (agent đọc dữ liệu, soạn bản nháp). Kit ngành đầu tiên đã chọn 24/12/2026: K01 Quản lý bán hàng (C06 Q5); C08 viết công cụ cho đơn, tồn, thu chi của K01. ADR trường do workspace tự thêm đã có (ADR-021, PR #186, duyệt 23/12/2026); C08 chỉ áp dụng ADR-021 §9: công cụ đọc của agent sinh từ metadata, không liệt kê cột cố định (PM ghi thành tiêu chí khi spec C08). Thứ tự M2 trước M3 là câu hỏi Q4.

### K01 · Kit "Quản lý bán hàng" (spec đã duyệt 24/12/2026)

[brief](epics/K01-quan-ly-ban-hang/brief.md), [stories](epics/K01-quan-ly-ban-hang/stories.md). 7 module: Liên hệ, Công việc (có sẵn), Sản phẩm, Kho, Đơn hàng, Nhập hàng, Thu chi. Luồng: bán tại quầy, đơn online, giao hàng (ghi tay), trả hàng, nhập kho, tồn kho, sổ quỹ. Không nối hãng vận chuyển, sàn, hoá đơn điện tử (N63–N65).

**Vị trí (K01-Q9, đã duyệt):** chạy **song song M1b và M2**, xong **trước M3**. Lý do: code nằm ở module và kit, ít đụng gói cài và sao lưu; C08 cần kit ngành để viết công cụ đúng (C06 Q5). Ràng buộc: khách chỉ nhập đơn và tiền thật sau khi **M2 xong** (sao lưu, khôi phục). Release K01 là `v0.6.0` (số cụ thể chốt khi release, tuỳ M1b/M2 xong trước hay sau).

**Quan hệ với C16 và #232:** K01 dùng bảng lưới, sửa trên ô (ADR-024) và kiểu tiền/số/đúng sai của đợt #232. C16 (trường tự thêm, ADR-021, ADR-025) cho phép Chủ tự thêm thông tin riêng (chất liệu, xuất xứ) thay vì kit thêm cột; bảng Sản phẩm, Đơn hàng, Nhà cung cấp bật trường tự thêm khi C16 bước 1–4 xong (K01-S01 ca 9). K01 không chờ C16 để bắt đầu.

| Đợt | Story | Chờ | Dùng được sau đợt |
|---|---|---|---|
| 0 · cổng | ADR-026 **đã duyệt** 24/12/2026 (#274); 4 story lõi P1 #280, P2 #281 (ready), P3 #282, P4 #283 (chờ UX #275); UX luồng K01 #275; khoá chữ #276 | Spec K01 (đã duyệt) | — |
| 1 | S01–S05 sản phẩm, biến thể, kit, tồn kho, kiểm kho | P1 (S01), P2 (S04) | Quản lý hàng và tồn |
| 2 | S06–S11 đơn, giữ hàng, giao hàng, thu tiền, bán tại quầy | P2, P3 (S06), P4 (S08–S10); UX #275 | Bán online và tại quầy |
| 3 | S13–S15 nhà cung cấp, phiếu nhập, công nợ | Đợt 1, S10 | Nhập hàng |
| 4 | S12, S16–S18 trả hàng, sổ quỹ, lịch sử mua, tổng quan | Đợt 2 | Trọn kit, đi lại ví dụ nghiệm thu |

### Sau ba mốc

C09 tự động hoá, C10 khung kết nối (mở đường cho N63 hãng vận chuyển, N64 sàn), C13 dữ liệu cá nhân và tuân thủ, C11 website, C12 onboarding qua chat, đăng nhập Google (C01-S02). Thứ tự chốt khi M3 xong và có phản hồi từ khách đầu tiên.

#### C16 · Trường do workspace tự thêm (product owner duyệt 23/12/2026, Q9; **kéo lên 24/12/2026**)

> **24/12/2026:** product owner kéo C16 lên làm cùng đợt admin kiểu Twenty (#232): thêm cột từ bảng, 14 kiểu trường gồm Relation. ADR-025 (PR #236) duyệt 24/12/2026, thứ tự hiện thực theo ADR-025 §5. Phần dưới đây (cùng C12) là lịch cũ, giữ làm lịch sử; PR #234 và #236 đã merge; story C16 ở `epics/C16-truong-tu-them/` (#265–#273), story bảng lưới ở C05-S14–S20 (#258–#264).

Hiện thực ADR-021 (đã duyệt 23/12/2026, #144). PM xếp lịch theo ADR-021 "Quyết định người dùng đã chốt" mục 5.

- **Đặt ở đâu:** cùng C12, không có mốc riêng. Spec C16 cùng lúc spec C12. Bước 1–5 của ADR-021 §10 (bảng định nghĩa trường và lệnh lõi, SDK, bộ chạy truy vấn, module đầu tiên bật trường tự thêm, màn quản lý trường trên admin) là story của C16; bước 6 (agent đề xuất thêm trường trong lúc trò chuyện) là story của C12. Bước 1–4 xong trước story C12 cần chúng; bước 5 cần spec và UX trước khi code.
- **Trước đó chỉ áp dụng ADR-021 §9** ở C08 (M3). Không có code trường tự thêm trong M1–M3.
- **Vì sao không sớm hơn:** chưa có dẫn chứng từ khách thật (câu "thêm cột X được không" ở #144 chưa có ghi chép phỏng vấn trong `docs/research/`). Chủ doanh nghiệp xoay xở được: ghi vào ô ghi chú của liên hệ và việc; thông tin theo ngành do kit ngành thêm bằng bảng phụ của module (ADR-005 C3). Làm sớm thì sửa lõi nhiều bước (`size:core`) và kéo chậm M1–M3.
- **Vì sao không muộn hơn C12:** onboarding qua chat là lúc agent gặp câu "thêm cột X" nhiều nhất; không có C16 thì agent chỉ trả lời được "chưa làm được".
- **Kéo sớm lên ngay sau mốc đang làm khi:** ≥ 2 khách (hoặc product owner khi tự dùng M1a và một khách) cần **lọc** theo một thông tin không có trong kit mà ô ghi chú không đáp ứng; hoặc kit ngành đầu tiên (K01) cần thông tin do từng khách tự đặt mà bảng phụ của module không làm được. Chi tiết ở `non-goals.md` N55.

### Dời ra sau và lý do

| Việc | Trước đây | Giờ | Lý do |
|---|---|---|---|
| C07, C08 agent | Đợt B, ngay sau C05/C06 | M3 | Dùng cơ bản bằng tay trước; agent cần LLM khách tự cấp (Q5) |
| C14 vận hành | Đợt C, staging + sao lưu cho SaaS | M2, đổi nội dung | Không còn staging/giám sát tập trung; khách tự cập nhật, tự sao lưu |
| C13 tuân thủ | Đợt C, trước khách thật | Sau M3 | Khách tự host là bên giữ dữ liệu; lõi đã không ghi dữ liệu cá nhân ra log. Xem lại khi khách hỏi |
| C06-S10 dữ liệu mẫu | Hoãn tới kit ngành | Giữ hoãn | Không cần để dùng cơ bản; liên hệ giả lẫn khách thật là phiền |
| C01-S02 đăng nhập Google | Cùng C14 | Sau M3 | Mỗi bản cài phải tự đăng ký ứng dụng Google; email đủ dùng |
| #144 ADR trường tự thêm | Trước C08 | ADR đã duyệt 23/12/2026 (ADR-021, PR #186); hiện thực là C16, cùng C12 (duyệt 23/12/2026, Q9) | Không chặn M1–M3; chưa có dẫn chứng từ khách, ô ghi chú đủ xoay xở (N55) |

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
| C05 | Truy vấn và admin tự sinh | 009, 018, 019, 020 | Danh sách, chi tiết, form, bảng trạng thái sinh từ manifest, dùng được trên điện thoại | M1a | **đã release** `v0.4.0` (23/12/2026): S01–S13 (S10 PR #179, S11 PR #180, S13 PR #184), #187 (PR #195). #197 bảng trạng thái xong sau tag (PR #205). **Đợt #232** (admin kiểu Twenty từ 768px, ADR-024, thiết kế PR #234): S14–S20 (#258–#264), tạo 24/12/2026 |
| C06 | Liên hệ, Công việc, kit "Khởi đầu" | 005, 009, 015, 016, 018 | Hai module dùng chung và kit mẫu | M1a | **đã release** `v0.4.0` (23/12/2026): S01–S09 (S09 PR #188); S10 hoãn |
| C15 | **Cài đặt tự host (bản đầu)** | **ADR-022 đã duyệt (PR #172)** | Gói cài một lệnh, HTTPS, email của khách, đăng ký đóng, hướng dẫn tiếng Việt | M1a (S01), M1b (S02–S05) | spec đã duyệt 22/12/2026 (`epics/C15-cai-dat-tu-host/`); S01 **xong** (PR #173); S02–S05 tạm dừng rồi **mở lại 23/12/2026** (M1b đang làm) |
| C14 | **Vận hành bản tự host** (đổi từ "vận hành nền tảng") | **ADR-023 đã duyệt (PR #212)** | Cập nhật phiên bản, sao lưu và khôi phục, dấu vết lỗi cho người cài | M2 | **spec đã duyệt** (PR #209, `epics/C14-van-hanh-tu-host/`, 8 story, issue #217–#224); ADR-023 đã duyệt (PR #212); code chờ C15-S02 (#162) |
| C07 | Cổng LLM | cần 007 | Mọi lượt gọi LLM qua một cổng; **khoá LLM do khách cấp**; đếm lượt dùng để khách biết chi phí; che dữ liệu cá nhân | M3 | chưa |
| C08 | Agent v0 | 021 §9 (công cụ đọc từ metadata) | Chat đọc dữ liệu và soạn bản nháp trong quyền người đang chat | M3 | chưa |
| C09 | Tự động hoá | cần 011 | Luật sự kiện → điều kiện → hành động do kit khai | Sau | chưa |
| C10 | Khung kết nối | cần 013 | Bí mật, gọi ra ngoài, webhook vào; với tự host, bí mật nằm trong bản cài của khách | Sau | chưa |
| C11 | Bộ dựng website | cần 010 | Website từ dữ liệu và section của kit | Sau | chưa |
| C12 | Onboarding qua chat | | Từ workspace trống tới kit chạy được bằng một cuộc trò chuyện | Sau | chưa |
| C13 | Dữ liệu cá nhân và tuân thủ | | Đánh dấu dữ liệu cá nhân, nhật ký xem, xuất/xoá theo yêu cầu | Sau | chưa |
| C16 | Trường do workspace tự thêm | 021, 025 (đã duyệt) | Chủ thêm, sửa, ẩn trường riêng cho liên hệ, việc (sau đó sản phẩm, đơn); 14 kiểu gồm Relation; lọc, sắp được; agent đọc được | Đợt #232 (kéo lên 24/12/2026) | ADR-025 (PR #236) và UX (PR #234) đã merge; 9 story #265–#273 (`epics/C16-truong-tu-them/`) |
| K01 | **Kit "Quản lý bán hàng"** | 005, 015, 016, 018, 024, **026** (đã duyệt) | Sản phẩm, biến thể, tồn kho, đơn online và tại quầy, giao hàng ghi tay, trả hàng, nhập hàng, công nợ nhà cung cấp, sổ quỹ | Song song M1b/M2, trước M3 (K01-Q9) | **spec đã duyệt** 24/12/2026 (`epics/K01-quan-ly-ban-hang/`, 18 story); issue ở §8 |

## 5. Câu hỏi đã trả lời

| # | Câu hỏi | Quyết định |
|---|---|---|
| R1 | Kiểm lõi bằng gì khi chưa có kit ngành? | Liên hệ + Công việc + kit "Khởi đầu" (C06) · 24/10/2026 |
| R2 | Website, onboarding làm khi nào? | Sau khi chọn kit ngành · 24/10/2026 |
| R3 | Tuân thủ, vận hành cần khi nào? | Trước khách thật đầu tiên · 24/10/2026. **Sửa 22/12/2026** (PDR-005): vận hành (C14) ở M2, tuân thủ (C13) sau M3; product owner duyệt 22/12/2026 |
| R4 | Brainstorm kit ngành khi nào? | Trong đợt B · 24/10/2026; giữ: trước C08 |
| R5 | Epic nào spec đầu tiên? | C01, rồi C02, C03 · 24/10/2026 |
| R6 | SaaS hay tự host? | **Tự host**, một bản cài vẫn chia nhiều workspace · product owner 22/12/2026 (PDR-005) |
| R7 | Kit ngành đầu tiên? | **Quản lý bán hàng (K01)** cho shop nhỏ Việt Nam, tham khảo mô hình dữ liệu Haravan · product owner 24/12/2026 (chat). K01-Q1–Q9 duyệt theo đề xuất cùng ngày |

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

**Câu hỏi 23/12/2026 (product owner đã trả lời cùng ngày):**

| # | Câu hỏi | Phương án | Đề xuất và quyết định |
|---|---|---|---|
| Q8 | **Đi lại `v0.4.0` trên điện thoại thế nào** khi bản local chỉ mở được trên chính máy tính? | (a) Dùng chế độ điện thoại 360px của trình duyệt máy tính, không cần làm gì thêm. (b) Thêm cách mở bản local từ điện thoại cùng Wi-Fi (kèm đường dẫn trong thư lời mời mở được trên điện thoại); Tech Lead chốt cách làm an toàn. (c) Chờ M1b, thử điện thoại trên máy chủ thật | **(b), không chặn tag `v0.4.0`.** M1a hứa "trên điện thoại"; chạm, bàn phím ảo, menu đổi trạng thái chỉ kiểm thật được trên máy thật. Nếu (b) chưa xong thì tag bằng (a) và ghi "chưa thử trên điện thoại thật". **Product owner chốt (comment #192):** #192 không chặn tag; chưa xong thì đi bằng 360px và ghi "chưa thử trên điện thoại thật". Tech Lead chọn (b) bằng `pnpm dev:lan` |
| Q9 | **Lịch hiện thực trường do workspace tự thêm** (ADR-021) | (a) Epic C16 cùng C12, kéo sớm khi đủ điều kiện N55. (b) Ngay sau M3, trước C12. (c) Trong M3, cùng C08 | **(a).** Chưa có dẫn chứng từ khách; ô ghi chú đủ xoay xở; C12 là nơi agent gặp câu hỏi này nhiều nhất. Chi tiết ở §2 "C16". **Product owner đồng ý (a)** (comment #144): M1–M3 không code phần này, C08 chỉ áp dụng ADR-021 §9 |

## 7. Câu hỏi cho Tech Lead (issue `role:tech-lead`)

PM không chốt kiến trúc. Ba issue mở 22/12/2026:

1. **#166 ADR self-host: đóng gói và cài đặt** (chặn C15-S02–S05; ADR-022 ở PR #172 đang soát; mở lại 23/12/2026 cùng M1b): gói chạy, máy chủ tối thiểu, HTTPS và tên miền, file cấu hình và bí mật, email SMTP, cách tạo người quản trị đầu tiên, đăng ký đóng.
2. **#167 ADR cập nhật phiên bản và sao lưu** (đã đóng: ADR-023 duyệt ở PR #212): khách tự nâng cấp thì migration, snapshot module (ADR-016 §5–§6), tương thích ngược, sao lưu trước khi nâng, khôi phục.
3. **#168 Rà ADR hiện có theo hướng tự host:** ADR-001 (H1/H2 nơi đặt máy chủ), ADR-003 (role database ở bản cài của khách), ADR-006 (email, Google), ADR-016 (pipeline deploy, role registry), C07 (khoá LLM khách cấp), C14 cũ (staging).

## 8. Issue theo mốc

Mô tả mọi issue đang mở đã viết lại theo khuôn dễ đọc ngày 22/12/2026 (Làm gì, Luồng sử dụng, Kết quả, Ví dụ, Thứ tự ưu tiên, Tiêu chí chấp nhận, Chi tiết kỹ thuật). Tiêu chí đã duyệt giữ nguyên nghĩa; bản gốc nằm trong mục "Chi tiết kỹ thuật" và là bản có hiệu lực nếu hai bản lệch nhau.

| Mốc | Issue |
|---|---|
| M1a · chuẩn bị `v0.4.0`, không chặn tag | #192 mở bản local trên điện thoại thật (PR #200 đã merge; còn tiêu chí 11: product owner thử trên điện thoại thật trong buổi đi lại) |
| M1b · story (mở lại 23/12/2026) | #162 C15-S02, #163 C15-S03, #164 C15-S04, #165 C15-S05 |
| M1b · Tech Lead (mở lại 23/12/2026) | #166 ADR-022 tự host (PR #172, đang soát), #168 rà ADR hiện có |
| M2 · story (tạo 24/12/2026) | `status:ready`: #217 C14-S01 (chờ C15-S02 merge). `status:draft` tới khi story đứng trước merge: #218 C14-S02, #219 C14-S03, #220 C14-S04, #221 C14-S05, #222 C14-S06, #223 C14-S07, #224 C14-S08 |
| Đã đóng 22/12/2026 | #149 khoá icon trong manifest: ADR-019 §7 đã duyệt, C05-S12 merge PR #154 |
| Đã đóng 23/12/2026 | #134 C05-S09 (PR #159), #161 C15-S01 (PR #173), #156 icon "đã hoàn tác" (PR #171), #169 CI e2e quá giờ (PR #170), #135 C05-S10 (PR #179), #136 C05-S11 (PR #180), #183 C05-S13 (PR #184), #105 C06-S09 (PR #188), #187 (PR #195), #189 (PR #198), #126 đầu mối C05, #144 lịch trường tự thêm (Q9), #197 bảng trạng thái khoá lúc đang gửi (PR #205) |
| K01 · story (tạo 24/12/2026, `status:draft` chờ cổng) | S01 #240, S02 #241, S03 #242, S04 #243, S05 #244, S06 #245, S07 #246, S08 #247, S09 #248, S10 #249, S11 #250, S12 #251, S13 #252, S14 #253, S15 #254, S16 #255, S17 #256, S18 #257 |
| K01 · cổng | #274 ADR-026 (**đã duyệt, đã merge** 24/12/2026), #275 UX luồng K01, #276 UX-lite khoá chữ |
| K01 · story lõi ADR-026 (tạo 24/12/2026) | #280 P1, #281 P2 (`status:ready`); #282 P3, #283 P4 (`status:draft`, chờ UX #275) |
| C05 · đợt #232 admin kiểu Twenty (tạo 24/12/2026) | S14 #258, S15 #259, S16 #260, S17 #261, S18 #262, S19 #263, S20 #264; `status:ready`: S14, S16, S20 |
| C16 · trường tự thêm (tạo 24/12/2026) | S01 #265, S02 #266, S03 #267, S04 #268, S05 #269, S06 #270, S07 #271, S08 #272, S09 #273; `status:ready`: S01 |
| Đã đóng 24/12/2026 | #167 ADR cập nhật và sao lưu (ADR-023, PR #212) |
