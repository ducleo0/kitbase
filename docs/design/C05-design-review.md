# C05 · Soát thiết kế lần đầu · 15/11/2026

Trạng thái: **đề xuất chờ người dùng bấm thử và duyệt**. UX tự soát theo `.claude/skills/design-review/SKILL.md`, checklist ux.md và principles.md. Không phải QA sản phẩm, không thay cổng duyệt UX của issue #126. Nguồn spec S05–S11; mẫu cũ C01/C03/C06 chỉ tham chiếu, không soát lại màn cũ.

## Bản xem thử

- `screens/C05-demo.html`: file tự chứa token/copy, mở trực tiếp không server; đổi màn/trạng thái/quyền/theme ở đầu trang.
- `flows/C05.md`: luồng, quyền, lỗi reference, phạm vi mô phỏng và điểm bàn giao TL/Dev.
- `components/C05.md`: các trạng thái của component và quy tắc responsive/truy cập.
- `copy/vi.md` mục C05: copy admin chung + demo; không chỉnh contacts/tasks copy riêng của UX C06.

Build: `python3 docs/design/tools/build_screen.py C05-demo` → 459 khoá, 0 khoá literal bị thiếu. Builder chỉ quét literal `t(...)`; QA trình duyệt kiểm thêm không có khoá `admin.*` rơi ra màn. Nguồn CSS thật được nhúng, không phụ thuộc relative stylesheet; Be Vietnam Pro dùng Google Fonts, offline có fallback.

## Ma trận tiêu chí → thiết kế

| Story / tiêu chí | Màn / nhánh thể hiện | Phần cần QA sản phẩm |
|---|---|---|
| S05.1–7 | Nav hai mục ví dụ + năm mục lõi; state denied/unavailable/no_modules, mobile menu dọc; nhãn không có tên kỹ thuật | Metadata chỉ active/permitted; refetch khi quyền/module đổi; không import manifest |
| S06.1–6,8 | List hai tầng/bảng, tìm không dấu debounce, tổng, Xem thêm25, loading/empty/filtered/error, detail/back và refresh | Tổng 10.000+, cursor, URL/history/log không PII, refresh tab và sau lệnh thật, giữ scroll trong router |
| S06.7 | Không có control kiểu ngoài phạm vi; flow quy định từ chối manifest | CI từ chối kiểu không hỗ trợ |
| S07.1–4,6–8 | Chip trạng thái/Quá hạn, picker Của tôi/link, clear, no-results đọc điều kiện; badge Quá hạn có dấu+chữ | AND, member đã rời vẫn lọc được, cờ marker/namedFilters, không thêm request |
| S07.5 | Không có UI cho filter tự khai sai | Kiểm manifest/toán tử |
| S08.1–3,5–7 | Detail, gọi/email/copy; linked record/Không có quyền xem; left; related có thêm/rỗng; missing; reader bỏ Sửa | Gated link, RLS/missing đồng nhất, trường mở rộng và policy thật |
| S08.4 | Một khối liên quan trên detail | Đếm một request |
| S09.1–10 | Form, field error/focus, duplicate/reference_unavailable, offline/session/choice_gone, save→detail→undo; reader denied | Command source/admin, nhật ký, idempotency, field/schema validation, dirty field-only, undo C03/references, draft qua reauth |
| S10.1–6 | Link/member sheet, tìm focus, bỏ chọn, Tôi đầu, disabled explanation, left và stale choice | Chỉ active member; permission/RLS, giữ nguyên ref cũ và từ chối ref mới đã mất |
| S11.1–7 | Board20/cột + thêm riêng, đếm, scroll-snap, drag/menu, allowed adjacent transition ví dụ, lỗi rollback/retry, reader, cột rỗng | Dữ liệu/allowedTransitions từ manifest, query một lượt, optimistic concurrency, counters, menu cả keyboard, undo C03 |
| S11.8 | Mẫu admin không phụ thuộc ngành; dùng Liên hệ/Công việc làm dữ liệu ví dụ theo brief | Fixture thứ hai thêm qua điểm ghép, diff không sửa apps/admin/platform và e2e thực |

## Checklist tự soát

| Nhóm luật | Kết quả và bằng chứng |
|---|---|
| Phạm vi KC3/KC14/KC15 | Đạt ở thiết kế: mỗi màn một h1/một hành động chính; không chat, bulk, export, sort, calendar. Dữ liệu giả Việt, dấu dài, email `.invalid`. C05 lưu ngay là ngoại lệ đã duyệt Q4, không bản nháp agent. Hoàn tác sản phẩm tái dùng C03. |
| Trạng thái KTT1/KTT6/KTT8–10 | Có state selector và quyền reader; loading/empty/filtered/error/denied/unavailable/missing, lỗi lưu/session/reference. Empty không gợi ý chat theo ngoại lệ brief C05. Hợp đồng giữ dòng cũ khi tải lại ghi trong flow/component; không dùng demo tĩnh để khẳng định network behaviour. |
| Component KD1/KD5 | Bảng component đủ default/hover/focus/pressed/disabled/loading/empty/error. Chỉ nút chính/viền; không có hành động phá huỷ mới. |
| Màu KM1/KM3/KM5/KM10 | Dùng token; không thêm cặp màu mới. Text/token có tỷ lệ AA trong tokens.css, viền strong≥3:1. Màu trạng thái có chữ+dấu; cột không mảng nền; border đứt chỉ cột rỗng. |
| Chữ KV1–3/KT8–14 | Copy C05 có khoá; dữ liệu mẫu là ngoại lệ nội dung; định dạng số điện thoại/ngày/giờ Việt Nam. Chuỗi dấu cuối demo. Native date input theo locale trình duyệt; detail/list giữ DD/MM/YYYY. |
| Responsive KR1–9/KP1/KP6/KP9 | Assertions 360/768/1280: trang không cuộn ngang, list mobile hai tầng, board/chip trong khung; picker trong viewport, control≥44px; form 16px và Lưu dính đáy. Cột có snap; không thao tác chỉ hover. |
| Overlay KO1/KO2/KO7/KO10 | Một native dialog, sheet mobile có safe-area, đóng/Esc trả focus; form không nằm trong sheet. Toast vị trí C03. Demo giữ toast tới đóng để đọc; production giữ timing C03. |
| Truy cập KA1–5/KTT4 | Một h1, nhãn/input, label picker, aria-pressed/current/expanded, live tổng/toast, focus ring, giảm chuyển động; test chọn qua keyboard/Esc. Full screen-reader/real router cần QA sau code. |
| Theme KDM1–5 | Sáng/Tối/Hệ thống; token dark surface/overlay và on-primary. Assertions render dark; không thay token nên không đo cặp màu mới. |

Quan sát hình: mở **một lần** ảnh picker 360 của lượt kiểm đầu để so màu/viền/focus và alignment sheet (các assertion không đánh giá màu). Kết luận: chữ/nền, focus và sheet rõ, không tràn; lượt cuối bổ sung nhóm form/tay nắm, không đổi palette. Các ảnh còn lại lưu cho người dùng duyệt, không mở thêm.

## Kiểm cuối và bằng chứng

Lệnh độc lập không Docker:

`node docs/design/tools/check-C05.mjs <repo-có-node_modules>`

Chạy bởi chat chính với module root checkout gốc trên nguồn đã khóa: **PASS 508 kiểm, 0 lỗi JS**, ba khổ 360/768/1280. Script chỉ dùng file://. Báo cáo máy: `screens/C05-evidence/summary.json`. Ảnh đại diện: `list-360.png`, `picker-360.png`, `form-error-360.png`, `board-dark-1280.png`. Không chụp mọi state ở mọi khổ.

Kiểm gồm: 17 trạng thái × 4 màn × 3 khổ, không overflow/một h1; tìm/back giữ q; Xem thêm list25→32, related2→27, cột20→24; field error focus, picker focus/Esc, trả focus về nút mới sau chọn bộ lọc/chuyển trạng thái bằng bàn phím, save/undo, gated duplicate fallback, giữ form khi offline, chuyển/hoàn tác board, reader không menu/drag, dark, touch targets và không lỗi JS. Renderer dùng `admin.open_reference` chung với tên resolve an toàn, không chọn key module khi metadata không khai nhãn link. Đây là kiểm prototype, không bằng chứng an toàn dữ liệu/hiệu năng.

`git diff --check` và `node --check docs/design/tools/check-C05.mjs` đạt. Không chạy test sản phẩm/lint toàn repo vì thay đổi chỉ tài liệu/prototype; CI của PR do chat chính theo dõi.

## Còn lại

Người dùng bấm thử và duyệt năm quyết định trong flow. TL chốt ADR-019/reference mapping và các cổng metadata. Dev/QA hiện thực hợp đồng API, quyền, hiệu năng và C03 undo sau duyệt; không coi bản review này là cho phép code hoặc merge.

## Soát lại 20/11/2026 · issue #145 (Twenty T2, T5, T6, T8)

`principles.md` đổi (KI8, KP0, KP7, KP12, KP13, KO11) và thêm token `--kb-avatar-xs`, nên soát lại C05 toàn bộ bằng script và đối chiếu luật mới với màn đã duyệt C01, C03, C06 (chỉ đọc, không sửa).

| Mục | Kết quả |
|---|---|
| KP12 chip | Đạt: chi tiết (liên kết bấm được, người phụ trách tĩnh, đã rời, thiếu quyền không chip), danh sách ≥768, thẻ bảng, form, dòng ô chọn. Vùng bấm chip ≥44px, tên truy cập `admin.open_reference`. Không lồng chip bấm được vào dòng hay thẻ |
| KO11 | Đạt: `combobox` + `listbox`, `aria-activedescendant`, Enter chọn kết quả đang trỏ, chiều cao danh sách tối đa 5,5 dòng; ô chọn chuyển trạng thái focus lựa chọn đầu |
| KP13 | Đạt, màn không đổi: một lệnh Sửa bản ghi, không "…", reader không có lệnh |
| KI8 | C05 không dùng icon Lucide (dấu chữ ○ ✓ ! có sẵn từ bản trình). Đối chiếu màn đã duyệt: hai chỗ lệch ghi ở `components/icons.md` (Liên hệ dùng `users` ở C06; "đã hoàn tác" dùng `arrow-left-right` ở C03), chờ người dùng duyệt, không sửa |
| KA1 | Cặp mới: chữ `--kb-primary` trên `--kb-surface-2` 6.29:1 sáng, 7.08:1 tối; chữ cái `--kb-text-muted` trên `--kb-surface` đã đo (6.46/6.72). Ghi trong `tokens.css` |
| KM1, KS1, KS3 | Chỉ token; bo ô chữ cái bản ghi cố ý `--kb-radius-sm` trong chip tròn (ghi lý do ở `components/C05.md`) |

Lệnh: `python3 docs/design/tools/build_screen.py C05-demo` (0 khoá thiếu); `node docs/design/tools/check-C05.mjs <checkout có node_modules>` → **PASS 532 kiểm** (thêm 8 kiểm chip/ô chọn mỗi khổ), ba khổ 360/768/1280, 0 lỗi JS. Ảnh mới: `screens/C05-evidence/detail-chip-360.png` (đã xem: chip đúng hình, không tràn, dấu tiếng Việt đúng).

## Soát #232 · admin kiểu bảng tính từ 768px · 24/12/2026

Phạm vi soát: chỉ phần mới (`screens/C05-twenty-demo.html`, mục #232 trong `flows/C05.md` và `components/C05.md`, luật đổi trong `principles.md`, token mới, khoá chữ mới). Vì `principles.md` và `tokens.css` đổi, đã đi lại toàn bộ checklist cuối `principles.md` cho màn mới; màn C05 cũ không đổi nên không soát lại. Kiểm bằng Chromium headless ở 360, 900 và 1280px, sáng và tối, không có lỗi JS; trang 360px không cuộn ngang (scrollWidth 360).

| Quyết định #232 / ADR-024 | Thể hiện ở |
|---|---|
| Bảng lưới, kéo độ rộng cột, cột tên dính, icon đầu cột | Liên hệ, Công việc ≥768px; KP1, KP2 |
| Sửa trên ô, lưu ngay, Hoàn tác, lỗi giữ giá trị đã gõ | Bấm ô bất kỳ; trạng thái xem thử Lỗi khi lưu, Giá trị trùng, Hết phiên; KP15 |
| Đổi trạng thái trên dòng (moveWith) | Ô Trạng thái của Công việc; menu chỉ chuyển hợp lệ |
| Người lưu sau thắng | Không có hình riêng (flow, bảng nhánh lỗi) |
| Hoàn tác bị chặn khi đã sửa tiếp | Trạng thái xem thử Hoàn tác khi đã sửa tiếp |
| Dòng lệch thứ tự/bộ lọc sau khi sửa | Chế độ xem Trễ hạn → đổi một việc sang Xong; flow T8 |
| Sắp chữ tiếng Việt | Sắp xếp → Tên công việc / Tên liên hệ |
| Side panel = view chi tiết | Bấm ô tên; Mở trang đầy đủ; KP14 |
| Khung tấm, thanh cùng chiều cao | KR8, KD9 |
| Thanh chế độ xem mức A | Công việc: Tất cả / Của tôi / Trễ hạn; Liên hệ: chỉ Tất cả |
| Dưới 768px giữ dòng hai tầng | Khổ 360: danh sách, chi tiết, form, ô chọn dạng sheet |

Lỗi tìm thấy và đã sửa trong lượt: đổi token px sai đơn vị làm cột ô chọn rộng 704px; ô chọn-tất-cả còn hiện lúc đang tải; câu lỗi trong ô sửa rớt icon xuống dòng riêng; khung xem thử ở điện thoại thật bị chân trang đè (nay cả trang cuộn). Cặp màu mới đã đo, ghi trong `components/C05.md`.

Cố ý khác luật, đã ghi mã: KT2 (tên màn `lg` trong thanh 56px), KV4 (chữ gợi ý ô tìm là nhãn, có `aria-label`), KO6 (bấm ra ngoài ô sửa là lưu), KS7 (vòng focus thu vào ô, vùng chạm chip nới). Còn mở: Q1 lệnh hàng loạt / ô chọn đầu dòng, Q2 `sorts` của Liên hệ (flow C05 mục #232). Chưa làm: `generated i18n` chưa sinh lại cho khoá mới (vùng Dev).

## Soát #232 vòng 2 · trường tự thêm, cột, nhiều module · 24/12/2026

Phạm vi: phần vòng 2 trong `screens/C05-twenty-demo.html`, `flows/C05.md` (T11–T19, Q3–Q6), `components/C05.md` (vòng 2), KP17, KP18, KM15, token `--kb-tag-1..6`, `icons.md`.

| Yêu cầu product owner (#232) | Thể hiện ở |
|---|---|
| Nút + cuối hàng tiêu đề, chọn tên và kiểu | Liên hệ ≥768px → ô +; T13 |
| 9 kiểu: văn bản ngắn, dài, SĐT, email, lựa chọn (danh sách + màu), ngày, số, tiền, có/không | Danh sách kiểu; trường có sẵn Hạng khách, Ngày sinh, Điểm tích luỹ, Chi phí dự kiến; Sản phẩm (tiền, số, lựa chọn, có/không) |
| Hỏi dữ liệu cá nhân (pii) | Form trường; dấu ở trang Trường dữ liệu |
| Sửa tên, đổi thứ tự, lưu trữ (không xoá) | Menu tiêu đề cột; "…" ở trang Trường dữ liệu; khối Đã lưu trữ (Số Zalo) |
| Quyền theo ADR-021 (chỉ Chủ) | Quyền xem thử "Chỉ xem": không +, trang Trường dữ liệu chỉ đọc |
| Mỗi kiểu có ô hiển thị và ô sửa ở bảng, side panel, form điện thoại | Bảng kiểu trong flow; 360px → Liên hệ → bản ghi → Sửa bản ghi |
| Dưới 768px chỉ quản lý trường trong cài đặt module | 360px: "…" → Trường dữ liệu; không có ô + |
| Menu Cột: bật tắt, kéo thứ tự, lưu trình duyệt | Nút Cột; T17 |
| Thanh bên 8 module, chuyển doanh nghiệp, một doanh nghiệp một kit | Nút doanh nghiệp đầu thanh bên; Spa Hoa Sen, bộ Khởi đầu |

Kiểm: Chromium không giao diện ở 360, 768, 900, 1280, sáng và tối; 8 module × 6 trạng thái × 2 quyền × 3 khổ không lỗi JS, 360px không cuộn ngang trang. Bàn phím: dòng đầu → ↑ tiêu đề → End ô + → Enter → chọn Có/Không → gõ tên → Enter → focus ở tiêu đề cột mới → ↓ → Space đổi giá trị, toast Hoàn tác. `python3 scripts/check.py repo` đạt. `generate-i18n --check` báo "Stale i18n" đúng như dự kiến (khoá mới; Dev chạy `pnpm i18n:generate`, ngoài vùng UX).

Lỗi tìm thấy và đã sửa trong lượt: lớp nổi mới mở bị đóng do bảng cuộn khi focus ô (bỏ qua cuộn 400ms đầu, focus không cuộn); bấm ô bị che một phần mở nhầm (nhấn chuột không cuộn bảng); ô đánh dấu trong lớp nổi bị kéo rộng 100%; form trường cao hơn khung (giới hạn chiều cao, tự cuộn); menu Cột tràn mép phải (đặt lại sau khi đổi rộng); "Sắp xếp" xuống hai dòng khi panel mở (không ngắt); 768–1023 thanh chế độ xem chật (Lọc, Sắp xếp, Cột chỉ còn icon, nhãn cho trình đọc màn hình); lỗi dưới ô tên trường không mất khi sửa; Esc không đóng menu Cột.

Cố ý khác luật, đã ghi mã: KO6 (form trường không đóng khi bấm ra ngoài, theo đúng KO6); KI8 (`shield` dùng cho cả thiếu quyền và dữ liệu cá nhân: cùng ý "được bảo vệ", ghi ở `icons.md`). Chỗ chờ quyết: Q3 màu lựa chọn (ADR-021 chưa có `color`), Q4 kiểu số/tiền/có-không (ADR-019 §5), Q5 icon module Bán lẻ, Q6 hai thứ tự cột.

## Soát #232 vòng 3 · 14 kiểu trường · 24/12/2026

Phạm vi: vòng 3 trong demo, `flows/C05.md` T20–T27, `components/C05.md` vòng 3, KP17, `icons.md`, `copy/vi.md` (tên kiểu tiếng Anh, bỏ `admin.kind.*_hint`, 16 khoá mới).

| Quyết định product owner | Thể hiện ở |
|---|---|
| Tên kiểu tiếng Anh, không dòng giải thích | Ô + → danh sách 14 kiểu (có ô tìm) |
| Multi-select | Liên hệ › Hay mua: sửa trên ô, tạo lựa chọn mới; form điện thoại |
| Date and Time | Công việc › Hẹn gọi lúc (giờ Việt Nam, lưu UTC) |
| Link | Liên hệ › Trang mạng xã hội: tên miền, mở tab mới, lỗi khi sai |
| Number thập phân | Sản phẩm › Khối lượng (kg); tạo Number chọn 0–3 chữ số |
| Rating | Liên hệ › Mức hài lòng; form điện thoại 5 sao 44px |
| Relation | Công việc › Sản phẩm liên quan (nhiều), Sản phẩm › Nhà cung cấp chính (một); chip mở xem nhanh bản ghi đích |

Kiểm: Chromium 360/768/1280, 8 module × 6 trạng thái × 2 quyền không lỗi JS, 360px không cuộn ngang; vòng 2 chạy lại đạt; tạo Relation và Number, sửa Multi-select có tạo lựa chọn, Rating, Link sai, Number thừa chữ số thập phân, Relation nhiều, ô Relation chỉ đọc mở bản ghi đích, form điện thoại có đủ trường mới, nút sao 44 × 44. `check.py repo` đạt; i18n check đỏ như dự kiến (khoá mới).

Lỗi tìm thấy và đã sửa: lớp nổi chọn nhiều quá hẹp làm nút Lưu xuống dòng (rộng `--kb-w-panel`). Còn từ vòng trước, ngoài phạm vi: chip liên hệ tên rất dài trong panel cao nhiều dòng.

Cố ý khác luật: KV (tên kiểu tiếng Anh, theo quyết định product owner, ghi ở bảng thuật ngữ); ô Link có thứ bấm được thứ hai trong ô (chữ liên kết) nhưng không nằm trong vòng Tab, bàn phím mở qua panel (KA3).

## Soát #232 vòng 4 · bỏ ô chọn, ADR-025, không dấu chấm giữa · 24/12/2026

Phạm vi: demo `screens/C05-twenty-demo.html`; dấu `·` trong `screens/C01-demo`, `C03-demo`, `C05-demo`, `C06-demo`; `flows/C03.md`, `flows/C05.md` (T28–T32), `flows/C06.md`; `components/C05.md` (vòng 4); `principles.md` (KV10 mới, KP16 bỏ, KP4, KP17, KM8); `copy/vi.md`.

| Yêu cầu product owner (#232) | Thể hiện ở |
|---|---|
| Bỏ ô chọn đầu dòng và lệnh hàng loạt | Công việc ≥768px: không cột ô chọn, không thanh "Đã chọn"; T10, KP16 bỏ |
| Number 0–4 chữ số thập phân | Ô + → Number: 5 radio `1.235` … `1.234,5679` |
| Lọc trường tự thêm theo ADR-025 | Liên hệ → Lọc → Hay mua (thuộc danh sách + Trống), Điểm tích luỹ (Bằng… / Trống / Có giá trị), Mức hài lòng, Trang mạng xã hội; Công việc → Sản phẩm liên quan |
| Sắp theo cột tự thêm | Sắp xếp và menu tiêu đề cột có Hạng khách, Điểm tích luỹ, Ngày sinh, Mức hài lòng…; không có Long text, Multi-select, Relation |
| Không `·` làm dấu ngăn | Thanh chế độ xem "Tất cả" + nhãn số; khối Công việc trong panel; cột kanban C05; mục thành viên C01; chữ mẫu và tiêu đề trang |

Kiểm: Chromium; 5 prototype × 360/1280 × mọi trạng thái của hai ô chọn đầu: 0 ký tự `·` trong chữ hiện ra, không lỗi JS, 360px không cuộn ngang. Vòng 2 và 3 chạy lại đạt (8 module × 6 trạng thái × 2 quyền × 3 khổ). Lọc: thuộc danh sách, Trống, Có giá trị, Bằng… có kiểm định dạng ("abc" → `admin.invalid_number`); sắp Rating giảm dần, Select theo thứ tự lựa chọn, ô trống cuối. Nhãn số: `--kb-text-muted` trên `--kb-surface-2` 5.46:1 sáng, 5.91:1 tối. `check.py repo` đạt; i18n check đỏ như dự kiến (khoá đổi).

Lỗi tìm thấy và đã sửa: cú pháp danh sách Có/Không làm trang trắng (sửa trước khi đưa lên).

Cố ý khác luật: không có mới. Mã nguồn sản phẩm còn nối bằng `' · '` (record-board, record-detail, members, collection-list, history, applications): Dev sửa theo KV10, ghi trong PR.
