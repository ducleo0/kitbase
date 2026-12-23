# C14 · Vận hành bản tự host

> Trạng thái: **spec chờ duyệt** · PM · 23/12/2026 · Nguồn: PDR-005, `roadmap.md` §2 M2 và Q6, `origin/main` tại `8ef6d1b`.
> Thuộc mốc **M2 Giao khách đầu tiên**. Chưa tạo issue story (chờ product owner duyệt). Tech Lead: #167 (ADR cập nhật và sao lưu, đang viết song song).
> Câu hỏi cần product owner chốt: mục "Câu hỏi còn mở", C14-Q1 đến C14-Q5.

## Vấn đề

Kitbase là phần mềm khách tự cài (PDR-005). Khi một doanh nghiệp đã nhập liên hệ, công việc thật vào bản cài trên máy chủ của họ, hiện **không có cách nào** để:

- **Nâng lên phiên bản mới** mà không tự gõ lệnh Docker và migration, cũng không có bản sao lưu tự động trước khi nâng. Nâng lỗi giữa chừng thì không có đường quay về.
- **Sao lưu và khôi phục.** Ổ đĩa hỏng, xoá nhầm máy chủ, hay nâng cấp lỗi là mất toàn bộ dữ liệu của mọi workspace trong bản cài. Hoàn tác của Lớp lệnh (C03) chỉ đảo từng thao tác, không cứu được khi mất cả database.
- **Biết bản cài đang hỏng ở đâu.** Không có giám sát tập trung (PDR-005, N54). Khi Chủ báo "không vào được", người cài phải tự đoán phần nào chết và không có cách gửi dấu vết lỗi cho mình mà không lộ dữ liệu khách.

Dẫn chứng:

- PDR-005 "Hệ quả": "mỗi khách một bản cài là mỗi khách một máy chủ có thể hỏng [...] M2 (cập nhật, sao lưu) phải xong trước khi bất kỳ khách nào nhập dữ liệu thật". Product owner duyệt Q6 (a) ngày 22/12/2026: sao lưu ở M2, **chưa có M2 thì chưa nhập dữ liệu thật**.
- ADR-022 (đề xuất, PR #172) giao cho C14: đổi bí mật sau khi chạy, xem lại thứ tự `migrate` khi cập nhật; ADR-022 không hỗ trợ Postgres có sẵn của khách, nên **sao lưu là việc của chính bản cài**.
- ADR-016 §5 giao cho C14: chuyển đổi major module, thu hồi snapshot, kiểm tập workspace đang dùng trước khi mở lại.
- Từ khách thật: **chưa có**. Chưa có khách nào nhập dữ liệu thật; đây là điều kiện để có khách đầu tiên.

Theo Q1 (duyệt 22/12/2026), người cài và vận hành bản đầu là **mình cài hộ**, hướng dẫn viết đủ cho người biết dùng máy chủ Linux cơ bản. Chủ doanh nghiệp không chạy lệnh nào trong epic này.

## Mục tiêu

- Người quản trị bản cài nâng phiên bản bằng **một lệnh**; nâng lỗi thì bản cài **không mở nửa vời** và quay về được bản cũ với dữ liệu nguyên vẹn.
- Bản cài **tự sao lưu mỗi ngày**; từ một bản sao lưu dựng lại được bản cài trên **máy chủ trống**.
- Khi Chủ báo lỗi, người cài trong **≤ 5 phút** biết phần nào đang hỏng và gom được một gói dấu vết lỗi **không có dữ liệu cá nhân** để gửi cho mình.

## Chỉ số thành công

- Diễn tập (S07) do một người **không viết code Kitbase** làm theo hướng dẫn:
  - Nâng một bản cài có dữ liệu từ phiên bản trước lên phiên bản mới: xong trong ≤ 15 phút, Chủ không dùng được tối đa 10 phút (đề xuất, C14-Q4).
  - Khôi phục bản sao lưu lên máy chủ trống: xong trong ≤ 45 phút tính cả dựng máy chủ theo hướng dẫn C15; dữ liệu sau khôi phục khớp lúc sao lưu.
- Mỗi bản phát hành có kiểm tự động "nâng từ bản phát hành trước có dữ liệu" và "sao lưu rồi khôi phục" (S04, S02); không phát hành khi kiểm này đỏ.
- Mất dữ liệu tối đa khi máy chủ hỏng hẳn: **≤ 24 giờ** (bằng khoảng cách giữa hai lần sao lưu, C14-Q2).

## Trong phạm vi

- Sao lưu bằng một lệnh (S01).
- Khôi phục từ bản sao lưu, trên cùng máy hoặc máy chủ trống (S02).
- Sao lưu tự động theo lịch, giữ số bản có giới hạn, báo khi sao lưu thất bại (S03).
- Cập nhật phiên bản bằng một lệnh: tự sao lưu trước, migration và đăng ký module chạy trước khi mở cho người dùng, từ chối an toàn khi không nâng được (S04).
- Quay về phiên bản trước khi nâng lỗi (S05).
- Lệnh xem tình trạng bản cài và gom dấu vết lỗi không có dữ liệu cá nhân (S06).
- Hướng dẫn vận hành tiếng Việt và diễn tập nâng cấp, khôi phục (S07).

## Ngoài phạm vi (và vì sao)

| Không làm | Vì sao | Ở đâu |
|---|---|---|
| Trang trên web để sao lưu, nâng cấp, xem tình trạng | Người vận hành là mình cài hộ (Q1), làm bằng lệnh; Chủ không cần | N53 |
| Bản cài tự hỏi "có phiên bản mới không" | Cần một dịch vụ của Kitbase hoặc gọi ra Internet từ máy khách; mình cài hộ thì mình tự báo khách | N56 (đề xuất) |
| Tự đẩy bản sao lưu lên dịch vụ lưu trữ ngoài | Chờ C14-Q1. Đề xuất bản đầu: lưu trên máy, hướng dẫn chép ra ngoài và diễn tập | N57 (đề xuất) |
| Chuyển đổi major của module (đổi hợp đồng không tương thích, ADR-016 §5) | Chưa module nào cần lên major; bản đầu chỉ cần **từ chối an toàn** khi gặp | N58 (đề xuất) |
| Quy trình đổi bí mật (mật khẩu database, khoá phiên) sau khi chạy | Chưa có dẫn chứng cần; hệ quả đổi từng bí mật đã ghi ở ADR-022 §4. Chờ C14-Q3 | N59 (đề xuất) |
| Nâng cấp không gián đoạn, màn "đang bảo trì" | Đội 1–10 người, nâng buổi đêm; lỗi kết nối lúc nâng dùng câu báo đã có (`admin.save_error`, `admin.load_error`) | N60 (đề xuất) |
| Giám sát tập trung, cảnh báo qua Zalo/SMS | Không có hệ thống chung (PDR-005) | N54 |
| Khôi phục riêng một workspace hoặc một bản ghi | Hoàn tác C03 xử lý thao tác nhầm; khôi phục cả bản cài đủ cho máy hỏng | N61 (đề xuất) |
| Hạ xuống phiên bản cũ hơn bản đã từng chạy, ngoài lần quay về ngay sau nâng lỗi (S05) | Migration chỉ thêm, không có đường lùi chung | — |
| Nhập liên hệ từ Excel | Chỉ xét khi khách đầu tiên có danh sách sẵn (`roadmap.md` M2) | N35 |
| Postgres có sẵn của khách, sao lưu của nhà cung cấp | ADR-022 E1 chỉ hỗ trợ Postgres đi kèm | ADR-022 |

## Phụ thuộc

- **ADR cập nhật và sao lưu (#167)**, Tech Lead đang viết song song. Chặn S01–S06. Spec này chỉ nói kết quả; tên lệnh, định dạng sao lưu, cách quay về, có mã hoá bản sao lưu hay không do ADR chốt.
- **C15-S02 gói cài một lệnh** (#162) và **ADR tự host** (ADR-022, PR #172, chưa duyệt). C14 vận hành trên gói cài đó. M1b đang tạm dừng (23/12/2026), nên **C14 chưa code được trước khi M1b mở lại và C15-S02 merge** (C14-Q5).
- ADR-016 §5–§6 (snapshot module, kiểm tương thích khi khởi động), ADR-017 (việc nền, việc theo lịch), C04 (thử lại, trạng thái thất bại).
- Diễn tập S07 cần C15-S05 (hướng dẫn cài) và ít nhất **hai bản phát hành có gói cài** để có cái mà nâng.

## Câu hỏi còn mở

Cho product owner (mỗi câu có đề xuất; trả lời "theo đề xuất" là đủ):

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| C14-Q1 | **Bản sao lưu nằm ở đâu?** | (a) Trên chính máy chủ; hướng dẫn chỉ cách chép ra nơi khác, mình cài hộ làm việc chép đó khi bàn giao. (b) Bản cài tự đẩy lên dịch vụ lưu trữ khách khai (kiểu S3). (c) Cả hai | **(a)** cho khách đầu tiên. Ít bề mặt hơn, không cần thêm bí mật. Rủi ro: ổ hỏng mà chưa chép ra ngoài thì mất; S07 diễn tập việc chép. Mở (b) khi có ≥ 3 bản cài hoặc khách tự vận hành (N57) |
| C14-Q2 | **Bao lâu sao lưu một lần, giữ bao nhiêu bản?** | (a) Mỗi ngày một lần lúc 03:00 giờ Việt Nam, giữ 14 bản gần nhất. (b) Mỗi 6 giờ, giữ 7 ngày. (c) Người cài tự đặt trong cấu hình, mặc định như (a) | **(c) mặc định (a).** Doanh nghiệp nhỏ làm việc ban ngày và buổi tối, mất tối đa một ngày là chấp nhận được với khách đầu tiên; người cài khai khác được mà không cần sửa code |
| C14-Q3 | **Có làm đổi bí mật sau khi chạy (mật khẩu database, khoá phiên, khoá lời mời) ở C14?** | (a) Không; hướng dẫn ghi hệ quả của từng bí mật (đã có ở ADR-022 §4). (b) Có, thêm một story core | **(a).** Chưa có dẫn chứng cần; thêm story core làm chậm M2. Mở lại khi lộ bí mật ở một bản cài hoặc khách yêu cầu đổi định kỳ (N59) |
| C14-Q4 | **Thời gian Chủ không dùng được khi nâng cấp** chấp nhận tới đâu? | (a) ≤ 10 phút, nâng buổi đêm, báo Chủ trước. (b) Không được gián đoạn | **(a).** (b) cần chạy song song hai phiên bản, lớn hơn cả epic (N60) |
| C14-Q5 | **Khi nào mở lại M1b** (C15-S02–S05), vì C14 chỉ code được sau C15-S02? | (a) Ngay sau buổi đi lại `v0.4.0`; C14-S01–S03 làm song song C15-S03–S05 khi C15-S02 đã merge. (b) Chờ product owner tự dùng M1a một thời gian | **(a).** M2 phải xong trước khách đầu tiên; để M1b nằm lâu thì cả M2 nằm theo |

Cho Tech Lead (ADR #167, PM ghi vào story khi ADR duyệt):

- Bản sao lưu gồm những gì (database của mọi workspace; file cấu hình và bí mật có đi kèm hay giữ riêng), có mã hoá không. Bản sao lưu chứa dữ liệu cá nhân của khách (Nghị định 13/2023).
- Nâng thẳng qua nhiều phiên bản (ví dụ `v0.5` lên `v0.9`) được không; nếu có giới hạn thì lệnh cập nhật phải nói phải nâng qua bản nào.
- Khôi phục một bản sao lưu cũ hơn phiên bản đang chạy thì làm thế nào.
- Máy chủ tối thiểu có cần thêm ổ đĩa cho 14 bản sao lưu không (ADR-022 §1 ghi 20 GB).

## Sau khi làm

_(Điền khi epic xong: thời gian nâng cấp và khôi phục thực tế khi diễn tập, dung lượng một bản sao lưu với dữ liệu khách đầu tiên, lỗi vận hành hay gặp.)_
