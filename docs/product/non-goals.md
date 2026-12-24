# Những gì chưa làm

> Trạng thái: **đã duyệt (23/10/2026)** · PM · 23/10/2026
> Cập nhật 24/10/2026 khi dọn repo theo PDR-004: bỏ các mục chỉ thuộc kit Bán lẻ (N01–N06, N08–N14, N16, N22) và N31 (C01 có chuyển workspace). Mục cũ còn trong lịch sử git. Xem `roadmap.md`.
> Cập nhật 22/12/2026 theo PDR-005 (tự host thay SaaS, **product owner duyệt 22/12/2026**): sửa N17, N32; thêm mục 5 (N51–N54).
> Cập nhật 23/12/2026: thêm mục 6 (N56–N62) cùng spec C14 (PR #209). C14-Q1–Q5 chốt theo đề xuất (chat chính duyệt theo uỷ quyền 23/12/2026 của product owner); mục 6 có hiệu lực khi spec C14 merge.
> Cập nhật 23/12/2026: thêm N55 (lịch hiện thực ADR-021); product owner duyệt cùng ngày (`roadmap.md` Q9, comment ở #144).
> Cập nhật 24/12/2026: thêm mục 7 (N63–N77) cùng spec K01 "Quản lý bán hàng"; product owner duyệt 24/12/2026 (K01-Q1–Q9 theo đề xuất). K01 mở lại một phần N45 (tiền, số, đúng/sai trên cột module, ADR-026 cổng 5) và một phần N50 (màn tổng quan K01-S18, Q5 = b).
> Không xoá ý tưởng, chỉ hoãn có ghi chép. Mỗi mục có lý do và **điều kiện xem xét lại**. "Shop pilot" = 5–10 shop trong pilot. **[NT]** = `docs/research/kien-truc-nen-tang.md`.

Quy tắc chung để mở lại một mục: có dẫn chứng từ shop thật (phỏng vấn hoặc pilot), trả lời được "nếu không làm, chủ shop xoay xở thế nào?", và không làm chậm mốc pilot.

## 1. Module và dữ liệu

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N07 | **Bảng tự tạo** (agent dựng bảng cho nhu cầu lẻ như "theo dõi nhà cung cấp") | Mở rộng bề mặt lớn, khó kiểm thử, dễ thành Odoo [NT §7, §9] | Sau pilot, khi ≥ 3 shop xin cùng loại dữ liệu ngoài kit |
| N33 | **Nhắc việc đến hạn** (C06, duyệt 03/11/2026) | Cần kênh báo cho người dùng chưa có (thông báo, ZNS); lọc "trễ hạn" ở C06-S06 đủ để Chủ tự xem | Kit ngành cần nhắc việc, hoặc ≥ 3 shop pilot quên việc dù có lọc trễ hạn |
| N34 | **Gắn việc vào bản ghi bất kỳ** của module khác (đơn, lịch hẹn) (C06, duyệt 03/11/2026) | Cần cơ chế tham chiếu đa module; C06 chỉ gắn việc với một liên hệ | Kit ngành có bản ghi cần gắn việc |
| N35 | **Nhập/xuất liên hệ từ Excel, danh bạ; gộp liên hệ trùng** (C06, duyệt 03/11/2026) | Định dạng phụ thuộc kit ngành và dữ liệu shop thật | Trước pilot, khi shop pilot cần chuyển danh sách khách sẵn có |
| N36 | **Lưu trữ/xoá liên hệ, xoá việc** ngoài hoàn tác (C06, duyệt 03/11/2026) | Tạo nhầm thì hoàn tác; việc không làm thì "Đã huỷ"; xoá theo yêu cầu của khách thuộc C13 | Danh sách liên hệ cũ gây khó tìm trong pilot |
| N38 | **Địa chỉ, nhãn/nhóm, loại liên hệ; việc lặp lại, việc con, bình luận, tệp đính kèm** (C06, duyệt 03/11/2026) | Chưa có dẫn chứng; kit ngành thêm trường bằng bảng phụ (ADR-005 C3) | Kit ngành cần, hoặc ≥ 3 shop pilot xin cùng một thứ |
| N55 | ~~**Hiện thực trường do workspace tự thêm**~~ **Đã mở lại 24/12/2026:** product owner kéo C16 lên cùng #232 (ADR-025), story ở `epics/C16-truong-tu-them/`. Nội dung cũ giữ làm lịch sử: (ADR-021, thêm 23/12/2026, product owner duyệt cùng ngày) | Hợp đồng đã chốt ở ADR-021 nhưng chưa có dẫn chứng từ khách thật; xoay xở bằng ô ghi chú của liên hệ, việc; thông tin theo ngành do kit thêm bằng bảng phụ (ADR-005 C3). Sửa lõi nhiều bước, làm chậm M1–M3. Lịch: epic C16 cùng C12 (`roadmap.md` §2) | ≥ 2 khách cần lọc theo một thông tin không có trong kit mà ô ghi chú không đáp ứng; hoặc kit ngành đầu tiên cần thông tin do từng khách tự đặt |

## 1b. Admin tự sinh (C05, duyệt 03/11/2026)

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N40 | ~~**Sắp xếp do người dùng chọn** trên danh sách (bấm đầu cột)~~ **Đã mở lại 24/12/2026** (#232, ADR-024 §3, C05-S16). Nội dung cũ: | Mỗi danh sách có thứ tự mặc định do module khai; tìm và lọc thay cho sắp | ≥ 3 shop pilot xin, hoặc kit ngành có danh sách mà một thứ tự mặc định không đủ |
| N41 | **Cập nhật thời gian thực trên admin** (SSE, ADR-009 G7) | Đội 1–10 người ít khi cùng sửa một bản ghi; admin tải lại sau lệnh của mình, khi quay lại tab, khi làm mới | Pilot gặp sai việc vì xem dữ liệu cũ, hoặc kit ngành có trạng thái đổi từ bên ngoài (webhook hãng vận chuyển) |
| N42 | **Thao tác hàng loạt từ danh sách** (chọn nhiều dòng rồi đổi, ADR-009 G8) | Việc nhiều bước để agent soạn lô lệnh (C08) | Kit ngành có thao tác lặp mà agent không làm thay được, hoặc ≥ 3 shop pilot xin |
| N43 | **Nhãn theo ngành ghi đè nhãn mặc định** (ADR-009 G9) | Kit "Khởi đầu" không cần | Kit ngành đầu tiên cần đổi tên trường, trạng thái |
| N44 | **Lọc "hoặc", bộ lọc người dùng tự lưu** (ADR-009 G4) | Bộ lọc có tên do module khai thay phần lớn nhu cầu | ≥ 3 shop pilot lặp lại cùng một bộ lọc tay |
| N45 | **Tiền, số, đúng/sai, địa chỉ, JSON trên admin tự sinh** | Chưa module nào dùng; tiền kéo theo quyết định font cột số (`docs/design/principles.md` Q1) | Module đầu tiên cần (kit ngành), cùng lúc chốt font cột số |
| N46 | **Màn làm tay của module** (`admin.screens`) trong admin | Chưa module nào có | Kit ngành có màn không tự sinh được (ví dụ dán đoạn chat tạo đơn) |
| N47 | **Nhật ký riêng trên trang chi tiết bản ghi** | Màn Nhật ký C03 đã có mọi thay đổi | Pilot hỏi "ai đã sửa khách này" mà màn Nhật ký không trả lời nhanh được |
| N48 | **Phát hiện hai người sửa chồng một bản ghi trên form** | Hiếm ở đội nhỏ; mọi lần lưu có nhật ký và hoàn tác được | Pilot mất dữ liệu vì sửa chồng |
| N49 | **Tạo bản ghi liên quan điền sẵn từ trang chi tiết** ("thêm việc cho khách này") | Form có ô chọn liên kết | Người dùng test C06-S09 vượt mục tiêu 3 phút, hoặc ≥ 3 shop pilot xin |
| N50 | **Kiểu xem lịch, dashboard tự sinh** | Chưa có dẫn chứng | Kit ngành cần lịch hẹn, hoặc câu hỏi số liệu agent không trả lời được (N15) |

## 2. Vận hành

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N15 | **Báo cáo nâng cao, xuất Excel tuỳ chỉnh** | Agent trả lời câu hỏi số liệu thay cho báo cáo dựng sẵn; MVP có tổng quan đơn và doanh thu cơ bản | Câu hỏi số liệu agent không trả lời được lặp lại ≥ 10 lần trong pilot |
| N17 | **Thu tiền thuê bao, gói cước, hoá đơn cho shop** | Sửa 22/12/2026: Kitbase là phần mềm tự host (PDR-005), không có thuê bao trong phần mềm. Cách thu tiền là câu hỏi `roadmap.md` Q7 | Product owner chốt Q7 theo hướng cần tính năng trong phần mềm |

## 3. Agent

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N18 | **Agent nói chuyện với khách mua hàng** (chatbot trên Messenger/Zalo/website) | Rủi ro sai giá, sai cam kết với khách; agent của Kitbase làm việc cho chủ shop | Sau pilot, khi có dữ liệu agent soạn đúng ≥ 95% trên bộ eval kit |
| N19 | **Đọc hộp thư Facebook/Zalo của shop** | Cần quyền truy cập tin nhắn, rủi ro dữ liệu cá nhân cao. MVP: chủ shop **dán** đoạn chat, agent soạn đơn nháp | Dán tay là chỗ tốn thời gian nhất trong pilot (đo được) |
| N20 | **Agent tự chạy không cần duyệt** (kể cả ghi "an toàn", việc theo lịch) | Nguyên tắc an toàn hơn nhanh; chưa đo được độ chính xác | Bản nháp loại đó được duyệt không sửa ≥ 95% qua ≥ 200 lần trong pilot |
| N21 | **Soạn luật tự động tuỳ ý** (từ câu nói hoặc khung soạn luật), sự kiện theo lịch | MVP chỉ có **tự động hoá mẫu của kit**: bật/tắt, sửa tham số. Luật mẫu của prototype phần lớn cần CRM/Công việc (đã cắt) | ≥ 3 shop pilot muốn tự động hoá mà mẫu không có |
| N23 | **Nhiều nhà cung cấp LLM** | Một nhà cung cấp mạnh để đi nhanh; giữ định dạng trung lập để đổi sau [NT §4.4] | Chi phí hoặc độ trễ vượt ngưỡng ở `prd-mvp.md` §9, hoặc nhà cung cấp gặp sự cố kéo dài |
| N24 | **MCP server / API mở cho agent và hệ thống ngoài** | Chưa có người dùng cần; thêm bề mặt bảo mật | Có đối tác hoặc shop cụ thể cần tích hợp |
| N25 | **Nhập bằng giọng nói** | Chưa có dẫn chứng | Phỏng vấn cho thấy chủ shop thường nhắn thoại khi làm việc |

## 4. Nền tảng, bề mặt, thị trường

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N26 | **SDK module, marketplace kit cho đối tác/agency** | Làm xong ba lần mới trừu tượng hoá [NT §8] | Đã có ≥ 2 kit và ≥ 2 module ngoài Bán lẻ chạy thật |
| N27 | **Vai trò, quyền tuỳ chỉnh** | MVP có 2 vai trò cố định: Chủ shop, Nhân viên | Shop pilot cần chia quyền mà 2 vai trò không đáp ứng |
| N28 | **Tuỳ biến website ngoài khung** (sửa vùng khoá: giỏ hàng, checkout, khối giá + nút mua) | Đẹp nhờ giới hạn; vùng khoá do đội thiết kế [NT §5.3] | Không xem xét lại trong năm 1 |
| N29 | **Giao diện tiếng Anh**, đa ngôn ngữ cho website | Người dùng là shop Việt bán cho khách Việt | Có shop bán cho khách nước ngoài, hoặc mở thị trường khác |
| N30 | **App di động gốc** (iOS/Android) | Admin và agent phải dùng tốt trên **trình duyệt điện thoại**; app gốc tốn gấp đôi công | Thông báo đẩy/ dùng offline thành lý do bỏ cuộc trong pilot |
| N32 | **Chặn người vào nhờ lời mời tự tạo workspace** khi danh sách cho phép đang bật (thêm 24/10/2026, C01 quyết định 8) | Ở pilot người được mời do Chủ chọn, rủi ro tài khoản rác nhỏ; chặn thì cần thêm trạng thái màn tạo và chọn workspace. Với tự host (22/12/2026): bản cài thuộc một doanh nghiệp, người được mời là người của họ | `roadmap.md` Q3 chọn (b), hoặc một bên hosting phục vụ nhiều doanh nghiệp trên một bản cài (Q2b) |
| N37 | **Tắt/bật module trên giao diện** (phần của C02-S09) (C06, duyệt 03/11/2026) | Hiếm dùng; API C02-S06 đã có; màn Ứng dụng C06-S08 chỉ xem và cài kit | Kit có module tuỳ chọn, hoặc shop pilot cần tắt một phần |
| N39 | **Quyền theo từng bản ghi** (Nhân viên chỉ thấy việc/khách của mình) (C06, duyệt 03/11/2026) | ADR-015 chỉ có khoá quyền theo module; thêm quyền theo dòng là thay đổi lớn | Shop pilot không muốn nhân viên thấy toàn bộ danh bạ |

## 5. Vận hành kiểu SaaS (thêm 22/12/2026, PDR-005)

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N51 | **Đăng ký công khai, trang giới thiệu, dùng thử tự phục vụ** | Kitbase là phần mềm khách tự cài; bản cài mặc định đóng (C15-S04) | Product owner mở lại hướng SaaS (PDR-005 "Khi nào xem lại") |
| N52 | **Khoá bản quyền, kích hoạt, giới hạn theo gói trong phần mềm** | Mô hình thu tiền chưa chốt (`roadmap.md` Q7); khoá bản quyền làm cài đặt khó hơn | Q7 chốt theo hướng bán bản quyền và cần chặn bằng phần mềm |
| N53 | **Trang quản trị bản cài trên web** (đổi cấu hình, xem tình trạng máy chủ), **trình cài có giao diện**, cài một cú bấm trên chợ ứng dụng của nhà cung cấp máy chủ | Người cài làm bằng file cấu hình và lệnh theo hướng dẫn (C15) | Diễn tập cài (C15-S05) vượt 60 phút vì cấu hình, hoặc Q1 chọn để chủ shop tự cài |
| N54 | **Quản trị nhiều khách hàng tập trung**: giám sát mọi bản cài, cập nhật từ xa, hạn mức theo khách, trang quản trị cho bên hosting | Mỗi khách tự vận hành bản cài; không còn hệ thống chung | Có ≥ 3 bản cài do mình cài hộ và việc theo dõi bằng tay quá tải, hoặc Q2 chọn (b) |

## 6. Vận hành bản tự host (thêm 23/12/2026 cùng spec C14)

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N56 | **Bản cài tự kiểm có phiên bản mới**, tự tải bản mới | Cần dịch vụ của Kitbase hoặc gọi ra Internet từ máy khách; bản đầu mình cài hộ (Q1) nên mình báo khách | Có ≥ 3 bản cài, hoặc khách tự vận hành mà không biết có bản sửa lỗi |
| N57 | **Tự đẩy bản sao lưu lên dịch vụ lưu trữ ngoài** (kiểu S3) | Thêm bí mật và bề mặt lỗi; bản đầu lưu trên máy, hướng dẫn chép ra ngoài (C14-Q1) | Có ≥ 3 bản cài, khách tự vận hành, hoặc diễn tập cho thấy việc chép tay hay bị quên |
| N58 | **Chuyển đổi major module** (đổi hợp đồng không tương thích trên dữ liệu đã cài), **thu hồi lịch sử snapshot**, tách role chỉ thêm snapshot cho pipeline deploy (ADR-016 §5, "Khi nào xem lại") | Chưa module nào cần lên major; C14-S04 chỉ cần từ chối an toàn; bản tự host không có pipeline deploy, staging riêng | Module đầu tiên cần đổi hợp đồng không tương thích (thường là khi có kit ngành) |
| N59 | **Quy trình đổi bí mật sau khi chạy** (mật khẩu database, khoá phiên, khoá lời mời) | Chưa có dẫn chứng cần; hệ quả từng bí mật ghi ở ADR-022 §4 (C14-Q3) | Một bản cài lộ bí mật, hoặc khách yêu cầu đổi định kỳ |
| N60 | **Nâng cấp không gián đoạn**, màn "đang bảo trì" | Đội 1–10 người, nâng buổi đêm, gián đoạn ≤ 10 phút (C14-Q4); lỗi kết nối dùng câu báo đã có | Khách làm việc ca đêm, hoặc gián đoạn khi diễn tập vượt 10 phút |
| N61 | **Khôi phục riêng một workspace hoặc một bản ghi** từ bản sao lưu | Hoàn tác C03 xử lý thao tác nhầm; khôi phục cả bản cài đủ khi máy hỏng | Khách cần lấy lại dữ liệu đã xoá mà hoàn tác không làm được, hoặc Q2 (b) một bản cài nhiều doanh nghiệp |
| N62 | **Bản cài tự gửi cảnh báo ra ngoài** (email cho người cài khi sao lưu thất bại, việc nền lỗi, chứng chỉ sắp hết hạn), nối báo động của ADR-017 §5 | Bản đầu một khách, mình cài hộ chạy lệnh tình trạng (C14-S06) theo nhịp tối thiểu mỗi tuần trong hướng dẫn C14-S07; thêm luồng email, chữ mới và chống gửi lặp làm chậm M2 | Một lần sao lưu thất bại quá 2 ngày mà không ai biết, có ≥ 3 bản cài, hoặc khách tự vận hành |

## 7. Kit "Quản lý bán hàng" bản đầu (thêm 24/12/2026 cùng spec K01, đã duyệt)

Nguồn: `epics/K01-quan-ly-ban-hang/brief.md` mục "Ngoài phạm vi". "Khách" = khách tự host dùng kit Bán hàng.

| # | Không làm | Lý do | Xem xét lại khi |
|---|---|---|---|
| N63 | **Nối hãng vận chuyển** (GHN, GHTK, Viettel Post…): tạo vận đơn, tính phí, cập nhật trạng thái tự động, đối soát COD; cân nặng sản phẩm | Cần khung kết nối C10, bí mật của khách, gọi ngoài transaction (luật 5). Ghi tay hãng và mã vận đơn đủ cho bản đầu | C10 xong và khách gửi ≥ 10 đơn/ngày qua một hãng, hoặc chép mã vận đơn là việc tốn thời gian nhất khi đo |
| N64 | **Đồng bộ sàn** (Shopee, TikTok Shop), đơn tự vào từ Facebook/Zalo | Cần C10 và quyền API từng sàn; agent soạn đơn từ đoạn chat (C08, N19) thay một phần | Khách có ≥ 30% đơn từ một sàn và nhập tay bị sai hoặc trễ |
| N65 | **Hoá đơn điện tử, máy tính tiền nối cơ quan thuế** | Mỗi nhà cung cấp hoá đơn một API; điều kiện bắt buộc tuỳ doanh thu từng hộ | Khách đầu tiên thuộc diện bắt buộc và nhà cung cấp hoá đơn của họ có API |
| N66 | **Nhiều kho, chi nhánh, chuyển kho; phiếu kiểm kho nhiều dòng** | Shop 1–10 người phần lớn một kho (giả định, K01-Q2); điều chỉnh từng biến thể đủ cho kho nhỏ | Khách có ≥ 2 điểm bán dùng chung hàng, hoặc kiểm kho định kỳ > 50 mặt hàng |
| N67 | **Đặt hàng nhà cung cấp, hàng đang về, trả hàng nhà cung cấp** | Shop nhỏ nhập trực tiếp; trả nhà cung cấp làm bằng điều chỉnh tồn + thu khác | Khách đặt hàng trước nhiều ngày và cần biết hàng sắp về |
| N68 | **Mã giảm giá, khuyến mãi tự áp, điểm thưởng, nhóm khách, hạng thành viên** | Giảm giá tay trên đơn đủ dùng (K01-Q4); khuyến mãi tự áp cần luật giá | Khách chạy mã giảm giá đều đặn, hoặc có website (C11) |
| N69 | **Giá vốn bình quân, lãi gộp, giá trị tồn kho** | Kế toán kho phức tạp; giá vốn bản đầu là giá nhập gần nhất | Khách hỏi lãi theo sản phẩm mà agent không trả lời được (N15) |
| N70 | **Màn bán quầy chuyên dụng**: quét mã vạch (camera, máy quét), ca thu ngân, két tiền | Bán quầy bản đầu dùng màn tạo đơn có lối tắt (K01-S11) | Khách có quầy đông, bán > 30 đơn/ngày tại quầy, hoặc 30 giây/đơn không đạt |
| N71 | **In hoá đơn bán lẻ, phiếu giao hàng, tem mã vạch** | Cần mẫu in và khổ giấy (K01-Q6) | Khách đầu tiên bán quầy hoặc đóng gói cần in |
| N72 | **Ảnh sản phẩm, nhóm hàng nhiều-nhiều, mô tả cho website** | Lưu tệp trên máy chủ khách cần ADR; phục vụ website | Làm C11, hoặc nhân viên nhầm hàng vì không có ảnh |
| N73 | **Giao nhiều lần, tách đơn, đơn đặt trước riêng, đổi hàng một bước, thuộc tính thứ 3, combo** | Chưa có dẫn chứng; xoay xở bằng hai đơn, phiếu trả + đơn mới | ≥ 2 khách cần cùng một thứ |
| N74 | **Địa chỉ có cấu trúc** (tỉnh, xã theo đơn vị hành chính mới) | Chỉ cần khi nối hãng vận chuyển | Cùng N63 |
| N75 | **Nhập sản phẩm, khách, đơn từ Excel hoặc phần mềm bán hàng khác** | Định dạng phụ thuộc khách đầu tiên (cùng N35) | Trước khi giao khách đầu tiên có dữ liệu sẵn > 50 sản phẩm |
| N76 | **Thuế trên đơn, nhiều đơn vị tính và quy đổi, lô và hạn dùng** | Hộ kinh doanh nhỏ bán giá đã gồm thuế (giả định) | Khách bán sỉ có VAT, hoặc bán hàng có hạn dùng |
| N77 | **Chuyển workspace đang dùng kit "Khởi đầu" sang kit Bán hàng** | ADR-016 §3: một kit mỗi workspace, không chuyển kit (K01-Q1); chưa khách nào có dữ liệu thật | Một khách đã nhập dữ liệu thật trên "Khởi đầu" muốn chuyển |

