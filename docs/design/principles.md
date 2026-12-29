# Nguyên tắc thiết kế Kitbase

> Trạng thái: **chờ duyệt** · UX · 24/10/2026 · Token: `packages/ui/tokens/tokens.css`.
> Agent `ux` đọc file này trước mỗi lần thiết kế. `/design-review` chấm theo mục **Checklist** ở cuối.
> Nguồn: luật Kitbase (`CLAUDE.md`, `.claude/agents/ux.md`) và bản tham khảo `references/evondevkit/`
> (MIT, commit 4d02153). Luật lấy từ bản tham khảo ghi mã gốc, ví dụ `(evondevKit M12)`; chi tiết và
> lý do dài thì mở file gốc, ở đây không chép lại.
> Nguồn thứ hai: nghiên cứu Twenty CRM `research/twenty-crm.md` (đề xuất T1–T11, issue #145). Luật lấy từ
> đó ghi `(Twenty T<n>)`, viết lại bằng lời Kitbase, không chép `DESIGN.md` của Twenty (AGPL). Bảng chốt
> từng đề xuất nằm trong issue #145; đề xuất không lấy ghi ở mục **Không lấy** cuối file.
> Đổi ngày 24/12/2026 theo quyết định product owner ở issue #232 và ADR-024 (admin kiểu bảng tính từ 768px):
> KP1, KP2, KP4, KP7, KD3, KR8, KT2 sửa; KP14–KP16, KD9 thêm; ngoại lệ mới ở KO6. Mỗi chỗ ghi "(#232)" và nói
> rõ phần luật cũ bị thay. Dưới 768px không đổi gì.
> Vòng 2 cùng ngày (#232, ADR-021, ADR-016): thêm KP17 (trường tự thêm, cột), KP18 (chuyển doanh nghiệp,
> thanh bên nhiều module); KM15 có bộ token `--kb-tag-1..6`.
> Vòng 3 (#232): KP17 thêm 14 kiểu trường, tên kiểu tiếng Anh (quyết định product owner).
> Vòng 4 (#232, ADR-025): thêm KV10 (không dùng `·` làm dấu ngăn); KP16 bỏ (không ô chọn, không lệnh hàng loạt); KP4, KP17 thêm lọc và sắp trường tự thêm, Number 0–4; ví dụ KM8 sửa.
> **Thứ tự ưu tiên khi vênh nhau:** `CLAUDE.md` và `ux.md` > file này > bản tham khảo.

**Cách đọc mã luật.** Mỗi nhóm một tiền tố: `KC` chung · `KN` agent và bản nháp · `KM` màu ·
`KT` chữ · `KV` chữ trên giao diện · `KS` khoảng cách, bo góc, kích thước · `KI` icon và ảnh ·
`KD` đồng nhất · `KP` mẫu admin · `KTT` trạng thái và tương tác · `KF` form · `KO` lớp nổi ·
`KR` responsive · `KA` truy cập · `KDM` sáng và tối. Mã không bao giờ đánh lại: luật bỏ thì ghi
"Đã bỏ" và giữ số, để checklist, issue và PR dẫn tới vẫn đúng chỗ.

---

## Cần người dùng quyết

### Q1. Be Vietnam Pro không có chữ số đều bề rộng

Đã kiểm file font Google Fonts (`BeVietnamPro-Regular.ttf`): không có tính năng `tnum`, chữ số rộng
khác nhau ("1" = 385, "4" = 710 đơn vị trên 1000). Nên `font-variant-numeric: tabular-nums` không có
tác dụng: cột tiền, cột số lượng không thẳng hàng theo hàng đơn vị, và số đếm ngược ("Gửi lại mã sau
{seconds} giây") rung ngang mỗi giây (evondevKit T16, N1). Font vẫn đạt mọi phép kiểm dấu tiếng Việt.

| Phương án | Ưu | Nhược |
|---|---|---|
| **A. Giữ Be Vietnam Pro, giảm thiểu bằng bố cục** (KT11) | Không đổi nhận diện, không tốn thêm font | Bảng tiền nhiều dòng trên máy tính vẫn lệch vài px giữa các hàng |
| B. Giữ Be Vietnam Pro cho chữ, chữ số trong cột và bộ đếm lấy từ font khác có `tnum` (Inter) | Cột thẳng | Cùng một con số mang hai kiểu chữ số ở hai chỗ (trái KD7); thêm một font phải nạp |
| C. Đổi cả app sang font có `tnum` và đủ dấu: Inter, Plus Jakarta Sans, Manrope (đã kiểm cả ba có `tnum` và đủ "Ỷ", "ỹ", "ợ", "₫") | Một font, cột thẳng | Đổi nhận diện; phải kiểm lại dấu chồng ở mọi cỡ |

**Đề xuất: A ngay bây giờ**, vì các epic lõi `C` chưa có bảng tiền. Trước epic đầu tiên có bảng tiền
(đơn hàng, đối soát COD của kit ngành), UX dựng một màn bảng đơn bằng A và C (Plus Jakarta Sans) đặt
cạnh nhau để người dùng chọn bằng mắt. Không chọn B.

**Người dùng chốt: theo đề xuất** (A ngay; so A với C trước epic đầu tiên có bảng tiền).

### Q2. Điều hướng chính trên điện thoại

C01 dùng hàng tab ở đầu màn (Trang chính, Thành viên, Cài đặt). Khi có khung chat và các module sinh từ
manifest, số mục sẽ tăng và chat phải luôn trong tầm một chạm.

| Phương án | Ưu | Nhược |
|---|---|---|
| Hàng tab ở đầu màn (như C01) | Đã có trong demo; hợp khi ít mục | Xa ngón cái; quá 4 mục thì phải cuộn ngang, mục cuối bị khuất |
| **Thanh dưới 4–5 mục** (chat là một mục cố định, mục thứ năm là "thêm" mở sheet) (evondevKit `layouts/app.md`, thanh điều hướng dưới) | Trong tầm ngón cái; chat luôn một chạm; khuôn chung của app điện thoại | Tốn ~64px chiều cao; phải chọn mục nào lên thanh |

**Đề xuất: thanh dưới**, áp từ epic có khung chat. C01 giữ tab trên cho tới lúc đó (không sửa demo đã trình).

**Người dùng chốt: theo đề xuất.**

---

## KC · Nguyên tắc chung

Đứng trên mọi nhóm khác. Mỗi luật có một câu tự hỏi; trả lời "không" là đang vi phạm.

- **KC1. Agent đề xuất, người duyệt.** Mọi thay đổi agent soạn hiện thành bản nháp có trước/sau, Duyệt, Bỏ, và Hoàn tác sau khi áp dụng (`ux.md`; chi tiết ở nhóm KN).
- **KC2. Điện thoại trước.** Vẽ ở 360px trước, rồi 768px và 1280px. Màn nào không làm được việc chính trên điện thoại là chưa xong (`ux.md`, `vision.md` §7.6).
- **KC3. Mỗi màn một việc chính.** Một nút chính; việc phụ vào menu (`ux.md`; evondevKit I3).
- **KC4. Theo quy ước số đông.** Chỗ nào người dùng đã quen một cách làm (✕ đóng góc phải, nút huỷ bên trái nút chính trên máy tính, `*` đỏ là bắt buộc) thì làm đúng như thế, kể cả khi cách khác trông gọn hơn. *Tự hỏi:* người mới mở màn có phải dừng lại đoán không? (evondevKit `principles.md`, đầu file)
- **KC5. Đổi trạng thái thì xung quanh không nhảy.** Bấm, rê, dữ liệu về, lỗi hiện ra: phần tử bên cạnh đứng yên. Chừa chỗ cho trạng thái lớn nhất, hoặc đổi bằng màu. *Tự hỏi:* bật lần lượt từng trạng thái, phần tử bên cạnh có xê dịch không? (evondevKit N1)
- **KC6. Mọi trạng thái đều được vẽ, và che chữ vẫn phân biệt được.** Hai trạng thái khác nghĩa phải khác hình (evondevKit N2).
- **KC7. Một tín hiệu cho một ý.** Nền màu chính, khối tô đặc, chữ đỏ, chữ đậm là tín hiệu đắt: mỗi màn tiêu một lần. Đã có một dấu hiệu thì không thêm dấu thứ hai; thứ vừa bấm để mở cũng là một lần nói (evondevKit N3, M6, F6).
- **KC8. Cùng vai thì cùng khuôn.** Thứ đã có trong `components/*.md` thì dùng lại, không nặn biến thể; mượn khuôn là mượn cả kích thước, cỡ chữ, khoảng cách (evondevKit N5, D8).
- **KC9. Chữ nói được việc: chuyện gì, vì sao, làm gì tiếp.** Mỗi bước có lối ra khi người dùng đi nhầm (C01: "Đổi email" ở màn nhập mã) (evondevKit N6).
- **KC10. Không làm hộ, không đoán hộ.** Ô chưa chạm thì trống, không tick sẵn đồng ý, không bịa số. Agent điền sẵn thì đó là bản nháp, hiện rõ là của agent (evondevKit N7).
- **KC11. Không che, không cắt thứ cần để quyết định.** Tên đối tượng trong hộp xác nhận không bị cắt; lớp nổi không che chính ô mở ra nó (evondevKit N8).
- **KC12. Mọi việc làm được bằng chạm, bằng phím và bằng chuột** (evondevKit N9; nhóm KA).
- **KC13. UX lo hình, story lo logic.** Ngưỡng, thời hạn, lưu lúc nào, gọi gì là của story và ADR. UX vẽ mọi nhánh mà story nêu; thiếu nhánh thì hỏi PM, ghi giả định vào issue (evondevKit N10; `CLAUDE.md` "Khi không chắc").
- **KC14. Dữ liệu mẫu thật, khớp nhau và có ca biên.** Tên tiếng Việt thật, số tiền thật, tên dài, số 0, số chín chữ số, thiếu ảnh, danh sách rỗng; các khối của cùng một bản ghi khớp số với nhau (evondevKit S6, S8).
- **KC15. Không tự thêm khối ngoài story** (evondevKit S1, S2; `ux.md` "Không làm").

## KN · Agent và bản nháp

Phần riêng của Kitbase, bản tham khảo không có. Chữ cụ thể (nhãn trạng thái, chữ nút) thêm vào
`copy/vi.md` khi thiết kế epic có bản nháp.

- **KN1. Không có thay đổi ngầm.** Thay đổi do agent soạn luôn đi qua bản nháp có trạng thái riêng, kể cả thay đổi một trường (`vision.md` §4; luật kiến trúc 1).
- **KN2. Trước/sau theo từng trường.** Mỗi dòng: nhãn trường, giá trị cũ (`--kb-text-muted`, gạch ngang), mũi tên, giá trị mới (`--kb-text`, `--kb-weight-medium`). Không dựa vào màu xanh/đỏ để nói cũ/mới (KM7). Trường thêm mới hay xoá đi ghi rõ bằng chữ, không chỉ bằng màu.
- **KN3. Một nút chính.** Duyệt là nút chính (`--kb-primary`); Bỏ là nút viền, không đỏ: bỏ bản nháp không đụng tới dữ liệu nghiệp vụ (KO5). Chữ nút là động từ + đối tượng, có số khi là lô (evondevKit I1; khuôn "Gửi 3 lời mời" ở `layouts/app.md`).
- **KN4. Thay đổi hàng loạt.** Đầu thẻ là tóm tắt có số (bao nhiêu bản ghi, trường nào); hiện vài dòng đầu, phần còn lại mở bằng nút xem hết. Bỏ được từng dòng trước khi duyệt cả lô.
- **KN5. Việc không hoàn tác được thì nói trước.** Thay đổi gọi ra ngoài (tạo vận đơn, gửi ZNS) có hộp lưu ý tông hổ phách ngay trong bản nháp, nói rõ không hoàn tác được; nút duyệt ghi đúng việc ra ngoài; sau khi áp dụng không có Hoàn tác (`vision.md` §4).
- **KN6. Hoàn tác ở hai chỗ.** Ngay sau khi áp dụng: toast có Hoàn tác (KO7). Về sau: dòng nhật ký của thay đổi đó có Hoàn tác khi còn hoàn tác được. Hoàn tác cũng là một thay đổi, có toast báo kết quả.
- **KN7. Luôn rõ ai làm, lúc nào, từ đâu.** Dòng nhật ký và thẻ bản nháp ghi người làm (agent hay tên thành viên), giờ tuyệt đối (KT12), và liên kết về tin nhắn chat đã sinh ra nó.
- **KN8. Một khuôn bản nháp cho mọi chỗ.** Thẻ trong chat và dải "đang có bản nháp" ở đầu trang chi tiết bản ghi dùng chung một component, cùng thứ tự trường, cùng nút (KC8).
- **KN9. Bản nháp hết hiệu lực** (dữ liệu đã đổi sau khi agent soạn): không cho duyệt, nói vì sao, lối ra là nhờ agent soạn lại.
- **KN10. Người không có quyền duyệt** thấy bản nháp, không thấy nút Duyệt, và có một câu nói ai duyệt được (KTT10).
- **KN11. Agent không kéo màn người dùng đang xem.** Dữ liệu đổi trong lúc đang xem thì giữ chỗ cuộn, giữ ô đang gõ; báo có thay đổi mới thay vì vẽ lại cả màn (KC5, KC10).
- **KN12. Khung chat.** Câu trả lời không avatar, thẳng mép trái, rộng tối đa `--kb-measure`; tin của người dùng là bong bóng bên phải nền `--kb-surface`; tin nhắn cỡ `--kb-text-md`, mọi thứ phụ trợ (bước công cụ, gợi ý) nhỏ và nhạt hơn: quá trình nhẹ hơn kết quả. Một việc đang chạy, một spinner. Chat mới không có câu "chưa có tin nhắn", thay bằng 2–3 gợi ý mở đầu bấm được. Ô soạn dính đáy, tự cao theo chữ, Enter gửi, nút gửi thành nút dừng khi đang trả lời. Người dùng tự dừng thì không đỏ (evondevKit `components/chat.md`).

## KM · Màu

Bảng màu đã đo tương phản ở cả hai theme (ghi trong `tokens.css`). Thêm cặp chữ/nền mới thì đo lại (KA1).

- **KM1. Chỉ dùng token `--kb-*`.** Không mã màu trong màn. Prototype chép khối token nguyên văn từ `tokens.css`, cả sáng lẫn tối, không gõ lại (evondevKit M24, M26, M27).
- **KM2. 95% trung tính, 5% điểm nhấn.** Nền trang `--kb-bg`, khối `--kb-surface`, khối tô trung tính `--kb-surface-2`. Màn nhiều màu là màn chưa quyết định cái gì quan trọng (evondevKit M1, M2).
- **KM3. Một màu chính, bốn việc.** `--kb-primary` chỉ cho: nút chính, link, control đang bật (checkbox, radio, công tắc, card chọn), và dấu đang chọn của điều hướng (nền `--kb-primary-soft` + chữ, icon `--kb-primary`). Không cho badge, trạng thái, số đếm, tiêu đề. Mỗi màn tối đa một khối nền `--kb-primary` đặc (evondevKit M3, M4, I1).
- **KM4. `--kb-brand-mark` chỉ cho dấu thương hiệu** (chấm sau chữ "kitbase"). Không làm chữ (2.44:1), không làm nền nút.
- **KM5. Màu nói trạng thái, không phân loại.** Bốn tông, không thêm:

  | Tông | Nền / chữ | Nghĩa | Ví dụ (C01 và mẫu chung) |
  |---|---|---|---|
  | Trung tính | `--kb-surface-2` / `--kb-text-muted` | chờ người khác, nháp, đang chạy mà không ai phải làm gì, thông tin | lời mời đang chờ người nhận, đang giao |
  | Xanh | `--kb-success-soft` / `--kb-success` | đã xong, đang ổn | đã giao, đã thanh toán |
  | Hổ phách | `--kb-warning-soft` / `--kb-warning` | cần người xem làm gì, sắp thành chuyện | chờ bạn duyệt, sắp hết hạn, quá hạn |
  | Đỏ | `--kb-danger-soft` / `--kb-danger` | thất bại, lỗi, đã dừng | giao thất bại, đã huỷ, lỗi |

  Định tô một khối mà không trả lời được "màu này báo trạng thái gì" thì để trung tính (evondevKit M4, M5, M7).
- **KM6. Luồng có cả "đang" lẫn "xong" thì xanh chỉ dành cho "xong".** "Đang" mà người xem phải làm gì là hổ phách; "đang" mà không ai phải làm gì là trung tính (evondevKit M7).
- **KM7. Màu không bao giờ đứng một mình.** Trạng thái = chữ + màu + icon. Hai trạng thái cùng tông thì khác icon (bảng icon trạng thái ở evondevKit M7: vòng rỗng, vòng có lõi, vòng ba chấm, vòng tick, vòng gạch chéo) (`ux.md` nguyên tắc 4; evondevKit N4).
- **KM8. Trạng thái đứng riêng là badge, nằm trong câu là chữ màu.** Badge: pill `--kb-radius-full`, nền tông `-soft`, chữ và icon cùng tông, `--kb-text-xs` `--kb-weight-medium`. Trong dòng phụ ("Hết hạn {date}") thì chỉ tô chữ, không pill (evondevKit M7).
- **KM9. Đỏ chỉ cho lỗi và việc nguy hiểm.** Kitbase dùng một sắc `--kb-danger`; phân biệt bằng hình: lỗi là viền + câu + icon ở chỗ sai; nguy hiểm là nút nền `--kb-danger-soft`. Cần "nhẹ hơn lỗi mà vẫn chú ý" thì là hổ phách, không phải đỏ nhạt (evondevKit M30, có sửa).
- **KM10. Hai vai viền, không có cái thứ ba.** `--kb-line` cho viền trang trí (card, đường chia, khung menu); `--kb-line-strong` cho viền điều khiển (ô nhập, select, checkbox, radio, nút viền), đạt 3:1. Không viền màu chính trừ focus và control đang chọn (evondevKit M14, M16).
- **KM11. Bóng chỉ cho lớp nổi.** `--kb-shadow-pop` cho menu, popover, toast; `--kb-shadow-modal` cho sheet, hộp thoại. Khối nằm trong trang tách bằng viền `--kb-line`, không bóng. Màn chỉ có một khối giữa trang trống (đăng nhập, màn trạng thái đứng riêng) thì khối không viền, không bóng (evondevKit M13, M15, M29).
- **KM12. Không gradient, không kính mờ, không bóng màu, không viền phát sáng** (evondevKit M12, F19, F20).
- **KM13. Nền rê và nền nhấn là lớp phủ.** Rê `--kb-hover`, nhấn giữ `--kb-pressed`: phủ theo màu chữ nên đúng trên mọi nền, ở cả hai theme. Không dùng `--kb-surface-2` hay `--kb-bg` làm nền rê. Mục đang chọn rê vào thì `--kb-primary-soft-hover`; nút nguy hiểm rê vào thì `--kb-danger-soft-hover` (evondevKit M18, M21, I10).
- **KM14. Chữ ba sắc:** `--kb-text`, `--kb-text-muted`, `--kb-on-primary`; cộng chữ màu tông trong badge. `--kb-text-muted` chỉ đặt trên `--kb-surface`, `--kb-bg`, `--kb-surface-2`, `--kb-primary-soft` (đã đo ≥ 5.2:1). Không làm mờ chữ bằng `opacity` (evondevKit M11; `components/empty-state.md`).
- **KM15. Màu nhận diện của thứ người dùng tạo** (doanh nghiệp, danh mục) nằm trên dấu nhỏ (ô chữ cái, chấm), không tô cả khối, không dùng đỏ. Khi cần nhiều màu (danh sách khách, thành viên đông) thì thêm bộ sáu sắc vào token trước, sáng và tối (evondevKit M34, `components/avatar.md`). Bộ đó là `--kb-tag-1..6` (xanh dương, tím, cam, xanh lá, xanh ngọc, xám; thêm 24/12/2026, #232): chấm của lựa chọn do doanh nghiệp đặt, ≥ 3:1 với `--kb-surface` và `--kb-surface-2` ở cả hai theme (KA1 cho hình), chữ cạnh chấm vẫn là `--kb-text`. "Không màu" là chấm rỗng viền `--kb-line-strong`. Không có đỏ để không lẫn với lỗi và trạng thái nguy hiểm.

## KT · Chữ

- **KT1. Một họ chữ** `--kb-font` cho mọi thứ; phân vai bằng cỡ và độ đậm. `--kb-font-mono` chỉ cho mã: mã đơn, mã vận đơn, mã đăng nhập, mã lỗi (evondevKit T2, T3, T17).
- **KT2. Thang cỡ sáu bậc, không cỡ ngoài thang, không dưới 12px:**

  | Token | Dùng cho |
  |---|---|
  | `--kb-text-xs` 12 | badge, giờ, dòng phụ, chú thích, gợi ý và lỗi dưới ô |
  | `--kb-text-sm` 14 | **mặc định** của admin: dòng danh sách, ô bảng, mô tả, nút, mục menu |
  | `--kb-text-md` 16 | chữ gõ trong ô nhập, tên thẻ, tiêu đề thẻ, tin nhắn chat, câu dẫn ở màn đứng riêng |
  | `--kb-text-lg` 20 | tiêu đề khối, tiêu đề sheet và hộp thoại, tên bản ghi ở trang chi tiết |
  | `--kb-text-xl` 24 | tên màn |
  | `--kb-text-2xl` 30 | ô mã 6 số; số lớn ở trang trình diễn |

  (evondevKit T6, T7, `budgets.md`; `components/list-row.md` về chữ 10px gãy dấu)

  **Ngoại lệ (#232):** từ 768px, tên màn nằm trong thanh đầu trang cao `--kb-h-bar` (KD9) dùng `--kb-text-lg`, để thanh đầu trang, đầu cột điều hướng và đầu side panel cùng một chiều cao. Điện thoại và các màn không có thanh này vẫn dùng `--kb-text-xl`.
- **KT3. Độ đậm bốn bậc:** `--kb-weight-regular` thân chữ; `--kb-weight-medium` nhãn ô, nút, tab, mục menu, giá trị trong khối nhãn–giá trị; `--kb-weight-semibold` tiêu đề màn, khối, thẻ, hộp; `--kb-weight-bold` chỉ chữ "kitbase" và số lớn ở trang trình diễn. Chỉ nạp bốn độ đậm đó (evondevKit T2, T4).
- **KT4. Thứ bậc:** tên màn > tiêu đề khối > tên thẻ > chữ. Tiêu đề một khối lớn hơn chữ lớn nhất trong khối ít nhất một bậc, và đậm hơn mọi thứ bên trong (evondevKit T8).
- **KT5. Không khép chữ dưới `--kb-text-2xl`.** Chữ có dấu chồng hai tầng khép lại thì dính từ. Từ 2xl trở lên được `--kb-tracking-tight` (evondevKit T2, T28).
- **KT6. Dòng chữ:** đoạn 14px chạy từ hai dòng dùng `--kb-leading-relaxed` (dấu dòng dưới không chạm chân chữ dòng trên); tiêu đề và nhãn nút xuống dòng dùng `--kb-leading-tight`; chữ một dòng trong control dùng `--kb-leading`. Tiêu đề cách đoạn mô tả ngay dưới `--kb-space-2` (evondevKit T30).
- **KT7. Đoạn chữ rộng tối đa `--kb-measure`** (≈ 75 ký tự tiếng Việt) và căn trái. Chỉ căn giữa khối ngắn ở màn trạng thái (evondevKit T11, T12).
- **KT8. Không trơ một chữ ở dòng cuối.** Tiêu đề đứng một mình: `text-wrap: balance`; mô tả và chữ đứng cạnh icon hay nút: `text-wrap: pretty`. Kiểm ở 360px (evondevKit T10).
- **KT9. Cắt hay xuống dòng.** Tên trong danh sách dày cắt một dòng (phần tử bọc có `min-width: 0`); tên trong thẻ cho hai dòng rồi mới cắt; mô tả luôn xuống dòng. Thông tin bị cắt phải đọc đủ được ở chỗ khác mà không cần rê chuột (trang chi tiết). Email cắt phần trước `@`, giữ tên miền; tên tệp cắt giữa, giữ đuôi (evondevKit T13, T14, N8, N12).
- **KT10. Nhãn nút được xuống dòng**, không `white-space: nowrap`; nút cao theo chữ (evondevKit T15).
- **KT11. Số và tiền.** Tiền `120.000 ₫`: dấu chấm hàng nghìn, khoảng trắng không ngắt trước `₫`, cả cụm không xuống dòng. Cột số và cột tiền căn phải, tiêu đề cột cũng căn phải. Bộ đếm (đếm ngược, số đang tăng) đặt trong chỗ có bề rộng cố định đủ cho giá trị dài nhất, vì font hiện tại không có chữ số đều bề rộng (Q1). Hàng nhãn–tiền hai đầu: tiền không co, nhãn co và xuống dòng (`ux.md`; evondevKit T16).
- **KT12. Ngày giờ:** ngày `22/10/2026`, giờ `14:30`, giờ Việt Nam. Giờ tương đối ("5 phút trước") chỉ dùng khi mốc tuyệt đối cũng hiện trên màn; nhật ký, lịch sử bản ghi luôn dùng giờ tuyệt đối. Mốc nằm giữa câu viết như câu nói ("lúc 14:30 ngày 22/10/2026") (`ux.md`; `CLAUDE.md` luật 7; evondevKit T16b, có sửa).
- **KT13. Số điện thoại `0901 234 567`; mã bọc `--kb-font-mono`** kể cả khi nằm giữa câu (`ux.md`; evondevKit T17).
- **KT14. Kiểm dấu ở mọi prototype mới:** có ít nhất một chuỗi chứa "Ước lượng tổng đơn hàng", "Ỷ", "ỹ" ở cỡ `xs` và `2xl`, độ đậm 400 và 600, ở cả sáng và tối (`ux.md`; evondevKit T5).
- **KT15. Nhãn nhóm viết hoa bằng CSS**, chữ trong `copy/vi.md` vẫn viết thường; `--kb-text-xs`, `--kb-weight-semibold`, `--kb-tracking-caps`, màu `--kb-text-muted`. Không viết hoa câu hay nút (evondevKit `layouts/app.md`, nhãn nhóm sidebar).

## KV · Chữ trên giao diện

- **KV1. Mọi chữ lấy từ `copy/vi.md`, có khoá.** Chữ mới thêm vào `copy/vi.md` trước khi vẽ; thuật ngữ mới thêm vào bảng thuật ngữ trước khi dùng (`ux.md`; `CLAUDE.md` Ngôn ngữ).
- **KV2. Nút là động từ + đối tượng:** "Gửi lời mời", "Gỡ khỏi doanh nghiệp", "Huỷ lời mời". Nút xác nhận trong hộp lặp đúng động từ của câu hỏi; không "OK", "Đồng ý", "Có" (evondevKit I1, `layouts/overlay.md`).
- **KV3. Câu lỗi nói chuyện gì và làm gì tiếp**, không trùng chữ với nhãn hay placeholder, không bịa ra một luật mà hệ thống không kiểm. Mẫu: "Mã chưa đúng. Bạn còn {n} lần thử." (`ux.md`; evondevKit N6, `layouts/form.md`).
- **KV4. Placeholder chỉ khi nói thêm điều nhãn chưa nói**, thường là ví dụ định dạng ("Ví dụ: Tiệm Bánh Cô Ba"). Không thay nhãn, không chép lại nhãn (evondevKit T25).
- **KV5. Gợi ý khác câu lỗi.** Gợi ý màu `--kb-text-muted`, hiện sẵn từ đầu (giới hạn, định dạng); câu lỗi màu `--kb-danger`, chỉ khi sai. Dưới ô chỉ một dòng: lỗi thay chỗ gợi ý (evondevKit `layouts/form.md`).
- **KV6. Không chữ thừa:** không "Bấm để…", không emoji, không dấu gạch dài trong câu, không badge kiểu quảng cáo. Ô không có giá trị hiện `—` màu `--kb-text-muted`, một ký hiệu cho mọi ô trống (evondevKit T18–T22).
- **KV7. Báo xong việc bằng câu cụ thể có tên đối tượng:** "Đã gửi lời mời tới {email}". Câu dài thì tách hai tầng: việc vừa xong ở trên, chi tiết ở dưới (evondevKit `layouts/overlay.md`, Toast).
- **KV8. Trạng thái thường không cần dấu, chỉ ngoại lệ mới có.** Thành viên đang tham gia không cần badge; lời mời đang chờ thì có. Cùng một câu lặp ở mọi hàng thì ghi một lần ở đầu nhóm (evondevKit N3, `layouts/app.md` trang thành viên).
- **KV9. Chừa chỗ cho chữ dài hơn 20–30%** và vẽ với dữ liệu dài nhất có thể (tên doanh nghiệp 80 ký tự) (`ux.md`).
- **KV10. Không dùng dấu chấm giữa `·` làm dấu ngăn trên giao diện** (product owner, #232 vòng 4; bỏ cách của Twenty `research/twenty-crm.md` "Tên view · 5"). Thay bằng: số đếm là **nhãn số nhỏ** cạnh chữ (pill `--kb-surface-2`, `components/C05.md` vòng 4), trình đọc màn hình đọc "{n} bản ghi"; liệt kê và thông tin phụ nối bằng **dấu phẩy** ("0901 234 567, 14/11/2026"); nhãn với giá trị dùng **dấu hai chấm** ("Hay mua: Bánh kem"); tên kèm ghi chú dùng **ngoặc** ("Lan (đã rời)"); ngày giờ viết liền "15/11/2026 14:30"; hai ý ngang hàng mà không đọc liền được thì là **hai phần tử** cách `--kb-space-*` hoặc hai dòng. Áp dụng cả chữ trong `copy/vi.md`, dữ liệu mẫu và tiêu đề trang prototype; tài liệu (tiêu đề mục, chú thích) không thuộc luật này.

## KS · Khoảng cách, bo góc, kích thước

- **KS1. Khoảng cách theo thang `--kb-space-*`.** Nửa bước `--kb-space-0-5`, `--kb-space-1-5` chỉ dùng bên trong control (badge, khe nhãn–ô). Ngoài thang là giá trị lẻ (evondevKit `budgets.md`, F14).
- **KS2. Nhịp:** lề trang 16 ở điện thoại, 24 từ 768, 32 từ 1280; padding khối 16 ở điện thoại, 20–24 trên máy tính; khoảng giữa các khối 20–24. Trong một nhóm chữ các dòng cách 4, giữa các nhóm 8–12, mép khối không nhỏ hơn khoảng giữa nhóm (evondevKit `budgets.md`, R4, N12).
- **KS3. Bo góc theo vai:**

  | Token | Cho |
  |---|---|
  | `--kb-radius-full` | badge, chip, avatar, ô đếm |
  | `--kb-radius-lg` | khối trong trang (card, danh sách, bảng), sheet, hộp thoại, toast |
  | `--kb-radius-md` | control cao từ 40px (nút, ô nhập, select), khung menu |
  | `--kb-radius-sm` | phần tử cao dưới 40px, mục trong menu, ô biểu tượng nhỏ |

  Bo lồng nhau: bo ngoài = bo trong + khe giữa hai mép (khung menu `md` 10 với khe 4 → mục `sm` 6). Khe lớn hơn bo ngoài thì bỏ công thức, bo theo vai (evondevKit F1, M19).
- **KS4. Chiều cao:** nút, ô nhập, select, mục menu, dòng bấm được cao tối thiểu `--kb-touch`; nút chỉ biểu tượng `--kb-touch` × `--kb-touch`, icon bên trong `--kb-icon-md`. Nút đứng cạnh ô nhập cao bằng ô (`ux.md`; evondevKit `budgets.md`, có sửa).
- **KS5. Lồng khối tối đa hai tầng. Nhiều mục cùng loại là một khối chia đường kẻ**, không mỗi mục một card (ngoại lệ: thẻ kanban); dòng tiêu đề và dòng "xem thêm" nằm trong khối. Không bọc bảng vào card (evondevKit F2, F3, F4).
- **KS6. Đường chia chạm hai mép khối; hai khối có viền đứng sát nhau thì chỉ một bên vẽ đường giáp** (evondevKit F25, F26).
- **KS7. Không số âm cho khoảng cách và vị trí**, trừ vùng chạm nới ra (KS8) và điểm xuất phát của chuyển động; số âm còn lại phải có ghi chú lý do (evondevKit N11).
- **KS8. Hình nhỏ, vùng chạm đủ.** Thứ bấm được có hình nhỏ hơn 44px (nút sao chép, công tắc, link giữa câu) giữ hình, nới vùng chạm tới `--kb-touch` bằng phần tử giả; hai vùng nới không chồng nhau (evondevKit N9, có sửa ngưỡng).
- **KS9. Không viền đứt**, trừ khung kéo thả tệp và cột hay ô rỗng nhận thả (evondevKit F21).

## KI · Icon và ảnh

- **KI1. Một bộ icon: Lucide, nét 2, màu `currentColor`.** Không emoji, không icon tự vẽ (trừ dấu thương hiệu và logo bên thứ ba giữ màu gốc) (evondevKit F15, F16).
- **KI2. Cỡ theo token:** `--kb-icon-sm` cạnh chữ 14px và trong nút, badge; `--kb-icon-md` cho nút chỉ biểu tượng, thanh điều hướng, toast; `--kb-icon-lg` cho ô biểu tượng ở màn trạng thái.
- **KI3. Icon trang trí `aria-hidden`; nút chỉ biểu tượng có `aria-label`** và cao bằng nút chữ cạnh nó (evondevKit F18).
- **KI4. Icon trái trong nút chỉ khi glyph gọi đúng hành động** (thêm, tải xuống, lọc). Nút gửi form, nút trong hộp xác nhận chỉ có chữ (evondevKit I1).
- **KI5. Cùng nhóm không lặp một icon cho mọi mục**; ba mục ba icon y hệt thì bỏ icon (evondevKit F17).
- **KI6. Ảnh theo tỉ lệ token** (`--kb-ratio-product`, `--kb-ratio-cover`), cắt `cover`; ảnh thiếu là khung cùng tỉ lệ nền `--kb-surface-2` với icon, không để khối trống hay vỡ (`ux.md`).
- **KI7. Avatar thiếu ảnh là chữ cái đầu của tên đã lưu** (không bao giờ "?"; chưa có tên thì chữ đầu email); cùng một người thì cùng một hình ở mọi chỗ. Cỡ `--kb-avatar-sm` trong dòng danh sách, `--kb-avatar-md` ở đầu trang chi tiết, `--kb-avatar-xs` trong chip bản ghi (KP12) (evondevKit `components/avatar.md`).
- **KI8. Một khái niệm một icon, tra từ điển `components/icons.md`.** Liên hệ, Công việc, Thành viên, Ứng dụng, Nhật ký, Hoàn tác… mỗi thứ có đúng một icon Lucide ở mọi màn, và một icon không mang hai khái niệm. Khái niệm chưa có trong từ điển thì thêm vào từ điển trước rồi mới vẽ. Icon của module do manifest chọn trong từ điển, không tự vẽ (Twenty T6; KI1, KI5, KD7).

## KD · Đồng nhất

Admin sinh từ manifest, nên đồng nhất không phải chuyện gu: một mẫu lệch là lệch ở mọi module.

- **KD1. Hợp đồng nguyên tố trước màn đầu tiên.** Mỗi epic liệt kê trong `components/<mã>.md` các nguyên tố dùng tới: nút, badge, ô nhập, khối, dòng, sheet/hộp thoại, màn rỗng. Chỉ dùng nguyên tố đã đặc tả; nguyên tố mới đặc tả đủ trạng thái trước khi vẽ (evondevKit D1; `ux.md`).
- **KD2. Một bảng trạng thái cho cả app.** Mỗi trạng thái có một tông (KM5), một icon, một khoá chữ; kit khai trạng thái theo tông của lõi, không chọn màu riêng. Cùng trạng thái thì cùng hình ở danh sách, bảng, kanban, chi tiết, thẻ bản nháp và chat (evondevKit D2).
- **KD3. Tạo và sửa dùng cùng một form**, chỉ khác tiêu đề và chữ nút (evondevKit D3). **Từ 768px (#232):** sửa bản ghi đã có là sửa trên ô ở bảng, side panel và trang đầy đủ (KP15), không mở form; form chỉ còn cho tạo mới. Dưới 768px tạo và sửa vẫn dùng chung form.
- **KD4. Xoá:** lấy lại được thì làm ngay và toast có Hoàn tác; không lấy lại được thì hộp xác nhận có tên đối tượng và hậu quả; xoá cả doanh nghiệp thì phải gõ lại tên, so khớp sau khi chuẩn hoá NFC (evondevKit D3, `layouts/overlay.md`).
- **KD5. Bốn dạng nút, không thêm:**

  | Dạng | Hình | Dùng |
  |---|---|---|
  | Chính | nền `--kb-primary`, chữ `--kb-on-primary`, rê `--kb-primary-hover` | việc chính duy nhất của một khu |
  | Viền (mặc định) | nền `--kb-surface`, viền `--kb-line-strong`, chữ `--kb-text`, rê `--kb-hover` | mọi nút khác |
  | Ghost | không nền, chữ `--kb-primary` hoặc `--kb-text`, rê `--kb-hover` | việc phụ nằm trong hàng, lối phụ ở màn trạng thái |
  | Nguy hiểm | nền `--kb-danger-soft`, chữ và icon `--kb-danger`, rê `--kb-danger-soft-hover`; không đỏ đặc, không viền đỏ | việc nguy hiểm đứng riêng (KO5) |

  Cộng nút chỉ biểu tượng (ghost hoặc viền). Cần cỡ khác thì đổi kích thước, không đẻ dạng mới (evondevKit I1, I4, I6, `components/button.md`).
- **KD6. Đặt tên vùng khung và dùng đúng tên đó** trong flow, issue, đặc tả: thanh trên, thanh dưới, cột điều hướng, vùng nội dung, sheet, hộp thoại, toast (evondevKit D6).
- **KD7. Nội dung lặp ở nhiều chỗ là một component**, cùng cỡ chữ ở mọi chỗ đặt và mọi điểm ngắt (evondevKit D8).
- **KD9. Các thanh đứng cạnh nhau cùng chiều cao.** Đầu cột điều hướng, thanh đầu trang, thanh chế độ xem và đầu side panel đều cao tối thiểu `--kb-h-bar`; đầu bảng thẳng cột với thân. Nội dung trong thanh dài hơn (tên bản ghi hai dòng) thì thanh cao theo, không cắt chữ (#232; Twenty T7).
- **KD8. Màu chính phải thật sự xuất hiện** ở nút chính hoặc mục đang chọn của mỗi màn; màn không có chỗ nào dùng màu chính là màn chưa quyết định (evondevKit D5).

## KP · Mẫu admin sinh từ manifest

- **KP0. Mỗi kiểu trường có một cách hiện cố định:**

  | Kiểu trường | Danh sách / bảng | Chi tiết | Form |
  |---|---|---|---|
  | chữ ngắn | một dòng, cắt (KT9) | giá trị đủ, xuống dòng | ô nhập |
  | chữ dài | ẩn hoặc một dòng phụ | đoạn ≤ `--kb-measure` | ô nhiều dòng tự cao |
  | số, tiền | căn phải (KT11) | căn trái trong khối nhãn–giá trị | ô số, bàn phím số |
  | ngày, giờ | `22/10/2026`, `14:30` | như danh sách | ô chọn ngày |
  | lựa chọn có trạng thái | badge (KM8) | badge | radio (≤ 5) hoặc select |
  | liên kết bản ghi khác (`ref`) | chip bản ghi tĩnh, cả dòng mở bản ghi (KP12) | chip bản ghi bấm được, mở bản ghi đích (KP12) | ô chọn có tìm; giá trị đã chọn hiện chip tĩnh |
  | thành viên (`member`) | chip thành viên tĩnh (KP12) | chip thành viên tĩnh; người đã rời kèm "đã rời" | ô chọn có tìm; giá trị đã chọn hiện chip tĩnh |
  | ảnh | ô vuông nhỏ theo tỉ lệ | ảnh theo tỉ lệ | khu tải ảnh |
  | điện thoại, email | một dòng | link `tel:`, `mailto:` + nút sao chép cạnh giá trị | ô có `type`, `inputmode` đúng |
  | trống | `—` | `—` | ô trống |
- **KP1. Danh sách:** dưới 768px là dòng hai tầng (tên + một dòng phụ bên trái; badge trạng thái và số chính bên phải), không bảng cuộn ngang. Từ 768px là **bảng lưới** (KP2): hiện mọi cột manifest khai cho view, cột tên và ô chọn dính trái, bảng cuộn ngang **bên trong khung bảng** khi tổng độ rộng cột lớn hơn chỗ có; trang không bao giờ cuộn ngang (KR1). *Thay luật cũ (#232):* bỏ "ẩn cột phụ trước khi phải cuộn" và "tối đa khoảng 6 cột" ở khổ từ 768px, vì người dùng tự chỉnh độ rộng cột (evondevKit `layouts/app.md` Bảng dữ liệu, R9).
- **KP2. Bảng lưới (từ 768px):** kẻ ô cả hai chiều bằng `--kb-line`, bảng sát mép tấm nội dung (không bọc card, KS5). Mỗi ô cao `--kb-touch`, một dòng, cắt cuối (KT9); ô trống `—`; số căn phải; trạng thái là badge; `ref`/`member` là chip tĩnh. Đầu cột dính trên, có icon kiểu trường (`components/icons.md` mục Kiểu trường) + nhãn `--kb-text-xs` `--kb-weight-medium` `--kb-text-muted`. Rê dòng `--kb-hover`; rê ô bấm được trong dòng đang rê `--kb-pressed` (KM13). Độ rộng cột mặc định `--kb-col-default`, cột tên `--kb-col-name`, kéo trong khoảng `--kb-col-min`–`--kb-col-max` ở mép phải đầu cột (vùng kéo `--kb-touch`), hoặc focus vào tay kéo rồi dùng ←/→; độ rộng lưu ở trình duyệt theo người, doanh nghiệp, ứng dụng và chế độ xem (ADR-024 §4). Cột trống bên phải lấp phần còn lại. *Thay luật cũ (#232):* thêm kẻ dọc, icon đầu cột, kéo độ rộng; giữ mọi phần còn lại (evondevKit `layouts/app.md`, I10; Twenty `research/twenty-crm.md` 2.1).
- **KP3. Thao tác trên dòng:** 1–2 việc thì hiện thẳng; từ 3 việc hoặc có việc nguy hiểm thì gom vào nút "…" mở menu (điện thoại: sheet), việc nguy hiểm cuối menu sau đường kẻ. Không ẩn nút chờ rê chuột (evondevKit I11).
- **KP4. Lọc và tìm:** dưới 768px: tab trạng thái (chọn một) ở đầu danh sách; điện thoại không vừa một hàng thì thành nút chọn trạng thái có nhãn; trường tự thêm vào bằng một chip **Lọc** cùng hàng. Chip lọc cuộn ngang, không xuống dòng lẻ. Có lọc đang bật thì có lối xoá lọc ở cuối hàng và trong câu rỗng do lọc (evondevKit R6, R10, `layouts/app.md`, `components/small-controls.md`). **Từ 768px (#232, ADR-024 §5 mức A):** một **thanh chế độ xem** cao `--kb-h-bar` trên bảng: nút chế độ xem ("Tất cả" + nhãn số 28 (KV10) + mũi tên, mở menu "Tất cả" và các bộ lọc có tên module đã khai; chỉ có "Tất cả" thì là chữ, không phải nút), ô tìm (icon kính lúp, chữ gợi ý là nhãn, có `aria-label` cùng chữ: cố ý khác KV4 theo quy ước ô tìm), một nút Lọc chung cho bộ lọc của module (gồm trạng thái) và trường tự thêm, không xếp mỗi bộ lọc thành nút rời (chọn trường rồi chọn giá trị; quyết định trên #272), nút Sắp xếp (trường trong `sorts` và trường tự thêm theo KP17, tăng/giảm dần), nút Làm mới danh sách. Không có lưu chế độ xem riêng. Điều kiện đang bật hiện thành hàng chip ngay dưới, mỗi chip bấm là bỏ điều kiện đó, cuối hàng "Xoá tìm và lọc". Nút Lọc/Sắp xếp chỉ hiện khi view khai ít nhất một trường lọc/sắp hoặc có trường tự thêm dùng được cho việc đó.
- **KP5. Danh sách dài:** quá 25 dòng thì phân trang hoặc tải thêm; có tổng thì hiện tổng, không có thì không bịa (evondevKit I16).
- **KP6. Form:** một cột, nhãn trên ô; từ 8 trường thì chia nhóm có tiêu đề; nút chính cuối form, điện thoại có thanh nút dính đáy khi form dài hơn một màn; lỗi tại chỗ, bấm gửi mà sai thì đưa con trỏ tới ô sai đầu tiên; banner chỉ cho lỗi không gắn ô nào (mất mạng, hết phiên) (evondevKit `layouts/form.md`; nhóm KF).
- **KP7. Chi tiết bản ghi:** đầu trang là tên (`--kb-text-lg` `--kb-weight-semibold`), badge trạng thái, tối đa một nút chính, việc còn lại vào "…". Thân là khối nhãn–giá trị (nhãn `--kb-text-muted`, giá trị `--kb-weight-medium`; điện thoại nhãn trên giá trị dưới). Tab đầu là bản ghi con chính, có số đếm; tab dòng chảy (nhật ký) không số. Bản ghi khác nhắc tới là chip bản ghi (KP12; trước đây là link, đổi theo Twenty T5). Đầu trang chứa lệnh, thân chứa trường (KP13). Việc gắn với một giá trị (gọi, sao chép) nằm cạnh giá trị đó (evondevKit `layouts/app.md` Trang chi tiết bản ghi, `components/description-list.md`).
- **KP8. Nhật ký và lịch sử:** mới nhất ở trên; mỗi dòng một vòng icon theo tông, việc thường ngày để trung tính, chỉ mốc kết thúc của chính bản ghi mới xanh; mỗi dòng ghi ai làm và giờ tuyệt đối; dòng do agent có link về chat và Hoàn tác khi còn được (KN6, KN7). Dài thì hiện khoảng 10 dòng rồi nút xem thêm nối tiếp tại chỗ (evondevKit `components/timeline.md`).
- **KP9. Kanban:** cột là trạng thái, đầu cột icon + tên + số (không tô nền cột); thẻ là card, padding 16, khe 12; điện thoại mỗi cột rộng gần hết màn, cuộn ngang có hít; đổi cột được cả bằng kéo thả lẫn bằng menu "…" trên thẻ; cột rỗng viền đứt không nền (evondevKit `layouts/app.md` Bảng kanban, `components/empty-state.md`, N9).
- **KP10. Cài đặt:** mỗi mục là một khối chia kẻ; máy tính nhãn trái điều khiển phải, điện thoại nhãn trên. Công tắc có hiệu lực ngay; ô chữ có nút lưu của đúng khối đó, không có nút lưu chung cả trang. Vùng nguy hiểm ở cuối (evondevKit `layouts/app.md` Trang cài đặt, `components/choice-controls.md`).
- **KP11. Không tìm thấy, chưa có quyền, lỗi máy chủ:** nằm trong khung app (thanh điều hướng còn), khối căn giữa không card, tiêu đề `--kb-weight-semibold` không đỏ, một câu vì sao, một nút đưa về chỗ hợp lý (danh sách của loại bản ghi đó) (evondevKit `layouts/app.md` Trang lỗi).
- **KP12. Bản ghi hay thành viên được nhắc tới là chip**, không phải chữ đậm, chữ link trần hay "@tên". Chip = ô chữ cái đầu + tên, cùng một hình ở danh sách, bảng, thẻ kanban, chi tiết, ô chọn và kết quả chọn (KD7). Thành viên: ô tròn (giống avatar KI7). Bản ghi: ô vuông bo nhỏ, để không lẫn với người trong doanh nghiệp. Chip **bấm được chỉ khi nó là thứ bấm được duy nhất ở chỗ đó**: ở chi tiết, chip bản ghi mở bản ghi đích, chữ màu link (KM3); trong dòng danh sách và thẻ kanban cả dòng đã mở bản ghi nên chip tĩnh, chữ thường. Không đọc được đích thì không có chip: chữ `admin.no_access` màu `--kb-text-muted`. Đặc tả ở `components/C05.md` (Twenty T5).
- **KP14. Side panel xem nhanh (từ 768px, #232, ADR-024 §6).** Bấm ô tên (hoặc Enter trên ô tên) mở bản ghi ở tấm bên phải rộng `--kb-w-panel`, bảng vẫn còn bên trái. Từ 1280px panel đứng cạnh bảng; 768–1279px panel là lớp nổi bám mép phải, `--kb-shadow-modal`, không lớp phủ, bảng sau lưng vẫn dùng được. Đầu panel (cao `--kb-h-bar`): dấu bản ghi, tên (h2, cho xuống dòng), nút "Mở trang đầy đủ" (`maximize-2`) và nút ✕ "Đóng xem nhanh" (KC4: luôn có ✕). Thân là các trường của view chi tiết, mỗi trường một hàng icon + nhãn trái, giá trị phải, sửa trên ô được (KP15), rồi khối bản ghi liên quan. Đóng bằng ✕ hoặc Esc; focus trả về ô tên của dòng đó (KO9). Panel có ô nhập nên không đóng khi bấm ra ngoài (KO6). Không có quyền xem chi tiết thì ô tên không mở gì. Dưới 768px không có panel: bấm dòng mở trang chi tiết như C05.
- **KP15. Sửa ngay trên ô (từ 768px, #232, ADR-024 §1–§2).** Ô sửa được do admin tự suy ra (có form sửa cùng truy vấn, có quyền lệnh, cột không chỉ đọc, lệnh có hoàn tác); ô khác chỉ đọc và không có nền rê. Bấm ô, Enter hoặc F2 mở **ô sửa** đè đúng chỗ ô (chữ, số điện thoại, email, ngày) hoặc menu bám dưới ô (trạng thái, `ref`, `member`); gõ một ký tự trên ô chữ thì mở ô sửa với ký tự đó. Ô tên mở xem nhanh khi bấm; sửa tên bằng F2 hoặc trong panel. Enter, Tab (sang ô kề) hoặc bấm ra ngoài là lưu; Esc là bỏ. Mỗi lần xác nhận một ô là một lệnh, lưu ngay, toast có Hoàn tác (KN6). Trong lúc gửi ô hiện giá trị mới kèm "Đang lưu…" và khoá riêng ô đó. Lỗi biết trước (thiếu tên, sai định dạng) hiện ngay dưới ô sửa, không gửi; lỗi từ máy chủ (mất mạng, trùng số điện thoại) giữ nguyên giá trị đã gõ, ô có dấu "Chưa lưu" và ô sửa mở lại kèm câu lỗi; hết phiên là banner. Ô trạng thái chỉ liệt kê các chuyển hợp lệ đi ra từ trạng thái hiện tại. Sau khi lưu, **dòng đứng yên tại chỗ** (KC5): dòng không còn khớp bộ lọc có chữ "Ngoài bộ lọc" cạnh tên, và một dải thông tin trung tính dưới thanh chế độ xem nói danh sách đã lệch, có nút Làm mới danh sách; số đếm và thứ tự chỉ cập nhật khi làm mới. Hai người sửa cùng ô thì người lưu sau thắng, không hỏi lại (ADR-024 §1). *Thay luật cũ (#232):* C05 Q4 "chỉ sửa bằng form trang riêng" chỉ còn áp dưới 768px.
- **KP16. Đã bỏ (#232 vòng 4: product owner bỏ ô chọn đầu dòng và mọi lệnh hàng loạt).** ~~Ô chọn đầu dòng chỉ có khi có việc hàng loạt.~~ Cột ô chọn (rộng `--kb-touch`, dính trái) chỉ hiện khi view có ít nhất một lệnh chạy được trên nhiều dòng và actor có quyền; chọn dòng thì dòng nền `--kb-primary-soft` (control đang bật, KM3), thay hàng chip bằng thanh "Đã chọn n" + lệnh hàng loạt + "Bỏ chọn tất cả". Ô chọn ở đầu cột chọn mọi dòng đang hiện, có trạng thái chọn một phần. Không có lệnh hàng loạt thì không có cột ô chọn (Twenty `research/twenty-crm.md` 4.9: ẩn thứ không có gì để làm). Lệnh hàng loạt chưa có ADR: prototype #232 minh hoạ "Đổi trạng thái n bản ghi" cho Công việc, chờ PM/Tech Lead.
- **KP17. Trường tự thêm và cột (từ 768px, #232 vòng 2, ADR-021).** *Thêm trường* là việc của Chủ (`platform.manage_custom_fields`): ô **+** rộng `--kb-touch` cuối hàng tiêu đề, trong lưới phím (hàng tiêu đề là một hàng của lưới, End tới ô +). Hai bước: chọn kiểu (9 kiểu, icon + tên + một dòng giải thích) rồi form nổi: tên, lựa chọn (nếu kiểu Lựa chọn), câu hỏi dữ liệu cá nhân luôn hiện (chọn sẵn Có cho số điện thoại, email; Không cho kiểu khác), "n/30". Kiểu không đổi sau khi tạo; trường và lựa chọn không xoá, chỉ lưu trữ/ẩn, có Hoàn tác và Khôi phục (KO8, không hỏi lại). Trường tự thêm đứng sau trường có sẵn ở form, side panel, chi tiết; hiện và sửa đúng một cách theo kiểu (KP0, bảng "Hiện và sửa theo kiểu" ở `flows/C05.md` vòng 2). Số và tiền căn phải, chữ số đều; Có/Không đổi bằng một lần bấm, lưu ngay, có Hoàn tác. Dấu dữ liệu cá nhân chỉ hiện ở trang Trường dữ liệu (icon `shield` + chữ), trên bảng và panel chỉ có ở nhãn cho trình đọc màn hình. *Tiêu đề cột* bấm được khi có việc: sắp (cột trong `sorts`), Ẩn cột, và với trường tự thêm: Sửa trường, Lưu trữ trường. *Menu Cột* (mọi vai) bật tắt và kéo thứ tự cột, cột tên luôn đầu và luôn hiện; lưu ở trình duyệt theo người + doanh nghiệp + module, không đổi dữ liệu và không đổi `position`. *Trang Trường dữ liệu* (từ "…" của trang danh sách) là nơi quản lý đầy đủ ở mọi khổ và là nơi duy nhất dưới 768px. 768–1023px: nút Lọc, Sắp xếp, Cột chỉ còn icon, tên vẫn là nhãn cho trình đọc màn hình. *Vòng 3:* 14 kiểu, tên tiếng Anh (Text, Long text, Number, Currency, Boolean, Date, Date and Time, Select, Multi-select, Phone, Email, Link, Rating, Relation), không có dòng giải thích; danh sách kiểu có ô tìm. Chọn nhiều (Multi-select, Relation nhiều) là lớp nổi bật tắt, lưu một lần. Relation hiện chip (KP12), chip mở xem nhanh bản ghi đích ở panel, chi tiết, điện thoại. Link hiện tên miền, mở tab mới, luôn có thêm một nút mở dùng được bằng bàn phím. Rating là sao đặc `--kb-text` / sao rỗng `--kb-line-strong`, mỗi sao chạm được 44px ở form. *Vòng 4 (ADR-025):* Number 0–4 chữ số thập phân. Mọi trường tự thêm lọc được theo bảng của ADR-025 (danh sách chọn nhiều + Trống; Có/Không; Bằng… / Trống / Có giá trị; chỉ Trống / Có giá trị); sắp được mọi trường tự thêm trừ Long text, Multi-select, Relation, Phone, Email, Link, ô trống xếp cuối (`flows/C05.md` T29–T30).
- **KP18. Chuyển doanh nghiệp và thanh bên nhiều module (#232 vòng 2, ADR-016).** Đầu thanh bên là nút doanh nghiệp: ô chữ cái + tên + dòng "bộ {kit}" `--kb-text-xs` màu `--kb-text-muted` + `chevrons-up-down`; cao bằng thanh đầu trang (KD9). Danh sách doanh nghiệp là listbox (KO11), mỗi mục kèm kit, mục đang mở có ✓, **Tạo doanh nghiệp mới** ở cuối. Mỗi doanh nghiệp một kit nên thanh bên không nhóm theo kit: Trang chính, module của kit theo thứ tự manifest, gạch ngăn, Ứng dụng, Thành viên, Nhật ký, Cài đặt; không thu gọn khi ≤ 12 module, thanh bên tự cuộn. Đổi doanh nghiệp giữ module đang xem nếu kit mới có, không thì về module đầu; bỏ tìm, lọc, panel.
- **KP13. Lệnh ở đầu trang, trường ở thân.** Lệnh là việc làm (Sửa, Đổi trạng thái, Gửi…): nằm ở đầu trang chi tiết, một lệnh chính (KC3), còn lại vào nút "…"; không còn lệnh nào cho "…" thì không có nút "…". Trường là dữ liệu (Trạng thái, Người phụ trách): nằm ở thân, kể cả khi có một lệnh ghi vào trường đó. Lệnh lấy từ những gì màn được khai và actor có quyền; lệnh actor không làm được thì ẩn (KTT10), không làm mờ. Việc gắn với một giá trị (gọi, sao chép) vẫn nằm cạnh giá trị đó (KP7) (Twenty T2).

## KTT · Trạng thái và tương tác

- **KTT1. Đủ trạng thái.** Màn: có dữ liệu, đang tải, rỗng, rỗng do lọc, lỗi, không đủ quyền, ca biên. Component: mặc định, rê, focus, nhấn, vô hiệu, đang tải, rỗng, lỗi. Prototype có cách xem từng cái (`ux.md`; evondevKit N2, I19).
- **KTT2. Bấm được thì có phản hồi rê và nhấn thấy được; không bấm được thì không có nền rê.** Nền rê, vùng bấm và con trỏ nằm trên cùng một phần tử, rộng hết hàng (evondevKit I9, I29).
- **KTT3. Rê, focus, chọn chỉ đổi màu**: không phóng to, không nhấc lên, không thêm bóng (evondevKit I12, F22).
- **KTT4. Vòng focus luôn thấy khi dùng phím:** viền ngoài `--kb-focus-width` màu `--kb-focus`, cách `--kb-focus-offset`, qua `:focus-visible`. Ô nhập đang gõ thì đổi viền sang `--kb-focus` cả khi chạm. Trong menu, mục đang trỏ tô `--kb-hover`, chỉ một mục sáng tại một lúc (`ux.md`; evondevKit I13 phần menu và ô nhập).
- **KTT5. Đang chọn khác đang rê, và không đổi độ đậm chữ.** Tab, mục điều hướng giữ một độ đậm ở mọi trạng thái; đang chọn khác bằng màu, nền hoặc vạch, để hàng không xô ngang (evondevKit N1, I15).
- **KTT6. Đang tải theo đúng ca** (evondevKit `components/loading.md`):

  | Ca | Hình |
  |---|---|
  | Tải lần đầu qua mạng | khung chờ đúng hình nội dung, vệt `--kb-skeleton`; chờ 300ms mới hiện, đã hiện thì giữ ít nhất 500ms |
  | Đổi lọc, đổi trang, đổi tab | giữ dữ liệu cũ, thanh mảnh màu chính ở mép trên khối |
  | Bấm nút gửi, lưu | spinner thay chỗ icon hoặc đè giữa nút, nút giữ bề rộng, chặn bấm lần hai. Nút rộng hết hàng được đổi chữ ("Đang gửi…") vì bề rộng không đổi |
  | Việc chạy lâu (nhập, xuất) | chạy nền, có tiến độ bằng số, xong báo toast |

  Không spinner giữa màn thay cho cả trang; không hiện câu rỗng khi chưa biết rỗng hay không.
- **KTT7. Việc nhỏ của chính người dùng đổi ngay trên màn** (bật tắt, chuyển cột kanban), không spinner; lỗi thì trả về như cũ và toast lỗi có Thử lại (evondevKit `components/loading.md`).
- **KTT8. Rỗng:** màn chính của một module rỗng thì nói bước tiếp theo và đưa 1–3 câu gợi ý để chat với agent, bấm là mở chat có sẵn câu đó, cộng nút làm tay nếu story có. Khối hay tab rỗng trong một màn thì một dòng chữ `--kb-text-muted`, không hình. Rỗng do lọc thì nói đúng điều đang lọc và có lối xoá lọc (`ux.md` nguyên tắc 5; evondevKit `components/empty-state.md`, N6).
- **KTT9. Lỗi tải:** chưa có gì trên màn thì khối hai tầng (chuyện gì, chữ `--kb-danger` `--kb-weight-medium`; vì sao, `--kb-text-muted`) và nút viền Thử lại; đã có dữ liệu thì giữ dữ liệu, toast lỗi có Thử lại. Khối rỗng và khối lỗi cùng chiều cao (evondevKit `components/empty-state.md`).
- **KTT10. Không đủ quyền:** việc không được làm thì ẩn; người mở thẳng đường dẫn thì gặp màn "chưa có quyền" trong khung app, nói ai làm được (`workspace.forbidden.*`) (evondevKit `layouts/app.md` 403).
- **KTT11. Vô hiệu phải nói vì sao** bằng một câu ngay cạnh, không chỉ làm mờ. Nút phụ không được trông như vô hiệu (evondevKit I8, N6).
- **KTT12. Gỡ phần tử đang có focus thì chuyển focus** sang phần tử cùng loại kế tiếp, hết thì lên tiêu đề khối; không để rơi về đầu trang (evondevKit I31).
- **KTT13. Mở/đóng tại chỗ trượt** bằng `grid-template-rows` 0fr ↔ 1fr trong `--kb-duration-slow`; phần đang đóng có `inert`; không `<details>` (evondevKit I30).

## KF · Form

- **KF1. Nhãn luôn hiện, nằm trên ô, gắn với ô** (`for`/`id`, bấm chữ là vào ô) (evondevKit I26).
- **KF2. Ô nhập:** nền `--kb-surface`, viền `--kb-line-strong`, bo `--kb-radius-md`, cao `--kb-touch`, chữ gõ `--kb-text-md` (điện thoại không tự phóng to); ô chỉ đọc nền `--kb-surface-2` (evondevKit R8, `components/input.md`).
- **KF3. Ô sai:** viền `--kb-danger` và câu lỗi có icon ngay dưới, nối bằng `aria-invalid` và `aria-describedby`. Dòng dưới ô giữ chỗ để form không nhảy khi lỗi hiện hay mất (evondevKit `layouts/form.md`, N1).
- **KF4. Đánh dấu bắt buộc theo tỉ lệ:** đa số bắt buộc thì ghi chữ "không bắt buộc" cạnh nhãn ô tuỳ chọn; đa số tuỳ chọn thì `*` màu `--kb-danger` sau nhãn, kèm chú thích đầu form (evondevKit `layouts/form.md`, M9).
- **KF5. Khai báo đúng `type`, `inputmode`, `autocomplete`** (email, số, `tel`, `one-time-code`); không tắt tự điền của trình duyệt (evondevKit I28).
- **KF6. Ô có giới hạn ký tự:** gợi ý nói giới hạn từ đầu; bộ đếm hiện khi gõ tới khoảng 80%; không dùng `maxlength` cắt mất chữ dán vào, cho gõ quá rồi báo lỗi (evondevKit `layouts/form.md`).
- **KF7. Nhóm radio** có sẵn một lựa chọn và có `legend`; điện thoại mỗi lựa chọn là một dòng cao tối thiểu `--kb-touch`, bấm cả dòng; lựa chọn có hệ quả khác nhau thì dùng card chọn có một câu mô tả (C01: chọn vai trò) (evondevKit `components/choice-controls.md`).
- **KF8. Checkbox, radio 20px; công tắc 24 × 44**, vùng chạm nới (KS8). Công tắc là có hiệu lực ngay; cần bấm Lưu mới có hiệu lực thì dùng checkbox (evondevKit `components/choice-controls.md`).
- **KF9. Chọn một trong danh sách:** dưới 8 lựa chọn trên điện thoại thì sheet chọn hoặc `select` gốc đã tô; lựa chọn có mô tả thì mỗi dòng hai tầng; từ 8 lựa chọn thì có ô tìm (evondevKit `components/choice-controls.md`).
- **KF10. Màn chỉ có một việc là gõ** (đăng nhập, nhập mã, tạo doanh nghiệp) mở ra là con trỏ đã nằm ở ô đầu (evondevKit `layouts/form.md`).
- **KF11. Gửi form:** chặn bấm hai lần; đang gửi theo KTT6; sai thì đưa con trỏ tới ô sai đầu tiên; đúng thì bước sau hiện đúng dữ liệu vừa gõ (evondevKit `layouts/form.md`).

## KO · Lớp nổi

- **KO1. Điện thoại dùng sheet, máy tính dùng lớp nổi tại chỗ.** Điện thoại: menu thao tác, hộp xác nhận, form ngắn là sheet trượt từ đáy (bo `--kb-radius-lg` hai góc trên, có tay nắm, chừa vùng an toàn). Máy tính: menu bám dưới nút đã bấm, hộp thoại giữa màn rộng `--kb-w-dialog` (`components/C01.md`).
- **KO2. Khung:** menu, popover, toast dùng nền `--kb-surface-overlay`, viền `--kb-line`, `--kb-shadow-pop`; sheet và hộp thoại dùng nền `--kb-surface`, `--kb-shadow-modal`. Lớp phủ phía sau `--kb-scrim`. Lớp chồng theo `--kb-z-*` (evondevKit `layouts/overlay.md`, M15).
- **KO3. Menu:** mục cao tối thiểu `--kb-touch`, khung bo `--kb-radius-md` khe 4px, mục bo `--kb-radius-sm`, các mục cách nhau 4px; việc nguy hiểm ở cuối sau đường kẻ, chữ và icon `--kb-danger` hiện sẵn (điện thoại không có rê chuột); gần mép màn thì lật; quá 8 mục thì thêm ô tìm (evondevKit `layouts/overlay.md` Dropdown, I4, có sửa).
- **KO4. Hộp xác nhận:** tiêu đề là câu hỏi có tên đối tượng; thân nói hậu quả cụ thể, tên đối tượng không bị cắt; nút xác nhận lặp động từ của câu hỏi; nút còn lại là "Để sau"; mở ra thì focus ở nút an toàn; điện thoại hai nút xếp dọc rộng hết, nút xác nhận ở trên (evondevKit `layouts/overlay.md` Hộp xác nhận).
- **KO5. Việc nguy hiểm là việc trả lời "có" ở một trong ba câu:** mất dữ liệu? kết thúc một thứ đang chạy? cắt quyền của ai đó? "Lấy lại được" không làm việc đó hết nguy hiểm. Ví dụ C01: gỡ thành viên, huỷ lời mời, đăng xuất, đăng xuất mọi thiết bị là nguy hiểm; đổi vai trò, gửi lại lời mời thì không (đổi vai trò làm ngay và báo bằng toast). Việc nguy hiểm dùng nút dạng nguy hiểm (KD5) và hộp xác nhận (evondevKit I4).
  - **Ngoại lệ đã duyệt: việc nguy hiểm là bước đi tiếp duy nhất của một luồng người dùng tự mở thì dùng nút chính.** Ví dụ C01 màn D3: mở lời mời bằng tài khoản khác, nút "Đăng xuất và đổi tài khoản" là nút chính. Người dùng đã chọn đi tiếp khi bấm link mời; tô đỏ làm họ ngại bước duy nhất đưa họ tới đích. Chỉ áp khi màn không còn việc chính nào khác; đăng xuất trong menu tài khoản vẫn là dạng nguy hiểm.
- **KO6. Lớp nổi có ô nhập không đóng khi bấm ra ngoài**; lớp chỉ để đọc hay chọn thì đóng được. Luôn còn đường đóng cố ý: nút, Esc, vuốt xuống (evondevKit I20, I21). **Ngoại lệ (#232):** ô sửa trên ô (KP15) bấm ra ngoài là **lưu**, không phải bỏ, nên chữ đã gõ không mất; giá trị sai thì ô sửa ở lại kèm lỗi.
- **KO7. Toast:** điện thoại ở đỉnh màn, máy tính ở đáy giữa, chọn một chỗ dùng suốt; nền `--kb-surface-overlay` (KO2), icon màu theo nghĩa; báo xong việc tự tắt sau khoảng 4 giây, có Hoàn tác thì lâu hơn và dừng đếm khi chạm; toast lỗi không tự tắt, có Thử lại; vùng `aria-live` có sẵn từ lúc tải trang; tối đa 3 toast (evondevKit `layouts/overlay.md` Toast).
- **KO8. Chuyển động nói vật đến từ đâu** (evondevKit `layouts/overlay.md` Chuyển động):

  | Khối | Vào | Ra |
  |---|---|---|
  | Sheet, cột điều hướng trượt | chỉ dịch chuyển, `--kb-duration-sheet-in`, `--kb-ease-sheet` | `--kb-duration-sheet-out`, cùng đường cong |
  | Menu, popover, hộp thoại | mờ dần + phóng từ 95%, `--kb-duration-base`, `--kb-ease-out` | `--kb-duration-fast`, `--kb-ease-in` |
  | Toast | trượt cả chiều cao toast từ mép gần nhất, `--kb-duration-toast` | `--kb-duration-slow` |
  | Lớp phủ | cùng thời lượng với khối đi kèm | như vào |

  Ra nhanh hơn vào. Chỉ animate `transform` và `opacity`. Không nảy, không chuyển động khi tải trang. Bật giảm chuyển động thì chỉ còn mờ dần (KA5).
- **KO9. Mở lớp nổi khoá cuộn trang; đóng thì trả focus về nút đã mở** (hoặc theo KTT12 nếu nút đó đã mất) (evondevKit I23).
- **KO10. Không chồng hai sheet.** Bước tiếp theo trong sheet thì thay nội dung sheet và có nút lùi; không dùng hộp thoại chỉ để thông báo (dùng toast) (evondevKit `layouts/overlay.md` Menu con, Hộp xác nhận).
- **KO11. Danh sách lựa chọn mở ra là chọn được ngay.** Menu và danh sách trong ô chọn: mục đầu (hoặc kết quả tìm đầu) được trỏ sẵn bằng nền `--kb-hover` (KTT4), phím lên/xuống dời mục trỏ, Enter chọn mục đang trỏ; có ô tìm thì con trỏ gõ vẫn ở ô tìm, gõ lại thì mục trỏ về kết quả đầu. Chạm thì chọn đúng dòng chạm. Danh sách phải cuộn thì chiều cao dừng ở giữa một dòng (menu bám nút: khoảng 5,5 mục) để dòng bị cắt báo còn nữa. Menu chọn một thì đóng sau khi chọn (Twenty T8; KO3, KF9).

## KR · Responsive

- **KR1. Vẽ ở 360px trước; kiểm ở 360, 768, 1280. Trang không bao giờ cuộn ngang** (phần tử flex, grid chứa nội dung động có `min-width: 0`; cột viết `minmax(0, 1fr)`) (`ux.md`; evondevKit R1, R2, T13).
- **KR2. Lưới một cột ở điện thoại**, thêm cột ở 768 và 1280; số cột lẻ thì đi thẳng từ 1 lên số đó (evondevKit R2, R3).
- **KR3. Không phần tử rớt hàng lẻ.** Cụm nút giữ một hàng, không được thì mỗi nút một hàng rộng hết (evondevKit R3).
- **KR4. Thứ có thứ tự** (tab, chip, các bước, cột kanban) cuộn ngang trong khung, không xuống dòng; mép phía còn mục bị khuất mờ dần; lề đặt ở hàng bên trong để mục cuối không dính mép (evondevKit R6, R10).
- **KR5. Màn hẹp được ẩn thứ phụ, không được mất việc chính**: mọi thứ bị ẩn có lối vào khác (menu "…", trang chi tiết) (evondevKit R11).
- **KR6. Việc chính trong tầm ngón cái:** nút chính ở nửa dưới màn điện thoại (cuối form, thanh nút dính đáy, sheet từ đáy); thanh dưới và sheet chừa `env(safe-area-inset-bottom)` (Kitbase; evondevKit `layouts/app.md` thanh dưới).
- **KR7. Không dựa vào rê chuột.** Thứ ẩn chờ rê luôn hiện trên màn chạm; tooltip không mang thông tin duy nhất (evondevKit I11).
- **KR8. Màn rộng:** cột điều hướng rộng `--kb-w-sidebar`; nội dung bám cột điều hướng, dư bề ngang thì thêm cột chứ không kéo dài khối; form và cài đặt giữ cột `--kb-w-form`; màn đứng riêng (đăng nhập, trạng thái) rộng `--kb-w-auth` (evondevKit `layouts/app.md` Khung app). **Khung admin từ 768px (#232):** nền app `--kb-bg`; cột điều hướng nằm thẳng trên nền đó (không viền, không nền riêng), mục cao `--kb-touch`; vùng nội dung và side panel là các **tấm** nền `--kb-surface`, viền `--kb-line`, bo `--kb-radius-lg`, cách mép và cách nhau `--kb-space-2`. Tấm là mặt trang, không phải card: không đổ bóng (KM11), bảng nằm sát mép tấm.
- **KR9. Chữ gõ không dưới 16px trên điện thoại** (KF2) (evondevKit R8).

## KA · Truy cập

- **KA1. Tương phản WCAG AA:** chữ thường ≥ 4.5:1, chữ lớn (từ 24px, hoặc 18.66px đậm) ≥ 3:1, viền điều khiển và icon mang nghĩa ≥ 3:1 so với nền kề. Cặp token đã đo ghi trong `tokens.css`; cặp mới phải đo bằng số trước khi dùng (`ux.md`; evondevKit P3).
- **KA2. Vùng chạm tối thiểu 44 × 44px** (KS4, KS8) (`ux.md`).
- **KA3. Bàn phím:** mọi việc đi được bằng Tab, Enter, Space, Esc, phím mũi tên; thứ tự Tab theo thứ tự đọc; vòng focus theo KTT4 (`ux.md`).
- **KA4. Trình đọc màn hình:** mỗi màn đúng một `<h1>`; mọi ô có nhãn, mọi nút chỉ biểu tượng có `aria-label`; trạng thái chỉ thể hiện bằng hình có `aria-current`, `aria-pressed`, `aria-expanded`, `aria-checked`; vùng `aria-live` cho toast và bộ đếm; `lang="vi"` (`ux.md`; evondevKit `layouts/app.md` một `<h1>`).
- **KA5. Giảm chuyển động:** `prefers-reduced-motion` tắt trượt và phóng, giữ mờ dần; spinner và khung chờ đứng yên (`ux.md` phần storefront; KO8).
- **KA6. Không chỉ dùng màu** (KM7).

## KDM · Sáng và tối

- **KDM1. Mọi màn có cả sáng và tối, mặc định theo hệ thống.** Prototype có công tắc xem hai theme. Khi sản phẩm có nút đổi giao diện thì đủ ba lựa chọn Sáng, Tối, Hệ thống thấy cùng lúc, đặt ở Cài đặt hoặc menu tài khoản (evondevKit M20, M31, có sửa).
- **KDM2. Tầng nổi sáng dần ở nền tối:** `--kb-bg` < `--kb-surface` < `--kb-surface-overlay`. Nền rê, nền nhấn là lớp phủ (KM13) (evondevKit M21).
- **KDM3. Một số thứ đổi cách vẽ ở nền tối:** ô nhập giữ viền; không còn mảng nền nhạt sáng giữa màn tối (các token `-soft` đã có bản tối); ảnh và logo nền trắng có bản tối hoặc viền (evondevKit M32).
- **KDM4. Bóng vẫn giữ ở nền tối, đi cùng viền**; không bóng màu (evondevKit M23).
- **KDM5. Chữ trên nền màu chính luôn là `--kb-on-primary`**, không viết cứng trắng: nền tối màu chính sáng lên, chữ phải tối (evondevKit `brand-tokens.md`).
- **KDM6. Thư viện bên ngoài** (lịch, toast, trình soạn thảo) đọc token, không để màu mặc định của nó (evondevKit M33).

---

## Checklist `/design-review`

Chạy trước khi gắn `status:needs-approval`. Mỗi mục dẫn về luật; mục trượt thì ghi mã vào issue.

**Phạm vi và quy trình**
- [ ] Đủ màn cho mọi tiêu chí của story; không có khối ngoài story (KC15).
- [ ] Mỗi màn một việc chính, đúng một nút chính (KC3, KM3).
- [ ] Mọi chỗ agent tham gia có bản nháp trước/sau, Duyệt, Bỏ, Hoàn tác; việc ra ngoài có cảnh báo không hoàn tác được (KN1–KN6).
- [ ] Dữ liệu mẫu tiếng Việt thật, khớp nhau giữa các màn, có ca biên (KC14, KV9).

**Trạng thái**
- [ ] Đủ: có dữ liệu, đang tải, rỗng, rỗng do lọc, lỗi, không đủ quyền (KTT1, KTT6, KTT8–KTT10).
- [ ] Component mới có đủ mặc định, rê, focus, nhấn, vô hiệu, đang tải, lỗi trong `components/<mã>.md` (KD1).
- [ ] Bật lần lượt từng trạng thái: phần tử bên cạnh không nhảy (KC5).
- [ ] Màn rỗng chính có gợi ý chat; khối rỗng là một dòng chữ (KTT8).

**Màu và hình**
- [ ] Không mã màu, cỡ chữ, khoảng cách, bo góc ngoài token (KM1, KT2, KS1, KS3).
- [ ] Màu chính chỉ ở bốn việc của KM3; trạng thái đúng tông KM5, có chữ + icon (KM5–KM8).
- [ ] Viền điều khiển `--kb-line-strong`, viền trang trí `--kb-line`; bóng chỉ ở lớp nổi (KM10, KM11).
- [ ] Nút thuộc bốn dạng KD5; việc nguy hiểm đúng ba câu KO5 (kể cả ngoại lệ bước đi tiếp duy nhất).
- [ ] Không gradient, không viền đứt ngoài chỗ cho phép, không số âm thiếu lý do (KM12, KS9, KS7).
- [ ] Mỗi icon tra được trong `components/icons.md`; không hai khái niệm chung một icon (KI8).
- [ ] Bản ghi và thành viên được nhắc tới là chip; chip chỉ bấm được khi chỗ đó không có vùng bấm khác (KP12).
- [ ] Chi tiết: lệnh ở đầu trang, trường ở thân; không có "…" rỗng; lệnh thiếu quyền ẩn (KP13).

**Chữ**
- [ ] Mọi chữ có trong `copy/vi.md`, đúng bảng thuật ngữ (KV1).
- [ ] Nút là động từ + đối tượng; câu lỗi nói làm gì tiếp (KV2, KV3).
- [ ] Không có `·` làm dấu ngăn trong chữ hiện ra; số đếm là nhãn số (KV10).
- [ ] Thứ bậc tên màn > tiêu đề khối > tên thẻ; độ đậm đúng vai (KT3, KT4).
- [ ] Tiền `120.000 ₫`, ngày `22/10/2026`, giờ `14:30`, điện thoại `0901 234 567`, mã dùng mono (KT11–KT13).
- [ ] Có chuỗi kiểm dấu; không trơ một chữ ở 360px (KT14, KT8).

**Điện thoại và máy tính**
- [ ] Đúng ở 360px và 1280px (và 768px), không cuộn ngang trang (KR1).
- [ ] Không rớt hàng lẻ; thứ có thứ tự cuộn ngang (KR3, KR4).
- [ ] Việc chính trong tầm ngón cái; không có gì chỉ hiện khi rê (KR6, KR7).
- [ ] Danh sách dưới 768px là dòng, không bảng cuộn ngang (KP1).
- [ ] Từ 768px: bảng lưới cuộn ngang trong khung, cột tên dính; thanh đầu trang, đầu điều hướng, đầu panel cùng chiều cao (KP1, KP2, KD9).
- [ ] Sửa trên ô: chỉ ô sửa được có nền rê; Enter/Tab/bấm ra ngoài lưu, Esc bỏ; lỗi giữ giá trị đã gõ; dòng đứng yên sau khi sửa và có lối làm mới (KP15).
- [ ] Side panel có ✕ và Esc, focus về ô tên khi đóng; 768–1279 là lớp nổi, từ 1280 đứng cạnh (KP14).
- [ ] Trường tự thêm: + chỉ cho Chủ, chọn kiểu rồi form, có câu hỏi dữ liệu cá nhân, lưu trữ thay cho xoá, mỗi kiểu một cách hiện ở bảng, panel, form; menu Cột lưu ở trình duyệt; dưới 768px chỉ quản lý ở trang Trường dữ liệu (KP17).
- [ ] Màu của thứ người dùng tạo chỉ ở chấm nhỏ, lấy `--kb-tag-*` (KM15).
- [ ] Thanh bên: nút doanh nghiệp kèm kit ở đầu; module theo manifest, không nhóm (KP18).
- [ ] Lớp nổi: sheet trên điện thoại, đúng khung, đúng chuyển động (KO1, KO2, KO8).

**Truy cập**
- [ ] Mọi cặp chữ/nền mới đã đo ≥ 4.5:1, viền điều khiển ≥ 3:1 (KA1).
- [ ] Vùng chạm ≥ 44 × 44px (KA2, KS8).
- [ ] Đi hết màn bằng bàn phím, vòng focus thấy được (KA3, KTT4).
- [ ] Menu và ô chọn: mục đầu trỏ sẵn, Enter chọn, danh sách cuộn dừng giữa dòng (KO11).
- [ ] Một `<h1>`, nhãn và `aria-*` đủ (KA4).
- [ ] Bật giảm chuyển động: không còn trượt, phóng (KA5).

**Sáng và tối**
- [ ] Xem toàn bộ ở theme tối: tầng nổi sáng dần, không mảng sáng lạc, chữ trên màu chính đúng token (KDM2–KDM5).

---

## Không lấy

Luật của bản tham khảo bị bỏ hoặc sửa vì trái Kitbase.

| Luật gốc | Kitbase làm | Vì sao |
|---|---|---|
| `SKILL.md` nhánh `U`: brief, 2–3 wireframe, cổng chờ; `check-update.mjs`; probe làm cổng | Theo quy trình epic trong `CLAUDE.md`: spec duyệt → UI demo → `/design-review` → người dùng duyệt | Một quy trình duy nhất cho cả đội; cổng duyệt là của người dùng |
| Skill tự viết chữ trên UI (T24, T27, S6 phần chữ, các câu mẫu trong `layouts/`) | Chữ chỉ lấy từ `copy/vi.md` (KV1) | `CLAUDE.md` Ngôn ngữ; Dev dùng qua khoá i18n |
| Token `--primary`, `--surface`…, class Tailwind, khối `@theme`, `tokens.css` gốc | Token `--kb-*` trong `packages/ui/tokens/tokens.css` | Một nguồn token; luật viết theo vai, không theo framework |
| Inter, màu nhấn gần đen `#181818` (`brand-tokens.md`) | Giữ Be Vietnam Pro và ngọc bích (Q1) | Người dùng đã chốt; màu chính có sắc nên nền nhạt của nó dùng được |
| Desktop trước, ngưỡng kiểm 375px | Vẽ 360px trước (KC2, KR1) | Chủ shop dùng điện thoại là chính |
| Nút và ô `h-10` 40px trên máy tính; icon button 32px; tab, phân trang 36px; chip 26px | Mọi thứ bấm được tối thiểu 44px (KS4, KS8) | Luật cứng vùng chạm 44px |
| I13, I14: không vẽ vòng focus, chỉ trả lại khi đề đòi tiếp cận | Vòng focus luôn thấy khi dùng phím (KTT4) | Kitbase bắt buộc WCAG AA và dùng được bằng bàn phím |
| P3: viền ô nhập, checkbox ~1.2:1 là đánh đổi có chủ ý | `--kb-line-strong` đạt 3:1 (KM10) | WCAG 1.4.11 thuộc AA, là luật cứng của Kitbase |
| M30: hai sắc đỏ (`red` lỗi, `rose` nguy hiểm) | Một sắc `--kb-danger`, phân biệt bằng hình (KM9) | Ít token hơn; khác biệt hai sắc khó thấy trên điện thoại ngoài nắng |
| I4: mục nguy hiểm trong menu chỉ đỏ khi rê | Đỏ sẵn, đặt cuối sau đường kẻ (KO3) | Điện thoại không có rê chuột |
| M3, I15: mục điều hướng đang chọn nền xám, không màu nhấn | Nền `--kb-primary-soft`, chữ và icon `--kb-primary` (KM3) | Màu chính có sắc, nền nhạt không nặng; bản gốc cũng cho nền nhạt màu nhấn khi màu có sắc (I10) |
| Tiền viết `đ` thường sau số (`components/charts.md`, `description-list.md`) | `120.000 ₫` (KT11) | Định dạng tiền là luật cứng trong `ux.md` |
| T16b: bỏ năm của mốc trong năm hiện tại ở danh sách; `title` chứa giờ đủ | Giữ đủ `22/10/2026`; mốc tuyệt đối phải nhìn thấy, không nằm trong `title` (KT12) | Luật cứng định dạng ngày; điện thoại không rê được để đọc `title` |
| Tooltip, `title` để đọc đủ tên bị cắt (T14) | Thông tin bị cắt đọc được ở chỗ khác, không cần rê (KT9, KR7) | Điện thoại là chính |
| M20: mặc định chỉ làm nền sáng; M23: nền tối navy | Có cả sáng và tối từ đầu, tối là trung tính ngả lá trà (KDM1) | Token Kitbase đã có hai theme |
| `button.md`: không đổi chữ nút khi đang gửi | Nút rộng hết hàng được đổi chữ "Đang gửi…" (KTT6) | Chữ đã có trong `copy/vi.md`; bề rộng không đổi nên không xô |
| `layouts/form.md` mặc định màn đăng nhập: mật khẩu, "Quên mật khẩu?", nút Google, placeholder "Nhập email" | Đăng nhập bằng mã qua email theo spec C01 | Phạm vi do PM chốt (C01, Q3 của spec) |
| Bảng màu biểu đồ, card số liệu, trang báo cáo, lịch, command palette ⌘K, sidebar thu gọn, phím tắt, trang bảng giá, logo | Chưa lấy; mở file gốc khi có story cần | Chưa có story (KC15) |
| S16: ảnh mẫu từ Unsplash, avatar từ randomuser | Ảnh mẫu có giấy phép tự do, ghi nguồn cạnh prototype; avatar mẫu dùng chữ cái | Prototype phải mở được trực tiếp; tránh ảnh người thật trông như dữ liệu khách |
| `locked-rules.md` (luật chủ dự án evondevKit đã chốt) | Chỉ là mặc định tham khảo | Luật "khoá" của Kitbase là thứ người dùng Kitbase duyệt |
| Twenty: chữ 13px, control 32px, máy tính trước, bảng cuộn ngang trên điện thoại, thao tác chỉ hiện khi rê, side panel không nút ✕, Tabler, Inter, squircle | Giữ luật Kitbase tương ứng | Xem `research/twenty-crm.md` mục 5. "Sửa mọi ô trên bảng" và side panel xem nhanh **đã lấy** từ 24/12/2026 (#232, KP14, KP15) |
| Twenty: dòng bảng 32px, nút xem nhanh chỉ hiện khi rê trên ô tên, view tự lưu, dòng "+ Thêm" cuối bảng tạo bản ghi tại chỗ | Dòng 44px; cả ô tên là nút mở xem nhanh; chỉ view có sẵn (ADR-024 §5 mức A); tạo bản ghi vẫn qua form | Vùng chạm 44px là luật cứng; không có thao tác chỉ hiện khi rê (KR7); view tự lưu chưa có phạm vi; một nút chính mỗi màn (KC3) |
| Twenty T10: ô chọn giữ lựa chọn không dùng được, làm mờ, xếp cuối, kèm lý do | Ô chọn thành viên chỉ có người đang hoạt động; người đã rời chỉ hiện ở giá trị cũ kèm "đã rời" | Trái C05-S10 tiêu chí 3–4 và KM14 (không làm mờ chữ bằng `opacity`); muốn đổi thì PM sửa tiêu chí trước |
| Twenty T11: màu nhấn có danh sách nghĩa đóng, rê luôn xám | Đã có ở KM3 (bốn việc) và KM13 (rê là lớp phủ) | Trùng; "giá trị vừa đổi" chưa có story dùng (KC15) |
