# K01 · Kit "Quản lý bán hàng": stories và tiêu chí nghiệm thu

> Trạng thái: **spec đã duyệt** (product owner, 24/12/2026; Q1–Q9 theo đề xuất, nên S18 giữ) · PM · 24/12/2026 · Nguồn: [brief](brief.md), `origin/main` tại `cdcc100`.
> **25 story:** 18 story nghiệp vụ (16 `size:core`, 2 `size:routine`: S05, S13) và 7 story lõi theo [ADR-026](../../../architecture/adr/ADR-026-chung-tu-ban-hang-ton-kho.md): P1–P4 (§11, `size:core`, thêm 24/12/2026 sau khi ADR-026 duyệt, Q1–Q4 theo đề xuất), P6 (`size:core`, thêm 25/12/2026), P7 và P8 (`size:core`, thêm 29/12/2026).
> **Issue (24/12/2026):** S01 #240, S02 #241, S03 #242, S04 #243, S05 #244, S06 #245, S07 #246, S08 #247, S09 #248, S10 #249, S11 #250, S12 #251, S13 #252, S14 #253, S15 #254, S16 #255, S17 #256, S18 #257. Cổng: ADR-026 #274 (Tech Lead), UX luồng K01 #275, khoá chữ #276. Mọi story `status:draft` tới khi cổng và story đứng trước xong. Story lõi (24/12/2026): P1 #280, P2 #281 (`status:ready`), P3 #282, P4 #283 (`status:draft`, chờ UX #275).
> **25/12/2026 (sau soát trước S04–S10):** sửa theo quyết định người dùng gộp 4 nhóm A–D ([comment trên PR #334](https://github.com/ducleo0/kitbase/pull/334)), nguồn chi tiết là comment Tech Lead/UX trên #243–#249 và `flows/K01.md` mục "Soát trước S04 đến S10" (B1–B10). Đổi: thêm story lõi **K01-P6** #336 (trước S06, `status:draft` chờ hợp đồng ADR-026 §6.8 ở PR #338); S04 dòng tồn tạo ở biến động đầu tiên (ca 1, 4, 6, thêm ca 11), sửa ca 2, 3, 5 (sổ ở trang chi tiết Kho); S05 tách Kiểm kho và Cộng hoặc trừ; lời từ chối dùng câu không chỗ trống (S04 ca 6, S08–S10 ca 2); S06 tạo cột trạng thái thanh toán; S08 ca 7 và hai form Huỷ; **S10 làm trước S09**. P5 (#316) là việc lõi theo #310, chỉ ghi ở issue.
> **27/12/2026 (soát sẵn sàng sau khi S04 merge, PR #349):** S05 và S06 chuyển `status:ready`. Làm rõ, không đổi phạm vi: S05 ca 1 bỏ chữ lặp "lý do kiểm kho", ghi danh sách lý do của hai thao tác; S06 ca 9 ghi cột khách hiện gì trước S07.
> **29/12/2026 (sau soát trước S11–S18):** sửa theo [quyết định trên PR #364](https://github.com/ducleo0/kitbase/pull/364) (chat chính duyệt theo uỷ quyền của product owner). Thêm hai story lõi **K01-P7** #366 (ngay sau S06, gộp #298 phần Dev và #302) và **K01-P8** #367 (trước S16–S18). Thứ tự và phụ thuộc theo ADR-026 §11. Tiêu chí đổi, mỗi chỗ có dòng "Sửa 29/12/2026" ghi lý do ở cuối story: S10 ca 7, 8; S11 ca 3, thêm ca 8; S12 ca 3, 6, 7, 9, thêm ca 10–12; S14 ca 4, 5, 8; S15 ca 2; S16 ca 1, 2, 4, 5; S17 ca 2, 3, 4; S18 ca 1, 2. Các mục ADR-026 §6.9, §9, §13 và `module-manifest.md` §3.10–§3.12, §6 dẫn dưới đây có từ PR #365; chữ và màn từ PR #364.
> Tên bảng, trường, trạng thái theo mục "Module và bảng" của brief. "Quyền xem đơn", "quyền sửa giá"... là khoá quyền module theo ADR-015; tên khoá do Dev đặt. "Cổng N" là mục N trong "Cổng kỹ thuật" của brief, đã chốt ở ADR-026 (duyệt 24/12/2026).

## Thứ tự và đợt

```mermaid
flowchart LR
  subgraph D0["Lõi · ADR-026"]
    P1["P1 · Tiền, số, đúng/sai trên admin"]
    P2["P2 · Lớp lệnh cho chứng từ"]
    P3["P3 · Form có dòng con, tính thử"]
    P4["P4 · Form thao tác, tạo từ bản ghi cha"]
    P6["P6 · Chọn hàng, điền sẵn, câu sau khi lưu, lệnh chạy ngay"]
    P7["P7 · Form có bản ghi cha, form tạo"]
    P8["P8 · Dải số, lọc ngày, khối liên quan"]
  end
  subgraph D1["Đợt 1 · Sản phẩm, tồn kho"]
    S01["S01 · Sản phẩm, nhóm hàng"] --> S02["S02 · Biến thể"]
    S01 --> S03["S03 · Kit Bán hàng"]
    S02 --> S04["S04 · Tồn kho, sổ biến động"]
    S04 --> S05["S05 · Kiểm kho, cộng hoặc trừ"]
  end
  subgraph D2["Đợt 2 · Đơn hàng, thu tiền"]
    S06["S06 · Đơn nhiều dòng"]
    S07["S07 · Khách, kênh, giảm giá, phí giao"] --> S08["S08 · Xác nhận, huỷ, giữ hàng"]
    S08 --> S10["S10 · Thu tiền đơn"]
    S10 --> S09["S09 · Giao hàng, hoàn thành"]
    S09 --> S11["S11 · Bán tại quầy"]
  end
  subgraph D3["Đợt 3 · Nhập hàng"]
    S13["S13 · Nhà cung cấp"] --> S14["S14 · Phiếu nhập"]
    S14 --> S15["S15 · Trả nhà cung cấp, công nợ"]
  end
  subgraph D4["Đợt 4 · Trả hàng, sổ quỹ, khách"]
    S12["S12 · Trả hàng, hoàn tiền"]
    S16["S16 · Sổ quỹ"]
    S17["S17 · Lịch sử mua của khách"]
    S18["S18 · Tổng quan"]
  end
  S04 --> S06
  P1 --> S01
  P2 --> S04
  P2 --> S06
  P3 --> S06
  P3 --> S12
  P3 --> S14
  P3 --> P4
  P4 --> P6
  P6 --> S06
  P4 --> S08
  P4 --> S09
  P4 --> S10
  S03 --> S06
  S06 --> P7
  P7 --> S07
  S10 --> S13
  S04 --> S14
  S11 --> S12
  S12 & S15 --> P8
  P8 --> S16 & S17
  S16 & S17 --> S18
```

**Thứ tự làm từ S06 (29/12/2026, ADR-026 §11):** S06 → P7 → S07 → S08 → S10 → S09 → S11 → S12. Từ khi S10 xong, nhánh S13 → S14 → S15 chạy song song được với S09 → S11 → S12 (khác module; cả hai cùng thêm vào `packages/kits/sales`, nhánh merge sau thì rebase). Cả hai nhánh xong thì P8 → S16, S17 → S18. #360 (thứ tự module, bảng con không lên thanh bên) là một PR riêng, không chạy cùng lúc với phần kit của S06, P7 hay P8; nên xong trước S10 để lần thu, dòng đơn không hiện trên thanh bên.

| Story | Chờ thêm | Cần UX | Cần ADR |
|---|---|---|---|
| P1, P2 | — | Không | ADR-026 §3–§5, §7 (đã duyệt) |
| P3, P4 | UX #275 theo ADR-026 §6; P4 sau P3 | Có (#275) | ADR-026 §6 |
| P6 | P3, P4, P5 (đã merge); hợp đồng Tech Lead ghi vào ADR-026 §6 | Không (đã chốt B1, B4, B5 ở `flows/K01.md`; picker theo `components/K01.md`) | ADR-026 §6.1, §6.2, §6.3, §6.6 (làm rõ cho P6) |
| P7 | S06 (cùng sửa form admin); PR #364, #365 merge | Không (chữ `admin.line_*` ở PR #364) | ADR-026 §6.9, §6.6 (PR #365) |
| P8 | P7; thứ tự: sau S12, S15 | Đã chốt (chữ `admin.range*`, `admin.figure*` ở PR #364) | ADR-026 §9.1, §9.2, §9.4 (PR #365) |
| S01 | P1 | Khoá chữ (`ux-lite`) | ADR-026 §7 |
| S02 | S01 | Khoá chữ | ADR-026 §7 |
| S03 | S01 | Không (màn Ứng dụng C06-S08) | Không (ADR-005, 015, 016) |
| S04 | S02, P2 | Khoá chữ | ADR-026 §2, §3 |
| S05 | S04 | Khoá chữ | Không |
| S06, S07 | S03, S04, P2, P3, **P6**; S07 thêm **P7** | **Có** (luồng K01: tạo đơn nhiều dòng) | ADR-026 §4, §6 |
| S08 | S07, P4, P6 | **Có** (chi tiết đơn, các bước) | ADR-026 §2.3, §3.3, §6.3 |
| S10 | S08, P4, P6, **P7** | **Có** (thu tiền đơn) | ADR-026 §1, §6.3, §6.9, §7, §13.1, §13.2 |
| S09 | **S10** (cột còn phải thu), P4, P6 | **Có** (chi tiết đơn, các bước) | ADR-026 §2.3, §3.3, §6.3, §7 |
| S11 | S09, S10, **P7** | Đã chốt (`flows/K01.md` B11, B12, B19) | ADR-026 §13.1, §13.2 |
| S12 | S11 (cùng module, làm nối tiếp), S10, P3, **P7** | Đã chốt (B14, B18, B19) | ADR-026 §6.9 B, §13.2, §13.3 |
| S13 | S03; thứ tự: sau S10 (khai phụ thuộc Thu chi một lần) | Đã chốt (theo mẫu C05) | ADR-026 §13.5, §13.7 |
| S14 | S13, S04, P3, P6, **P7** | Đã chốt (B13, B14) | ADR-026 §4, §13.4, §13.5 |
| S15 | S14, S10, **P7** | Đã chốt (B13, B14, B19) | ADR-026 §13.1, §13.5 |
| S16 | S10, P7, **P8** | Đã chốt (B15, B19) | ADR-026 §9.1, §9.2, §13.6 |
| S17 | S09, S12 (giá trị hàng trả), **P8** | Đã chốt (B16, B17) | ADR-026 §9.4, §13.6 |
| S18 | S11, S12, S15, S16, S17, **P8** | Đã chốt (Luồng 10, PR #323) | ADR-026 §9.1, §9.3, §13.7; `module-manifest.md` §6.2 |

- Mỗi đợt xong thì product owner test trên máy được: đợt 1 quản lý hàng và tồn; đợt 2 bán online và tại quầy; đợt 3 nhập hàng; đợt 4 trả hàng, sổ quỹ.
- Mọi story là lát dọc: lệnh, truy vấn, khai báo màn trên admin tự sinh (danh sách, chi tiết, form, bảng theo trạng thái khi có), khoá chữ, test. Màn theo mẫu C05 / #232 đã duyệt không làm prototype riêng.
- **Mọi story kiểm chung** (không nhắc lại trong từng story):
  - Thiếu quyền, sai workspace, module chưa bật hoặc đã tắt: bị từ chối, không đổi dữ liệu (gate C02-S06).
  - Chạy thử không đổi gì; duyệt thì áp dụng đúng bản đã xem; dữ liệu đổi sau chạy thử thì yêu cầu bản nháp mới (C03).
  - Mọi lệnh có nhật ký; sự kiện trong outbox cùng transaction, payload chỉ có định danh, số lượng, số tiền, trạng thái; không có tên, SĐT, địa chỉ, ghi chú.
  - Log của mọi ca không chứa tên người nhận, SĐT, địa chỉ, ghi chú, người nộp/nhận tiền của fixture (luật 6).
  - Tiền là số nguyên đồng, không âm trừ khi tiêu chí nói khác; thời gian lưu UTC, ngày hiểu theo giờ Việt Nam (luật 7).
  - Hiển thị đúng ở 360px và trên máy tính; chữ lấy từ `docs/design/copy/vi.md`.
  - `packages/platform` không nhắc id module hay kit của K01.
  - Đổi manifest hoặc schema sự kiện thì ghi `CHANGELOG.md` của module.
- Dữ liệu chạy nghiệm thu: theo "Ví dụ nghiệm thu" của brief.

---

## Lõi · ADR-026 (thêm 24/12/2026)

Các story lõi theo [ADR-026](../../../architecture/adr/ADR-026-chung-tu-ban-hang-ton-kho.md) §11, đứng trước story nghiệp vụ dùng chúng. Mọi phần thêm vào lõi dùng chung cho kit sau: `packages/platform` không nhắc id module hay kit của K01; test lõi dùng **module fixture trung lập** (như C02, C05). Mọi test chạy trên Postgres thật; bằng chứng theo ADR-026 §12. Thứ tự: P1 và P2 song song ngay; P3 sau UX #275 (mục 6); P4 sau P3; P6 trước S06; P7 ngay sau S06; P8 trước S16–S18. Tech Lead cập nhật `module-manifest.md` chuẩn 1.4 khi P2, P3 bắt đầu.

### K01-P1 · Tiền, số, đúng/sai trên admin tự sinh

**Là** người dùng admin, **tôi muốn** cột số tiền, số lượng và có/không của module hiện, nhập, lọc, sắp đúng định dạng **để** dùng được giá bán, tồn kho, cờ theo dõi tồn trên mọi màn.

**Tiêu chí chấp nhận**

1. Given module fixture khai cột `int`, `money`, `bool` trong list, detail, form, When validator chạy, Then nhận (allowlist ADR-019 §5 thêm ba kiểu); `address`, `json` vẫn bị từ chối.
2. Given cột `money` 1250000, When hiện trên bảng, panel, chi tiết, điện thoại, Then `1.250.000 ₫` căn phải; `int` 1096 hiện `1.096`; `bool` hiện ô vuông + Có/Không, đúng mẫu C16 (flow C05 bảng "Hiện và sửa theo kiểu").
3. Given ô nhập tiền, When gõ `1250000` hoặc `1.250.000`, Then gửi số nguyên 1250000; gõ chữ hoặc phần thập phân, Then `admin.invalid_money` tại ô, không gửi. `int` sai báo `admin.invalid_int`.
4. Given ô `bool` trên bảng (≥768px) có quyền sửa, When bấm, Enter hoặc Space, Then đổi và lưu ngay, có toast Hoàn tác (C05-S18).
5. Given lọc cột `int`/`money` với `eq`, `gt`, `gte`, `lt`, `lte`, `isNull` và `bool` với `eq`, When gọi truy vấn và dùng Lọc trên admin, Then đúng; cột `int`/`money` trong `sorts` sắp đúng, có index.
6. Given cột khai `derived`, When hiện, Then chỉ đọc ở mọi nơi (không ô sửa, không có trong form); vẫn lọc, sắp, dùng trong bộ lọc có tên được (ADR-026 §7).
7. Given renderer và ô nhập, When so với C16-S06 (#270), Then dùng chung một bộ (story nào làm trước thì dựng, story sau dùng lại); PR ghi rõ bộ nào dùng chung.

**Agent:** không thêm; công cụ đọc nhận giá trị số nguyên như hiện tại.
**Ngoài phạm vi:** số thập phân cho cột module, `address`, `json`; font cột số ngoài mẫu đã duyệt.
**Phụ thuộc:** ADR-026 §7; ADR-019 §5; C05-S18 cho ca 4 (chưa merge thì ca 4 kiểm ở form, ghi trong PR). **Size:** core.

---

### K01-P2 · Lớp lệnh cho chứng từ: cột suy ra, hoàn tác lồng, số chứng từ, liên kết chứng từ

**Là** người viết module chứng từ, **tôi muốn** Lớp lệnh hỗ trợ cột tổng dồn, hoàn tác qua lệnh lồng, mã chứng từ tự tăng và liên kết ngược tới chứng từ của module khác **để** đơn, tồn, tiền luôn đúng khi nhiều người thao tác và khi hoàn tác.

**Tiêu chí chấp nhận**

1. **Cột `derived`:** Given module fixture có bảng tổng dồn khai `derived`, When hoàn tác lần chạy A sau khi lần chạy B (khác chứng từ) đã đổi cùng dòng tổng dồn, Then hoàn tác A thành công và số tổng dồn đúng (lệnh ngược cộng trừ số chênh); cột không `derived` bị đổi sau vẫn chặn vì xung đột như cũ. Validator từ chối `derived` trên kiểu ngoài `int`, `money`, `bool`, `enum`, `date`, `datetime` và khi làm đích binding form; lệnh chỉ đổi cột `derived` không tăng `revision`.
2. **Dấu vân tay (Q2 a):** Given bản nháp chạy thử, When chỉ cột `derived` hoặc `autoNumber` đổi trước lúc duyệt, Then duyệt không yêu cầu bản nháp mới; lệnh vẫn kiểm lại điều kiện (ví dụ đủ hàng) lúc áp dụng. ADR-002 §4 ghi theo.
3. **Hoàn tác lồng:** Given lệnh cấp trên cùng gọi lồng hai lệnh `internal` có `inverse: { kind: 'caller' }`, When hoàn tác, Then lõi chỉ gọi `inverse.build` của lệnh cấp trên cùng, kèm `nested` (tên, input, output theo thứ tự chạy); kiểm xung đột chạy trên mọi `audit_change` của lần chạy. Lệnh `caller` ở cấp trên cùng: validator và lõi từ chối. Lệnh lồng có `inverse: none` vẫn chặn hoàn tác cả lần chạy. `platform.install_kit` không đổi hành vi.
4. **Lệnh lồng có kiểm quyền:** Given `ctx.execute(call, { checkPermission: true })` và actor thiếu khoá quyền của lệnh lồng, When chạy, Then `workspace.forbidden`, cả lô không lưu; không có cờ thì giữ hành vi ADR-002 §3.
5. **Số chứng từ:** Given 20 lần tạo song song trên cùng dãy, When áp dụng, Then 20 mã khác nhau liên tiếp (`prefix` + tối thiểu 6 chữ số); chạy thử không tiêu số; hoàn tác tạo bỏ trống số, làm lại giữ mã cũ; dãy của workspace A và B độc lập (RLS); `series` không thuộc module đang chạy bị từ chối; `prefix` ngoài A–Z 1–5 ký tự bị từ chối. Cột `autoNumber` là `readOnly`, unique `(workspace_id, code)`, bỏ khỏi dấu vân tay.
6. **`docref`:** Given lệnh `internal` nhận `source`, When gọi lồng từ module khác với `source.entity` không thuộc `ctx.callerModule`, Then bị từ chối; gọi ở cấp trên cùng thì `callerModule` là `null` và bị từ chối. Đọc `include.refs` cho cột `docref`: gom theo entity, không N+1; người không có quyền xem đích hoặc module đích tắt thấy `{ hidden: true }`, không có tiêu đề; lọc `eq` theo `{ entity, id }` dùng index.
7. Given migration, When nâng từ bản trước trên dữ liệu có sẵn, Then chỉ thêm `platform.document_sequence` (RLS, không trigger nhật ký), không đổi bảng cũ, không backfill; sao lưu, khôi phục (ADR-023) có bảng mới.
8. Given toàn bộ test C01–C06, C14 hiện có, When chạy, Then đạt nguyên trạng.

**Agent:** không thêm công cụ; bản nháp agent hưởng Q2 (a) ở ca 2.
**Ngoài phạm vi:** dò `docref` ngược khi xoá đích (ADR-026 §3.3 không cần); đổi tiền tố đã cấp.
**Phụ thuộc:** ADR-026 §3.1–§3.4, §4, §5, Q2; ADR-002, ADR-009 §6. **Size:** core.

---

### K01-P3 · Form có dòng con và tính thử

**Là** người tạo chứng từ, **tôi muốn** nhập nhiều dòng trong một form và thấy tiền tính lại ngay khi gõ **để** lập đơn, phiếu nhập, phiếu trả trên một màn, cả trên điện thoại.

**Tiêu chí chấp nhận**

1. Given module fixture khai `form.lines` (input mảng, entity dòng cùng module, `parentColumn`, `query`, `lineIdInput`, `fields`, `bindings`, `min`, `max` ≤ 100), When validator chạy, Then nhận; binding dòng trỏ cột không có, `readOnly`, `derived`, sai kiểu, `parentColumn` không phải `ref` về entity của form hoặc không có trong `filters` của `lines.query`, phần tử có ô lồng hai cấp: bị từ chối.
2. Given form tạo, When thêm, bớt dòng rồi lưu, Then gửi một lệnh với cả mảng; số dòng ngoài `min`…`max` không gửi được, báo tại form.
3. Given form sửa, When chỉ đổi ô đầu chứng từ, Then gửi patch không có mảng dòng; When thêm, bớt hoặc đổi bất kỳ dòng nào, Then gửi toàn bộ mảng hiện tại (dòng cũ mang id, dòng mới không id, dòng vắng = bỏ); nhật ký ghi theo từng dòng; form nạp dòng bằng một lượt đọc cùng lô với đầu chứng từ.
4. Given `form.quote`, When đổi ô ảnh hưởng tới tiền hoặc dòng, Then admin gọi tính thử sau 300 ms kể từ lần gõ cuối, tối đa một yêu cầu đang chạy (yêu cầu cũ bị bỏ); hiện `values`, `lines[].values`, `issues` đúng ô; `defaults` chỉ điền ô còn trống, ô người dùng đã sửa không bị ghi đè.
5. Given lệnh lưu, When `quote` và lệnh cùng dữ liệu, Then cùng kết quả (một hàm tính dùng chung, test so); `quote` không ghi, không tạo bản nháp, không trả giá vốn, đánh dấu `pii`; p95 < 150 ms cho 20 dòng trên fixture.
6. Given lỗi theo dòng `lines.2.quantity` hoặc lỗi cấp dòng `lines.2`, When lưu, Then focus đúng ô của dòng 3 hoặc hiện lỗi dưới dòng 3; dữ liệu đã nhập còn.
7. Given hai form cùng entity + mode phân biệt bằng `key`, When metadata trả về, Then admin mở đúng form theo `key`; form không `key` của module hiện có giữ nhận diện cũ, test hợp đồng C05, C06 đạt nguyên trạng.
8. Given `contract-check` (ADR-019 §6.1, #198), When thêm form có `key` mới, `quote`, ô `lines.fields` thì minor; bỏ, đổi `lines.input`, `lines.entity`, `parentColumn`, `lineIdInput`, binding dòng, `quote`, giảm `max` thì major.
9. Given 360px, When nhập dòng, Then trình bày theo thiết kế UX #275 (dòng là thẻ xếp dọc, chọn hàng toàn màn) và làm được không xoay ngang, không phóng to.

**Agent:** `quote` là công cụ đọc ("báo giá đơn này") khi module khai.
**Ngoài phạm vi:** dòng lồng hai cấp, kéo thả dòng, quét mã vạch (ADR-026 §6.6: quay lại Tech Lead).
**Phụ thuộc:** UX #275 theo ADR-026 §6; ADR-026 §6.1, §6.2, §6.4, §6.5, §6.6; ADR-019 §2–§4. **Size:** core.

---

### K01-P4 · Form thao tác và form tạo từ bản ghi cha

**Là** người xử lý chứng từ, **tôi muốn** bấm một nút trên trang chi tiết (giao đi, huỷ có lý do, thu tiền) và nhập vài ô cần thiết **để** đi tiếp bước nghiệp vụ mà không mở form sửa cả chứng từ.

**Tiêu chí chấp nhận**

1. Given module fixture khai form `mode: 'action'` với `idInput` và lệnh của chính module, When mở trang chi tiết hoặc panel xem nhanh, Then có nút thao tác; ô bắt buộc được kiểm trước khi gửi; gửi đủ mọi ô (không tính patch).
2. Given `availableWhen: { field, in }`, When trạng thái bản ghi ngoài danh sách, Then nút ẩn; gọi lệnh trực tiếp vẫn bị lệnh từ chối theo trạng thái.
3. Given form `create` của bảng con khai `parent: { input, entity }`, When mở từ trang chi tiết của bản ghi cha, Then admin điền `parent.input` bằng id cha và không hiện ô đó; lưu xong về trang cha, có toast Hoàn tác. Áp dụng được cho entity của module khác mà module có `dependsOn` (ví dụ form của Kho mở từ trang biến thể của Sản phẩm).
4. Given cạnh máy trạng thái khai `form: '<key>'`, When thả thẻ trên bảng theo trạng thái hoặc đổi trạng thái trên dòng (C05-S19), Then mở form thao tác đó với `toInput`, `expectedFromInput` điền sẵn; huỷ form thì thẻ về cột cũ, không gửi gì. Cạnh không khai `form` giữ đúng ADR-019 §2.
5. Given lỗi lệnh (trạng thái đã đổi, thiếu quyền), When gửi form thao tác, Then lỗi hiện trong form, dữ liệu đã nhập còn; khoá chống gửi lặp như form hiện có.
6. Given vai chỉ xem hoặc thiếu khoá quyền của lệnh, When mở chi tiết, Then không có nút.
7. Given `contract-check`, When thêm form `action` có `key` mới hoặc `form` cho cạnh mới thì minor; bỏ, đổi `form` của cạnh đã có, `parent` đã có thì major.
8. Given 360px, When dùng nút thao tác và form tạo từ bản ghi cha, Then theo thiết kế UX #275, vùng chạm 44px.

**Agent:** không thêm; agent gọi thẳng lệnh tương ứng.
**Ngoài phạm vi:** thao tác hàng loạt (N42).
**Phụ thuộc:** K01-P3 (khối `form` 1.4, `key`); UX #275; ADR-026 §6.3, §6.6; C05-S19 cho ca 4 phần "đổi trạng thái trên dòng" (chưa merge thì kiểm phần bảng theo trạng thái, ghi trong PR). **Size:** core.

---

### K01-P6 · Chọn hàng nhiều món, điền sẵn đầu chứng từ, câu sau khi lưu và lệnh chạy ngay

Issue #336. Thêm 25/12/2026 theo quyết định người dùng (nhóm C, [comment trên PR #334](https://github.com/ducleo0/kitbase/pull/334)) sau soát trước S04–S10: gom năm chỗ admin tự sinh chưa làm được mà màn đã duyệt cần (`flows/K01.md` mục "Soát trước S04 đến S10" B1, B4, B5; #245 mục 1; #246 mục 1). Hợp đồng: ADR-026 §6.8 (A–E), §6.6 và `module-manifest.md` §3.9 (PR #338; luật validator và chuỗi lỗi ở đó, Dev theo đúng bản ADR). Test lõi dùng **module fixture trung lập**: `packages/platform` không nhắc id module hay kit của K01.

**Là** người lập chứng từ, **tôi muốn** chọn nhiều món hàng một lượt kèm giá và số còn bán được, được điền sẵn thông tin đầu chứng từ, thấy câu báo đúng việc vừa làm và bấm một lần cho thao tác không cần nhập gì **để** lên đơn trên điện thoại trong khoảng 2 phút và không bấm thừa.

**Tiêu chí chấp nhận**

1. **Picker chọn hàng (`lines.picker`):** Given form có dòng bảng khai `lines.picker` gồm `input` (ô `ref` của phần tử dòng), `quantityInput` (ô số nguyên của phần tử dòng), `query` (**truy vấn chọn của chính module sở hữu form**, hình cố định `{ q?, cursor?, limit? } → { items: { id, title, values }[], nextCursor }`), `columns` (0–3 cột, `kind` là `text`, `code`, `int` hoặc `money`), `status?` và `keys`, When validator chạy, Then nhận. Bị từ chối, mỗi ca một test với đúng chuỗi lỗi của `module-manifest.md` §3.9: `query` không thuộc module của form hoặc không phải truy vấn chọn; input hay output của `query` sai hình; `input` không phải ô `ref` của phần tử dòng; `quantityInput` không phải ô số nguyên; quá 3 cột hoặc `kind` ngoài danh sách; `picker` trên dòng giá trị (§6.7); thiếu khoá trong `keys`.
2. Given picker trên module fixture, When mở rồi gõ tìm, Then admin gọi truy vấn chọn khi mở và theo nhịp 300 ms khi gõ, cuộn tới cuối thì đọc tiếp bằng `nextCursor`; mỗi kết quả hiện `title`, các cột phụ theo `kind` (tiền theo đồng, số nhóm kiểu vi-VN, mã chữ mono), nhãn trạng thái có chữ, icon và tông theo `status`; giá trị `null` thì bỏ cột đó. Bản ghi mà truy vấn chọn của fixture loại (ví dụ ngừng bán) không hiện. Truy vấn chọn đọc truy vấn của module khác theo quyền người xem (`query(name, input)` trong bối cảnh truy vấn tự viết, ADR-018 A3): người xem không có quyền đọc nguồn của một cột thì cột đó trống, picker vẫn dùng được.
3. Given picker, When chạm món A hai lần và món B một lần rồi bấm thêm, Then form có dòng A số lượng 2 và dòng B số lượng 1 theo thứ tự chạm lần đầu, ô khác để trống cho `quote` điền, tính thử chạy lại (K01-P3 ca 4). Given form đã có dòng A, When chọn A thêm 1 rồi bấm thêm, Then số lượng dòng A tăng 1, không thêm dòng mới. Đóng picker không bấm thêm thì không đổi gì.
4. Given dòng đã lưu trỏ tới bản ghi nay không còn trong kết quả truy vấn chọn, When mở form sửa, Then dòng vẫn hiện đúng tên (tên lấy theo `include.refs` của `lines.query`, không qua truy vấn chọn).
5. Given truy vấn chọn không có kết quả, chưa có bản ghi nào, hoặc tải lỗi, When mở picker, Then hiện trạng thái rỗng (`keys.empty` hoặc `admin.pick_empty`) hoặc lỗi kèm Thử lại trong khung picker; dữ liệu đã nhập trên form còn nguyên. Given số dòng sau khi thêm vượt `max`, When bấm thêm, Then không thêm dòng nào, picker giữ lựa chọn và báo `admin.lines_max`.
6. **Điền sẵn đầu chứng từ (`defaults` trong `quote`):** Given form `create` có output `quote` chứa `defaults` cấp đầu, When có output mới, Then ô trống và ô do `defaults` điền nhận giá trị mới; khoá biến mất khỏi `defaults` thì ô do `defaults` điền về trống; ô người dùng đã nhập (kể cả xoá trắng) không bao giờ bị đổi. Form có `defaults` thì admin gọi lại `quote` khi bất kỳ ô nào trong input đổi, cùng nhịp 300 ms, tối đa một yêu cầu đang chạy. Form `edit`, `action` bỏ qua `defaults` cấp đầu.
7. Given `defaults` chứa dữ liệu cá nhân, When chạy, Then `quote` vẫn đánh dấu `pii` (ADR-026 §6.2), log không chứa giá trị điền sẵn; người xem không có quyền đọc nguồn của giá trị thì `defaults` không có khoá đó, ô không được điền, không có lỗi. Ô có `prefill` (§6.3) được coi như người dùng nhập.
8. **Câu sau khi lưu (`form.doneKey`):** Given form (mọi mode) khai `doneKey`, When lệnh áp dụng thành công, Then toast dùng câu đó kèm Hoàn tác, `{code}`, `{name}` điền bằng tiêu đề của bản ghi nguồn (form `action`, form có `parent`) hoặc bản ghi vừa lưu (form `create` không cha, form `edit`); chưa có tiêu đề thì dùng toast chung, không bao giờ hiện chỗ trống thô. Form không khai `doneKey` và sửa trên ô giữ toast như hiện nay (test hồi quy). Kiểm copy từ chối `doneKey` không có trong `copy/vi.md` hoặc có chỗ trống khác `{code}`, `{name}`.
9. **Form sửa theo trạng thái:** Given form `edit` khai `availableWhen` (cột mà cả view chi tiết và `query` của form sửa đều đọc) và `placement: 'menu'`, When bản ghi ở trạng thái ngoài `availableWhen`, Then không có lối Sửa trên trang chi tiết và panel xem nhanh, ô của dòng đó trên lưới hiện chỉ đọc; mở thẳng đường dẫn sửa vẫn được nhưng lệnh từ chối như hiện nay. Trong trạng thái cho phép, Sửa nằm trong menu "…" (nhãn `labelKey`, vắng thì `admin.edit`), trước nhóm `tone: 'danger'`. Form `edit` không khai các khoá này giữ liên kết "Sửa bản ghi" như hiện có.
10. **Lệnh chạy ngay:** Given form `action` có `fields` rỗng, không `lines`, không `bodyKey`, không `tone`, When bấm ở nút chính, menu "…", panel xem nhanh, hoặc đổi trạng thái qua cạnh có `form` trỏ tới form đó, Then lệnh chạy ngay không mở hộp; trong lúc chạy nút bị khoá (`admin.saving`), bấm lần hai không gửi thêm lệnh; xong thì đọc lại bản ghi, toast kèm Hoàn tác. Lệnh bị từ chối (trạng thái đã đổi, thiếu quyền) thì trang chi tiết hiện **hộp lỗi đầu trang** với lời từ chối (kèm `admin.action_conflict` khi trạng thái đã đổi), dữ liệu không đổi; trên kanban như hiện có (`admin.board_reverted`). Form có `bodyKey` hoặc `tone: 'danger'` vẫn mở hộp dù không có ô. Validator: chỉ form `action` được có `fields` rỗng.
11. Given `contract-check`, When thêm hoặc đổi từng khoá mới, Then phân loại đúng bảng ADR-026 §6.6: thêm hoặc đổi khoá hiển thị là minor; bỏ `picker`, đổi `picker.input`, `picker.quantityInput` hoặc `picker.query` là major; mỗi khoá một test.
12. Given 360px, When dùng picker, Then picker mở toàn màn (từ 768px là hộp thoại), ô tìm tự focus, nút bớt/thêm số lượng trên dòng 44px, chọn nhiều và bấm thêm được không cần xoay ngang hay phóng to; số đã chọn được đọc qua vùng `aria-live` (`keys.picked`).
13. Given toàn bộ test C05, C06, C16 và K01-P1–P5 hiện có, When chạy, Then đạt nguyên trạng; module không khai khoá mới có metadata và hash phần form như trước.

**Agent:** không thêm công cụ. `defaults` có trong output của `quote` (công cụ đọc "báo giá đơn này"); agent vẫn gọi thẳng lệnh qua Lớp lệnh (chạy thử, áp dụng), không qua picker hay bước bỏ hộp.
**Ngoài phạm vi:** tham số số trong lời từ chối (quyết định nhóm B: câu không chỗ trống); toast hoặc nút mang số tiền; ô hiện theo điều kiện trong form; tông và icon cho cột `enum` nói chung (`status` chỉ dùng trong picker); quét mã vạch (N70); truy vấn chọn của Đơn hàng (S06 viết) và của Phiếu nhập (S14 viết); chọn bản ghi cho trường Relation của C16 (C16-S07).
**Phụ thuộc:** K01-P3, K01-P4, K01-P5 (#316, đã merge); hợp đồng ADR-026 §6.8, §6.6 và `module-manifest.md` §3.9 (PR #338, người dùng duyệt khi merge; cần merge trước khi code); `flows/K01.md` B1, B4, B5 và `components/K01.md` dòng picker. Chạm `record-picker.tsx`, `record-lines.tsx`, `record-form.tsx`, `record-detail.tsx`: không chạy song song với C16-S06, S07, S08; một Dev làm nối tiếp. Story lớn hơn mức 1–2 ngày thường lệ (người dùng chốt gộp một story): Dev được chia nhiều PR dưới cùng issue theo nhóm ca (1–5; 6–8; 9–10), mỗi PR đủ test cho phần của nó. **Chặn:** S06 (picker), S07 (`defaults` đầu đơn), S08–S10 (`doneKey`, Sửa đơn theo trạng thái, lệnh chạy ngay). **Size:** core.

---

### K01-P7 · Form có bản ghi cha và form tạo

Issue #366. Thêm 29/12/2026 ([quyết định trên PR #364](https://github.com/ducleo0/kitbase/pull/364)) sau soát trước S11–S18: cùng một nhóm thiếu lặp ở S07, S10, S11, S12, S14, S15, S16 (H2–H5, H7, H8 ở `flows/K01.md` mục "Soát trước S11 đến S18"). **Gộp #298 (phần Dev) và #302**, vì cùng sửa `record-lines.tsx`. Hợp đồng: ADR-026 §6.9 A–E, §6.6 và `module-manifest.md` §3.10 (PR #365; luật validator, chuỗi lỗi và metadata ở đó, Dev theo đúng bản ADR). Test lõi dùng **module fixture trung lập**.

**Là** người lập và xử lý chứng từ, **tôi muốn** nút chỉ hiện khi làm được, form mở ra đã có sẵn dòng hàng và giá trị thường dùng, khối dòng trên trang chứng từ có số lượng và số tiền **để** thu tiền, trả hàng, bán tại quầy trên điện thoại mà không gõ lại thứ đã có.

**Tiêu chí chấp nhận**

1. **Nút theo trạng thái bản ghi cha, khai báo:** Given form `create` có `parent` khai `availableWhen` trên cột `enum` của bản ghi cha và `placement: 'menu'`, When validator chạy, Then nhận. Mỗi luật về `availableWhen`, `placement` trong bảng `module-manifest.md` §3.10 (bảng cha ở module khác, cột không phải `enum`, giá trị ngoài danh sách, không view chi tiết nào của bảng cha đọc cột đó, khai trên form không được phép) có một test từ chối với đúng chuỗi lỗi.
2. **Nút theo trạng thái, trên màn:** Given form đó, When bản ghi cha có giá trị ngoài `availableWhen`, Then trang chi tiết và panel xem nhanh không có nút; trong `availableWhen` thì có, nằm trong menu "…" khi khai `placement: 'menu'`, là lệnh chính khi không khai. Gọi thẳng lệnh khi trạng thái không cho phép vẫn bị lệnh từ chối. Form có `parent` không khai hai khoá này giữ hành vi hiện có.
3. **Dòng dựng sẵn (`lines.initial`), khai báo:** Given form `create` có `parent` khai `lines.initial` `{ query, input, quantityInput }`, When validator chạy, Then nhận; mỗi luật về `initial` ở §3.10 (form không có cha, dòng giá trị, dùng cùng `picker`, `input` hay `quantityInput` sai loại ô, truy vấn khác module, sai hình input hoặc output) có một test từ chối.
4. **Dòng dựng sẵn, trên màn:** Given truy vấn trả 3 dòng, When mở form từ trang bản ghi cha, Then form có đủ 3 dòng theo đúng thứ tự, tên dòng chỉ đọc, ô số lượng có nút bớt và thêm, nhỏ nhất là 0; không có nút thêm dòng hay bỏ dòng.
5. Given 3 dòng, người dùng để dòng 1 và 2 bằng 0, dòng 3 bằng 2, When lưu, Then admin gửi cả 3 dòng, kể cả dòng 0; lệnh fixture tự bỏ dòng 0. Given lệnh trả lỗi `lines.2.quantity`, Then lỗi hiện dưới ô của dòng 3 và ô đó được focus; dữ liệu đã nhập còn.
6. Given truy vấn trả mảng rỗng, When mở form, Then hiện `admin.lines_empty`, nút lưu vẫn bấm được và lý do từ chối của lệnh hiện ở hộp lỗi đầu form. Given truy vấn lỗi, Then hiện `admin.load_error` kèm Thử lại, chưa lưu được.
7. **Ô trong dòng con (#302):** Given dòng con có ô `int`, `money`, When nhập, Then dùng bộ nhập của P1: bàn phím số trên điện thoại (`inputmode="numeric"`), nhận `1.250.000` và gửi số nguyên 1250000; nhập chữ hoặc phần thập phân thì báo `admin.invalid_int` hoặc `admin.invalid_money` tại đúng ô và không gửi lệnh. Ô `bool` trong dòng là ô chọn, bấm được bằng Space, gửi `true` hoặc `false`; giá trị từ `quote` hoặc `lines.initial` hiện đúng.
8. **Nút tạo trên danh sách:** Given bảng có hai form `create` không `parent`, một không `key` và một có `key`, When mở danh sách, Then có hai nút: form không `key` là nút chính, form có `key` đứng cạnh, đúng thứ tự khai trong `admin.views`; chữ nút và chữ nút lưu của trang tạo là `labelKey`, form không khai thì giữ chữ chung như hiện nay. Bấm nút nào mở đúng form đó. Người thiếu quyền của một lệnh không thấy nút của lệnh đó. Validator từ chối form `create` có `key`, không `parent` mà thiếu `labelKey`.
9. **Giá trị sẵn khi mở form:** Given form `create` có output `quote` khai `defaults` cấp đầu, When vừa mở, chưa sửa ô nào, Then admin gọi `quote` đúng một lần và điền các ô trống. Given người dùng kịp gõ vào một ô trước khi có kết quả, Then ô đó không bị đổi. Given lần gọi đó lỗi, Then hiện câu lỗi tính thử hiện có (`admin.quote_error`), các ô để trống, form vẫn dùng được. Form có `quote` mà không khai `defaults` cấp đầu thì không gọi khi mở, như hiện nay.
10. **Khối liên quan có cột:** Given trang chi tiết có khối liên quan của một bảng con, When xem, Then mỗi dòng hiện các `columns` của view `list` của bảng con đó, đúng định dạng theo kiểu (tiền, số, ngày, nhãn enum); điện thoại hiện dòng hai tầng; bấm dòng vẫn mở bản ghi con. Cột trỏ tới bản ghi người xem không có quyền thì hiện như bảng danh sách hiện có, không lộ tên. Metadata `related[]` có `columns`; mỗi khối đọc một lượt, không đọc thêm theo từng dòng.
11. **Chữ và số trong dòng con (#298):** Given form dòng con không có picker, When xem, Then nút thêm là `admin.line_add`; nút bỏ có tên đọc `admin.line_remove`, dòng đã có tên món thì `admin.line_remove_named`; chưa có dòng thì `admin.lines_empty`, còn `admin.lines_min` chỉ là câu lỗi khi lưu. Số và tiền ở khối tính thử hiện bằng bộ hiển thị chung của P1, không định dạng riêng trong `record-lines.tsx`.
12. **Bàn phím:** Given form dòng con trên máy tính, When chỉ dùng bàn phím, Then thêm dòng, nhập ô, bỏ dòng và lưu được; sau khi bỏ dòng, focus sang dòng kế tiếp hoặc nút thêm, không rơi về đầu trang (e2e).
13. Given `contract-check`, When thêm, đổi, bỏ từng khoá mới, Then phân loại đúng dòng "Form có cha và form tạo" của bảng ADR-026 §6.6; mỗi khoá một test.
14. Given 360px, When dùng form có dòng dựng sẵn, khối liên quan và hai nút tạo, Then không cuộn ngang, vùng chạm của nút và ô chọn ít nhất 44px.
15. Given toàn bộ test C05, C06, C16 và K01 đã có, When chạy, Then đạt; chỉ được sửa test đang kiểm đúng chỗ ca 8, 10, 11 đổi, ghi rõ trong PR. `packages/platform` không nhắc id module hay kit của K01.

**Agent:** không thêm công cụ. Agent gọi thẳng lệnh; truy vấn của `lines.initial` là truy vấn công khai nên agent đọc được như truy vấn khác.
**Ngoài phạm vi:** thứ tự module và ẩn bảng con khỏi thanh bên (#360); dải số, lọc ngày (P8); ô không gắn cột (ADR-026 §6.9 F: lưu cột thật); lọc lựa chọn enum (§6.9 G: lõi đã làm được); form Trả hàng, Thu tiền thật (S12, S10).
**Phụ thuộc:** K01-P3, P4, P6 (đã merge); S06 merge trước (cùng sửa form admin); PR #364 (chữ), PR #365 (hợp đồng) merge trước khi code. Không chạy song song với #360, P8, C16-S06, S07, S08. Lớn hơn mức 1–2 ngày: Dev được chia ba PR dưới cùng issue theo nhóm ca (a: 1, 2, 8, 9; b: 3–7, 11, 12; c: 10), mỗi PR kèm phần của ca 13–15 liên quan; PR cuối đóng #298, #302. **Chặn:** S07 (kênh gần nhất có sẵn khi mở form), S10, S11, S12, S14, S15, S16. **Size:** core.

---

### K01-P8 · Dải số, lọc theo ngày và khối liên quan sang module khác

Issue #367. Thêm 29/12/2026 ([quyết định trên PR #364](https://github.com/ducleo0/kitbase/pull/364)): ba thứ S16, S17, S18 cần mà admin tự sinh chưa làm được (H9, H11 và phần module khai số của H12 ở `flows/K01.md`). Hợp đồng: ADR-026 §9.1, §9.2, §9.4, §6.6 và `module-manifest.md` §3.11 (PR #365; luật validator, chuỗi lỗi ở đó). Test lõi dùng **module fixture trung lập**.

**Là** Chủ, **tôi muốn** lọc danh sách theo ngày, thấy vài con số tổng ngay đầu danh sách và thấy chứng từ liên quan trên trang của khách **để** trả lời "tháng này chi bao nhiêu", "khách này mua những gì" mà không phải cộng tay.

**Tiêu chí chấp nhận**

1. **Module khai số:** Given module fixture khai `admin.figures` (số có và không có `period`, kiểu `int`, `money`, có và không có `open`), When validator chạy, Then nhận; mỗi luật về `figures` trong bảng `module-manifest.md` §3.11 có một test từ chối với đúng chuỗi lỗi.
2. Given người xem thiếu quyền của truy vấn, hoặc module đang tắt, When đọc metadata workspace, Then không có số đó (không phải bằng 0) và màn không có ô trống thay chỗ. Given không có dữ liệu, Then số là 0.
3. **Dải số đầu danh sách:** Given view `list` khai `figures` gồm hai số cùng một truy vấn, When mở danh sách, Then hai số hiện trên danh sách với nhãn và định dạng đúng kiểu, truy vấn chỉ chạy một lần. Số âm hiện có dấu trừ. Số có `open` bấm được và mở đúng danh sách, đúng bộ lọc có tên.
4. Given số có `period` và `dateField`, When lọc `dateField` theo một khoảng, Then số tính lại đúng khoảng đó; không lọc ngày thì tính mọi ngày. When đổi bộ lọc khác, Then dải số không đổi. Số không `period` không đổi theo ngày.
5. Given truy vấn số lỗi, When mở danh sách, Then dải số hiện `admin.figures_error` kèm Thử lại, danh sách bên dưới vẫn dùng được.
6. **Lọc theo ngày:** Given cột `date` hoặc `datetime` có trong `filters` của view, When mở bộ lọc, Then chọn được Hôm nay, 7 ngày (hôm nay và 6 ngày trước), Tháng này (từ ngày 1), hoặc khoảng ngày tự chọn gồm cả hai đầu (bỏ trống một đầu được); chữ là `admin.range*`; kết quả đúng; bộ lọc nằm trong đường dẫn, tải lại trang vẫn còn; bỏ lọc được. Given Từ ngày sau Đến ngày, Then báo `admin.range_invalid` tại ô, không gọi truy vấn.
7. Given cột `datetime` có bản ghi lúc 23:59 và 00:00 giờ Việt Nam, When lọc theo ngày, Then mỗi bản ghi rơi đúng ngày Việt Nam. Hàm đổi ngày Việt Nam sang khoảng UTC nằm ở SDK, lõi và module dùng chung (S10 đã làm thì dùng lại, không viết bản thứ hai).
8. **Lời mời trên danh sách (`prompt`):** Given trường đúng/sai của truy vấn là `true` và người xem chạy được lệnh, When mở danh sách, Then có câu `bodyKey` và nút mở đúng form tạo; lưu xong thì lời mời mất. Given trường là `false`, hoặc người xem không có quyền chạy lệnh, Then không có lời mời.
9. **Khối liên quan sang module khác (`relatedTo`):** Given module B `dependsOn` module A và khai `relatedTo` trỏ tới bảng của A, When mở trang chi tiết bản ghi của A, Then có khối danh sách của B lọc đúng bản ghi đó, dòng hiện cột như P7 ca 10, bấm dòng mở bản ghi của B; module A không sửa gì. Given người xem thiếu quyền danh sách đó hoặc B đang tắt, Then không có khối, trang vẫn mở được. Mỗi luật validator của `relatedTo` ở §3.11 một test.
10. **Dòng mở bản ghi khác (`openRef`):** Given view `list` khai `openRef` là một cột `ref`, When xem, Then tiêu đề dòng là tên bản ghi được trỏ và bấm dòng mở bản ghi đó; người xem không có quyền xem bản ghi được trỏ thì không lộ tên và dòng không bấm được. Validator từ chối `openRef` không phải cột `ref` nằm trong `columns`.
11. Given `contract-check`, When thêm, đổi, bỏ từng khoá mới, Then phân loại đúng dòng "Số và khối liên quan" của bảng ADR-026 §6.6; mỗi khoá một test.
12. Given 360px, When xem dải số bốn ô, bộ lọc ngày và khối liên quan, Then không cuộn ngang, vùng chạm ít nhất 44px; tên và giá trị mỗi số đọc được bằng trình đọc màn hình.
13. Given toàn bộ test C05, C06, C16 và K01 đã có, When chạy, Then đạt nguyên trạng; module không khai khoá mới có metadata như trước. `packages/platform` không nhắc id module hay kit của K01.

**Agent:** không thêm công cụ; truy vấn số là truy vấn công khai của module nên agent đọc được ("tháng này chi bao nhiêu").
**Ngoài phạm vi:** Trang chính do kit xếp (`home`, làm ở S18); biểu đồ, so sánh kỳ; toán tử lọc mới; dải số theo bộ lọc khác ngoài ngày; số thật của Thu chi, Đơn hàng (S16–S18).
**Phụ thuộc:** K01-P7; làm sau S12, S15 theo ADR-026 §11; PR #364 (chữ), PR #365 (hợp đồng). Không chạy song song với P7, #360, hay story C16 sửa cùng file. Lớn hơn mức 1–2 ngày: Dev được chia ba PR dưới cùng issue theo nhóm ca (a: 1–5, 8; b: 6, 7; c: 9, 10), mỗi PR kèm phần của ca 11–13 liên quan. **Chặn:** S16, S17, S18. **Size:** core.

---

## Đợt 1 · Sản phẩm, tồn kho

### K01-S01 · Sản phẩm và nhóm hàng

**Là** Chủ, **tôi muốn** ghi danh sách sản phẩm với mã, giá bán, giá vốn và nhóm hàng **để** có một nơi duy nhất tra giá thay cho sổ tay và file Excel.

**Tiêu chí chấp nhận**

1. Given module Sản phẩm đang bật và Chủ có quyền sửa sản phẩm, When tạo sản phẩm "Áo thun basic", giá bán 150.000đ, giá vốn 80.000đ, nhóm "Áo", Then sản phẩm lưu ở trạng thái Đang bán, có đúng một biến thể (ẩn thuộc tính) mang giá, mã, theo dõi tồn bật, cho đặt khi hết hàng tắt; có nhật ký và sự kiện tạo sản phẩm.
2. Given tạo hoặc sửa nhóm hàng, When tên trùng một nhóm khác trong workspace (không phân biệt hoa thường, dấu: "Ao" trùng "Áo"), Then bị từ chối, nêu nhóm đang dùng tên đó; nhóm cùng tên ở workspace khác không ảnh hưởng.
3. Given SKU hoặc mã vạch đã có ở biến thể khác trong workspace, When tạo hoặc sửa sang mã đó, Then bị từ chối với lỗi theo trường; để trống thì nhiều sản phẩm được trống.
4. Given tên rỗng hoặc dài hơn 200 ký tự, giá bán trống hoặc âm, giá vốn âm, giá không phải số nguyên đồng, When lưu, Then bị từ chối theo trường, không ghi gì.
5. Given danh sách sản phẩm, When tìm "ao thun", "AT-01" (SKU) hoặc mã vạch, Then ra đúng sản phẩm; lọc theo nhóm hàng và trạng thái Đang bán / Ngừng bán được.
6. Given sản phẩm Đang bán, When Chủ chuyển sang Ngừng bán, Then sản phẩm vẫn xem được, vẫn có trong đơn cũ, nhưng không chọn được khi tạo đơn mới (S06 kiểm).
7. Given Nhân viên chỉ có quyền xem sản phẩm, When mở danh sách, chi tiết hoặc gọi truy vấn, Then thấy giá bán nhưng **không có giá vốn** trong kết quả trả về; When sửa giá trên ô hay qua form, Then bị từ chối.
8. Given lần sửa giá đã áp dụng, When hoàn tác và sản phẩm chưa bị sửa tiếp, Then giá về như cũ; Given lần tạo sản phẩm, When hoàn tác, Then sản phẩm không còn; nếu đã có đơn, phiếu nhập hoặc sổ tồn trỏ tới (từ S04 trở đi) thì từ chối và nêu loại dữ liệu đang trỏ (ADR-018 §4).
9. Given C16 bước 1–4 đã merge, When Chủ thêm trường tự thêm cho Sản phẩm, Then dùng được như Liên hệ (ADR-021). Chưa merge thì bỏ qua tiêu chí này, ghi trong PR.

**Agent:** tạo, sửa sản phẩm và đổi giá là công cụ soạn bản nháp; tìm sản phẩm theo tên/mã là công cụ đọc ("áo thun đen giá bao nhiêu"). Giá vốn chỉ trả cho người có quyền xem giá vốn.
**Ngoài phạm vi:** biến thể nhiều thuộc tính (S02), tồn (S04), ảnh (N72), nhóm nhiều-nhiều (N72), thuế (N76), nhập Excel (N75).
**Phụ thuộc:** **K01-P1** (tiền, số, đúng/sai trên admin); ADR-026 §1 (giá vốn: hai truy vấn danh sách biến thể), §7; ADR-005, 015, 016, 018, 024. Khoá chữ `ux-lite`. **Size:** core (tiền, quyền theo trường).

---

### K01-S02 · Biến thể theo màu, size

**Là** Chủ bán quần áo, **tôi muốn** một sản phẩm có nhiều loại theo tối đa hai thuộc tính (ví dụ Màu × Size), mỗi loại có mã và giá riêng **để** bán và đếm tồn đúng từng loại.

**Tiêu chí chấp nhận**

1. Given sản phẩm một loại, When Chủ đặt thuộc tính "Màu" (Trắng, Đen) và "Size" (M, L), Then có đúng 4 biến thể (Trắng/M, Trắng/L, Đen/M, Đen/L), mỗi biến thể mang giá bán, giá vốn của biến thể ẩn cũ; biến thể ẩn cũ trở thành Trắng/M (giữ id để đơn, tồn cũ vẫn trỏ đúng).
2. Given sản phẩm có biến thể, When sửa giá, SKU, mã vạch, cho đặt khi hết hàng, Đang bán của một biến thể, Then chỉ biến thể đó đổi; SKU, mã vạch vẫn duy nhất trong workspace (S01 ca 3).
3. Given thêm giá trị "XL" cho Size, When lưu, Then thêm đúng 2 biến thể Trắng/XL, Đen/XL; biến thể cũ không đổi.
4. Given bỏ một giá trị thuộc tính hoặc một biến thể, When biến thể đó chưa từng có đơn, phiếu nhập, sổ tồn, Then biến thể bị xoá; When đã có, Then không xoá được, chỉ chuyển Ngừng bán, và nói rõ lý do.
5. Given thuộc tính thứ ba, hai giá trị trùng nhau trong một thuộc tính ("M", "m"), hoặc quá 100 biến thể một sản phẩm, When lưu, Then bị từ chối theo trường.
6. Given tên hiển thị biến thể, When đọc ở mọi nơi chọn hàng, Then là "Tên sản phẩm (Giá trị 1 / Giá trị 2)" (ví dụ "Áo thun basic (Đen / M)", không dùng dấu chấm giữa theo C05 T32); tìm "den m" ra biến thể đó.
7. Given lần thêm thuộc tính đã áp dụng, When hoàn tác và chưa biến thể mới nào được dùng, Then sản phẩm về một loại như trước; đã được dùng thì từ chối vì xung đột.

**Agent:** thêm biến thể, sửa giá biến thể là công cụ soạn bản nháp ("thêm size XL cho áo thun").
**Ngoài phạm vi:** thuộc tính thứ ba, combo (N73); giá theo nhóm khách.
**Phụ thuộc:** S01. **Size:** core (tiền).

---

### K01-S03 · Kit "Quản lý bán hàng" cài được, quyền Nhân viên

**Là** Chủ, **tôi muốn** cài kit "Quản lý bán hàng" vào workspace mới **để** có ngay Liên hệ, Công việc và các module bán hàng đã làm xong mà không phải bật từng cái.

**Tiêu chí chấp nhận**

1. Given workspace mới chưa cài kit, When Chủ chạy thử cài kit "Quản lý bán hàng" ở màn Ứng dụng, Then bản nháp liệt kê các module của kit (Liên hệ, Công việc, Sản phẩm và module K01 đã merge), cấu hình kit và quyền Nhân viên; When duyệt, Then tất cả bật cùng lúc trong một lần chạy.
2. Given workspace đã cài kit "Khởi đầu", When chạy thử cài kit Bán hàng, Then bị từ chối với lý do workspace đã có kit (ADR-016 §3, Q1); dữ liệu và kit cũ không đổi.
3. Given kit đã cài, When Nhân viên đăng nhập, Then quyền đúng bảng "Quyền mặc định" của brief cho các module đã có: xem sản phẩm, không sửa sản phẩm, không thấy giá vốn; Liên hệ, Công việc như kit "Khởi đầu".
4. Given cấu hình kit, When đọc, Then có: tiền tố mã đơn (DH), phiếu trả (TH), phiếu nhập (PN), phiếu thu (PT), phiếu chi (PC); danh sách kênh bán; danh sách hãng giao; hạng mục thu chi; ngưỡng sắp hết mặc định (3). Module chưa merge thì phần cấu hình tương ứng thêm ở story của module đó.
5. Given mỗi story K01 sau thêm module mới, When merge, Then kit thêm module đó với khoảng phiên bản và quyền Nhân viên tương ứng; workspace cài kit từ trước được bật module mới bằng lệnh cài module (C02-S06), không cài lại kit.
6. Given kit, When chạy validator C02 và kiểm `JSON.parse(JSON.stringify(kit))`, Then không lỗi; kit chỉ có dữ liệu.
7. Given thanh điều hướng sau khi cài, When mở trên 360px và máy tính, Then thấy các module của kit kèm icon (ADR-026 cổng 6).

**Agent:** cài kit là công cụ soạn bản nháp đã có (C02); không thêm gì.
**Ngoài phạm vi:** chuyển kit từ "Khởi đầu" (N77), dữ liệu mẫu (C06 Q2), đổi tên "Liên hệ" (N43, Q7).
**Phụ thuộc:** S01; C02, C06-S08. **Size:** core (quyền).

---

### K01-S04 · Tồn kho, tồn ban đầu và sổ biến động

**Là** Chủ, **tôi muốn** khai số tồn ban đầu và xem tồn thực, đang giữ, có thể bán của từng loại hàng cùng lịch sử tăng giảm **để** biết còn bao nhiêu hàng mà không phải đếm lại.

**Tiêu chí chấp nhận**

1. Given biến thể theo dõi tồn chưa có biến động nào, When Chủ khai tồn ban đầu 10, Then dòng tồn của biến thể được tạo ở lần này với tồn thực 10, đang giữ 0, có thể bán 10; sổ biến động có một dòng lý do "Tồn ban đầu", +10, tồn sau 10, người làm, thời điểm.
2. Given biến thể đã có ít nhất một dòng sổ chưa bị hoàn tác (của bất kỳ lý do nào, kể cả "Tồn ban đầu"), When khai tồn ban đầu, Then bị từ chối bằng câu không chỗ trống (`inventory.error.opening_exists`), gợi ý dùng Kiểm kho (S05), không đổi gì. Given lần khai tồn ban đầu duy nhất đã được hoàn tác (ca 9), When khai lại, Then được.
3. Given biến thể có tồn thực 5 rồi bị tắt theo dõi tồn, When mở Tồn kho, Then biến thể không hiện, không khai tồn ban đầu, không kiểm kho được (gửi qua agent hoặc API thì bị từ chối `inventory.error.untracked`), số tồn không bị xoá; trong lúc tắt, đơn và phiếu nhập không đổi tồn của biến thể đó. When bật lại, Then biến thể hiện lại với đúng số trước khi tắt (tồn thực 5); muốn đặt lại số thì dùng Kiểm kho (S05).
4. Given danh sách tồn kho, When xem, Then mỗi biến thể theo dõi tồn đã có biến động có tồn thực, đang giữ, có thể bán; lọc có tên "Sắp hết" (có thể bán ≤ ngưỡng, > 0) và "Hết hàng" (≤ 0) ra đúng biến thể; tìm theo tên, SKU, mã vạch.
5. Given biến thể đã có biến động, When mở trang biến thể của Sản phẩm, Then thấy tồn thực, đang giữ, có thể bán; When mở trang chi tiết của biến thể đó trong Kho, Then thấy ba số và sổ biến động mới nhất trước, mỗi dòng có lý do, thay đổi, tồn sau, chứng từ (nếu có), người làm.
6. Module Kho có **lệnh dùng chung cho module khác** (qua hợp đồng công khai, cùng transaction, ADR-026 cổng 2) để: giữ hàng, nhả giữ, xuất (giảm tồn thực, có hoặc không kèm nhả giữ), nhập (tăng tồn thực); mỗi lệnh ghi một dòng sổ với lý do và chứng từ; biến thể chưa có dòng tồn thì dòng tồn được tạo ở lệnh này. Given giữ hàng khi có thể bán nhỏ hơn số cần và biến thể không cho đặt khi hết hàng, Then bị từ chối với mã "không đủ hàng" (`inventory.insufficient_stock`) và đường dẫn tới dòng thiếu (ADR-026 §6.5); câu hiện cho người dùng không có chỗ trống (`inventory.error.insufficient_stock`), không nêu tên hay số. Biến thể cho đặt khi hết thì được, có thể bán thành âm.
7. Given hai lệnh giữ hàng chạy song song trên biến thể có thể bán 1, mỗi lệnh cần 1, biến thể không cho đặt khi hết, When cả hai áp dụng, Then đúng một thành công, một bị từ chối "không đủ hàng"; tồn không âm.
8. Given dòng sổ biến động, When bất kỳ ai (kể cả Chủ) cố sửa hoặc xoá, Then không có lệnh nào làm được; sai thì điều chỉnh bằng dòng mới.
9. Given hoàn tác một lần khai tồn ban đầu chưa có dòng sổ sau, Then tồn về như trước và có dòng sổ đảo; có dòng sổ sau thì từ chối vì xung đột (`inventory.error.later_movement_exists`).
10. Given Nhân viên, When xem tồn kho và trang biến thể, Then xem được, không thấy lệnh Nhập tồn đầu; When khai tồn ban đầu qua agent hoặc API, Then bị từ chối.
11. Given biến thể theo dõi tồn chưa có biến động nào, When xem danh sách Tồn kho hoặc lọc "Hết hàng", Then biến thể không có ở đó; trang biến thể (Sản phẩm) có lệnh Nhập tồn đầu cho Chủ; khi chọn hàng lên đơn, số có thể bán của biến thể đó tính là 0. Xoá biến thể hoặc hoàn tác tạo sản phẩm chưa có biến động nào không bị Kho chặn (S01 ca 8, S02 ca 4, ca 7).

**Agent:** đọc tồn và sổ biến động là công cụ đọc ("áo đen M còn mấy cái"); khai tồn ban đầu là công cụ soạn bản nháp.
**Ngoài phạm vi:** nhiều kho (N66), hàng đang về (N67), giá trị tồn kho theo giá vốn (N69).
**Phụ thuộc:** S02 (PR #320 merge trước, vì S04 thêm `catalog.resolve_variants` vào module catalog, ADR-026 §2.6), **K01-P2** (`derived`, `caller`, `docref`); ADR-026 §2 (lệnh `inventory.move_stock`, thứ tự khoá, dòng tồn tạo ở biến động đầu tiên theo quyết định 25/12/2026), §3. Theo ADR-026 Q3 (a): tên biến thể đổi thì danh sách Tồn kho cập nhật sau vài giây; khai tồn ban đầu ngay sau khi tạo sản phẩm vẫn được. **Size:** core (dùng chung cho đơn và nhập hàng, đồng thời).

---

### K01-S05 · Kiểm kho và cộng, trừ tồn

**Là** Chủ, **tôi muốn** đặt lại số tồn theo số đếm thực tế hoặc trừ hàng hỏng, mất, tặng **để** tồn trên máy khớp với kệ hàng.

Hai thao tác riêng trên trang tồn của biến thể trong Kho (quyết định 25/12/2026, `flows/K01.md` B6): **Kiểm kho** (đặt theo số đếm) là thao tác chính, **Cộng hoặc trừ** (nhập số thay đổi) là thao tác phụ. Không có một hộp đổi qua lại giữa hai cách.

Lý do chọn được (bắt buộc chọn, theo demo đã duyệt #275): Kiểm kho có Kiểm kho, Hàng mất, Hàng hỏng, Tặng/dùng nội bộ, Khác; Cộng hoặc trừ có các lý do đó trừ Kiểm kho.

**Tiêu chí chấp nhận**

1. Given biến thể tồn thực 10, When Chủ dùng Kiểm kho đặt số thực tế 9, lý do Hàng mất, Then tồn thực 9, sổ có dòng −1 lý do "Hàng mất" và ghi chú (nếu nhập).
2. Given Cộng hoặc trừ, When Chủ ghi −2 lý do Hàng hỏng, Then tồn thực giảm 2; ghi +1 lý do Khác kèm ghi chú bắt buộc, Then tăng 1.
3. Given số thực tế bằng tồn thực lúc áp dụng, When lưu Kiểm kho, Then lệnh từ chối báo không có chênh lệch (`inventory.adjust.no_diff`); không có dòng sổ, không có dòng nhật ký hay mục hoàn tác mới.
4. Given đặt số thực tế nhỏ hơn số đang giữ (ví dụ đang giữ 3, đặt 2), When lưu, Then được phép, có thể bán thành âm, và kết quả lệnh báo có thể bán đã âm (kiểm ở kết quả lệnh; toast có số chưa làm, như S08 ca 7).
5. Given số thực tế âm, không phải số nguyên, thay đổi bằng 0, hoặc lý do "Khác" không có ghi chú, When lưu, Then bị từ chối theo trường.
6. Given lần điều chỉnh đã áp dụng, When hoàn tác và chưa có dòng sổ sau trên biến thể đó, Then tồn về như trước, có dòng sổ đảo; có dòng sau thì từ chối vì xung đột.
7. Given Nhân viên, When điều chỉnh, Then bị từ chối.

**Agent:** kiểm kho và cộng, trừ là công cụ soạn bản nháp ("trừ 2 áo đen M bị hỏng"); bản nháp kiểm kho giữ số đếm, số chênh tính lúc áp dụng.
**Ngoài phạm vi:** phiếu kiểm kho nhiều dòng, kiểm theo nhóm hàng (N66).
**Phụ thuộc:** S04. Khoá chữ lý do. **Size:** routine.

---

## Đợt 2 · Đơn hàng, thu tiền

### K01-S06 · Tạo đơn hàng với nhiều dòng sản phẩm

**Là** Chủ hoặc Nhân viên có quyền sửa đơn, **tôi muốn** tạo đơn gồm nhiều sản phẩm với số lượng và đơn giá **để** ghi lại đơn khách đặt thay cho chép tay vào sổ.

**Tiêu chí chấp nhận**

1. Given module Đơn hàng đang bật, When tạo đơn với 2 dòng (Đen/M × 2 giá 150.000đ, Trắng/L × 1 giá 150.000đ), Then đơn ở trạng thái Mới, mã đơn tự tăng theo tiền tố kit (DH000001 cho đơn đầu tiên của workspace), tiền hàng 450.000đ, tổng tiền 450.000đ, chưa thanh toán; có nhật ký và sự kiện tạo đơn.
2. Given thêm một dòng, Then tên hàng lúc bán và đơn giá được chụp từ biến thể; When sau đó Chủ đổi giá sản phẩm, Then dòng đơn đã có không đổi.
3. Given đơn giá trên dòng được sửa (ví dụ bớt cho khách quen), When lưu, Then thành tiền và tổng tính lại đúng; đơn giá âm bị từ chối.
4. Given đơn không có dòng, số lượng ≤ 0 hoặc không nguyên, biến thể Ngừng bán, biến thể của workspace khác, When lưu, Then bị từ chối theo dòng, không ghi gì.
5. Given đơn Mới, When thêm, bớt, đổi dòng, Then lưu một lần cho cả đơn, nhật ký ghi dòng nào đổi; tổng tính lại.
6. Given hai người tạo đơn cùng lúc, When cả hai áp dụng, Then hai mã đơn khác nhau, không trùng (ADR-026 cổng 3).
7. Given đơn Mới, When xem tồn kho, Then không đổi (giữ hàng ở S08).
8. Given lần tạo đơn, When hoàn tác và đơn chưa bị đổi tiếp, Then đơn không còn (mã đơn bị bỏ qua, không dùng lại); đã đổi tiếp thì từ chối vì xung đột.
9. Given danh sách đơn, When xem, Then có mã đơn, khách hoặc người nhận, tổng tiền, trạng thái đơn, trạng thái thanh toán, thời điểm đặt; tìm theo mã đơn được; mới nhất trước. Trước S07 đơn chưa có khách và người nhận nên cột đó hiện "Khách lẻ" (`orders.walk_in`).
10. Given trên 360px, When tạo đơn 3 dòng bằng chọn hàng theo tên hoặc SKU, Then làm được mà không phải xoay ngang hay phóng to (đo tay trong buổi test trên máy, mục tiêu 2 phút cùng S07; QA không kết luận ca này bằng test tự động, PR ghi rõ).
11. Given đơn vừa tạo, When xem danh sách đơn và lọc theo trạng thái thanh toán, Then đơn có trạng thái thanh toán Chưa thanh toán và lọc ra đúng. Cột trạng thái thanh toán của đơn có từ story này (chỉ đọc trên form, không sửa tay); S10 chỉ cập nhật giá trị, không đổi nghĩa cột.
12. Given chọn hàng khi tạo đơn (picker K01-P6, truy vấn chọn của Đơn hàng, không trả giá vốn), When tìm, Then mỗi biến thể hiện tên, SKU, giá bán, số có thể bán kèm nhãn Sắp hết/Hết hàng; biến thể không theo dõi tồn không có số; biến thể ngừng bán (theo sản phẩm hoặc biến thể) không hiện; biến thể theo dõi tồn chưa có biến động hiện có thể bán 0 (S04 ca 11); chọn lại món đã có trên đơn thì số lượng dòng đó tăng 1.

**Agent:** tạo đơn, sửa dòng là công cụ soạn bản nháp; tìm đơn theo mã là công cụ đọc. Agent M3 dùng lệnh này để soạn đơn từ đoạn chat dán vào (N19).
**Ngoài phạm vi:** khách, người nhận, kênh, giảm giá, phí giao (S07); giữ hàng (S08); giảm giá từng dòng; quét mã vạch (N70).
**Phụ thuộc:** S03, S04, **K01-P2** (số chứng từ), **K01-P3** (form có dòng con, tính thử), **K01-P6** (picker chọn hàng, `doneKey`); ADR-026 §4, §6; UX luồng K01 (#275). **Size:** core (tiền).

---

### K01-S07 · Khách, người nhận, kênh bán, giảm giá và phí giao trên đơn

**Là** người tạo đơn, **tôi muốn** ghi khách, người nhận, địa chỉ, kênh bán, giảm giá và phí giao **để** đơn đủ thông tin đi giao và tính đúng tiền.

**Tiêu chí chấp nhận**

1. Given đơn Mới, When chọn khách là liên hệ "Anh Minh", Then đơn gắn liên hệ; người nhận và SĐT người nhận điền sẵn từ liên hệ, sửa được; địa chỉ giao điền sẵn từ đơn gần nhất của khách nếu có.
2. Given SĐT người nhận chưa có ở liên hệ nào, When Chủ chọn "tạo liên hệ từ người nhận", Then trong cùng lần lưu tạo liên hệ mới (tên, SĐT chuẩn hoá) và gắn vào đơn; SĐT đã có thì gắn liên hệ đang dùng số đó, không tạo trùng (C06-S01 ca 3).
3. Given đơn không chọn khách, When lưu, Then được phép (khách lẻ); danh sách đơn hiện người nhận hoặc "khách lẻ".
4. Given kênh bán, When chọn, Then chỉ trong danh sách kênh của kit; mặc định kênh dùng gần nhất của người tạo.
5. Given tiền hàng 300.000đ, When giảm giá 10% thì giảm 30.000đ; giảm 10.000đ thì giảm 10.000đ; phí giao 30.000đ, Then tổng = tiền hàng − giảm giá + phí giao; giảm theo % làm tròn xuống tới đồng.
6. Given giảm giá lớn hơn tiền hàng, % ngoài 0–100, phí giao âm, SĐT người nhận sai định dạng, địa chỉ dài hơn 500 ký tự, When lưu, Then bị từ chối theo trường.
7. Given người phụ trách, When tạo đơn, Then mặc định là người tạo; đổi được sang thành viên khác còn trong workspace (ADR-018 §5).
8. Given Nhân viên không có quyền sửa liên hệ, When chọn "tạo liên hệ từ người nhận", Then bị từ chối, đơn vẫn lưu được nếu bỏ chọn đó.
9. Given hoàn tác lần tạo đơn có tạo kèm liên hệ, When hoàn tác, Then cả đơn và liên hệ mới không còn; liên hệ đã bị gắn vào đơn khác thì từ chối vì xung đột.

**Agent:** công cụ soạn đơn nhận khách, người nhận, địa chỉ, kênh, giảm giá, phí giao; agent khai cần đọc người nhận, SĐT, địa chỉ (`needsPii`).
**Ngoài phạm vi:** địa chỉ có cấu trúc (N74), mã giảm giá (N68, Q4), tính phí giao theo hãng (N63).
**Phụ thuộc:** S06; **K01-P6** (`defaults` đầu đơn cho ca 1, 4); **K01-P7** (ca 4: kênh gần nhất có sẵn ngay khi mở form, §6.9 D); C06-S01; ADR-018. **Size:** core (dữ liệu khách, tiền).

---

### K01-S08 · Xác nhận, sửa, huỷ đơn và giữ hàng

**Là** Chủ hoặc Nhân viên, **tôi muốn** xác nhận đơn để giữ hàng cho khách và huỷ đơn khi khách không lấy **để** không bán trùng món đã hứa và tồn luôn đúng.

**Tiêu chí chấp nhận**

1. Given đơn Mới có Đen/M × 2, có thể bán 10, When xác nhận, Then đơn Đã xác nhận, Đen/M đang giữ 2, có thể bán 8; sổ có dòng "Giữ cho đơn" gắn mã đơn; sự kiện đổi trạng thái kèm trạng thái cũ, mới.
2. Given có thể bán 1, đơn cần 2, biến thể không cho đặt khi hết, When xác nhận, Then bị từ chối "không đủ hàng" bằng câu không chỗ trống (`inventory.error.insufficient_stock`), không nêu tên hay số và không liệt kê từng dòng; câu hiện trên trang đơn (hoặc kèm thẻ về cột cũ trên bảng theo trạng thái); lời từ chối mang đường dẫn dòng thiếu (`lines.<i>`, ADR-026 §6.5), nên khi sửa đơn (ca 4) lỗi hiện dưới đúng dòng đó; đơn vẫn Mới. Biến thể cho đặt khi hết thì xác nhận được.
3. Given dòng có biến thể tắt theo dõi tồn, When xác nhận, Then không giữ gì cho dòng đó.
4. Given đơn Đã xác nhận, When sửa số lượng dòng (2 → 3) hoặc thêm, bớt dòng, Then số đang giữ đổi đúng chênh lệch trong cùng lần lưu; không đủ hàng thì từ chối cả lần sửa.
5. Given đơn Đã xác nhận, When bỏ xác nhận, Then về Mới và nhả toàn bộ giữ; When huỷ với lý do, Then Đã huỷ, nhả giữ; đơn Mới huỷ thì không đổi tồn. Lý do "Khác" cần ghi chú.
6. Given đơn Đang giao, Hoàn thành hoặc Đã huỷ, When mở trang đơn, Then không có lối vào Sửa đơn (K01-P6); When gọi lệnh sửa dòng trực tiếp, Then bị từ chối; khi Đã huỷ thì không chuyển sang trạng thái nào khác.
7. Given đơn đã có khoản thu (S10), When huỷ, Then vẫn huỷ được; kết quả lệnh có số tiền đã thu cần hoàn (kiểm ở output của lệnh) và trang đơn vẫn hiện Đã thu (Chủ hoàn theo S12 ca 9); không tự tạo khoản chi. Toast mang số tiền chưa làm (quyết định 25/12/2026).
8. Given lần xác nhận, When hoàn tác và đơn chưa chuyển tiếp, Then đơn về Mới, giữ được nhả, có dòng sổ đảo; đơn đã Đang giao thì từ chối vì xung đột.
9. Given bảng theo trạng thái của đơn, When chuyển thẻ Mới → Đã xác nhận, Then chạy đúng lệnh xác nhận (kể cả từ chối khi không đủ hàng); bộ lọc "Chờ xác nhận" ra đúng đơn Mới.
10. Given đơn chưa có khoản thu, When mở Huỷ, Then hộp Huỷ có câu hậu quả thường (`orders.cancel.body`); Given đơn đã có khoản thu, When mở Huỷ, Then hộp có câu nhắc hoàn tiền sau khi huỷ (`orders.cancel.body_paid`). Hai cách mở cùng gọi một lệnh huỷ; mỗi trạng thái thanh toán chỉ thấy đúng một lối Huỷ.

**Agent:** xác nhận, bỏ xác nhận, huỷ là công cụ soạn bản nháp ("huỷ đơn DH000012 vì khách không nghe máy").
**Ngoài phạm vi:** xác nhận nhiều đơn một lúc (N42), tự huỷ đơn quá hạn (C09).
**Phụ thuộc:** S07, S04, **K01-P4** (form thao tác: huỷ có lý do; cạnh máy trạng thái mở form), **K01-P6** (Sửa đơn theo trạng thái, Xác nhận và Bỏ xác nhận chạy ngay kèm Hoàn tác, câu sau khi lưu); ADR-026 §2.3, §3.3, §6.3; UX chi tiết đơn (#275), `flows/K01.md` B3, B4, B5, B10. Phần "đơn đã thu" của ca 7, ca 10 cần khoản thu của S10: S08 merge trước thì test bằng dữ liệu đặt sẵn đã thu, PR ghi rõ. **Size:** core (tồn dùng chung, đồng thời).

---

### K01-S09 · Giao hàng và hoàn thành đơn

**Là** người xử lý đơn, **tôi muốn** ghi hãng giao, mã vận đơn, tiền thu hộ và đánh dấu giao thành công hay hoàn về **để** biết đơn nào đang trên đường và hàng nào đã rời kho.

**Tiêu chí chấp nhận**

1. Given đơn Đã xác nhận có người nhận, SĐT, địa chỉ, When giao đi với hãng GHTK, mã vận đơn "S123", Then đơn Đang giao; mỗi dòng theo dõi tồn: tồn thực giảm, đang giữ giảm đúng số lượng, sổ có dòng "Xuất giao đơn"; tiền thu hộ mặc định = tổng tiền − đã thu, sửa được trong 0…tổng tiền.
2. Given đơn thiếu người nhận, SĐT hoặc địa chỉ, When giao đi bằng hãng khác "Tự giao", Then bị từ chối bằng câu không chỗ trống (`orders.error.ship_missing`: đơn còn thiếu người nhận, số điện thoại hoặc địa chỉ), không nêu riêng trường nào thiếu; đơn vẫn Đã xác nhận. "Tự giao" không bắt buộc mã vận đơn.
3. Given đơn Đã xác nhận, When đánh dấu khách nhận tại chỗ, Then đơn Hoàn thành, tồn thực giảm, nhả giữ; không cần người nhận, địa chỉ.
4. Given đơn Đang giao, When giao thành công, Then Hoàn thành, ghi thời điểm; When giao không thành công, Then Hoàn về, tồn thực tăng lại đúng số đã xuất, sổ có dòng "Hàng giao không thành công về kho".
5. Given đơn Hoàn về, When giao lại, Then Đang giao và xuất lại (không đủ hàng thì từ chối như S08 ca 2); When huỷ, Then Đã huỷ, không đổi tồn.
6. Given đơn Đang giao, When sửa mã vận đơn, hãng, phí trả hãng, Then lưu được; tiền thu hộ chỉ sửa được khi chưa Hoàn thành.
7. Given bộ lọc "Đang giao" và "Hoàn về", When xem, Then ra đúng đơn; tìm theo mã vận đơn được.
8. Given lần giao đi, When hoàn tác và đơn chưa chuyển tiếp, Then về Đã xác nhận, tồn thực và đang giữ về như trước; đã Hoàn thành thì từ chối vì xung đột.
9. Given Nhân viên có quyền sửa đơn, When giao đi, giao thành công, Then làm được.

**Agent:** giao đi, giao thành công, hoàn về là công cụ soạn bản nháp; lọc đơn đang giao là công cụ đọc ("đơn nào gửi GHTK quá 5 ngày chưa xong").
**Ngoài phạm vi:** tạo vận đơn qua API hãng, cập nhật trạng thái tự động, đối soát COD (N63); giao một phần (N73); in phiếu giao (N71).
**Phụ thuộc:** S08, **S10** (làm S10 trước: tiền thu hộ điền sẵn từ cột còn phải thu do S10 thêm, ADR-026 §7), **K01-P4** (form thao tác giao đi), **K01-P6** (Giao thành công, Giao không thành công, Giao lại, Khách nhận tại chỗ chạy ngay kèm Hoàn tác; câu sau khi lưu). **Size:** core (tồn, tiền thu hộ, dữ liệu khách).

---

### K01-S10 · Thu tiền đơn và trạng thái thanh toán

**Là** người bán, **tôi muốn** ghi mỗi lần khách trả tiền (chuyển khoản trước, tiền mặt, tiền COD về) **để** biết đơn nào đã thu đủ và tiền đó nằm trong sổ quỹ.

**Tiêu chí chấp nhận**

1. Given đơn tổng 320.000đ chưa thu, When ghi thu 100.000đ chuyển khoản, Then có khoản thu "Thu tiền đơn" mã PT tự tăng, gắn đơn, ngày hôm nay; đơn đã thu 100.000đ, Thanh toán một phần.
2. Given thu thêm 220.000đ tiền mặt, Then đã thu 320.000đ, Đã thanh toán, còn phải thu 0. Given còn phải thu 100.000đ, When ghi thu 150.000đ, Then bị từ chối bằng câu không chỗ trống trỏ tới Còn phải thu ở khối Tiền của đơn (`orders.error.pay_over`), không nêu số trong câu; không có khoản thu nào được tạo.
3. Given đơn Mới, Đã xác nhận, Đang giao hoặc Hoàn thành, When ghi thu, Then được; Given đơn Đã huỷ, When ghi thu, Then bị từ chối.
4. Given tổng tiền đơn giảm sau khi đã thu (sửa dòng khi Đã xác nhận), When đã thu > tổng mới, Then lần sửa vẫn lưu được và đơn hiện Thu thừa kèm số tiền (cột của đơn ở khối Tiền, không phải câu có chỗ trống); trạng thái thanh toán là Đã thanh toán.
5. Given số tiền ≤ 0, không nguyên, phương thức ngoài danh sách, ngày ở tương lai, When ghi thu, Then bị từ chối theo trường.
6. Given Nhân viên có quyền sửa đơn nhưng không có quyền xem sổ quỹ, When ghi thu tiền đơn, Then làm được; When mở sổ quỹ hay danh sách thu chi, Then bị từ chối (ADR-026 cổng 4).
7. Given bộ lọc "Chưa thu đủ" trên đơn, When xem, Then ra đơn còn phải thu lớn hơn 0. Đơn chưa trả hàng: còn phải thu = tổng tiền − đã thu; đơn Đã huỷ không có trong danh sách; đơn có trả hàng tính theo ADR-026 §13.2.
8. Given lần ghi thu, When hoàn tác, Then khoản thu không còn và trạng thái thanh toán tính lại; khoản thu đã bị sửa tiếp thì từ chối; tiền của lần thu đó đã hoàn cho khách (hoàn tác sẽ làm đã thu âm) thì cũng từ chối (`orders.error.payment_refunded`); trước khi có S12 thì kiểm bằng dữ liệu đặt sẵn.
9. Given module Thu chi, When kiểm manifest, Then khoản thu chi khai khoá xem sổ quỹ và khoá sửa thu chi khác; người nộp/nhận là dữ liệu cá nhân.

**Agent:** ghi thu tiền đơn là công cụ soạn bản nháp ("anh Minh chuyển khoản 320k cho đơn DH000012"); trạng thái thanh toán là công cụ đọc.
**Ngoài phạm vi:** cổng thanh toán, VietQR tự đối soát (N63); thu nhiều đơn một lần; hoàn tiền (S12); sổ quỹ (S16).
**Phụ thuộc:** S08, **K01-P4** (form tạo từ bản ghi cha), **K01-P6** (câu sau khi lưu), **K01-P7** (Thu tiền chỉ hiện khi còn phải thu; ngày, phương thức có sẵn khi mở form); ADR-026 §13.1, §13.2 (cột giá trị hàng trả tạo sẵn ở đây, mặc định 0); ADR-026 §1 (`order_payment`, lệnh lồng sang Thu chi), §7 (cột đã thu, còn phải thu, thu thừa; làm trước S09); UX thu tiền (#275). Cập nhật cột trạng thái thanh toán do S06 tạo. **Chặn:** S09, S13. **Size:** core (tiền, quyền).
**Sửa 29/12/2026:** ca 7 theo còn phải thu, vì sau trả hàng "đã thu < tổng tiền" sẽ báo nợ sai cho đơn đã xong tiền (B18); ca 8 thêm lý do từ chối theo ADR-026 §13.2.

---

### K01-S11 · Bán tại quầy

**Là** người bán ở cửa hàng, **tôi muốn** chọn hàng, thu tiền và xong đơn trong một bước **để** không bắt khách đứng chờ.

**Tiêu chí chấp nhận**

1. Given có thể bán Trắng/L là 10, When tạo đơn bán tại quầy 1 Trắng/L, thu đủ 150.000đ tiền mặt, Then trong một lần lưu: đơn kênh "Tại quầy", Hoàn thành, Đã thanh toán; tồn thực Trắng/L 9, sổ có dòng "Bán tại quầy"; khoản thu PT tiền mặt gắn đơn.
2. Given không chọn khách, When lưu, Then là khách lẻ; không cần người nhận, địa chỉ.
3. Given tiền khách đưa 200.000đ, When nhập số khách đưa, Then trước khi lưu form hiện tiền trả lại khách 50.000đ, kết quả lệnh và đơn cũng có số đó; khoản thu ghi 150.000đ (không ghi tiền thối vào sổ).
4. Given khách trả một phần (nợ lại), When thu 100.000đ, Then đơn Hoàn thành, Thanh toán một phần, có trong bộ lọc "Chưa thu đủ".
5. Given không đủ hàng và biến thể không cho đặt khi hết, When lưu, Then cả lần bán bị từ chối, không có đơn, không có khoản thu.
6. Given hoàn tác lần bán tại quầy, When đơn chưa bị đổi tiếp, Then đơn, khoản thu không còn, tồn về như trước; đã có trả hàng hoặc khoản thu khác gắn đơn thì từ chối.
7. Given người bán mở tạo đơn tại quầy trên điện thoại, When bán một món có sẵn, Then xong trong 30 giây (đo khi product owner test trên máy).
8. Given Khách đưa để trống, When lưu, Then thu đủ tổng tiền; Given Khách đưa bằng 0, Then đơn Hoàn thành, Chưa thanh toán, không tạo khoản thu; Given chuyển khoản lớn hơn tổng tiền, Then bị từ chối (`orders.error.transfer_over`), không lưu gì. Lưu xong mở trang đơn vừa tạo.

**Agent:** không thêm công cụ; bán tại quầy do người làm trực tiếp.
**Ngoài phạm vi:** quét mã vạch, ca thu ngân, két tiền (N70); in hoá đơn (N71, Q6); hoá đơn điện tử (N65).
**Phụ thuộc:** S09, S10, **K01-P7** (nút Bán tại quầy trên danh sách, giá trị sẵn khi mở form).
**Đọc trước khi code:** ADR-026 §13.1, §13.2 (đoạn Bán tại quầy); `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S11, bảng B dòng B11, B12, B19; comment Tech Lead ở #250. **Size:** core (tiền, tồn).
**Sửa 29/12/2026:** ca 3 nêu chỗ xem tiền thối, vì câu sau khi lưu không mang số (B11); thêm ca 8 cho các trường hợp Khách đưa (ADR-026 §13.2).

---

## Đợt 3 · Nhập hàng

### K01-S13 · Nhà cung cấp

**Là** Chủ, **tôi muốn** lưu danh sách nhà cung cấp **để** chọn khi nhập hàng và biết còn nợ ai.

**Tiêu chí chấp nhận**

1. Given module Nhập hàng đang bật, When Chủ tạo nhà cung cấp "Xưởng may Bình", SĐT, email, địa chỉ, ghi chú, Then lưu được; SĐT chuẩn hoá như Liên hệ; tên bắt buộc.
2. Given tên rỗng hoặc dài hơn 200 ký tự, SĐT, email sai định dạng, When lưu, Then bị từ chối theo trường.
3. Given danh sách, When tìm theo tên hoặc SĐT không dấu, Then ra đúng; cột "Còn nợ" hiện 0đ khi chưa có phiếu nhập.
4. Given Nhân viên, When mở Nhập hàng, Then không thấy module và truy vấn bị từ chối.
5. Given hoàn tác tạo nhà cung cấp đã có phiếu nhập trỏ tới, Then bị từ chối, nêu "Phiếu nhập" (ADR-018 §4).
6. Tên, SĐT, email, địa chỉ, ghi chú khai là dữ liệu cá nhân.

**Agent:** tạo, sửa nhà cung cấp là công cụ soạn bản nháp.
**Ngoài phạm vi:** nhà cung cấp dùng chung Liên hệ (Q8), bảng giá nhà cung cấp.
**Phụ thuộc:** S03; làm sau S10 để khai phụ thuộc Sản phẩm, Kho, Thu chi một lần.
**Đọc trước khi code:** ADR-026 §13.5, §13.7; `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S13; comment Tech Lead ở #252. **Size:** routine.

---

### K01-S14 · Phiếu nhập hàng

**Là** Chủ, **tôi muốn** lập phiếu nhập gồm các mặt hàng, số lượng, giá nhập **để** tồn tăng đúng và biết giá vốn mới nhất.

**Tiêu chí chấp nhận**

1. Given phiếu nhập Nháp nhà cung cấp "Xưởng may Bình", dòng Đen/M × 20 giá nhập 85.000đ, When lưu, Then mã PN tự tăng, tổng tiền hàng 1.700.000đ, tồn chưa đổi.
2. Given phiếu Nháp, When chuyển Đã nhập, Then mỗi dòng: tồn thực tăng, sổ có dòng "Nhập hàng" gắn mã phiếu; giá vốn của biến thể = giá nhập của dòng (cùng biến thể nhiều dòng thì lấy dòng cuối).
3. Given dòng có biến thể tắt theo dõi tồn, When Đã nhập, Then không đổi tồn nhưng vẫn cập nhật giá vốn.
4. Given phiếu Đã nhập, When sửa dòng, Then bị từ chối; huỷ phiếu thì Đã huỷ, tồn thực giảm lại đúng số đã nhập, sổ có dòng "Huỷ phiếu nhập"; giá vốn không đổi ngược. Nếu sau khi giảm có thể bán < 0 (hàng đã bán), Then vẫn huỷ được; hộp Huỷ nói trước rằng có thể bán có thể âm và chỉ sang Kho (`purchasing.cancel.body`), không nêu tên; kết quả lệnh có danh sách biến thể bị âm.
5. Given phiếu đã có khoản trả nhà cung cấp (S15), When huỷ, Then bị từ chối (`purchasing.error.cancel_paid`) cho tới khi hoàn tác hết các lần trả tiền của phiếu.
6. Given phiếu không có dòng, số lượng ≤ 0, giá nhập âm, biến thể của workspace khác, When lưu, Then bị từ chối theo dòng.
7. Given phiếu không chọn nhà cung cấp, When lưu, Then được (mua lẻ); không tính vào công nợ ai.
8. Given lần chuyển Đã nhập, When hoàn tác và chưa có dòng sổ sau trên các biến thể đó, Then về Nháp, tồn và giá vốn về như trước; có dòng sau, sản phẩm hay biến thể đã bị sửa sau đó, hoặc phiếu có lần trả tiền khác thì từ chối vì xung đột (dùng huỷ phiếu).
9. Given bộ lọc "Nháp", "Đã nhập", When xem, Then đúng; trang biến thể có dòng sổ trỏ về phiếu.

**Agent:** lập phiếu nhập, chuyển Đã nhập là công cụ soạn bản nháp ("nhập 20 áo đen M giá 85k của xưởng Bình").
**Ngoài phạm vi:** đặt hàng nhà cung cấp, trả hàng nhà cung cấp, lô, hạn dùng (N67, N76); giá vốn bình quân (N69).
**Phụ thuộc:** S13, S04, **K01-P3**, **K01-P6** (chọn hàng), **K01-P7** (khối dòng phiếu có số lượng, giá). Phần "đã trả tiền" của ca 5, 8 kiểm trọn ở S15.
**Đọc trước khi code:** ADR-026 §2.4, §13.4, §13.5; `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S14, bảng B dòng B13, B14; comment Tech Lead ở #253. **Size:** core (tiền, tồn).
**Sửa 29/12/2026:** ca 4 vì hộp và câu báo không mang tên hay số (B14); ca 5 bỏ "hoặc ghi thu lại" vì không story nào có lệnh đó; ca 8 theo ADR-026 §3.3. Form lập phiếu chỉ lưu nháp, Nhập kho là một bước trên trang phiếu (B13).

---

### K01-S15 · Trả tiền nhà cung cấp và công nợ

**Là** Chủ, **tôi muốn** ghi các lần trả tiền cho từng phiếu nhập **để** biết còn nợ nhà cung cấp bao nhiêu.

**Tiêu chí chấp nhận**

1. Given phiếu Đã nhập 1.700.000đ, When ghi trả 1.000.000đ tiền mặt, Then có khoản chi "Trả nhà cung cấp" mã PC gắn phiếu; phiếu đã trả 1.000.000đ, còn nợ 700.000đ; nhà cung cấp còn nợ 700.000đ.
2. Given phiếu Nháp, When bấm Nhập kho và nhập số trả trước, Then trong một lần lưu phiếu thành Đã nhập, tồn tăng và có khoản chi gắn phiếu; trả trước lớn hơn tổng tiền hàng thì bị từ chối, phiếu vẫn Nháp. Để trống thì không có khoản chi.
3. Given trả vượt số còn nợ, phiếu Nháp hoặc Đã huỷ, số tiền ≤ 0, When ghi, Then bị từ chối.
4. Given bộ lọc "Còn nợ" trên phiếu nhập và cột "Còn nợ" trên nhà cung cấp, When xem, Then đúng tổng các phiếu.
5. Given lần trả, When hoàn tác, Then khoản chi không còn, còn nợ tính lại.
6. Given Nhân viên, When gọi, Then bị từ chối.

**Agent:** ghi trả nhà cung cấp là công cụ soạn bản nháp; còn nợ là công cụ đọc ("còn nợ xưởng Bình bao nhiêu").
**Ngoài phạm vi:** trả một lần cho nhiều phiếu; công nợ đầu kỳ với nhà cung cấp (xoay xở: ghi ở ghi chú nhà cung cấp).
**Phụ thuộc:** S14, S10 (module Thu chi), **K01-P7** (Trả tiền chỉ hiện khi còn nợ).
**Đọc trước khi code:** ADR-026 §13.1, §13.5; `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S15; comment Tech Lead ở #254. **Size:** core (tiền).
**Sửa 29/12/2026:** ca 2 theo B13: trả trước nằm ở bước Nhập kho, không nằm ở form lập phiếu.

---

## Đợt 4 · Trả hàng, sổ quỹ, khách

### K01-S12 · Trả hàng và hoàn tiền

**Là** Chủ, **tôi muốn** ghi khách trả một phần hay cả đơn, quyết hàng có nhập lại kho không và hoàn tiền **để** tồn và tiền vẫn đúng sau khi khách trả.

**Tiêu chí chấp nhận**

1. Given đơn Hoàn thành DH000012 có Đen/M × 2 đã thu 320.000đ, When Chủ lập phiếu trả 1 Đen/M, không nhập lại kho, lý do Lỗi hàng, hoàn 150.000đ chuyển khoản, Then có phiếu TH tự tăng; khoản chi "Hoàn tiền khách" mã PC gắn phiếu trả và đơn; đơn đã thu còn 170.000đ, có dấu "có trả hàng"; tồn không đổi.
2. Given chọn nhập lại kho, When lưu, Then tồn thực tăng đúng số lượng, sổ có dòng "Khách trả hàng" gắn mã phiếu trả.
3. Given số lượng trả vượt số đã mua trừ đã trả ở phiếu trước, When lưu, Then bị từ chối, lỗi hiện ở đúng dòng bằng câu không chỗ trống (`orders.error.return_qty`), không lưu gì. Form mở ra có đủ các dòng của đơn, mỗi dòng hiện sẵn đã mua, đã trả, còn trả được. Dòng để 0 được bỏ qua; mọi dòng đều 0 thì bị từ chối (`orders.error.return_none`).
4. Given tiền hoàn vượt số đã thu còn lại, When lưu, Then bị từ chối; tiền hoàn 0đ được phép (đổi hàng, hoàn sau).
5. Given đơn chưa Hoàn thành, When lập phiếu trả, Then bị từ chối (đơn chưa giao thì dùng huỷ hoặc sửa dòng).
6. Given trả hết mọi dòng và hoàn hết số đã thu (gồm phí giao), When xem đơn, Then trạng thái thanh toán "Đã hoàn tiền", còn phải thu 0đ. Đã thu về 0đ sau khi hoàn mà đơn đã huỷ, đã trả hết hàng hoặc không còn phải thu thì đều là "Đã hoàn tiền" (ADR-026 §13.2).
7. Given hoàn tác phiếu trả chưa bị đổi tiếp, Then phiếu, khoản chi và dòng sổ (nếu có) được đảo; tồn và mọi số tiền của đơn về như trước. Given đơn đã có phiếu trả hoặc lần hoàn tiền sau phiếu đó, hoặc hàng nhập lại kho đã bán, When hoàn tác, Then bị từ chối, không đổi gì (`orders.error.later_return_exists`, `inventory.error.insufficient_stock`; hoàn tác từ mới tới cũ). Hoàn tác lần thu, lần hoàn tiền, bước Hoàn thành hay bước Huỷ khi đơn đã có phiếu trả hoặc lần hoàn tiền sau đó: theo bảng hoàn tác ở ADR-026 §13.2, mỗi dòng một test.
8. Given Nhân viên, When lập phiếu trả, Then bị từ chối (brief, quyền mặc định).
9. Given đơn Đã huỷ còn đã thu 100.000đ, When Chủ ghi hoàn tiền gắn đơn (không có dòng trả), Then có khoản chi "Hoàn tiền khách" gắn đơn, đã thu về 0đ, trạng thái thanh toán "Đã hoàn tiền". Given đơn Hoàn thành có Thu thừa (khách trả thừa, hoặc phiếu trả trước đó chọn hoàn sau), When Chủ ghi hoàn tiền gắn đơn, Then cũng có khoản chi gắn đơn và Thu thừa giảm đúng số đó. Hoàn vượt Thu thừa thì bị từ chối (`orders.error.refund_over_due`; đơn Đã huỷ: Thu thừa là toàn bộ số đã thu). Đơn không có Thu thừa, hoặc chưa Hoàn thành mà cũng chưa huỷ, thì không có nút Hoàn tiền và gọi thẳng lệnh bị từ chối (đơn còn sửa được; cần trả tiền ngay thì hoàn tác lần thu rồi ghi lại). Nhân viên bị từ chối.
10. Given đơn có trả hàng, When xem đơn, Then giá trị hàng trả, Còn phải thu, Thu thừa và trạng thái thanh toán đúng ADR-026 §13.2; không số nào âm. Mỗi dòng của bảng ví dụ ở đó là một ca test, kèm đơn DH000012 của brief: sau ca 1, Còn phải thu 0đ, Thu thừa 0đ, Đã thanh toán, không nằm trong "Chưa thu đủ".
11. Given đơn Hoàn thành chưa thu đồng nào, có phí giao, When trả hết hàng và hoàn 0đ, Then khách vẫn nợ phí giao: Còn phải thu bằng phí giao, đơn còn trong "Chưa thu đủ". Đơn không có phí giao thì còn phải thu 0đ.
12. Given hai người cùng lúc trả cùng một dòng của một đơn, When cả hai áp dụng, Then tổng số trả không vượt số đã mua; người sau bị từ chối nếu vượt.

**Agent:** lập phiếu trả là công cụ soạn bản nháp ("anh Minh trả 1 áo đen M lỗi, hoàn 150k").
**Ngoài phạm vi:** đổi hàng một bước (N73), trả hàng cho nhà cung cấp (N67).
**Phụ thuộc:** S09, S10, S11 (cùng module, làm nối tiếp), **K01-P3**, **K01-P7** (dòng dựng sẵn, nút theo trạng thái đơn).
**Đọc trước khi code:** ADR-026 §3.3, §6.9 A và B, §13.2, §13.3; `module-manifest.md` §3.10 (ví dụ form Trả hàng); `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S12; comment Tech Lead ở #251. **Size:** core (tiền, tồn).
**Sửa 29/12/2026:** ca 3 vì câu lỗi không mang số (B14); ca 6, 10, 11 theo B18 và ADR-026 §13.2; ca 7, 12 theo §13.2, §13.3; ca 9 cho hoàn tiền ở đơn Hoàn thành có Thu thừa, nếu không thì "hoàn sau" ở ca 4 không có cách làm.

---

### K01-S16 · Sổ quỹ: thu chi khác và tồn quỹ

**Là** Chủ, **tôi muốn** ghi các khoản chi như quảng cáo, lương, mặt bằng và xem mọi khoản thu chi theo ngày **để** biết tiền mặt và tiền tài khoản còn bao nhiêu.

**Tiêu chí chấp nhận**

1. Given lần đầu mở sổ quỹ, When Chủ khai số dư đầu tiền mặt 2.000.000đ và chuyển khoản 5.000.000đ, Then lưu một lần; khai lại lần nữa thì bị từ chối (sửa bằng hoàn tác hoặc khoản thu/chi khác), kể cả khi hai người khai cùng lúc.
2. Given sổ quỹ đã có số dư đầu, When Chủ ghi chi 200.000đ hạng mục Quảng cáo, tiền mặt, Then có khoản PC; tồn quỹ tiền mặt giảm 200.000đ. Hạng mục quyết định là Thu (Thu khác) hay Chi (các hạng mục còn lại), người dùng không chọn riêng Thu/Chi; các hạng mục của chứng từ (Thu tiền đơn, Hoàn tiền khách, Trả nhà cung cấp) không có trong lựa chọn và bị lệnh từ chối.
3. Given sổ quỹ, When xem, Then mọi khoản thu chi (từ đơn, phiếu trả, phiếu nhập và thu chi khác) mới nhất trước; lọc theo khoảng ngày, loại, hạng mục, phương thức; mỗi khoản gắn chứng từ mở được chứng từ đó.
4. Given khoảng ngày đang lọc, When xem, Then thấy tổng thu, tổng chi trong khoảng và tồn quỹ hiện tại theo từng phương thức; tổng thu, tổng chi chỉ theo khoảng ngày, không theo bộ lọc loại, hạng mục, phương thức; tồn quỹ = số dư đầu + tổng thu − tổng chi (test tích hợp kiểm trên dữ liệu ngẫu nhiên).
5. Given khoản thu chi gắn đơn, phiếu trả hoặc phiếu nhập, When sửa hoặc xoá từ sổ quỹ, Then bị từ chối, hướng về chứng từ gốc; khoản thu chi khác sửa được số tiền, hạng mục, ngày, ghi chú; muốn bỏ thì dùng Hoàn tác (ca 7), bản đầu không có nút xoá.
6. Given số tiền ≤ 0, hạng mục ngoài danh sách, ngày ở tương lai, When lưu, Then bị từ chối.
7. Given hoàn tác một khoản thu chi khác, Then không còn, tồn quỹ tính lại.
8. Given Nhân viên, When mở sổ quỹ, Then bị từ chối.

**Agent:** ghi thu chi khác là công cụ soạn bản nháp; sổ quỹ, tồn quỹ là công cụ đọc ("tháng này chi quảng cáo bao nhiêu").
**Ngoài phạm vi:** nhiều tài khoản ngân hàng, chuyển quỹ, đối soát sao kê, báo cáo lãi lỗ (N69).
**Phụ thuộc:** S10, K01-P7, **K01-P8** (dải số, lọc theo ngày, lời mời khai số dư đầu).
**Đọc trước khi code:** ADR-026 §9.1, §9.2, §13.6, §13.7; `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S16, bảng B dòng B15; comment Tech Lead ở #255. **Size:** core (tiền).
**Sửa 29/12/2026:** ca 2 theo B15; ca 4 theo ADR-026 §9.2; ca 1, 5 làm rõ theo §13.6.

---

### K01-S17 · Lịch sử mua trên trang khách

**Là** Chủ, **tôi muốn** mở một liên hệ và thấy khách đã mua bao nhiêu đơn, tổng bao nhiêu tiền, lần cuối khi nào, và xem danh sách khách đã mua **để** chăm sóc khách quen.

**Tiêu chí chấp nhận**

1. Given anh Minh có 2 đơn Hoàn thành (320.000đ, 150.000đ) và 1 đơn Đã huỷ, When mở trang anh Minh, Then thấy số đơn 2, tổng mua 470.000đ, lần mua gần nhất, và danh sách đơn của anh (cả đơn huỷ) mở được từng đơn.
2. Given đơn 320.000đ ở ca 1 là DH000012 có phiếu trả hoàn 150.000đ, When tính tổng mua, Then đơn đó tính bằng tổng tiền trừ **giá trị hàng trả** (ADR-026 §13.2, §13.6), ở đây trừ 150.000đ. Đơn trả hàng mà chưa thu tiền cũng được trừ; tiền hoàn vì khách trả thừa không làm giảm tổng mua. Phí giao thu khách nằm trong tổng mua.
3. Given đơn chuyển Hoàn thành (cả khách nhận tại chỗ, bán tại quầy), trả hàng, đổi khách, hoặc hoàn tác các bước đó, When xem lại, Then số liệu đúng ngay sau lần chạy đó; hai đơn của cùng khách hoàn thành cùng lúc thì cả hai đều được tính. Workspace đã có đơn Hoàn thành trước khi cập nhật thì có đủ số liệu sau khi cập nhật.
4. Given module Đơn hàng có danh sách "Khách đã mua" (một dòng mỗi liên hệ có ít nhất một đơn Hoàn thành: tên, số đơn, tổng mua, lần mua gần nhất), When lọc hoặc sắp theo số đơn, tổng mua, lần mua gần nhất, Then đúng; bấm một dòng mở liên hệ đó. Danh sách Liên hệ không hiện các số này; chúng chỉ có ở trang liên hệ và danh sách "Khách đã mua" (ADR-026 Q4 (a)). **Sửa 24/12/2026:** thay ca 4 cũ "lọc Đã từng mua, sắp theo tổng mua trên danh sách Liên hệ".
5. Given Nhân viên không có quyền xem đơn, When mở liên hệ, Then không thấy số liệu mua và danh sách đơn.
6. Given module Đơn hàng tắt, When mở liên hệ, Then trang liên hệ vẫn mở được, phần mua hàng không hiện (ADR-020).

**Agent:** lịch sử mua của khách là công cụ đọc ("anh Minh mua bao nhiêu lần rồi").
**Ngoài phạm vi:** nhóm khách, hạng thành viên, điểm thưởng (N68).
**Phụ thuộc:** S09, S12 (giá trị hàng trả), **K01-P8** (khối đơn trên trang liên hệ, bấm dòng mở liên hệ, lọc theo ngày mua).
**Đọc trước khi code:** ADR-026 §1, §9.4, §13.6, Q4; ADR-005 C3, ADR-020; `flows/K01.md` mục "Soát trước S11 đến S18" bảng A dòng S17, bảng B dòng B16, B17; comment Tech Lead ở #256. **Size:** core (dữ liệu khách).
**Sửa 29/12/2026:** ca 2 trừ giá trị hàng trả thay vì tiền đã hoàn, cùng định nghĩa với doanh thu ở S18, để hàng đã trả mà chưa hoàn tiền không còn tính là đã mua; ca 3 nêu đủ các bước và dữ liệu có sẵn (ADR-026 §13.6); ca 4 bỏ ba số khỏi danh sách Liên hệ (B17).

---

### K01-S18 · Tổng quan bán hàng

**Là** Chủ, **tôi muốn** mở một màn thấy hôm nay bán được bao nhiêu và việc gì cần xử lý **để** nắm tình hình trong 10 giây mỗi tối.

**Tiêu chí chấp nhận**

1. Given dữ liệu ví dụ nghiệm thu, When Chủ mở tổng quan, Then thấy cho Hôm nay, 7 ngày, Tháng này: doanh thu, số đơn Hoàn thành, tiền đã thu. **Doanh thu** = tổng tiền các đơn có ngày hoàn thành trong khoảng, trừ giá trị hàng trả của chính các đơn đó (ADR-026 §13.2, §13.7), cùng cách tính với tổng mua ở S17; gồm phí giao thu khách, không trừ phí trả hãng giao; trả hàng về sau làm giảm doanh thu của ngày đơn hoàn thành, không phải ngày trả. **Tiền đã thu** = tiền thu trừ tiền hoàn của đơn, theo ngày ghi tiền; có thể âm khi trong khoảng hoàn nhiều hơn thu.
2. Given màn tổng quan, When xem, Then thấy số đơn Chờ xác nhận, Đang giao, Hoàn về, Chưa thu đủ, số biến thể Sắp hết và Hết hàng, tồn quỹ theo phương thức, tổng còn nợ nhà cung cấp; mỗi số mở ra đúng danh sách đã lọc.
3. Given "Hôm nay", When tính, Then theo ngày giờ Việt Nam (00:00–23:59 GMT+7).
4. Given workspace không có đơn, When mở, Then mọi số là 0, không lỗi.
5. Given Nhân viên, When mở, Then chỉ thấy các số về đơn và hàng; không thấy doanh thu, tồn quỹ, công nợ.

**Agent:** các số liệu là công cụ đọc ("hôm nay bán được bao nhiêu").
**Ngoài phạm vi:** biểu đồ, so sánh kỳ trước, lãi gộp (N69), xuất Excel (N15).
**Phụ thuộc:** S11, S12, S15, S16, S17, **K01-P8** (module khai số). Phần Trang chính do kit xếp (`home`) làm trong story này.
**Đọc trước khi code:** ADR-026 §9.1, §9.3, §13.7; `module-manifest.md` §3.11, §6.2; `flows/K01.md` Luồng 10 và mục "Soát trước S11 đến S18" bảng A dòng S18; comment Tech Lead ở #257. **Size:** core (tiền).
**Sửa 29/12/2026:** ca 1 trừ giá trị hàng trả thay vì tiền đã hoàn và ghi rõ tính theo ngày nào, có phí giao hay không; ca 2 sửa câu Given bị thiếu.
