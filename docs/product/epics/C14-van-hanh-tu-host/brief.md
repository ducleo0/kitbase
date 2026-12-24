# C14 · Vận hành bản tự host

> Trạng thái: **spec đã duyệt** (PR #209, merge 23/12/2026); ADR-023 đã duyệt (PR #212) · PM · 24/12/2026 · Nguồn: PDR-005, `roadmap.md` §2 M2 và Q6, `origin/main` tại `8ef6d1b`.
> **C14-Q1–Q5 đã chốt theo đề xuất** (chat chính duyệt theo uỷ quyền 23/12/2026 của product owner), xem mục "Quyết định". PM soát độc lập 23/12/2026: tách kiểm tự động trước phát hành thành S08, sửa chỉ số mất dữ liệu cho khớp Q1, thêm N62 và câu hỏi cho Tech Lead (danh sách đổi tiêu chí ở đầu `stories.md`).
> Thuộc mốc **M2 Giao khách đầu tiên**. Issue story: #217 S01, #218 S02, #219 S03, #220 S04, #221 S05, #222 S06, #223 S07, #224 S08 (24/12/2026; S01 `status:ready`, còn lại `status:draft` tới khi story đứng trước merge). Tech Lead: #167 đã đóng, ADR-023 (PR #212).

## Vấn đề

Kitbase là phần mềm khách tự cài (PDR-005). Khi một doanh nghiệp đã nhập liên hệ, công việc thật vào bản cài trên máy chủ của họ, hiện **không có cách nào** để:

- **Nâng lên phiên bản mới** mà không tự gõ lệnh Docker và migration, cũng không có bản sao lưu tự động trước khi nâng. Nâng lỗi giữa chừng thì không có đường quay về.
- **Sao lưu và khôi phục.** Ổ đĩa hỏng, xoá nhầm máy chủ, hay nâng cấp lỗi là mất toàn bộ dữ liệu của mọi workspace trong bản cài. Hoàn tác của Lớp lệnh (C03) chỉ đảo từng thao tác, không cứu được khi mất cả database.
- **Biết bản cài đang hỏng ở đâu.** Không có giám sát tập trung (PDR-005, N54). Khi Chủ báo "không vào được", người cài phải tự đoán phần nào chết và không có cách gửi dấu vết lỗi cho mình mà không lộ dữ liệu khách.

Dẫn chứng:

- PDR-005 "Hệ quả": "mỗi khách một bản cài là mỗi khách một máy chủ có thể hỏng [...] M2 (cập nhật, sao lưu) phải xong trước khi bất kỳ khách nào nhập dữ liệu thật". Product owner duyệt Q6 (a) ngày 22/12/2026: sao lưu ở M2, **chưa có M2 thì chưa nhập dữ liệu thật**.
- ADR-022 (đề xuất, PR #172) giao cho C14: đổi bí mật sau khi chạy, xem lại thứ tự `migrate` khi cập nhật; ADR-022 không hỗ trợ Postgres có sẵn của khách, nên **sao lưu là việc của chính bản cài**.
- ADR-016 §5 và mục "Khi nào xem lại" giao cho C14: chuyển đổi major module, thu hồi snapshot, kiểm tập workspace đang dùng trước khi mở lại, tách role chỉ thêm snapshot, rolling deploy.
- ADR-017 §5 để C14 nối báo động việc nền ra kênh ngoài.
- Từ khách thật: **chưa có**. Chưa có khách nào nhập dữ liệu thật; đây là điều kiện để có khách đầu tiên.

Theo Q1 (duyệt 22/12/2026), người cài và vận hành bản đầu là **mình cài hộ**, hướng dẫn viết đủ cho người biết dùng máy chủ Linux cơ bản. Chủ doanh nghiệp không chạy lệnh nào trong epic này.

## Mục tiêu

- Người quản trị bản cài nâng phiên bản bằng **một lệnh**; nâng lỗi thì bản cài **không mở nửa vời** và quay về được bản cũ với dữ liệu nguyên vẹn.
- Bản cài **tự sao lưu mỗi ngày**; từ một bản sao lưu dựng lại được bản cài trên **máy chủ trống**.
- Khi Chủ báo lỗi, người cài trong **≤ 5 phút** biết phần nào đang hỏng và gom được một gói dấu vết lỗi **không có dữ liệu cá nhân** để gửi cho mình.

## Chỉ số thành công

- Diễn tập (S07) do một người **không viết code Kitbase** làm theo hướng dẫn:
  - Nâng một bản cài có dữ liệu từ phiên bản trước lên phiên bản mới: xong trong ≤ 15 phút, Chủ không dùng được tối đa 10 phút (C14-Q4).
  - Khôi phục bản sao lưu lên máy chủ trống: xong trong ≤ 45 phút tính cả dựng máy chủ theo hướng dẫn C15; dữ liệu sau khôi phục khớp lúc sao lưu.
  - Khi QA làm hỏng một phần bản cài mà không báo trước: người diễn tập nói đúng phần hỏng và gom xong file dấu vết lỗi trong **≤ 5 phút**.
- Mỗi bản phát hành có kiểm tự động "nâng từ bản phát hành trước có dữ liệu" và "sao lưu rồi khôi phục" (S08); không phát hành khi kiểm này đỏ.
- Mất dữ liệu tối đa (C14-Q1, C14-Q2, với lịch sao lưu chạy thành công):
  - Máy chủ còn chạy (xoá nhầm, nâng lỗi, database hỏng): **≤ 24 giờ**, bằng khoảng cách giữa hai lần sao lưu theo lịch mặc định.
  - Máy chủ hoặc ổ đĩa hỏng hẳn: bản sao lưu trên máy mất theo, nên mất tới **lần chép ra ngoài gần nhất**. Hướng dẫn S07 đặt nhịp chép tối thiểu **mỗi tuần một lần** và ghi trong biên bản bàn giao (rủi ro chấp nhận, xem "Quyết định").

## Trong phạm vi

- Sao lưu bằng một lệnh (S01).
- Khôi phục từ bản sao lưu, trên cùng máy hoặc máy chủ trống (S02).
- Sao lưu tự động theo lịch, giữ số bản có giới hạn, báo khi sao lưu thất bại (S03).
- Cập nhật phiên bản bằng một lệnh: tự sao lưu trước, migration và đăng ký module chạy trước khi mở cho người dùng, từ chối an toàn khi không nâng được (S04).
- Quay về phiên bản trước khi nâng lỗi (S05).
- Lệnh xem tình trạng bản cài và gom dấu vết lỗi không có dữ liệu cá nhân (S06).
- Hướng dẫn vận hành tiếng Việt và diễn tập nâng cấp, khôi phục (S07).
- Kiểm tự động trước mỗi bản phát hành: nâng từ bản trước và sao lưu rồi khôi phục (S08).

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ở đâu |
|---|---|---|
| Trang trên web để sao lưu, nâng cấp, xem tình trạng | Người vận hành là mình cài hộ (Q1), làm bằng lệnh; Chủ không cần | N53 |
| Bản cài tự hỏi "có phiên bản mới không" | Cần một dịch vụ của Kitbase hoặc gọi ra Internet từ máy khách; mình cài hộ thì mình tự báo khách | N56 |
| Tự đẩy bản sao lưu lên dịch vụ lưu trữ ngoài | C14-Q1 chốt (a): bản đầu lưu trên máy, hướng dẫn chép ra ngoài và diễn tập | N57 |
| Chuyển đổi major của module (đổi hợp đồng không tương thích), thu hồi lịch sử snapshot (ADR-016 §5) | Chưa module nào cần lên major; bản đầu chỉ cần **từ chối an toàn** khi gặp | N58 |
| Quy trình đổi bí mật (mật khẩu database, khoá phiên) sau khi chạy | C14-Q3 chốt (a). Chưa có dẫn chứng cần; hệ quả đổi từng bí mật đã ghi ở ADR-022 §4 | N59 |
| Nâng cấp không gián đoạn, rolling deploy, màn "đang bảo trì" | C14-Q4 chốt (a). Đội 1–10 người, nâng buổi đêm; lỗi kết nối lúc nâng dùng câu báo đã có (`admin.save_error`, `admin.load_error`) | N60 |
| Bản cài tự gửi cảnh báo ra ngoài (email cho người cài khi sao lưu thất bại, việc nền lỗi), nối báo động ADR-017 §5 | Bản đầu một khách, mình cài hộ kiểm lệnh tình trạng theo nhịp trong hướng dẫn S07; thêm luồng email và chữ mới làm chậm M2 | N62 |
| Giám sát tập trung, cảnh báo qua Zalo/SMS | Không có hệ thống chung (PDR-005) | N54 |
| Khôi phục riêng một workspace hoặc một bản ghi | Hoàn tác C03 xử lý thao tác nhầm; khôi phục cả bản cài đủ cho máy hỏng | N61 |
| Hạ xuống phiên bản cũ hơn bản đã từng chạy, ngoài lần quay về ngay sau nâng lỗi (S05) | Migration chỉ thêm, không có đường lùi chung | — |
| Nhập liên hệ từ Excel | Chỉ xét khi khách đầu tiên có danh sách sẵn (`roadmap.md` M2) | N35 |
| Postgres có sẵn của khách, sao lưu của nhà cung cấp | ADR-022 E1 chỉ hỗ trợ Postgres đi kèm | ADR-022 |

## Phụ thuộc

- **ADR cập nhật và sao lưu (#167)**: **ADR-023 đã duyệt** (PR #212); hai câu S04 ca 2, ca 6 đã sửa theo ADR khi tạo issue (đầu `stories.md`). Spec này chỉ nói kết quả; tên lệnh, định dạng sao lưu, cách quay về, có mã hoá bản sao lưu hay không do ADR chốt.
- **C15-S02 gói cài một lệnh** (#162), chờ **ADR-022 tự host** (#166, PR #172, chưa duyệt). C14 vận hành trên gói cài đó: **không story C14 nào code trước khi C15-S02 merge**. M1b **đã mở lại 23/12/2026** (C14-Q5 chốt (a)); thứ tự: C15-S02 merge → C14-S01–S03 làm song song C15-S03–S05.
- ADR-016 §5–§6 (snapshot module, kiểm tương thích khi khởi động), ADR-017 (việc nền, việc theo lịch, `job_failure`), C04 (thử lại, trạng thái thất bại).
- Diễn tập S07 cần C15-S05 (#165, hướng dẫn cài) và ít nhất **hai bản phát hành có gói cài** để có cái mà nâng. S08 cũng cần một bản phát hành trước có gói cài; bản đầu tiên có C14 kiểm nâng từ bản có C15-S02.

## Quyết định (C14-Q1–Q5)

**Chốt 23/12/2026: cả năm câu theo đề xuất**, chat chính duyệt theo uỷ quyền 23/12/2026 của product owner. Kết quả:

- **Q1 (a):** bản sao lưu nằm trên chính máy chủ; hướng dẫn S07 chỉ cách chép ra nơi khác, mình cài hộ chép khi bàn giao và theo nhịp tối thiểu mỗi tuần.
- **Q2 (c) mặc định (a):** mỗi ngày 03:00 giờ Việt Nam, giữ 14 bản; người cài đổi được trong cấu hình.
- **Q3 (a):** C14 không làm quy trình đổi bí mật sau khi chạy (N59); hướng dẫn ghi hệ quả theo ADR-022 §4.
- **Q4 (a):** Chủ không dùng được tối đa 10 phút mỗi lần nâng; nâng ban đêm, báo Chủ trước.
- **Q5 (a):** M1b đã mở lại 23/12/2026; C14 code sau khi C15-S02 merge.

Rủi ro chấp nhận theo các quyết định trên: (1) máy chủ hỏng hẳn mà bản sao lưu chưa chép ra ngoài thì mất dữ liệu tới lần chép gần nhất (Q1); (2) sao lưu theo lịch thất bại chỉ thấy khi người cài chạy lệnh tình trạng, không có cảnh báo gửi đi (N62). Cả hai do mình cài hộ chịu bằng nhịp kiểm trong hướng dẫn S07; mở lại N57, N62 theo điều kiện trong `non-goals.md`.

Bảng câu hỏi gốc (giữ để tra):

| # | Câu hỏi | Phương án | Đề xuất (đã chốt) |
|---|---|---|---|
| C14-Q1 | **Bản sao lưu nằm ở đâu?** | (a) Trên chính máy chủ; hướng dẫn chỉ cách chép ra nơi khác, mình cài hộ làm việc chép đó khi bàn giao. (b) Bản cài tự đẩy lên dịch vụ lưu trữ khách khai (kiểu S3). (c) Cả hai | **(a)** cho khách đầu tiên. Ít bề mặt hơn, không cần thêm bí mật. Rủi ro: ổ hỏng mà chưa chép ra ngoài thì mất; S07 diễn tập việc chép. Mở (b) khi có ≥ 3 bản cài hoặc khách tự vận hành (N57) |
| C14-Q2 | **Bao lâu sao lưu một lần, giữ bao nhiêu bản?** | (a) Mỗi ngày một lần lúc 03:00 giờ Việt Nam, giữ 14 bản gần nhất. (b) Mỗi 6 giờ, giữ 7 ngày. (c) Người cài tự đặt trong cấu hình, mặc định như (a) | **(c) mặc định (a).** Doanh nghiệp nhỏ làm việc ban ngày và buổi tối, mất tối đa một ngày là chấp nhận được với khách đầu tiên; người cài khai khác được mà không cần sửa code |
| C14-Q3 | **Có làm đổi bí mật sau khi chạy (mật khẩu database, khoá phiên, khoá lời mời) ở C14?** | (a) Không; hướng dẫn ghi hệ quả của từng bí mật (đã có ở ADR-022 §4). (b) Có, thêm một story core | **(a).** Chưa có dẫn chứng cần; thêm story core làm chậm M2. Mở lại khi lộ bí mật ở một bản cài hoặc khách yêu cầu đổi định kỳ (N59) |
| C14-Q4 | **Thời gian Chủ không dùng được khi nâng cấp** chấp nhận tới đâu? | (a) ≤ 10 phút, nâng buổi đêm, báo Chủ trước. (b) Không được gián đoạn | **(a).** (b) cần chạy song song hai phiên bản, lớn hơn cả epic (N60) |
| C14-Q5 | **Khi nào mở lại M1b** (C15-S02–S05), vì C14 chỉ code được sau C15-S02? | (a) Ngay sau buổi đi lại `v0.4.0`; C14-S01–S03 làm song song C15-S03–S05 khi C15-S02 đã merge. (b) Chờ product owner tự dùng M1a một thời gian | **(a).** M2 phải xong trước khách đầu tiên; để M1b nằm lâu thì cả M2 nằm theo |

## Câu hỏi còn mở

Cho Tech Lead (ADR #167, PM ghi vào story khi ADR duyệt):

- Bản sao lưu gồm những gì (database của mọi workspace; file cấu hình và bí mật có đi kèm hay giữ riêng), có mã hoá không. Bản sao lưu chứa dữ liệu cá nhân của khách (Nghị định 13/2023).
- Nâng thẳng qua nhiều phiên bản (ví dụ `v0.5` lên `v0.9`) được không; nếu có giới hạn thì lệnh cập nhật phải nói phải nâng qua bản nào.
- Khôi phục một bản sao lưu cũ hơn phiên bản đang chạy thì làm thế nào.
- Máy chủ tối thiểu có cần thêm ổ đĩa cho 14 bản sao lưu không (ADR-022 §1 ghi 20 GB).
- Khôi phục thay cả database ngoài Lớp lệnh, không có nhật ký và outbox theo workspace; đọc mọi workspace khi sao lưu. ADR ghi rõ đây là ngoại lệ vận hành của luật kiến trúc 1–3 và role nào được làm (như ADR-016 §6), hoặc cách khác.
- Sau khôi phục: phiên đăng nhập có trong bản sao lưu còn dùng được không (người đã đăng xuất hoặc bị gỡ sau lúc sao lưu); email, sự kiện đang chờ gửi trong bản sao lưu xử lý thế nào để không gửi trùng (S02 ca 7).
- ADR-016 "Khi nào xem lại" giao C14 tách role chỉ thêm snapshot và thu hồi lịch sử snapshot. PM không làm thành story (bản tự host không có pipeline deploy riêng, N58); nếu ADR #167 cần cho lệnh cập nhật thì báo PM để thêm tiêu chí vào S04.

## Sau khi làm

_(Điền khi epic xong: thời gian nâng cấp và khôi phục thực tế khi diễn tập, dung lượng một bản sao lưu với dữ liệu khách đầu tiên, lỗi vận hành hay gặp.)_
