# PRD · MVP tới pilot (Giai đoạn 0–4)

> Trạng thái: **đã duyệt (23/10/2026)** · PM · 23/10/2026
> **Tạm hoãn từ 24/10/2026 (PDR-004):** đang xây lõi trước; PRD này là phạm vi kit Bán lẻ, dùng lại khi làm kit đó.
> Liên quan: `vision.md`, `roadmap.md`, `non-goals.md`, `decisions/`.
> Nguồn: **[NT]** `docs/research/kien-truc-nen-tang.md` · **[KH]** `docs/research/ke-hoach-xay-dung.md` · **[HT]** `docs/architecture/overview.md` · **[PT]** prototype `docs/research/kitbase.html`.
> **Chưa phỏng vấn shop thật nào.** Nhận định về nhu cầu không có nguồn được đánh dấu **(giả định)**. Không có trích dẫn hay số liệu shop nào trong tài liệu này là thật.

## 1. Tóm tắt

MVP đưa **kit Bán lẻ** tới mức 5–10 shop thật dùng hằng ngày trong 2 tuần. Chủ shop dựng shop bằng chat, đưa đơn từ chat Facebook/Zalo và từ website vào một chỗ, tạo vận đơn GHN, nhận tiền VietQR hoặc COD, khách tự nhận tin ZNS. Mọi thay đổi của agent là bản nháp chờ duyệt.

Câu hỏi pilot phải trả lời: **chủ shop có giao việc vận hành hằng ngày cho agent không, và việc nào agent giúp được nhiều nhất?** [KH §5, NT §10]

## 2. Vấn đề và dẫn chứng

| Vấn đề | Dẫn chứng hiện có |
|---|---|
| Vận hành hằng ngày (giá, khuyến mãi, đơn, giao hàng, chăm sóc khách) mới là việc khó, không phải dựng web | Nhận định từ brainstorm [NT §2]. **Chưa có dẫn chứng từ shop** |
| Shop quản lý bằng Excel, ghi chú Zalo hoặc nhớ trong đầu | [NT §2]. **Chưa kiểm chứng** |
| Chủ shop biết mình muốn gì nhưng không muốn học công cụ kéo thả | [NT §2]. **Chưa kiểm chứng** |
| Đơn đến từ nhiều kênh chat, chép tay sang sheet rồi sang trang hãng vận chuyển, dễ sai | **(giả định)** |
| Không chắc đơn nào đã giao, tiền COD nào đã về | **(giả định)**; prototype có màn "COD chờ đối soát" [PT] |
| Phần mềm quản lý hiện có khó học với người không rành kỹ thuật | **(giả định)** |
| Shop nhỏ chưa chắc cần website | Rủi ro đã nêu [NT §9] |

Không phỏng vấn riêng trước khi xây (product owner quyết định 23/10/2026). Dẫn chứng thật sẽ đến từ pilot với 5–10 shop; PM cập nhật bảng này theo dữ liệu pilot.

## 3. Người dùng mục tiêu của pilot

Xem lý do chọn ở `decisions/PDR-002-phan-khuc-pilot.md`.

| Tiêu chí | Hồ sơ shop pilot |
|---|---|
| Ngành hàng | Bán lẻ hàng có biến thể: thời trang, đồ thể thao, phụ kiện, đồ gia dụng nhỏ (prototype dùng shop đồ chạy bộ [PT]) |
| Quy mô | 1–5 người; chủ shop tự vận hành, có thể 1–3 nhân viên chốt đơn |
| Số đơn | Khoảng **30–300 đơn/tháng** (đủ để có ≥ 10 đơn trong 2 tuần pilot, chưa lớn tới mức cần phần mềm đầy đủ) **(giả định)** |
| Kênh bán chính | Facebook và/hoặc Zalo; sàn (nếu có) dưới khoảng 30% đơn |
| Giao hàng | Gửi hàng toàn quốc qua hãng; đang dùng GHN hoặc sẵn sàng dùng GHN; có COD |
| Công cụ hiện tại | Sheet, ghi chú, hoặc đã thử và bỏ một phần mềm quản lý bán hàng |
| Thiết bị | Dùng điện thoại hằng ngày; có máy tính hay không đều được |
| Địa lý | TP.HCM hoặc Hà Nội, để đội gặp trực tiếp khi cần |
| Thái độ | Sẵn sàng thử công cụ mới 2 tuần và trả lời phỏng vấn ngắn mỗi tuần |

**Không chọn cho pilot:** quán ăn/đồ uống, dịch vụ đặt lịch, shop chủ yếu bán trên sàn, shop có cửa hàng bán tại quầy là chính, shop nhiều kho, shop đã dùng ổn định Haravan/Sapo/KiotViet và hài lòng, shop bán hàng cần giấy phép đặc biệt (thực phẩm chức năng, thuốc, mỹ phẩm nhập khẩu).

## 4. Việc cần làm (jobs-to-be-done)

Tất cả là **(giả định)**, dữ liệu pilot sẽ xếp lại thứ tự.

| # | Khi… | Chủ shop muốn… | Để… |
|---|---|---|---|
| J1 | khách chốt đơn trong chat Facebook/Zalo | đưa đơn vào hệ thống mà không gõ lại từng ô | không sai địa chỉ, số lượng, tiền COD |
| J2 | có đơn cần gửi | tạo vận đơn và biết khi nào giao xong | không phải mở trang hãng vận chuyển, không phải gọi hỏi |
| J3 | khách đã đặt | khách tự nhận tin xác nhận và tin giao hàng | bớt khách nhắn hỏi "đơn em tới đâu rồi" |
| J4 | cuối ngày/cuối tuần | biết hôm nay bán bao nhiêu, tiền nào đã về, đơn nào kẹt | ra quyết định nhập hàng, đòi tiền COD |
| J5 | muốn đẩy hàng | chạy khuyến mãi hoặc đổi giá hàng loạt bằng một câu | không phải sửa từng sản phẩm, giá mọi nơi khớp nhau |
| J6 | muốn có kênh riêng ngoài sàn và chat | có website đúng thương hiệu, gửi link cho khách đặt | không phụ thuộc sàn, không phải thuê làm web |
| J7 | có nhân viên | cho nhân viên xử lý đơn nhưng không sửa giá, không xem tiền | yên tâm giao việc |

## 5. Phạm vi MVP (năng lực chủ shop nhìn thấy)

| Nhóm | Chủ shop làm được | Epic |
|---|---|---|
| Tài khoản | Đăng ký, tạo workspace cho shop, mời nhân viên với vai trò Chủ shop / Nhân viên | E01 |
| Agent | Hỏi bằng tiếng Việt về đơn, sản phẩm, khách, doanh thu; nhờ sửa dữ liệu và nhận bản nháp để duyệt | E05 |
| Bản nháp & nhật ký | Xem trước thay đổi trên admin và website; duyệt hoặc bỏ; hoàn tác; xem ai đổi gì lúc nào | E03, E04 |
| Onboarding | Từ workspace trống, trả lời vài câu → kit Bán lẻ được cài, sản phẩm nhập từ văn bản/bảng tính, website nháp sẵn | E14 |
| Sản phẩm | Danh mục, sản phẩm, biến thể (size/màu), giá, ảnh, tồn kho một nơi | E06 |
| Đơn hàng | Tạo đơn tay hoặc nhờ agent soạn từ đoạn chat dán vào; nhận đơn từ website; xử lý theo trạng thái chuẩn; tự giao hoặc qua GHN; huỷ, hoàn | E07 |
| Khách | Danh sách khách tự tạo từ đơn, lịch sử đơn, tổng đã mua | E07 |
| Giá & khuyến mãi | Giảm % hoặc số tiền theo sản phẩm/danh mục/toàn shop trong khoảng thời gian; giá khớp ở mọi nơi | E08 |
| Website | Chọn mẫu, màu, font, nội dung; khách đặt hàng COD/chuyển khoản; publish và quay lại bản cũ | E09 |
| Giao hàng | Kết nối GHN, tra phí, tạo vận đơn, trạng thái tự cập nhật | E10 |
| Thanh toán | VietQR tự đánh dấu đã trả; COD đã thu, chờ chuyển | E11 |
| Báo khách | ZNS khi đơn được xác nhận, đang giao, giao thành công | E12 |
| Tự động hoá | Bật/tắt và chỉnh tham số các tự động hoá mẫu của kit | E13 |
| Dữ liệu cá nhân | Chính sách rõ ràng; dữ liệu khách được bảo vệ; xử lý yêu cầu xem/xoá | E16 |
| Vận hành | (Đội Kitbase) chi phí, hạn mức, sao lưu, theo dõi lỗi, eval | E15 |

Ngoài phạm vi: xem `non-goals.md` (31 mục).

## 6. Hành trình đầu-cuối cốt lõi

Đây là kịch bản nghiệm thu của cả MVP. Mỗi bước có điều kiện "đạt"; QA sẽ biến thành e2e khi viết story. Thời gian là mục tiêu, kiểm chứng trong pilot.

| # | Bước | Ai | Đạt khi |
|---|---|---|---|
| 1 | Đăng ký, có workspace trống | Chủ shop | Vào được workspace trong ≤ 3 phút |
| 2 | Agent hỏi "Bạn kinh doanh gì?"; chủ shop trả lời bằng lời thường | Chủ shop + agent | Agent đề xuất kit Bán lẻ thành bản nháp; duyệt xong là có đủ module, trạng thái đơn, mẫu website |
| 3 | Chủ shop dán danh sách sản phẩm (văn bản hoặc bảng tính) | Chủ shop + agent | Agent soạn bản nháp sản phẩm + biến thể + giá; chủ shop sửa được trước khi duyệt; sau duyệt thấy trên admin và website nháp |
| 4 | Chọn mẫu website, màu, tên shop; publish | Chủ shop + agent | Website có địa chỉ truy cập được trên điện thoại; trang nào thiếu giá/thiếu ảnh thì bị chặn publish kèm lý do |
| 5 | Kết nối GHN, tài khoản nhận tiền, Zalo OA | Chủ shop | Mỗi kết nối báo rõ thành công/thất bại; thiếu kết nối nào thì có danh sách việc còn lại |
| 6 | Bật tự động hoá mẫu (gửi ZNS theo trạng thái) | Chủ shop | Thấy trước tin nào sẽ gửi vào lúc nào, kèm cảnh báo tốn phí |
| 7a | Khách chốt đơn trong chat; chủ shop dán đoạn chat cho agent | Chủ shop + agent | Agent soạn đơn nháp (khách, SĐT, địa chỉ, sản phẩm, biến thể, số lượng, COD hay chuyển khoản); ô nào thiếu hoặc không chắc thì hỏi lại, không đoán |
| 7b | *Hoặc:* khách tự đặt trên website | Khách | Đơn vào trạng thái Mới; giá trong đơn bằng giá khách thấy trên web |
| 8 | Thanh toán: khách chuyển khoản VietQR, *hoặc* chọn COD | Khách | Chuyển khoản: đơn tự đánh dấu đã thanh toán. COD: đơn ghi số tiền thu hộ |
| 9 | Chủ shop (hoặc nhân viên) xác nhận đơn; ZNS "đã xác nhận" gửi cho khách | Chủ shop | Trạng thái đổi, có nhật ký; tin gửi một lần, lỗi thì thử lại và báo chủ shop |
| 10 | Tạo vận đơn GHN | Chủ shop + agent | Trước khi duyệt thấy phí và cảnh báo không hoàn tác; sau duyệt có mã vận đơn; đơn sang Chờ lấy hàng |
| 11 | GHN lấy hàng, giao | GHN | Trạng thái đơn tự chuyển Đang giao → Thành công theo GHN; ZNS báo khách |
| 12 | Cuối ngày chủ shop hỏi agent "hôm nay bán được bao nhiêu, COD chờ bao nhiêu?" | Chủ shop + agent | Số agent trả lời khớp số trên admin |
| 13 | Xem lại nhật ký đơn | Chủ shop | Thấy đủ chuỗi: ai tạo, ai duyệt, agent đề xuất gì, GHN báo gì, ZNS gửi lúc nào |

**Ca biên bắt buộc của hành trình:** GHN báo trạng thái trùng hoặc sai thứ tự; khách huỷ sau khi đã có vận đơn; giao thất bại → Hoàn hàng (tồn kho trả lại); hết tồn khi đang đặt; nhân viên cố duyệt thao tác ngoài quyền; agent đề xuất huỷ đơn đã giao xong (Lớp lệnh chặn và nói lý do [NT §4.1]).

Mục tiêu tổng: bước 1–6 xong trong **một buổi, ≤ 45 phút thao tác** của chủ shop; đơn thật đầu tiên đi qua bước 7–11 trong **≤ 7 ngày** kể từ khi tạo workspace.

## 7. Agent trong MVP: phải làm và không được làm

Mức rủi ro: **đọc** thì agent tự chạy; **ghi** thì luôn ra bản nháp; **gọi ra ngoài / tốn tiền** thì bản nháp + cảnh báo không hoàn tác [NT §4.4].

| Agent phải làm được | Mức |
|---|---|
| Trả lời câu hỏi về đơn, sản phẩm, tồn kho, khách, doanh thu, COD, lịch sử thay đổi | Đọc |
| Onboarding: hỏi về shop, đề xuất cài kit, nhập sản phẩm từ văn bản/bảng tính | Ghi |
| Tạo/sửa sản phẩm, đổi giá hàng loạt, tạo khuyến mãi | Ghi |
| Soạn đơn từ đoạn chat dán vào; xác nhận, huỷ đơn; chuyển sang tự giao | Ghi |
| Sửa nội dung, mẫu, màu website trong khung của kit | Ghi |
| Bật/tắt, chỉnh tham số tự động hoá mẫu | Ghi |
| Tạo vận đơn GHN, gửi lại ZNS lỗi | Gọi ra ngoài |
| Giải thích vì sao một thao tác bị chặn (sai trạng thái, thiếu quyền, thiếu kết nối) | Đọc |
| Hỏi lại khi thiếu thông tin hoặc không chắc, thay vì đoán | — |

| Agent không được làm | Vì sao |
|---|---|
| Áp dụng bất kỳ thay đổi nào khi chưa có người duyệt | Nguyên tắc nháp → duyệt [NT §3] |
| Làm điều người đang chat không có quyền làm | Agent hành động thay người đang chat [HT §2.11] |
| Đổi tài khoản nhận tiền, kết nối GHN/ZNS, mời thành viên, đổi vai trò | Rủi ro mất tiền, chiếm quyền; chỉ chủ shop làm tay |
| Xoá hàng loạt sản phẩm, đơn, khách | Rủi ro mất dữ liệu; làm tay từng mục |
| Thấy token, mật khẩu đối tác | [HT §2.10] |
| Viết code, tự thiết kế ngoài section của kit, sửa vùng khoá (giỏ, checkout, khối giá) | [NT §3, §5.3] |
| Nhắn cho khách ngoài mẫu ZNS của kit; nói chuyện với khách mua hàng | N18 |
| Tự chạy khi không có tin nhắn của người dùng | N20 |
| Đưa lời khuyên pháp lý, thuế | Ngoài chuyên môn, rủi ro |
| Bịa số liệu; trả lời số khi không truy vấn được | Phải nói rõ là không có dữ liệu |

## 8. Chỉ số thành công của pilot

Đo trong 2 tuần pilot, trên 5–10 shop. Ngưỡng là mục tiêu ban đầu **(giả định)**, chỉnh khi có dữ liệu pilot.

| # | Chỉ số | Ngưỡng đạt | Cách đo |
|---|---|---|---|
| M1 | Shop dựng xong (kit cài, ≥ 10 sản phẩm, website publish, GHN kết nối) | ≥ 80% shop, trong ≤ 45 phút thao tác | Nhật ký + đồng hồ khi ngồi cùng shop |
| M2 | Thời gian tới đơn thật đầu tiên đi trọn vòng (bước 7–11) | ≤ 7 ngày, ≥ 80% shop | Nhật ký đơn |
| M3 | Dùng hằng ngày | ≥ 60% shop có thao tác ≥ 5/7 ngày trong tuần thứ 2 | Nhật ký thao tác |
| M4 | Khối lượng thật | ≥ 10 đơn/shop đang hoạt động trong 2 tuần; tổng ≥ 50 đơn giao thành công có ZNS | Đơn hàng |
| M5 | Agent được giao việc | ≥ 30% thay đổi ghi được áp dụng có nguồn từ agent | Nguồn trong nhật ký |
| M6 | Bản nháp agent dùng được | ≥ 70% bản nháp được duyệt không sửa; ≤ 10% bị bỏ vì sai | ChangeSet |
| M7 | An toàn | 0 thay đổi áp dụng mà không có người duyệt; 0 lần lộ dữ liệu giữa workspace; 0 đơn sai tiền do hệ thống | Nhật ký, test, báo lỗi |
| M8 | Độ tin cậy kết nối | ≥ 99% cập nhật GHN và ZNS xử lý đúng (kể cả sau thử lại) | Nhật ký connector |
| M9 | Giá khớp | 0 đơn có giá khác giá khách thấy trên web | Đối chiếu đơn website |
| M10 | Chi phí | Chi phí biến đổi (LLM + hạ tầng, chưa tính ZNS và phí GHN) ≤ **100.000đ/shop/tháng** ở mức dùng pilot. Gần như toàn bộ là LLM: khoảng **150đ mỗi tin nhắn** nếu shop nhắn 600 tin/tháng (giả định). Chi phí hạ tầng cố định **không** chia đầu shop; tính riêng, mục tiêu ≤ **2,5 triệu đ/tháng** cho cả pilot (ADR-001, duyệt 23/10/2026) | Đo lượng dùng E15; hạn mức tin nhắn/shop/ngày đo từ E05 |
| M11 | Sẵn lòng trả tiền | ≥ 50% shop nói sẽ trả ≥ 200.000đ/tháng, hoặc đăng ký tiếp sau pilot | Phỏng vấn cuối pilot |
| M12 | Việc agent giúp nhiều nhất | Xác định được top 3 loại việc theo số bản nháp được duyệt | Phân loại ChangeSet |

Không đạt M3 hoặc M5 thì không mở rộng phạm vi; quay lại kiểm tra giả định G1, G2 ở §10.

## 9. Ràng buộc

| Ràng buộc | Yêu cầu sản phẩm |
|---|---|
| **Dữ liệu cá nhân** (NĐ 13/2023/NĐ-CP; cần luật sư xác nhận có văn bản mới hơn thay thế hay không) | Shop biết Kitbase xử lý dữ liệu khách của họ thế nào; khách có thể yêu cầu xem/xoá; không ghi tên, SĐT, địa chỉ khách vào log; che dữ liệu cá nhân trước khi gửi cho LLM khi không cần; LLM ở nước ngoài thì xem như chuyển dữ liệu ra nước ngoài, cần hồ sơ theo luật. Tạo đơn từ đoạn chat (PDR-003) buộc phải gửi tên, SĐT, địa chỉ khách cho LLM, nên nằm trong hồ sơ đó. Buổi luật sư (Q7) hỏi thêm: có phải lưu dữ liệu tại Việt Nam theo NĐ 53/2022 không, và Luật Bảo vệ dữ liệu cá nhân 2025 có thay NĐ 13 không (ADR-001). Trách nhiệm giữa shop và Kitbase ghi trong điều khoản. Epic E16 |
| **Chi phí mỗi shop** | Ngưỡng ở M10; có hạn mức cứng theo workspace và cảnh báo trước khi chạm ngưỡng; tin ZNS và phí GHN hiển thị rõ cho chủ shop trước khi phát sinh |
| **Chỉ tiếng Việt** | Toàn bộ giao diện admin, website, tin ZNS, câu trả lời của agent bằng tiếng Việt; tiền hiển thị đồng, giờ Việt Nam. Không có tiếng Anh (N29) |
| **Điện thoại** | Mọi bước trong hành trình §6 làm được trên trình duyệt điện thoại |
| **Phụ thuộc đối tác** | GHN, PayOS/SePay, Zalo OA/ZNS cần tài khoản và duyệt mẫu tin; bắt đầu từ GĐ0 |
| **Chuẩn bị trước GĐ1** | Hai tên miền: một cho admin và email đăng nhập, một cho website shop (ADR-001). **Còn mở:** ai đứng tên đăng ký. Một project Google Cloud cho đăng nhập Google; một dịch vụ gửi email (ADR-006) |
| **Kiến trúc** | Không đổi: mọi thay đổi qua Lớp lệnh, dữ liệu tách theo workspace, một nhà cung cấp LLM [HT, `CLAUDE.md`] |

## 10. Giả định rủi ro nhất cần pilot kiểm chứng

Không phỏng vấn ở GĐ0 (product owner quyết định 23/10/2026). G1–G10 được kiểm trong pilot: qua dữ liệu dùng thật (M1–M12) và trao đổi với shop pilot, dùng cột "Hỏi gì / quan sát gì" bên dưới.

| # | Giả định | Nếu sai thì | Hỏi gì / quan sát gì |
|---|---|---|---|
| G1 | Chủ shop sẵn lòng giao việc vận hành cho agent qua chat và chịu duyệt bản nháp | Giá trị khác biệt chính mất; Kitbase chỉ còn là admin thường | Lần gần nhất nhờ người khác (nhân viên, người nhà) làm việc gì; có kiểm lại không |
| G2 | Nỗi đau lớn nhất là vận hành đơn và giao hàng, không phải dựng web | Thứ tự epic sai; website phải lên trước | Kể lại một ngày bán hàng; bước nào mất thời gian nhất |
| G3 | Phần lớn đơn được chốt trong chat Facebook/Zalo | PDR-003 sai; nhập đơn từ chat không đáng ưu tiên | Đếm đơn tuần trước theo kênh |
| G4 | Shop dùng GHN hoặc sẵn sàng dùng; COD chiếm phần lớn | Phải đổi hãng vận chuyển đầu tiên | Hãng đang dùng, vì sao; tỷ lệ COD |
| G5 | Shop muốn có website riêng và sẽ gửi link cho khách | E09 có thể thu nhỏ còn trang đặt hàng đơn giản | Đã từng có web chưa; vì sao bỏ/không làm |
| G6 | Báo trạng thái đơn qua ZNS có giá trị đủ để trả phí tin | E12 có thể hoãn | Khách hay hỏi tình trạng đơn bao nhiêu lần/ngày |
| G7 | Shop chấp nhận đưa dữ liệu khách lên nền tảng có AI | Cần thêm cam kết, có thể chậm pilot | Lo ngại gì khi để phần mềm giữ danh sách khách |
| G8 | Chủ shop làm việc chủ yếu trên điện thoại, buổi tối | Ưu tiên trải nghiệm có thể khác | Quan sát lúc họ xử lý đơn |
| G9 | Shop sẽ trả tiền ở mức bù được chi phí | Mô hình kinh doanh không đứng | Đang trả bao nhiêu cho công cụ nào |
| G10 | Shop từng thử phần mềm quản lý và bỏ vì khó học | Lợi thế "dựng bằng chat" yếu hơn dự kiến | Đã dùng gì, dừng lúc nào, vì sao |

## 11. Rủi ro

| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Không tuyển đủ 5–10 shop đúng hồ sơ | Cao | Bắt đầu tìm shop pilot từ GĐ0; hồ sơ §3 nới được ngành hàng |
| Xây 13–17 tuần trên giả định chưa kiểm chứng (không phỏng vấn trước) | Cao | Cho 1–2 shop quen dùng sớm từ cuối GĐ2 (đơn tay, agent soạn đơn từ chat) trước khi có GHN; theo dõi M3, M5 và G1, G3 sớm |
| Agent soạn sai đơn (sai địa chỉ, sai tiền COD) gây mất tiền | Cao | Nháp/duyệt; hỏi lại khi không chắc; eval có ca chat lộn xộn; M6, M7 |
| Thủ tục Zalo OA/ZNS, PayOS, GHN chậm | Cao | Nộp từ GĐ0; ZNS là epic nhỏ, có thể ra sau 1 tuần mà không chặn pilot |
| Yêu cầu pháp lý dữ liệu cá nhân nặng hơn dự kiến (nhất là gửi dữ liệu ra LLM nước ngoài) | Cao | Hỏi luật sư từ GĐ0; che dữ liệu trước khi gửi; E16 |
| Phạm vi phình thành cỡ Haravan/Sapo | Trung bình | `non-goals.md`; mọi đề xuất thêm phải qua 3 câu hỏi của PM [NT §9] |
| Chi phí LLM vượt ngưỡng | Trung bình | Đo từ E05; hạn mức cứng; ngưỡng M10 |
| Shop không cần website, chỉ cần quản lý đơn | Trung bình | Kiểm G5; đơn từ chat là luồng chính (PDR-003) nên pilot vẫn chạy |
| Người dùng (product owner) thành nút thắt duyệt | Trung bình | Gom duyệt theo epic [KH §6] |
| Đối thủ thêm trợ lý AI | Thấp trong pilot | Khác biệt nằm ở lớp lệnh + kit, không ở khung chat (`vision.md` §5) |

## 12. Câu hỏi mở cho người dùng (product owner)

Product owner đã duyệt cả 10 đề xuất ngày 23/10/2026.

| # | Câu hỏi | Đề xuất của PM | Quyết định |
|---|---|---|---|
| Q1 | Duyệt hồ sơ shop pilot ở §3 và PDR-002? | Duyệt; nới ngành hàng nếu tuyển khó, giữ tiêu chí kênh chat + GHN + 30–300 đơn/tháng | Duyệt theo đề xuất · 23/10/2026 |
| Q2 | Có chạy 5–10 phỏng vấn trước khi viết brief GĐ2 không? | Có, ≥ 5 phỏng vấn trước khi duyệt brief E06–E09. GĐ1 (nền tảng) không chờ | **Đổi 23/10/2026:** không phỏng vấn; kiểm giả định trong pilot |
| Q3 | Chủ shop đăng nhập bằng gì? | Email (liên kết đăng nhập hoặc Google) cho pilot vì nhanh, rẻ; SĐT + OTP xem lại sau pilot nếu shop thấy khó | Duyệt theo đề xuất · 23/10/2026 |
| Q4 | ZNS gửi từ Zalo OA của từng shop hay một OA chung? | OA của từng shop để khách thấy đúng tên shop; kiểm thủ tục ngay GĐ0; shop chưa có OA thì pilot chạy không ZNS | Duyệt theo đề xuất · 23/10/2026 |
| Q5 | Pilot miễn phí hay thu phí? Ai trả phí tin ZNS? | Miễn phí; Kitbase trả ZNS trong hạn mức; phí GHN shop trả như hiện nay; hỏi giá ở cuối pilot (M11) | Duyệt theo đề xuất · 23/10/2026 |
| Q6 | Chốt ngưỡng chi phí biến đổi mỗi shop/tháng? | 100.000đ (M10) làm mốc tạm, sửa khi có số đo từ E05 | Duyệt theo đề xuất · 23/10/2026 |
| Q7 | Ai lo phần pháp lý dữ liệu cá nhân? | Thuê luật sư tư vấn 1–2 buổi ở GĐ0; PM viết yêu cầu E16 theo kết luận | Duyệt theo đề xuất · 23/10/2026 |
| Q8 | Đồng ý bỏ CRM, Công việc khỏi kit Bán lẻ của MVP (PDR-001)? | Đồng ý | Duyệt theo đề xuất · 23/10/2026 |
| Q9 | Đồng ý đưa tạo đơn từ đoạn chat vào MVP (PDR-003)? | Đồng ý | Duyệt theo đề xuất · 23/10/2026 |
| Q10 | Ai đi tuyển và phỏng vấn shop? | Bạn đi gặp; PM soạn kịch bản và tổng hợp [KH §5] | **Đổi 23/10/2026:** không phỏng vấn; product owner tự tìm shop pilot |
