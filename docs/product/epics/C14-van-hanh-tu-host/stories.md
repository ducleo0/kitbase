# C14 · Vận hành bản tự host: stories và tiêu chí nghiệm thu

> Trạng thái: **spec chờ duyệt** · PM · 23/12/2026 · Nguồn: [brief](brief.md), PDR-005, `roadmap.md` Q6.
> **7 story:** 6 `size:core` (S01–S06: dữ liệu khách, `packages/platform`), 1 `size:routine` (S07). Chưa tạo issue (chờ duyệt). ADR: #167.
> "Người quản trị bản cài" là người chạy lệnh trên máy chủ (bản đầu: mình cài hộ, Q1). "Dữ liệu mẫu đủ loại" là bộ dữ liệu QA dựng sẵn gồm ≥ 2 workspace, thành viên hai vai trò, liên hệ, việc ở mọi trạng thái, lời mời đang chờ, nhật ký có dòng đã hoàn tác. Tên lệnh, định dạng file, cách quay về do Tech Lead chốt trong ADR #167; tiêu chí dưới đây chỉ nói kết quả. Con số có dấu (Q) chờ product owner chốt câu tương ứng trong brief.

## Thứ tự

```mermaid
flowchart LR
  C15["C15-S02 · Gói cài"] --> S01
  ADR["ADR #167"] --> S01
  S01["S01 · Sao lưu một lệnh"] --> S02["S02 · Khôi phục"]
  S01 --> S03["S03 · Sao lưu theo lịch"]
  S01 --> S04["S04 · Cập nhật một lệnh"]
  S02 & S04 --> S05["S05 · Quay về khi nâng lỗi"]
  C15 --> S06["S06 · Tình trạng và dấu vết lỗi"]
  S03 --> S06
  S05 & S06 --> S07["S07 · Hướng dẫn và diễn tập"]
```

| Story | Chờ thêm | Cần UX | Cần ADR |
|---|---|---|---|
| S01 | C15-S02, ADR #167 | Không | **Có** (nội dung, định dạng, nơi lưu) |
| S02 | S01 | Không | **Có** (khôi phục khác phiên bản) |
| S03 | S01, C14-Q1, C14-Q2 | Không | **Có** (lịch chạy ở đâu) |
| S04 | S01, ADR #167 | Không (lỗi kết nối dùng câu báo đã có) | **Có** (nâng qua nhiều bản, ADR-016 §5) |
| S05 | S02, S04 | Không | **Có** (cách quay về) |
| S06 | C15-S02, S03 | Không | **Có** (gom log không có dữ liệu cá nhân) |
| S07 | S05, S06; C15-S05; ≥ 2 bản phát hành có gói cài | Không | Không |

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
**Phụ thuộc:** C15-S02; ADR #167. **Size:** core.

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
9. Given mỗi bản phát hành, When CI chạy, Then có kiểm tự động: dựng dữ liệu mẫu đủ loại → sao lưu → khôi phục vào bản cài trống → so khớp; đỏ thì không phát hành.

**Agent:** không liên quan.
**Ngoài phạm vi:** khôi phục riêng một workspace hoặc một bản ghi (N61); khôi phục từ dịch vụ lưu trữ ngoài.
**Phụ thuộc:** S01. **Size:** core.

---

### C14-S03 · Sao lưu tự động theo lịch, giữ số bản có giới hạn

**Là** người quản trị bản cài, **tôi muốn** bản cài tự sao lưu mỗi ngày và tự dọn bản cũ **để** không phụ thuộc việc tôi nhớ chạy lệnh và ổ đĩa không đầy.

**Tiêu chí chấp nhận**

1. Given bản cài mới với cấu hình mặc định, When tới giờ sao lưu (Q2: 03:00 giờ Việt Nam), Then có một bản sao lưu mới như S01, không cần ai chạy lệnh.
2. Given đã có đủ số bản giữ lại (Q2: 14), When có bản sao lưu mới thành công, Then bản cũ nhất bị xoá; bản sao lưu tạo tay (S01) và bản tự sao lưu trước khi nâng (S04) không bị xoá theo lịch này.
3. Given người cài khai giờ sao lưu hoặc số bản giữ khác mặc định trong cấu hình, When khởi động, Then lịch theo cấu hình; khai sai dạng thì không khởi động, báo mục sai (như C15-S02 ca 2).
4. Given sao lưu theo lịch thất bại (ổ đầy, database lỗi), When người cài xem tình trạng bản cài (S06), Then thấy lần sao lưu thất bại, lý do và lần sao lưu thành công gần nhất; không xoá bản cũ nào khi bản mới thất bại.
5. Given ổ đĩa còn dưới mức an toàn ADR quy định, When tới giờ sao lưu, Then vẫn thử sao lưu; thất bại thì ghi như ca 4, không làm đầy ổ tới mức database ngừng chạy.
6. Given máy chủ tắt đúng giờ sao lưu, When máy bật lại, Then lần sao lưu kế tiếp chạy theo lịch; tình trạng bản cài cho thấy đã lỡ một lần.

**Agent:** không liên quan.
**Ngoài phạm vi:** tự đẩy bản sao lưu ra ngoài (C14-Q1); gửi email hay tin nhắn khi sao lưu thất bại (N54).
**Phụ thuộc:** S01; C14-Q1, C14-Q2. **Size:** core.

---

### C14-S04 · Cập nhật phiên bản bằng một lệnh, tự sao lưu trước khi nâng

**Là** người quản trị bản cài, **tôi muốn** nâng lên phiên bản mới bằng một lệnh **để** khách có bản sửa lỗi mà không phải hiểu migration.

**Tiêu chí chấp nhận**

1. Given bản cài đang chạy phiên bản trước có dữ liệu mẫu đủ loại và gói của phiên bản mới đã tải về máy theo hướng dẫn, When chạy lệnh cập nhật, Then lệnh hiện phiên bản hiện tại → phiên bản mới, đòi xác nhận; không xác nhận thì không đổi gì.
2. Given đã xác nhận, When cập nhật chạy, Then thứ tự là: kiểm cấu hình → **sao lưu** (như S01) → dừng nhận người dùng → migration và đăng ký module/kit → kiểm tương thích module của **mọi workspace đã cài** → mở lại cho người dùng. Bước nào lỗi thì dừng ở bước đó.
3. Given cập nhật xong, When Chủ đăng nhập lại, Then mọi dữ liệu, thành viên, module/kit đã cài còn nguyên; tạo, sửa, đổi trạng thái, hoàn tác chạy được trên dữ liệu cũ; dòng nhật ký cũ vẫn xem được.
4. Given sao lưu trước khi nâng thất bại, When cập nhật, Then không nâng; bản cài cũ vẫn chạy như trước.
5. Given migration lỗi hoặc một module đã cài ở workspace nào đó không tương thích với code mới (ví dụ đổi major chưa có kế hoạch chuyển đổi, ADR-016 §5), When cập nhật, Then **không mở cho người dùng** ở phiên bản mới; lệnh báo bước lỗi và cách quay về (S05); không xoá hay tự tắt module của workspace nào.
6. Given bản cài ở phiên bản cũ hơn bản trước một bậc (ví dụ nâng qua hai bản phát hành), When cập nhật, Then hoặc nâng được như ca 3, hoặc từ chối **trước khi** sao lưu và đổi gì, nói rõ phải nâng qua phiên bản nào (theo ADR).
7. Given gói tải về không khớp mã kiểm (`SHA256SUMS`) hoặc cũ hơn phiên bản đang chạy, When cập nhật, Then từ chối, không đổi gì.
8. Given người dùng đang dùng lúc cập nhật dừng nhận người dùng, When họ lưu một bản ghi, Then thấy câu báo lỗi kết nối đã có (`admin.save_error`), nội dung đang nhập vẫn còn; sau khi mở lại, bấm lưu lần nữa thì lưu được đúng một lần (chống trùng C03).
9. Given chạy lại lệnh cập nhật lên đúng phiên bản đang chạy, When chạy, Then không lỗi, không nhân đôi dữ liệu, không tạo thêm bản sao lưu ngoài ý muốn.
10. Given mỗi bản phát hành, When CI chạy, Then có kiểm tự động: cài bản phát hành trước → dựng dữ liệu mẫu đủ loại → cập nhật lên bản mới → kiểm ca 3; đỏ thì không phát hành.
11. Given mọi lần cập nhật, When xem log, Then không có dữ liệu cá nhân, không in bí mật; có phiên bản cũ, mới, thời điểm và kết quả từng bước.

**Agent:** không liên quan. Bản nháp do agent soạn trước khi nâng (khi có C08) tuân theo kiểm độ mới của ADR-016 §5; story này không thêm gì cho agent.
**Ngoài phạm vi:** bản cài tự kiểm có bản mới (N56); nâng không gián đoạn (N60); chuyển đổi major module (N58); hạ phiên bản.
**Phụ thuộc:** S01; ADR #167; C15-S02. **Size:** core.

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
**Phụ thuộc:** S02, S04. **Size:** core.

---

### C14-S06 · Xem tình trạng bản cài và gom dấu vết lỗi không có dữ liệu cá nhân

**Là** người quản trị bản cài, **tôi muốn** một lệnh cho biết phần nào đang chạy, phần nào hỏng và một lệnh gom dấu vết lỗi **để** khi Chủ báo "không vào được" tôi biết ngay chỗ hỏng và gửi được cho đội Kitbase mà không lộ dữ liệu khách.

**Tiêu chí chấp nhận**

1. Given bản cài đang chạy, When chạy lệnh tình trạng, Then thấy: phiên bản Kitbase; từng phần (giao diện và API, việc nền, database, HTTPS) đang chạy hay không; hạn chứng chỉ HTTPS; dung lượng ổ còn trống; lần sao lưu thành công gần nhất và lần thất bại gần nhất (S03); số việc nền đang thất bại theo loại.
2. Given việc nền hoặc database đã dừng, When chạy lệnh tình trạng, Then phần đó báo hỏng, kèm một câu gợi ý bước kiểm tiếp theo (trỏ tới mục "Khi gặp lỗi" của hướng dẫn S07).
3. Given chưa sao lưu thành công lần nào trong 2 ngày gần nhất, hoặc ổ đĩa còn dưới mức an toàn, hoặc chứng chỉ HTTPS còn dưới 14 ngày, When chạy lệnh tình trạng, Then mục đó nằm đầu kết quả như cảnh báo.
4. Given bản cài có lỗi, When chạy lệnh gom dấu vết lỗi cho một khoảng thời gian, Then ra một file gồm tình trạng ở ca 1 và log của các phần trong khoảng đó; lệnh in đường dẫn file.
5. Given file dấu vết lỗi, When tìm trong file theo bộ dữ liệu mẫu đủ loại (tên, số điện thoại, email, ghi chú của liên hệ, tiêu đề việc, email thành viên), Then không thấy giá trị nào; không có giá trị bí mật nào trong cấu hình.
6. Given log quá lớn, When gom dấu vết, Then file có giới hạn dung lượng ADR quy định, cắt bớt phần cũ nhất và ghi rõ đã cắt.
7. Given lệnh tình trạng hoặc gom dấu vết, When chạy, Then không đổi dữ liệu hay cấu hình nào, chạy được cả khi API hoặc database đã dừng (báo phần không lấy được thay vì lỗi cả lệnh).

**Agent:** không liên quan. Agent và người dùng trên web không xem được tình trạng bản cài (N53).
**Ngoài phạm vi:** gửi dấu vết tự động về Kitbase; cảnh báo chủ động qua email, Zalo (N54); trang tình trạng trên web (N53).
**Phụ thuộc:** C15-S02; S03 (mục sao lưu ở ca 1, 3). **Size:** core.

---

### C14-S07 · Hướng dẫn vận hành tiếng Việt và diễn tập nâng cấp, khôi phục

**Là** người quản trị bản cài, **tôi muốn** hướng dẫn từng bước bằng tiếng Việt cho sao lưu, khôi phục, nâng cấp và xử lý lỗi **để** làm được mà không phải hỏi dev.

**Tiêu chí chấp nhận**

1. Given hướng dẫn trong bản phát hành, When đọc, Then có đủ: sao lưu tay, kiểm bản sao lưu, đổi lịch và số bản giữ, **chép bản sao lưu ra khỏi máy chủ** (theo C14-Q1), khôi phục trên cùng máy, khôi phục lên máy chủ trống, cập nhật phiên bản (báo Chủ trước, chọn giờ), quay về khi nâng lỗi, xem tình trạng, gom và gửi dấu vết lỗi.
2. Given hướng dẫn cài C15-S05, When đọc, Then có câu nói rõ **chưa nhập dữ liệu thật khi bản cài chưa bật sao lưu theo lịch và chưa chép được bản sao lưu ra ngoài** (Q6, duyệt 22/12/2026).
3. Given một người **không viết code Kitbase**, bản cài phiên bản trước có dữ liệu mẫu đủ loại, When nâng lên phiên bản mới theo hướng dẫn, Then xong trong ≤ 15 phút, Chủ không dùng được ≤ 10 phút (Q4); biên bản (thời gian từng bước, chỗ phải hỏi) ghi trong issue.
4. Given cùng người đó và một máy chủ trống, When khôi phục bản sao lưu đã chép ra ngoài theo hướng dẫn, Then trong ≤ 45 phút Chủ đăng nhập được trên điện thoại qua HTTPS và thấy đúng dữ liệu lúc sao lưu; biên bản ghi trong issue.
5. Given diễn tập có chỗ vướng, When sửa hướng dẫn hoặc lệnh, Then diễn tập lại phần đó và ghi kết quả.
6. Given hướng dẫn mục "Khi gặp lỗi", When đọc, Then có ít nhất: sao lưu thất bại vì ổ đầy, cập nhật dừng giữa chừng, việc nền ngừng, chứng chỉ HTTPS sắp hết hạn, Chủ báo không đăng nhập được; mỗi lỗi có dấu hiệu nhận biết (từ lệnh tình trạng S06) và cách sửa.
7. Given mọi lệnh trong hướng dẫn, When QA chạy nguyên văn trên bản phát hành, Then chạy được; lệnh nào không chạy được là lỗi của hướng dẫn.

**Agent:** không liên quan.
**Ngoài phạm vi:** video hướng dẫn; hướng dẫn cho Postgres có sẵn của khách.
**Phụ thuộc:** S05, S06; C15-S05; ≥ 2 bản phát hành có gói cài. **Size:** routine.
