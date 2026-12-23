# C15 · Cài đặt tự host (bản đầu): stories và tiêu chí nghiệm thu

> Trạng thái: **đã duyệt 22/12/2026** · PM · 22/12/2026 · cập nhật 23/12/2026 (mở lại S02–S05) · Nguồn: [brief](brief.md), PDR-005.
> **5 story:** 3 `size:core` (S02, S03, S04), 2 `size:routine` (S01, S05). Issue (22/12/2026, `status:draft`): S01 #161, S02 #162, S03 #163, S04 #164, S05 #165. ADR tự host: **ADR-022** (#166, PR #172, đề xuất; trước tên ADR-021, đổi số vì ADR-021 đã dùng cho trường do workspace tự thêm).
> "Người cài" là người dựng bản cài trên máy chủ (Q1 ở `roadmap.md`). "Người quản trị bản cài" là email người cài khai trong cấu hình, thường là Chủ. Tên biến, tên lệnh, cách bật HTTPS do Tech Lead chốt trong ADR-022; tiêu chí dưới đây chỉ nói kết quả.
>
> **Thay đổi 23/12/2026 (mở lại M1b, theo yêu cầu Tech Lead trong #166, ADR-022 §1, §5):**
> - S03 tiêu chí 5: chỉ **email mời** thử lại theo C04. Email đăng nhập vẫn gửi thẳng trong yêu cầu (mã đăng nhập hết hạn sau vài phút, thử lại sau đó vô ích); thêm tiêu chí 7 cho trường hợp email đăng nhập gửi lỗi.
> - S05: thêm tiêu chí 7 ghi máy chủ tối thiểu và đo đỉnh RAM khi diễn tập.
> - S04 tiêu chí 4: ghi kết quả Q3 đã chốt (a) ngày 22/12/2026 thay cho "đề xuất". Không đổi nghĩa.
> - Mọi chỗ "ADR self-host" đổi thành ADR-022.

## Thứ tự

```mermaid
flowchart LR
  S01["S01 · Sửa chạy local"] --> S02["S02 · Gói cài một lệnh"]
  ADR["ADR-022 tự host"] --> S02
  S02 --> S03["S03 · Email của khách"]
  S02 --> S04["S04 · Quản trị đầu tiên, đăng ký đóng"]
  S03 & S04 --> S05["S05 · Hướng dẫn và diễn tập cài"]
```

| Story | Chờ thêm | Cần UX | Cần ADR |
|---|---|---|---|
| S01 | — | Không | Không |
| S02 | ADR-022 | Không | **Có** |
| S03 | S02, ADR-022 | Không | **Có** (ADR-022 §4, §5) |
| S04 | S02, ADR-022 (Q3 đã chốt (a)) | `ux-lite`: khoá chữ câu báo "bản cài chỉ dành cho người được mời" | **Có** (ADR-022 §6) |
| S05 | S03, S04 (C06-S09 đã merge) | Không | Không (dùng ADR-022 §1, §3, §4, §5) |

---

### C15-S01 · Chạy local không vướng: reset sạch, đủ biến, thiếu thì báo rõ

**Là** người chạy thử Kitbase trên máy, **tôi muốn** làm theo README là chạy được và reset được về trắng **để** không phải nhờ dev gỡ lỗi mỗi lần thử.

**Tiêu chí chấp nhận**

1. Given máy local có tài khoản, workspace và việc nền đang chờ (ví dụ email lời mời chưa gửi), When chạy lệnh reset local rồi migrate, Then không còn tài khoản, workspace hay việc nền cũ nào; worker khởi động sau đó không chạy lại việc cũ.
2. Given README mục chạy local, When đọc, Then thấy đủ mọi biến bắt buộc (ít nhất `BUILD_SHA`, `DEPLOY_ACTOR` cho migrate, `INVITATION_TOKEN_SECRET`), mỗi biến có một dòng giải thích bằng lời thường và giá trị mẫu cho local; ghi rõ biến nào phải **giống nhau** giữa API và worker.
3. Given thiếu một biến bắt buộc, When chạy migrate, API hoặc worker, Then dừng ngay, báo tên biến thiếu; không in giá trị của biến bí mật nào.
4. Given lệnh reset trỏ tới database không phải local, When chạy, Then từ chối, không xoá gì.
5. Given một người clone repo mới và làm đúng README, When đăng nhập, mời một thành viên, mở lời mời qua Mailpit, Then cả luồng chạy được (kiểm tay, ghi kết quả vào PR).

**Agent:** không liên quan.
**Ngoài phạm vi:** gói cài cho máy chủ (S02); dữ liệu mẫu.
**Phụ thuộc:** không. **Size:** routine.

---

### C15-S02 · Gói cài một lệnh trên máy chủ

**Là** người cài, **tôi muốn** điền một file cấu hình rồi chạy một lệnh là Kitbase chạy đủ **để** không phải hiểu từng phần bên trong.

**Tiêu chí chấp nhận**

1. Given máy chủ đạt yêu cầu tối thiểu (theo ADR) và file cấu hình điền theo mẫu, When chạy lệnh khởi động, Then giao diện, API, việc nền và database đều chạy; migration và đăng ký module/kit tự chạy **trước** khi nhận người dùng.
2. Given file cấu hình thiếu hoặc sai dạng một mục bắt buộc, When khởi động, Then không mở cho người dùng, báo rõ mục nào thiếu/sai; không in giá trị bí mật.
3. Given tên miền của khách đã trỏ về máy chủ, When mở địa chỉ đó trên điện thoại, Then trang đăng nhập mở qua HTTPS, không có cảnh báo chứng chỉ.
4. Given máy chủ khởi động lại, When chờ hệ thống lên, Then Kitbase tự chạy lại, dữ liệu còn nguyên.
5. Given chạy lệnh khởi động lần thứ hai trên bản cài đang có dữ liệu, When chạy, Then không lỗi migration, không mất hay nhân đôi dữ liệu.
6. Given bản cài production, When kiểm, Then không có module/kit fixture, không có Mailpit; database không nhận kết nối từ Internet.
7. Given bản cài có hai workspace, When thành viên workspace A đọc/ghi, Then không thấy dữ liệu workspace B (bộ test C01-S09 chạy được trên gói cài, không chỉ trên máy dev).

**Agent:** không liên quan.
**Ngoài phạm vi:** cập nhật phiên bản, sao lưu (C14); trình cài có giao diện (N53).
**Phụ thuộc:** S01; ADR-022 §1–§4, §7, §8. **Size:** core.

---

### C15-S03 · Gửi email bằng máy chủ email của khách, có lệnh gửi thử

**Là** người cài, **tôi muốn** khai máy chủ email (SMTP) của doanh nghiệp và gửi thử được **để** chắc chắn email đăng nhập và lời mời tới tay người dùng.

**Tiêu chí chấp nhận**

1. Given cấu hình SMTP đúng, When chạy lệnh gửi thử tới một địa chỉ, Then email tới hộp thư đó và lệnh báo đã gửi.
2. Given SMTP sai mật khẩu hoặc không kết nối được, When gửi thử, Then lệnh báo lý do bằng lời dễ hiểu (sai đăng nhập / không tới được máy chủ email / bị từ chối), không in mật khẩu.
3. Given cấu hình đúng, When người dùng xin email đăng nhập hoặc Chủ mời thành viên, Then email gửi qua SMTP của khách, tên và địa chỉ người gửi theo cấu hình.
4. Given email đã gửi, When mở đường dẫn trong email, Then đường dẫn trỏ về **địa chỉ công khai của bản cài** (không phải localhost hay địa chỉ nội bộ).
5. Given SMTP tạm lỗi, When Chủ mời thành viên, Then việc nền gửi email mời thử lại theo C04; hết lượt thử thì việc chuyển sang thất bại, có dấu vết cho người cài tìm (không chứa địa chỉ người nhận). _(Sửa 23/12/2026: trước ghi "email đăng nhập"; email đăng nhập xem tiêu chí 7.)_
6. Given mọi lần gửi, When xem log, Then không có địa chỉ người nhận, nội dung email hay đường dẫn đăng nhập.
7. Given SMTP lỗi, When người dùng xin email đăng nhập, Then người dùng thấy báo chưa gửi được (câu báo đang có, không thêm chữ mới) và xin gửi lại được; log có mã lỗi để người cài tìm, không có địa chỉ người nhận. Email đăng nhập không qua việc nền thử lại. _(Thêm 23/12/2026.)_

**Agent:** không liên quan.
**Ngoài phạm vi:** gửi qua dịch vụ email có API riêng (chỉ SMTP); mẫu email do khách sửa; Zalo ZNS.
**Phụ thuộc:** S02; ADR-022 §4 (cấu hình SMTP), §5 (email). **Size:** core.

---

### C15-S04 · Người quản trị đầu tiên và đăng ký đóng mặc định

**Là** người quản trị bản cài, **tôi muốn** chỉ tôi và người tôi mời vào được **để** người lạ biết địa chỉ cũng không tạo được tài khoản.

**Tiêu chí chấp nhận**

1. Given bản cài mới, cấu hình khai email quản trị `lan@tiemlan.vn`, When Lan xin email đăng nhập lần đầu, Then tạo được tài khoản và tạo được workspace đầu tiên như C01-S03.
2. Given email không phải quản trị và không có lời mời còn hiệu lực, When đăng nhập lần đầu, Then không tạo tài khoản, thấy câu báo bản cài này chỉ dành cho người được mời (chữ từ `copy/vi.md`, UX-lite thêm khoá); không tiết lộ email quản trị.
3. Given email có lời mời còn hiệu lực, When nhận lời mời, Then đăng ký được như C01-S05.
4. Given người đã có tài khoản trong bản cài, When tạo workspace mới, Then tạo được, như C01-S03 (Q3 đã chốt (a) ngày 22/12/2026).
5. Given bản cài chưa có tài khoản nào và cấu hình không khai email quản trị, When khởi động, Then không mở cho người dùng, báo thiếu email quản trị.
6. Given chạy local cho dev, When không khai gì, Then giữ chế độ mở như C01-S08 ca 4 (không làm khó dev).
7. Given mọi lần từ chối đăng ký, When xem log, Then không có email người thử đăng ký.

**Agent:** không liên quan.
**Ngoài phạm vi:** màn quản lý danh sách cho phép; nhiều người quản trị bản cài; chuyển quyền quản trị bản cài.
**Phụ thuộc:** S02; ADR-022 §2 bước 3, §4, §6 (người quản trị đầu tiên); UX-lite khoá chữ. **Size:** core.

---

### C15-S05 · Hướng dẫn cài tiếng Việt và diễn tập cài trên máy chủ trống

**Là** người cài, **tôi muốn** một hướng dẫn từng bước bằng tiếng Việt **để** cài xong trong một buổi mà không phải hỏi dev.

**Tiêu chí chấp nhận**

1. Given hướng dẫn trong bản phát hành, When đọc, Then có đủ: máy chủ tối thiểu, chuẩn bị tên miền, điền cấu hình (mỗi mục giải thích bằng lời thường, có ví dụ), khởi chạy, gửi thử email, đăng nhập lần đầu, tạo workspace, mời thành viên, cài kit "Khởi đầu".
2. Given một người **không viết code Kitbase**, máy chủ trống và tên miền có sẵn, When làm đúng hướng dẫn, Then trong ≤ 60 phút Chủ đăng nhập được trên điện thoại qua HTTPS; biên bản diễn tập (thời gian từng bước, chỗ phải hỏi) ghi trong issue.
3. Given diễn tập có chỗ vướng, When sửa hướng dẫn, Then diễn tập lại phần đó và ghi kết quả.
4. Given hướng dẫn mục "Khi gặp lỗi", When đọc, Then có ít nhất: thiếu cấu hình, email không gửi được, tên miền chưa trỏ, cổng mạng bị chặn, mỗi lỗi có dấu hiệu nhận biết và cách sửa.
5. Given mọi lệnh trong hướng dẫn, When QA chạy nguyên văn trên bản phát hành, Then chạy được; lệnh nào không chạy được là lỗi của hướng dẫn.
6. Given sau diễn tập, When Chủ và một Nhân viên dùng Liên hệ, Công việc trên điện thoại (luồng C06-S09 ca 2), Then làm được trên bản cài, không chỉ trên máy dev.
7. Given hướng dẫn mục máy chủ tối thiểu, When đọc, Then ghi đúng mức theo ADR-022 §1: Ubuntu 24.04 LTS 64-bit (bản duy nhất được hỗ trợ), CPU x86_64; tối thiểu 2 vCPU, 2 GB RAM, 20 GB SSD; khuyến nghị 2 vCPU, 4 GB RAM, 40 GB SSD; Docker Engine ≥ 27 kèm Compose v2; IP công khai, cổng 80 và 443 mở chiều vào, chiều ra mở 443 và cổng SMTP của khách. Diễn tập chạy trên máy đúng mức **tối thiểu**; biên bản ghi đỉnh RAM đo được. Đỉnh vượt 1,4 GB thì hướng dẫn nâng mức tối thiểu lên 4 GB RAM trước khi phát hành. _(Thêm 23/12/2026; nếu ADR-022 đổi con số khi duyệt thì theo ADR.)_

**Agent:** không liên quan.
**Ngoài phạm vi:** video hướng dẫn; hướng dẫn cập nhật, sao lưu (C14).
**Phụ thuộc:** S03, S04; C06-S09 (đã merge). ADR-022 §1, §3, §4, §5. **Size:** routine.
