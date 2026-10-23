# Roadmap

> Trạng thái: **bản nháp chờ duyệt** · PM · 23/10/2026 · cập nhật sau mỗi epic xong.
> Gốc: `docs/research/ke-hoach-xay-dung.md` §5 (**[KH]**). Phạm vi chi tiết: `prd-mvp.md`. Không làm: `non-goals.md`.
> Thời gian là ước lượng thô, phụ thuộc chủ yếu vào tốc độ duyệt và số lần quay vòng lỗi [KH §5].

## 1. Now / Next / Later

| | Khi nào | Nội dung |
|---|---|---|
| **Now** | Giai đoạn 0–1 (tuần 1–6) | Phỏng vấn 5–10 shop; tài khoản + workspace; Registry, Lớp lệnh, admin tự sinh, agent v0; chuẩn bị tuân thủ dữ liệu cá nhân. Bắt đầu sớm thủ tục GHN, PayOS, Zalo OA/ZNS |
| **Next** | Giai đoạn 2–4 (tuần 6–17) | Kit Bán lẻ: sản phẩm, đơn hàng, giá & khuyến mãi, website, onboarding qua chat; GHN, VietQR/COD, ZNS, tự động hoá mẫu; vận hành pilot và đưa 5–10 shop vào dùng |
| **Later** | Sau pilot, theo phản hồi | CRM-lite → Công việc → soạn luật tuỳ ý → Zalo Mini App → kit ngành thứ 2 → SDK module cho đối tác [KH §5, `non-goals.md`] |

## 2. Danh sách epic MVP

Cột **Core**: epic có phần lớn story `size:core` (đụng `packages/platform`, tiền, phân quyền, dữ liệu khách).

| Mã | Tên | GĐ | Size | Core |
|---|---|---|---|---|
| E01 | Tài khoản, workspace, thành viên | 0 | M | Có |
| E02 | Registry & manifest module | 1 | M | Có |
| E03 | Lớp lệnh: nháp, duyệt, nhật ký, hoàn tác | 1 | L | Có |
| E04 | Admin tự sinh | 1 | M | Một phần (quyền) |
| E05 | Agent v0 | 1 | L | Có |
| E16 | Dữ liệu cá nhân & tuân thủ *(mới)* | 1→3 | M | Có |
| E06 | Sản phẩm, biến thể, tồn kho | 2 | M | Không |
| E07 | Đơn hàng & khách *(mở rộng)* | 2 | L | Có |
| E08 | Giá & khuyến mãi đơn giản *(thu hẹp)* | 2 | M | Có |
| E09 | Website bán hàng | 2 | L | Một phần (đặt hàng) |
| E14 | Onboarding qua chat | 2 | M | Không |
| E10 | Kết nối GHN | 3 | M | Có |
| E11 | Thanh toán VietQR & COD | 3 | M | Có |
| E12 | Zalo ZNS báo trạng thái đơn | 3 | S | Có |
| E13 | Tự động hoá mẫu của kit *(thu hẹp)* | 3 | M | Có |
| E15 | Vận hành pilot | 3→4 | M | Có |

**16 epic.** Size: S ≈ ≤ 1 tuần, M ≈ 1–2 tuần, L ≈ 2–3 tuần công của đội (trước song song).

### Chi tiết từng epic

**E01 · Tài khoản, workspace, thành viên** — *Chủ shop đăng ký, tạo workspace cho shop của mình và mời nhân viên.*
- Đăng ký, đăng nhập, đăng xuất (cách đăng nhập: câu hỏi Q3 trong `prd-mvp.md`).
- Tạo workspace trống; dữ liệu tách biệt giữa workspace.
- Mời thành viên; 2 vai trò cố định: Chủ shop, Nhân viên. Phần mời có thể trượt sang GĐ1.
- Phụ thuộc: ADR phân tách workspace. GĐ0.

**E02 · Registry & manifest** — *Cài một module vào workspace từ khai báo, không sửa nền tảng.*
- Nạp module/kit từ manifest có phiên bản; cài, gỡ; phụ thuộc giữa module.
- Lớp tuỳ chỉnh của workspace tách khỏi bản gốc kit (chỉ phần tối thiểu cho MVP: đổi tên hiển thị trường).
- Phụ thuộc: E01, ADR manifest. GĐ1.

**E03 · Lớp lệnh** — *Mọi thay đổi đi qua một cửa, có bản nháp, duyệt, nhật ký và hoàn tác.*
- Chạy thử → bản nháp; áp dụng lại trên dữ liệu mới nhất; từ chối có lý do.
- Nhật ký "ai, lúc nào, nguồn nào, trước/sau" chủ shop xem được.
- Hoàn tác; đánh dấu rõ thao tác không hoàn tác được.
- Phân quyền theo vai trò; chống trùng; sự kiện sau thay đổi.
- Phụ thuộc: E01; dùng chung manifest với E02 (song song được). GĐ1.

**E04 · Admin tự sinh** — *Có bảng, form, kanban cho dữ liệu module mà không làm tay từng màn.*
- Danh sách, chi tiết, form tạo/sửa, kanban theo trạng thái, sinh từ manifest.
- Thấy bản nháp đang chờ ngay trên dữ liệu; cập nhật khi dữ liệu đổi ở nơi khác.
- Dùng được trên trình duyệt điện thoại.
- Phụ thuộc: E02, E03. GĐ1.

**E05 · Agent v0** — *Chủ shop hỏi về dữ liệu và nhờ sửa dữ liệu bằng tiếng Việt; mọi sửa đổi thành bản nháp.*
- Chat; agent tự đọc dữ liệu để trả lời; đề xuất thay đổi thành bản nháp chờ duyệt.
- Kỹ năng lấy từ manifest các module đã cài; hành động trong quyền của người đang chat.
- Đếm chi phí theo workspace; bắt đầu bộ eval (mỗi epic sau thêm câu mẫu).
- Phụ thuộc: E02, E03. GĐ1.

**E16 · Dữ liệu cá nhân & tuân thủ** *(mới)* — *Shop và khách của shop được bảo vệ dữ liệu theo luật Việt Nam.*
- Kiểm tra pháp lý (NĐ 13/2023 và luật mới hơn nếu có) trước GĐ2; chính sách quyền riêng tư, điều khoản cho shop.
- Che dữ liệu cá nhân trước khi gửi cho LLM khi không cần; ghi lại ai xem dữ liệu khách.
- Khách/ shop yêu cầu xem, xoá dữ liệu của mình thì xử lý được (có thể làm tay trong pilot).
- Phụ thuộc: E05 (phần che dữ liệu), E07 (dữ liệu khách). GĐ1 bắt đầu, xong trước pilot.

**E06 · Sản phẩm, biến thể, tồn kho** — *Chủ shop có danh mục sản phẩm đúng giá, đúng tồn.*
- Danh mục, sản phẩm, biến thể (size, màu), giá theo biến thể, ảnh tải lên.
- Một số tồn cho mỗi biến thể; cảnh báo sắp hết.
- Agent: tạo/sửa sản phẩm, đổi giá hàng loạt (bản nháp).
- Phụ thuộc: E04, E05. GĐ2.

**E07 · Đơn hàng & khách** *(mở rộng)* — *Mọi đơn, từ chat hay từ website, nằm một chỗ và đi đúng quy trình.*
- Máy trạng thái chuẩn của kit: Mới → Đã xác nhận → Chờ lấy hàng → Đang giao → Thành công | Hoàn hàng | Đã huỷ (theo prototype).
- **Tạo đơn tay và qua agent từ đoạn chat dán vào** (luồng chính của shop bán qua chat, PDR-003).
- Shop tự giao (không qua hãng); trừ/hoàn tồn kho.
- Khách cơ bản: tự tạo từ đơn, chống trùng theo SĐT, lịch sử đơn, tổng đã mua.
- Phụ thuộc: E06. GĐ2.

**E08 · Giá & khuyến mãi đơn giản** *(thu hẹp)* — *"Giảm 20% giày cuối tuần" làm được bằng một câu, giá ở mọi nơi khớp nhau.*
- Một nguồn tính giá dùng chung cho admin, agent, website.
- Giảm % hoặc số tiền theo sản phẩm/danh mục/toàn shop, có thời gian bắt đầu/kết thúc.
- Phí giao hàng trong tổng đơn.
- Phụ thuộc: E06; song song E07. GĐ2.

**E09 · Website bán hàng** — *Shop có website đẹp, khách đặt được đơn, chủ shop không phải thiết kế.*
- Vài mẫu giao diện của kit; chủ shop/agent chỉ chọn mood, màu nhấn, cặp font, nội dung.
- Trang chủ, danh mục, sản phẩm, giỏ, đặt hàng (COD hoặc chuyển khoản); vùng khoá.
- Kiểm tra trước khi publish; publish có phiên bản, quay lại bản cũ.
- Phụ thuộc: E06, E08; đặt hàng cần E07. GĐ2.

**E14 · Onboarding qua chat** — *Từ workspace trống tới shop chạy được trong một buổi tối.*
- "Bạn kinh doanh gì?" → đề xuất cài kit Bán lẻ → câu hỏi của kit.
- Nhập sản phẩm bằng dán văn bản hoặc file bảng tính → bản nháp.
- Dựng website nháp; danh sách việc còn thiếu (kết nối GHN, tài khoản nhận tiền).
- Phụ thuộc: E05, E06, E07, E09. GĐ2 (cuối).

**E10 · Kết nối GHN** — *Tạo vận đơn từ đơn hàng; trạng thái giao tự cập nhật.*
- Chủ shop kết nối tài khoản GHN; tra phí; tạo vận đơn (cảnh báo tốn phí, không hoàn tác); huỷ vận đơn khi còn cho phép.
- Webhook trạng thái → đơn tự chuyển trạng thái; nhật ký cho chủ shop; xử lý lỗi, gửi lại.
- Phụ thuộc: E07. GĐ3. Cần tài khoản thử GHN từ GĐ0.

**E11 · Thanh toán VietQR & COD** — *Biết đơn nào đã trả tiền, tiền COD nào đang chờ.*
- Mã VietQR cho đơn; tiền về tài khoản → đơn tự đánh dấu đã thanh toán.
- Chủ shop đánh dấu đã nhận tiền bằng tay khi cần.
- Tổng COD đã thu hộ, chờ GHN chuyển (không đối soát sao kê, N14).
- Phụ thuộc: E07, E10 (COD). GĐ3.

**E12 · Zalo ZNS** — *Khách tự nhận tin khi đơn được xác nhận, đang giao, giao thành công.*
- Kết nối OA/ZNS; mẫu tin của kit; gửi theo trạng thái đơn; thử lại khi lỗi; đếm số tin.
- Phụ thuộc: E07, E13. GĐ3. Thủ tục OA/duyệt mẫu tin bắt đầu từ GĐ0.

**E13 · Tự động hoá mẫu của kit** *(thu hẹp)* — *Việc lặp lại chạy tự động theo mẫu, chủ shop chỉ bật/tắt.*
- Bộ chạy tự động hoá: khi sự kiện + điều kiện → hành động, đi qua Lớp lệnh, có nhật ký, chặn vòng lặp.
- Mẫu của kit Bán lẻ, ví dụ: gửi ZNS theo trạng thái; tự tạo vận đơn khi xác nhận (tuỳ chọn); cảnh báo sắp hết hàng.
- Bật/tắt, sửa tham số; agent bật/tắt được qua bản nháp. Không soạn luật tuỳ ý (N21).
- Phụ thuộc: E03, E07. GĐ3 (đầu).

**E15 · Vận hành pilot** — *Đội vận hành được 5–10 shop thật an toàn, biết chi phí và chất lượng.*
- Đo lượng dùng (token, ZNS, đơn) theo workspace; hạn mức cứng; cảnh báo khi gần ngưỡng.
- Theo dõi lỗi hệ thống, sao lưu và khôi phục đã diễn tập.
- Bộ eval agent kit Bán lẻ ~50 câu chạy trong CI; đo chỉ số pilot (`prd-mvp.md` §8).
- Phụ thuộc: tất cả. Bắt đầu GĐ3, xong đầu GĐ4.

## 3. Chỗ lệch so với E01–E15 của [KH] và vì sao

| Thay đổi | Vì sao |
|---|---|
| **E01 được đặt tên và có phạm vi** (KH chỉ ghi việc Dev ở GĐ0) | Thêm **thành viên + 2 vai trò** vì kit hứa "nhân viên xác nhận đơn, không sửa giá" [NT §7] và bước duyệt bản nháp phụ thuộc vai trò |
| **E07 mở rộng**: tạo đơn tay + agent tạo đơn từ đoạn chat; shop tự giao; khách cơ bản | Shop mục tiêu chốt đơn qua Facebook/Zalo **(giả định)**; nếu chỉ có đơn từ website, đơn thật đầu tiên có thể không bao giờ tới. Xem PDR-003 |
| **E08 thu hẹp**: bỏ combo, mã giảm giá, bậc | Đủ cho ví dụ chuẩn; combo/mã giảm giá vào N12 |
| **E13 thu hẹp**: chỉ tự động hoá mẫu, không soạn luật tuỳ ý, không chạy thử 7 ngày | Luật mẫu của prototype chủ yếu nối CRM/Công việc, đã cắt (PDR-001). Bớt khoảng 1 tuần |
| **E16 mới**: dữ liệu cá nhân & tuân thủ | Pilot dùng dữ liệu khách thật và gửi qua LLM (có thể ở nước ngoài). Không ai sở hữu việc này trong KH; là rủi ro chặn pilot |
| **Kit Bán lẻ không kèm CRM, Công việc** | Prototype gộp `retail + crm + tasks`. Xem PDR-001 |
| **Eval agent bắt đầu từ E05**, không đợi GĐ4 | Mỗi epic thêm kỹ năng agent thì thêm câu mẫu; GĐ4 chỉ gom và đặt làm cổng CI |
| **E15 bắt đầu từ GĐ3** | Hạn mức chi phí và sao lưu phải có trước khi shop thật vào |
| **Thủ tục GHN, PayOS, Zalo OA/ZNS bắt đầu từ GĐ0** | Việc giấy tờ có thời gian chờ ngoài tầm kiểm soát của đội **(giả định)** |
| Giữ số hiệu cũ | Để đối chiếu với [KH]; E16 lấy số tiếp theo |

## 4. Mốc "xong khi" từng giai đoạn

| GĐ | Thời gian | Xong khi |
|---|---|---|
| **0 · Nền móng** | 1–2 tuần | Đăng nhập được, tạo được workspace, CI xanh, ADR lõi đã duyệt. Vision, PRD, non-goals, roadmap đã duyệt. **≥ 5 shop đã phỏng vấn**, giả định rủi ro trong `prd-mvp.md` §10 đã cập nhật. Đã nộp hồ sơ GHN, PayOS, Zalo OA/ZNS. Đã có lịch hỏi luật sư về dữ liệu cá nhân |
| **1 · Lõi nền tảng** | 3–4 tuần | Một module mẫu cài vào workspace; agent đề xuất sửa dữ liệu, người dùng duyệt, hoàn tác được; mọi thay đổi có nhật ký; nhân viên không duyệt được thao tác ngoài quyền; dữ liệu cá nhân được che trước khi gửi LLM |
| **2 · Kit Bán lẻ** | 4–5 tuần | Từ workspace trống, chat để dựng shop (sản phẩm, website); tạo đơn từ đoạn chat dán vào; khách đặt được đơn trên website; giá trên web khớp giá trong đơn |
| **3 · Kết nối & tự động hoá** | 3 tuần | Một đơn đi trọn vòng: tạo → thanh toán VietQR hoặc COD → vận đơn GHN → giao → ZNS, mọi bước có nhật ký; hạn mức chi phí bật; kiểm tra pháp lý xong |
| **4 · Pilot** | 2–3 tuần | 5–10 shop dùng hằng ngày 2 tuần; đo đủ chỉ số `prd-mvp.md` §8; backlog sau pilot đã xếp hạng |

**Tổng đến hết pilot: khoảng 13–17 tuần**, giữ như [KH]: phần thu hẹp E08, E13 bù cho E16 và phần mở rộng E07.

## 5. Thứ tự phụ thuộc và chạy song song

```mermaid
flowchart LR
  E01 --> E02 & E03
  E02 --> E04 & E05
  E03 --> E04 & E05 & E13
  E05 --> E16
  E04 --> E06
  E05 --> E06
  E06 --> E07 & E08 & E09
  E08 --> E09
  E07 --> E09 & E14 & E10 & E11 & E13
  E09 --> E14
  E10 --> E11
  E13 --> E12
  E07 --> E12
  E10 & E11 & E12 & E16 --> E15
```

| Đợt | Chạy song song |
|---|---|
| GĐ0 | E01 ‖ phỏng vấn shop ‖ thủ tục GHN/PayOS/ZNS ‖ hỏi pháp lý |
| GĐ1 | E02 ‖ E03 → rồi E04 ‖ E05; E16 bắt đầu cùng E05 |
| GĐ2 | E06 → rồi E07 ‖ E08 ‖ phần giao diện E09 → rồi phần đặt hàng E09 → E14 |
| GĐ3 | E13 ‖ E10 → rồi E11 ‖ E12; E15 và phần cuối E16 song song |
| GĐ4 | E15 xong; pilot |

**Đường găng:** E01 → E03 → E05 → E06 → E07 → E09 → E14, rồi E07 → E10 → E11 → E15. Trễ ở E03 hoặc E07 làm trễ cả pilot.
