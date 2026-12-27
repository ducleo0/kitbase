# C14 · Vận hành bản tự host: stories và tiêu chí nghiệm thu

> Trạng thái: **spec đã duyệt** (PR #209, merge 23/12/2026); **ADR-023 đã duyệt** (PR #212) · PM · 24/12/2026 · Nguồn: [brief](brief.md), PDR-005, `roadmap.md` Q6, [ADR-023](../../../architecture/adr/ADR-023-nang-cap-sao-luu-khoi-phuc-tu-host.md).
> **8 story:** 6 `size:core` (S01–S06: dữ liệu khách, `packages/platform`), 2 `size:routine` (S07, S08). Issue: #217 S01, #218 S02, #219 S03, #220 S04, #221 S05, #222 S06, #223 S07, #224 S08. Trạng thái 27/12/2026: S01–S06 xong; S07 `status:ready` cho phần agent (diễn tập chờ product owner); S08 `status:draft` (chờ bản phát hành đầu tiên có gói cài).
> "Người quản trị bản cài" là người chạy lệnh trên máy chủ (bản đầu: mình cài hộ, Q1). "Dữ liệu mẫu đủ loại" là bộ dữ liệu QA dựng sẵn gồm ≥ 2 workspace, thành viên hai vai trò, liên hệ, việc ở mọi trạng thái, lời mời đang chờ, nhật ký có dòng đã hoàn tác. Tên lệnh, định dạng file, cách quay về do Tech Lead chốt trong ADR #167; tiêu chí dưới đây chỉ nói kết quả. Con số ghi (C14-Qn) đã chốt 23/12/2026 (chat chính duyệt theo uỷ quyền của product owner, brief mục "Quyết định").
>
> **Thay đổi khi PM soát độc lập (23/12/2026):**
> - Tách kiểm tự động trước phát hành thành **S08** (trước là S02 ca 9 và S04 ca 10) để S02, S04 vừa 1–2 ngày công; S04 ca 11 cũ thành ca 10. Không đổi nghĩa.
> - S03 ca 1–2, S07 ca 3: bỏ chữ "chờ chốt", ghi C14-Q2, C14-Q4 đã chốt.
> - S04 ca 7: ghi "mã kiểm đi kèm bản phát hành (ADR-022 §1)" thay cho tên file.
> - S06 ca 3: ngưỡng "2 ngày" đổi thành "hai khoảng sao lưu theo lịch" (mặc định 48 giờ), vì lịch cấu hình được (C14-Q2).
> - S07: ca 1 thêm nhịp chép ra ngoài và nhịp kiểm tình trạng (C14-Q1, N62); thêm ca 8 đo mục tiêu "≤ 5 phút biết phần nào hỏng" của brief.
>
> **Sửa theo ADR-023 khi tạo issue (24/12/2026, Tech Lead nêu ở ADR-023 "Việc phải làm thêm"):**
> - S04 ca 2: thứ tự đổi thành "dừng nhận người dùng → sao lưu" (ADR-023 §2: sao lưu sau khi dừng để bản `pre-upgrade` khớp đúng dữ liệu lúc dừng). Kết quả ca 2 và ca 4 giữ nguyên.
> - S04 ca 6: ghi rõ bản đầu chỉ nâng thẳng từ bản phát hành ngay trước (ADR-023 §4, `minUpgradeFrom`); cũ hơn thì từ chối trước khi sao lưu hay đổi gì và nói bản trung gian. Bỏ nhánh "hoặc nâng được".
> - "ADR #167" trong bảng phụ thuộc đổi thành ADR-023 (đã duyệt). Mỗi story có dòng **ADR** trỏ tới mục ADR-023 theo bảng "Mục ADR theo story".

> **Làm rõ khi soát sẵn sàng S07, S08 (27/12/2026), không đổi tiêu chí:**
> - S07 chia phần agent làm và phần product owner kiểm trên máy chủ thật. Điều kiện "≥ 2 bản phát hành có gói cài" chỉ chặn phần diễn tập, không chặn viết hướng dẫn.
> - S08: chưa có bản phát hành nào có gói cài (`v0.4.0` không có), nên `v0.5.0` sẽ là bản đầu có cả gói cài lẫn C14 và không có bản trước để nâng. Ca 1, ca 4 áp từ bản phát hành kế sau `v0.5.0`.
> - S07 ca 3 và S08 ca 1 còn chờ sửa lỗi #347: bản mới có thêm migration đứng trước migration đã chạy thì hiện không nâng được.

## Thứ tự

```mermaid
flowchart LR
  C15["C15-S02 · Gói cài"] --> S01
  ADR["ADR-023"] --> S01
  S01["S01 · Sao lưu một lệnh"] --> S02["S02 · Khôi phục"]
  S01 --> S03["S03 · Sao lưu theo lịch"]
  S01 --> S04["S04 · Cập nhật một lệnh"]
  S02 & S04 --> S05["S05 · Quay về khi nâng lỗi"]
  C15 --> S06["S06 · Tình trạng và dấu vết lỗi"]
  S03 --> S06
  S05 & S06 --> S07["S07 · Hướng dẫn và diễn tập"]
  S02 & S04 --> S08["S08 · Kiểm tự động trước phát hành"]
```

| Story | Chờ thêm | Cần UX | Cần ADR |
|---|---|---|---|
| S01 | C15-S02 (#162) | Không | ADR-023 §6, §8 (đã duyệt) |
| S02 | S01 | Không | ADR-023 §7 |
| S03 | S01 (C14-Q1, C14-Q2 đã chốt) | Không | ADR-023 §6 |
| S04 | S01 | Không (lỗi kết nối dùng câu báo đã có) | ADR-023 §1–§5 |
| S05 | S02, S04 | Không | ADR-023 §2 (quay về, `rollback`), `cleanup` |
| S06 | C15-S02, S03 | Không | ADR-023 §8 |
| S07 | Phần agent: S05, S06, hướng dẫn C15-S05 (đã merge). Phần diễn tập: ≥ 2 bản phát hành có gói cài, #347, máy chủ và người diễn tập | Không | Không (dùng ADR-023 §6, §7, §8, §9) |
| S08 | S02, S04; một bản phát hành trước có gói cài (`v0.5.0` đã tag); #347 | Không | Không (dùng ADR-023 §4, §10) |

S06 làm song song S04–S05 được (chỉ cần S03 để báo lần sao lưu gần nhất).

---

### C14-S01 · Sao lưu toàn bộ bản cài bằng một lệnh

**Là** người quản trị bản cài, **tôi muốn** chạy một lệnh là có một bản sao lưu đầy đủ **để** máy chủ hỏng vẫn dựng lại được dữ liệu của khách.

**Tiêu chí chấp nhận**

1. Given bản cài đang chạy có dữ liệu mẫu đủ loại, When chạy lệnh sao lưu, Then tạo một bản sao lưu mang ngày giờ (giờ Việt Nam), phiên bản Kitbase và dung lượng; lệnh báo đường dẫn tới bản đó.
2. Given người dùng đang tạo, sửa liên hệ và việc trong lúc sao lưu, When sao lưu chạy, Then Chủ và Nhân viên vẫn dùng được; bản sao lưu nhất quán tại một thời điểm (không có việc trỏ tới liên hệ không có trong bản sao lưu).
3. Given bản sao lưu vừa tạo, When kiểm bằng lệnh kiểm bản sao lưu, Then báo hợp lệ; bản bị cắt cụt hoặc sửa một byte thì báo hỏng.
4. Given ổ đĩa không đủ chỗ hoặc database không kết nối được, When sao lưu, Then lệnh thất bại, báo lý do bằng lời dễ hiểu, không để lại bản sao lưu dở dang trông như hợp lệ, bản cài vẫn chạy bình thường.
5. Given bản sao lưu trên máy chủ, When xem quyền file, Then chỉ người quản trị máy chủ đọc được (bản sao lưu chứa dữ liệu cá nhân của khách).
6. Given mọi lần sao lưu, When xem log, Then không có tên, số điện thoại, email hay nội dung bản ghi nào; không in giá trị bí mật.

**Agent:** không liên quan. Agent, API và người dùng trên web không gọi được sao lưu.
**Ngoài phạm vi:** sao lưu theo lịch (S03); đẩy ra dịch vụ ngoài (C14-Q1, N57); sao lưu riêng một workspace.
**Phụ thuộc:** C15-S02 (#162); ADR-023 (đã duyệt). **ADR:** §6, §8. **Size:** core.

---

### C14-S02 · Khôi phục bản cài từ một bản sao lưu

**Là** người quản trị bản cài, **tôi muốn** khôi phục từ một bản sao lưu, trên chính máy đó hoặc máy chủ trống **để** cứu được dữ liệu khi máy hỏng hoặc nâng lỗi.

**Tiêu chí chấp nhận**

1. Given máy chủ trống đã cài gói cùng phiên bản với bản sao lưu theo hướng dẫn C15 (chưa có dữ liệu), When khôi phục từ bản sao lưu của S01, Then mọi workspace, thành viên, vai trò, liên hệ, việc, nhật ký và module/kit đã cài giống hệt lúc sao lưu; Chủ đăng nhập được bằng email như cũ.
2. Given bản cài đang có dữ liệu, When khôi phục, Then lệnh nêu rõ sẽ thay toàn bộ dữ liệu hiện tại bằng dữ liệu ngày giờ nào và đòi xác nhận; không xác nhận thì không đổi gì.
3. Given người quản trị đã xác nhận, When khôi phục, Then trước khi thay, bản cài tự sao lưu trạng thái hiện tại (khôi phục nhầm vẫn quay lại được).
4. Given bản sao lưu hỏng, của phiên bản không khôi phục được vào bản đang chạy (theo ADR), hoặc không phải bản sao lưu Kitbase, When khôi phục, Then từ chối **trước khi** đổi dữ liệu, báo lý do và phiên bản cần dùng.
5. Given khôi phục lỗi giữa chừng, When lệnh dừng, Then bản cài không mở cho người dùng với dữ liệu nửa cũ nửa mới; chạy lại lệnh hoặc khôi phục bản tự sao lưu ở ca 3 đưa về trạng thái dùng được.
6. Given khôi phục xong, When thành viên workspace A dùng, Then không thấy dữ liệu workspace B (bộ test C01-S09 chạy được trên bản khôi phục).
7. Given khôi phục xong, When việc nền khởi động lại, Then không gửi lại email đăng nhập hoặc lời mời đã gửi trước lúc sao lưu; liên kết đăng nhập cấp trước lúc khôi phục không dùng được nữa.
8. Given mọi lần khôi phục, When xem log, Then không có dữ liệu cá nhân, không in bí mật.

**Agent:** không liên quan.
**Ngoài phạm vi:** khôi phục riêng một workspace hoặc một bản ghi (N61); khôi phục từ dịch vụ lưu trữ ngoài.
**Phụ thuộc:** S01. **ADR:** §7. **Size:** core.

---

### C14-S03 · Sao lưu tự động theo lịch, giữ số bản có giới hạn

**Là** người quản trị bản cài, **tôi muốn** bản cài tự sao lưu mỗi ngày và tự dọn bản cũ **để** không phụ thuộc việc tôi nhớ chạy lệnh và ổ đĩa không đầy.

**Tiêu chí chấp nhận**

1. Given bản cài mới với cấu hình mặc định, When tới giờ sao lưu (03:00 giờ Việt Nam, C14-Q2), Then có một bản sao lưu mới như S01, không cần ai chạy lệnh.
2. Given đã có đủ số bản giữ lại (14, C14-Q2), When có bản sao lưu mới thành công, Then bản cũ nhất bị xoá; bản sao lưu tạo tay (S01) và bản tự sao lưu trước khi nâng (S04) không bị xoá theo lịch này.
3. Given người cài khai giờ sao lưu hoặc số bản giữ khác mặc định trong cấu hình, When khởi động, Then lịch theo cấu hình; khai sai dạng thì không khởi động, báo mục sai (như C15-S02 ca 2).
4. Given sao lưu theo lịch thất bại (ổ đầy, database lỗi), When người cài xem tình trạng bản cài (S06), Then thấy lần sao lưu thất bại, lý do và lần sao lưu thành công gần nhất; không xoá bản cũ nào khi bản mới thất bại.
5. Given ổ đĩa còn dưới mức an toàn ADR quy định, When tới giờ sao lưu, Then vẫn thử sao lưu; thất bại thì ghi như ca 4, không làm đầy ổ tới mức database ngừng chạy.
6. Given máy chủ tắt đúng giờ sao lưu, When máy bật lại, Then lần sao lưu kế tiếp chạy theo lịch; tình trạng bản cài cho thấy đã lỡ một lần.

**Agent:** không liên quan.
**Ngoài phạm vi:** tự đẩy bản sao lưu ra ngoài (C14-Q1); gửi email hay tin nhắn khi sao lưu thất bại (N54).
**Phụ thuộc:** S01; C14-Q1, C14-Q2 (đã chốt). **ADR:** §6. **Size:** core.

---

### C14-S04 · Cập nhật phiên bản bằng một lệnh, tự sao lưu trước khi nâng

**Là** người quản trị bản cài, **tôi muốn** nâng lên phiên bản mới bằng một lệnh **để** khách có bản sửa lỗi mà không phải hiểu migration.

**Tiêu chí chấp nhận**

1. Given bản cài đang chạy phiên bản trước có dữ liệu mẫu đủ loại và gói của phiên bản mới đã tải về máy theo hướng dẫn, When chạy lệnh cập nhật, Then lệnh hiện phiên bản hiện tại → phiên bản mới, đòi xác nhận; không xác nhận thì không đổi gì.
2. Given đã xác nhận, When cập nhật chạy, Then thứ tự là: kiểm cấu hình → dừng nhận người dùng → **sao lưu** (như S01) → migration và đăng ký module/kit → kiểm tương thích module của **mọi workspace đã cài** → mở lại cho người dùng. Bước nào lỗi thì dừng ở bước đó.
3. Given cập nhật xong, When Chủ đăng nhập lại, Then mọi dữ liệu, thành viên, module/kit đã cài còn nguyên; tạo, sửa, đổi trạng thái, hoàn tác chạy được trên dữ liệu cũ; dòng nhật ký cũ vẫn xem được.
4. Given sao lưu trước khi nâng thất bại, When cập nhật, Then không nâng; bản cài cũ vẫn chạy như trước.
5. Given migration lỗi hoặc một module đã cài ở workspace nào đó không tương thích với code mới (ví dụ đổi major chưa có kế hoạch chuyển đổi, ADR-016 §5), When cập nhật, Then **không mở cho người dùng** ở phiên bản mới; lệnh báo bước lỗi và cách quay về (S05); không xoá hay tự tắt module của workspace nào.
6. Given bản cài ở phiên bản cũ hơn bản phát hành ngay trước bản mới (ví dụ bỏ qua một bản phát hành), When cập nhật, Then từ chối **trước khi** sao lưu hay đổi gì, nói rõ phiên bản trung gian phải nâng lên trước. Bản đầu chỉ nâng thẳng từ bản phát hành ngay trước (ADR-023 §4).
7. Given gói tải về không khớp mã kiểm đi kèm bản phát hành (ADR-022 §1) hoặc cũ hơn phiên bản đang chạy, When cập nhật, Then từ chối, không đổi gì.
8. Given người dùng đang dùng lúc cập nhật dừng nhận người dùng, When họ lưu một bản ghi, Then thấy câu báo lỗi kết nối đã có (`admin.save_error`), nội dung đang nhập vẫn còn; sau khi mở lại, bấm lưu lần nữa thì lưu được đúng một lần (chống trùng C03).
9. Given chạy lại lệnh cập nhật lên đúng phiên bản đang chạy, When chạy, Then không lỗi, không nhân đôi dữ liệu, không tạo thêm bản sao lưu ngoài ý muốn.
10. Given mọi lần cập nhật, When xem log, Then không có dữ liệu cá nhân, không in bí mật; có phiên bản cũ, mới, thời điểm và kết quả từng bước.

**Agent:** không liên quan. Bản nháp do agent soạn trước khi nâng (khi có C08) tuân theo kiểm độ mới của ADR-016 §5; story này không thêm gì cho agent.
**Ngoài phạm vi:** bản cài tự kiểm có bản mới (N56); nâng không gián đoạn (N60); chuyển đổi major module (N58); hạ phiên bản.
**Phụ thuộc:** S01; C15-S02 (#162); ADR-023 (đã duyệt). **ADR:** §1, §2, §3, §4, §5. **Size:** core.

---

### C14-S05 · Quay về phiên bản trước khi nâng cấp lỗi

**Là** người quản trị bản cài, **tôi muốn** đưa bản cài về đúng như trước khi nâng **để** khách dùng tiếp được trong lúc mình tìm lỗi.

**Tiêu chí chấp nhận**

1. Given cập nhật dừng ở S04 ca 5 (migration lỗi hoặc module không tương thích), When chạy lệnh quay về theo hướng dẫn lệnh cập nhật in ra, Then bản cài chạy lại phiên bản cũ với dữ liệu đúng như bản sao lưu tự tạo trước khi nâng.
2. Given cập nhật đã xong nhưng phát hiện lỗi nghiệp vụ trong vòng giới hạn ADR quy định, When quay về, Then lệnh nêu rõ: mọi thay đổi người dùng làm **sau** lúc nâng sẽ mất, kèm thời điểm sao lưu; đòi xác nhận.
3. Given không còn bản sao lưu tự tạo trước khi nâng, hoặc gói phiên bản cũ không còn trên máy, When quay về, Then từ chối trước khi đổi gì, báo thiếu gì.
4. Given quay về xong, When Chủ và Nhân viên dùng, Then đăng nhập, xem, tạo, sửa liên hệ và việc như trước khi nâng; workspace vẫn cách ly.
5. Given quay về xong, When chạy lại lệnh cập nhật (đã có bản sửa), Then nâng được như S04.
6. Given mọi lần quay về, When xem log, Then không có dữ liệu cá nhân; có phiên bản từ → về, thời điểm, kết quả.

**Agent:** không liên quan.
**Ngoài phạm vi:** quay về mà giữ được thay đổi làm sau lúc nâng; hạ về phiên bản cũ hơn bản ngay trước.
**Phụ thuộc:** S02, S04. **ADR:** §2 (quay về tự động, `rollback`, giới hạn), `cleanup`. **Size:** core.

---

### C14-S06 · Xem tình trạng bản cài và gom dấu vết lỗi không có dữ liệu cá nhân

**Là** người quản trị bản cài, **tôi muốn** một lệnh cho biết phần nào đang chạy, phần nào hỏng và một lệnh gom dấu vết lỗi **để** khi Chủ báo "không vào được" tôi biết ngay chỗ hỏng và gửi được cho đội Kitbase mà không lộ dữ liệu khách.

**Tiêu chí chấp nhận**

1. Given bản cài đang chạy, When chạy lệnh tình trạng, Then thấy: phiên bản Kitbase; từng phần (giao diện và API, việc nền, database, HTTPS) đang chạy hay không; hạn chứng chỉ HTTPS; dung lượng ổ còn trống; lần sao lưu thành công gần nhất và lần thất bại gần nhất (S03); số việc nền đang thất bại theo loại.
2. Given việc nền hoặc database đã dừng, When chạy lệnh tình trạng, Then phần đó báo hỏng, kèm một câu gợi ý bước kiểm tiếp theo (trỏ tới mục "Khi gặp lỗi" của hướng dẫn S07).
3. Given không có bản sao lưu thành công nào trong hai khoảng sao lưu theo lịch gần nhất (mặc định 48 giờ), hoặc ổ đĩa còn dưới mức an toàn, hoặc chứng chỉ HTTPS còn dưới 14 ngày, When chạy lệnh tình trạng, Then mục đó nằm đầu kết quả như cảnh báo.
4. Given bản cài có lỗi, When chạy lệnh gom dấu vết lỗi cho một khoảng thời gian, Then ra một file gồm tình trạng ở ca 1 và log của các phần trong khoảng đó; lệnh in đường dẫn file.
5. Given file dấu vết lỗi, When tìm trong file theo bộ dữ liệu mẫu đủ loại (tên, số điện thoại, email, ghi chú của liên hệ, tiêu đề việc, email thành viên), Then không thấy giá trị nào; không có giá trị bí mật nào trong cấu hình.
6. Given log quá lớn, When gom dấu vết, Then file có giới hạn dung lượng ADR quy định, cắt bớt phần cũ nhất và ghi rõ đã cắt.
7. Given lệnh tình trạng hoặc gom dấu vết, When chạy, Then không đổi dữ liệu hay cấu hình nào, chạy được cả khi API hoặc database đã dừng (báo phần không lấy được thay vì lỗi cả lệnh).

**Agent:** không liên quan. Agent và người dùng trên web không xem được tình trạng bản cài (N53).
**Ngoài phạm vi:** gửi dấu vết tự động về Kitbase; cảnh báo chủ động qua email, Zalo (N54); trang tình trạng trên web (N53).
**Phụ thuộc:** C15-S02 (#162); S03 (mục sao lưu ở ca 1, 3). **ADR:** §8. **Size:** core.

---

### C14-S07 · Hướng dẫn vận hành tiếng Việt và diễn tập nâng cấp, khôi phục

**Là** người quản trị bản cài, **tôi muốn** hướng dẫn từng bước bằng tiếng Việt cho sao lưu, khôi phục, nâng cấp và xử lý lỗi **để** làm được mà không phải hỏi dev.

**Tiêu chí chấp nhận**

1. Given hướng dẫn trong bản phát hành, When đọc, Then có đủ: sao lưu tay, kiểm bản sao lưu, đổi lịch và số bản giữ, **chép bản sao lưu ra khỏi máy chủ** (theo C14-Q1, nhịp tối thiểu mỗi tuần một lần, ghi trong biên bản bàn giao), **nhịp kiểm tình trạng bản cài** (tối thiểu mỗi tuần một lần, vì bản cài không tự gửi cảnh báo, N62), khôi phục trên cùng máy, khôi phục lên máy chủ trống, cập nhật phiên bản (báo Chủ trước, chọn giờ), quay về khi nâng lỗi, xem tình trạng, gom và gửi dấu vết lỗi.
2. Given hướng dẫn cài C15-S05, When đọc, Then có câu nói rõ **chưa nhập dữ liệu thật khi bản cài chưa bật sao lưu theo lịch và chưa chép được bản sao lưu ra ngoài** (Q6, duyệt 22/12/2026).
3. Given một người **không viết code Kitbase**, bản cài phiên bản trước có dữ liệu mẫu đủ loại, When nâng lên phiên bản mới theo hướng dẫn, Then xong trong ≤ 15 phút, Chủ không dùng được ≤ 10 phút (C14-Q4); biên bản (thời gian từng bước, chỗ phải hỏi) ghi trong issue.
4. Given cùng người đó và một máy chủ trống, When khôi phục bản sao lưu đã chép ra ngoài theo hướng dẫn, Then trong ≤ 45 phút Chủ đăng nhập được trên điện thoại qua HTTPS và thấy đúng dữ liệu lúc sao lưu; biên bản ghi trong issue.
5. Given diễn tập có chỗ vướng, When sửa hướng dẫn hoặc lệnh, Then diễn tập lại phần đó và ghi kết quả.
6. Given hướng dẫn mục "Khi gặp lỗi", When đọc, Then có ít nhất: sao lưu thất bại vì ổ đầy, cập nhật dừng giữa chừng, việc nền ngừng, chứng chỉ HTTPS sắp hết hạn, Chủ báo không đăng nhập được; mỗi lỗi có dấu hiệu nhận biết (từ lệnh tình trạng S06) và cách sửa.
7. Given mọi lệnh trong hướng dẫn, When QA chạy nguyên văn trên bản phát hành, Then chạy được; lệnh nào không chạy được là lỗi của hướng dẫn.
8. Given QA đã dừng một phần của bản cài (việc nền hoặc database) mà không báo người diễn tập, When người đó nhận tin "Chủ không vào được" và làm theo hướng dẫn, Then trong ≤ 5 phút nói đúng phần hỏng và gom xong file dấu vết lỗi; biên bản ghi trong issue.

**Agent:** không liên quan.
**Ngoài phạm vi:** video hướng dẫn; hướng dẫn cho Postgres có sẵn của khách.
**Phụ thuộc:** S05, S06; C15-S05 (#165); ≥ 2 bản phát hành có gói cài. **ADR:** §6 (chép ra ngoài mỗi tuần), §7 (nghiệm thu diễn tập), §8 (nhịp `status`), §9. **Size:** routine.

**Chia phần làm** (27/12/2026). Story chỉ xong khi đủ cả hai phần; PR của phần agent không đóng issue.

| Phần | Ai | Tiêu chí | Bằng chứng |
|---|---|---|---|
| Viết và gom hướng dẫn vận hành vào tài liệu đi kèm bản phát hành; sửa cảnh báo dữ liệu thật; thêm mẫu biên bản cho ca 3, 4, 8 | Dev | 1, 2, 6 | PR |
| Chạy lệnh trong hướng dẫn trên gói dựng thử; liệt kê lệnh chưa chạy được ngoài máy chủ thật | QA | 7 (lượt đầu) | Comment QA trong PR |
| Diễn tập trên máy chủ thật với bản phát hành thật, gồm các lệnh QA chưa chạy được | Product owner chỉ định người diễn tập; QA dừng một phần cho ca 8 | 3, 4, 8, và 7 (xác nhận trên bản phát hành) | Biên bản trong issue #223 |
| Sửa hướng dẫn hoặc lệnh ở chỗ vướng rồi diễn tập lại phần đó | Dev sửa, người diễn tập làm lại | 5 | Biên bản trong issue #223 |

---

### C14-S08 · Kiểm tự động trước mỗi bản phát hành: nâng từ bản trước, sao lưu rồi khôi phục

**Là** người quản trị bản cài, **tôi muốn** mỗi bản phát hành đã được thử nâng từ bản trước và thử khôi phục trên dữ liệu đủ loại **để** không phải là người đầu tiên gặp migration lỗi trên dữ liệu thật của khách.

**Tiêu chí chấp nhận**

1. Given một bản phát hành mới, When CI chạy, Then có kiểm tự động: cài bản phát hành trước từ gói cài → dựng dữ liệu mẫu đủ loại → cập nhật lên bản mới (S04) → kiểm như S04 ca 3.
2. Given một bản phát hành mới, When CI chạy, Then có kiểm tự động: dựng dữ liệu mẫu đủ loại → sao lưu (S01) → khôi phục vào bản cài trống (S02) → so khớp như S02 ca 1 và S02 ca 6.
3. Given một trong hai kiểm trên đỏ, When chuẩn bị phát hành, Then không tag được bản phát hành đó (quy trình release ghi rõ bước chặn); kết quả đỏ có log chỉ ra bước lỗi.
4. Given migration mới làm hỏng dữ liệu cũ (QA cố ý đưa vào một migration xoá cột có dữ liệu trên nhánh thử), When CI chạy, Then kiểm ở ca 1 đỏ.
5. Given log và kết quả của hai kiểm, When xem, Then không in giá trị nào của dữ liệu mẫu (tên, số điện thoại, email, ghi chú); khi lệch, kết quả chỉ nêu bảng và số dòng lệch.

**Agent:** không liên quan.
**Ngoài phạm vi:** kiểm nâng qua nhiều bản phát hành cùng lúc (theo ADR, S04 ca 6); kiểm hiệu năng sao lưu trên dữ liệu lớn.
**Phụ thuộc:** S02, S04; một bản phát hành trước có gói cài (C15-S02). **ADR:** §4 (`minUpgradeFrom`), §10. Sửa `.github/workflows` cần người dùng giao rõ (chưa giao thì theo ADR-023 §10: chạy tay, lưu bằng chứng trong PR; khi đó ca 1–3 chưa đạt vì đòi CI chạy). **Size:** routine.
