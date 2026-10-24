# C01 · Task và tiêu chí nghiệm thu

> Trạng thái: **đã duyệt (24/10/2026)** · PM · 24/10/2026 · Spec: `brief.md`.
> "Workspace" là tên kỹ thuật; giao diện gọi là "doanh nghiệp". Hai vai trò: "Chủ", "Nhân viên" (Q1, Q2).
> Email khi chạy local được bắt bởi Mailpit, nên tiêu chí "nhận email" kiểm bằng hộp thư Mailpit.

---

### C01-S01 · Đăng nhập bằng email, không mật khẩu

**Là** người dùng, **tôi muốn** đăng nhập chỉ bằng email **để** không phải nhớ mật khẩu.

**Tiêu chí chấp nhận**
1. Given email chưa có tài khoản và được phép đăng ký, When nhập email và bấm gửi, Then nhận một email có cả liên kết đăng nhập và mã 6 số; bấm liên kết hoặc gõ mã đều vào được, và tài khoản được tạo.
2. Given email đã có tài khoản, When đăng nhập lại, Then vào đúng tài khoản cũ, không tạo tài khoản mới. Email so sánh không phân biệt hoa thường và bỏ khoảng trắng hai đầu.
3. Given liên kết hoặc mã đã quá 15 phút, When dùng, Then báo hết hạn và cho gửi lại.
4. Given liên kết đã dùng một lần, When dùng lại, Then không đăng nhập được.
5. Given gõ sai mã 5 lần, When gõ lần thứ 6, Then mã bị vô hiệu; phải gửi mã mới.
6. Given đã gửi 5 email đăng nhập cho cùng một địa chỉ trong 1 giờ, When gửi lần thứ 6, Then bị từ chối, kèm thông báo lúc nào gửi lại được.
7. Given đã đăng nhập, When không dùng quá 30 ngày, Then phải đăng nhập lại. Còn dùng thì phiên tự gia hạn.
8. Given đã đăng nhập, When bấm "Đăng xuất", Then phiên trên thiết bị này hết hiệu lực ngay. When bấm "Đăng xuất mọi thiết bị", Then mọi phiên của tài khoản hết hiệu lực.
9. Log đăng nhập không chứa địa chỉ email (luật kiến trúc 6).

**Agent:** không liên quan.
**Ngoài phạm vi:** mật khẩu; SĐT + OTP; nhớ thiết bị.
**Phụ thuộc:** không. **Size:** core.

---

### C01-S02 · Đăng nhập bằng Google *(dời sang đợt C, làm cùng C14 theo Q3; không làm trong C01)*

**Là** người dùng, **tôi muốn** bấm "Đăng nhập bằng Google" **để** vào nhanh mà không cần mở email.

**Tiêu chí chấp nhận**
1. Given chưa có tài khoản, When đăng nhập bằng Google với email đã xác minh, Then tài khoản được tạo với email đó (vẫn phải qua danh sách cho phép, S08).
2. Given đã có tài khoản email cùng địa chỉ, When đăng nhập bằng Google, Then vào đúng tài khoản đó, không tạo tài khoản thứ hai.
3. Given người dùng huỷ ở màn đồng ý của Google, When quay lại, Then về màn đăng nhập kèm thông báo, không lỗi trắng.
4. Chỉ xin quyền đọc email, tên, ảnh đại diện.

**Agent:** không liên quan.
**Phụ thuộc:** S01; project Google Cloud do product owner tạo. **Size:** core.

---

### C01-S03 · Tạo workspace, đổi tên, chuyển qua lại

**Là** người dùng mới, **tôi muốn** tạo workspace của mình ngay sau khi đăng nhập **để** bắt đầu dùng. **Là** người thuộc nhiều workspace, **tôi muốn** chuyển qua lại **để** làm việc ở từng nơi.

**Tiêu chí chấp nhận**
1. Given tài khoản chưa thuộc workspace nào, When đăng nhập xong, Then thấy màn tạo workspace; nhập tên và tạo, Then vào workspace mới với vai trò Chủ.
2. Given tên trống hoặc dài quá 80 ký tự, When tạo, Then báo lỗi ngay tại ô nhập, không tạo.
3. Given tài khoản thuộc từ 2 workspace trở lên, When đăng nhập, Then vào workspace dùng gần nhất; When chọn workspace khác trong danh sách, Then mọi dữ liệu trên màn hình là của workspace đó.
4. Given đã có workspace, When tạo thêm workspace mới, Then người tạo là Chủ của workspace mới; workspace cũ không đổi.
5. Given là Chủ, When đổi tên workspace, Then tên mới hiện ở mọi nơi và có dòng nhật ký. Given là Nhân viên, Then không thấy thao tác đổi tên; gọi thẳng API thì bị từ chối.
6. Given workspace vừa tạo, Then nó trống: chưa cài module nào (việc cài thuộc C02).

**Agent:** không có công cụ tạo hay đổi tên workspace.
**Ngoài phạm vi:** xoá workspace; chuyển quyền sở hữu; ảnh đại diện workspace.
**Phụ thuộc:** S01. Nhật ký ở tiêu chí 5 cần C03-S01, S02 (Q5). **Size:** core.

---

### C01-S04 · Mời thành viên

**Là** Chủ, **tôi muốn** mời người khác vào workspace với vai trò Chủ hoặc Nhân viên **để** cùng làm việc.

**Tiêu chí chấp nhận**
1. Given là Chủ, When nhập email và chọn vai trò rồi mời, Then người đó nhận email mời có liên kết, lời mời hiện trong danh sách "Đang chờ" kèm hạn 7 ngày.
2. Given email đã là thành viên đang hoạt động, When mời, Then báo "đã là thành viên", không tạo lời mời.
3. Given email đã có lời mời đang chờ, When mời lại, Then dùng chính lời mời đó và gửi lại email, không tạo lời mời thứ hai.
4. Given lời mời đang chờ, When Chủ bấm "Gửi lại", Then email mới được gửi và hạn tính lại 7 ngày; liên kết cũ hết hiệu lực.
5. Given lời mời đang chờ, When Chủ bấm "Huỷ", Then liên kết trong email không còn dùng được.
6. Given là Nhân viên, Then không thấy chức năng mời; gọi thẳng API thì bị từ chối và có dòng nhật ký "bị từ chối vì thiếu quyền".
7. Mỗi lần mời, gửi lại, huỷ đều có dòng nhật ký: ai, lúc nào, mời email nào, vai trò gì.

**Agent:** không có công cụ mời. Nhờ agent mời thì agent trả lời rằng Chủ tự mời trong phần quản lý thành viên.
**Ngoài phạm vi:** mời hàng loạt; mời bằng liên kết công khai; mời bằng SĐT.
**Phụ thuộc:** S03, S07, C03-S01, S02. **Size:** core.

---

### C01-S05 · Nhận lời mời

**Là** người được mời, **tôi muốn** bấm liên kết trong email để vào workspace **mà** không phải hỏi lại Chủ.

**Tiêu chí chấp nhận**
1. Given chưa đăng nhập, When mở liên kết mời, Then được dẫn đăng nhập (S01), xong thì vào thẳng workspace với vai trò đã được mời.
2. Given đã đăng nhập bằng email khác email được mời, When mở liên kết, Then báo "Lời mời này gửi cho địa chỉ khác" kèm nút đăng xuất để đổi tài khoản; không vào được workspace.
3. Given lời mời đã hết hạn, đã huỷ hoặc đã dùng, When mở liên kết, Then báo rõ lý do và gợi ý nhờ Chủ gửi lại.
4. Given email được mời không nằm trong danh sách cho phép (S08), When đăng nhập qua lời mời, Then vẫn đăng ký được.
5. Nhận lời mời thành công có dòng nhật ký; Chủ thấy người mới trong danh sách thành viên.

**Agent:** không liên quan.
**Phụ thuộc:** S01, S04. **Size:** core.

---

### C01-S06 · Đổi vai trò, gỡ thành viên

**Là** Chủ, **tôi muốn** đổi vai trò hoặc gỡ một thành viên **để** quản lý ai được làm gì.

**Tiêu chí chấp nhận**
1. Given là Chủ, When đổi Nhân viên thành Chủ (hoặc ngược lại), Then quyền mới có hiệu lực ở request kế tiếp của người đó.
2. Given là Chủ, When gỡ một thành viên, Then người đó mất quyền ở request kế tiếp: trang đang mở báo không còn quyền, không xem tiếp được dữ liệu.
3. Given workspace chỉ còn một Chủ đang hoạt động, When gỡ hoặc hạ vai trò người đó (kể cả tự gỡ mình), Then bị từ chối kèm lý do "workspace cần ít nhất một Chủ".
4. Given người bị gỡ không còn thuộc workspace nào, Then mọi phiên của họ bị thu hồi.
5. Given là Nhân viên, Then không thấy các thao tác này; gọi thẳng API thì bị từ chối.
6. Mỗi lần đổi vai trò hay gỡ đều có dòng nhật ký.

**Agent:** không có công cụ đổi vai trò hay gỡ thành viên.
**Ngoài phạm vi:** khôi phục thành viên đã gỡ (mời lại là đủ).
**Phụ thuộc:** S04, S05, S07. **Size:** core.

---

### C01-S07 · Vai trò và khoá quyền

**Là** Chủ, **tôi muốn** Nhân viên chỉ làm được những việc kit cho phép **để** họ không sửa nhầm những thứ quan trọng.

**Tiêu chí chấp nhận**
1. Mỗi lệnh và mỗi truy vấn khai báo khoá quyền nó cần. Lệnh hoặc truy vấn không khai báo khoá thì CI báo lỗi.
2. Given vai trò Chủ, Then có mọi khoá của workspace.
3. Given vai trò Nhân viên, Then chỉ có các khoá được cấp cho Nhân viên. Trong C01 đó là các khoá cố định của lõi; từ C02 trở đi kit cấp thêm.
4. Given Nhân viên gọi lệnh thiếu khoá, Then bị từ chối, không có gì thay đổi, và có dòng nhật ký "bị từ chối vì thiếu quyền".
5. Given Nhân viên gọi truy vấn thiếu khoá, Then bị từ chối. Màn hình không hiện chức năng mà người dùng không có quyền.
6. Quyền tính theo vai trò tại thời điểm request, không lưu tạm. Đổi vai trò (S06) có hiệu lực ngay.

**Agent:** agent luôn hành động trong quyền của người đang chat. Nhân viên nhờ agent làm việc ngoài quyền thì agent từ chối và nói vì sao (kiểm ở C08).
**Ngoài phạm vi:** Chủ tự chỉnh quyền Nhân viên (N27).
**Phụ thuộc:** S03. **Size:** core.

---

### C01-S08 · Chỉ cho đăng ký theo danh sách email

**Là** đội Kitbase, **chúng tôi muốn** chỉ những email được duyệt mới tạo được tài khoản **để** kiểm soát chi phí và tránh tài khoản rác khi chưa mở rộng.

**Tiêu chí chấp nhận**
1. Given danh sách đang bật và email không có trong danh sách, When đăng nhập lần đầu, Then không tạo tài khoản và báo "Kitbase đang mở cho số ít người dùng" kèm cách liên hệ.
2. Given email có trong danh sách, Then đăng ký được như S01.
3. Given email đến từ lời mời còn hiệu lực, Then đăng ký được dù không có trong danh sách (S05-4).
4. Given danh sách đang tắt (mặc định khi chạy local, theo Q4), Then mọi email đăng ký được.
5. Đội Kitbase thêm, xoá email trong danh sách bằng lệnh quản trị chạy trên máy chủ. Chưa có màn hình.

**Agent:** không liên quan.
**Phụ thuộc:** S01. **Size:** routine.

---

### C01-S09 · Test chứng minh không đọc chéo dữ liệu

**Là** product owner, **tôi muốn** mỗi PR đều tự chứng minh dữ liệu các workspace tách nhau **để** không phải tin vào trí nhớ của người viết code.

**Tiêu chí chấp nhận**
1. Mọi bảng có `workspace_id` đều bật RLS ép buộc. CI quét toàn bộ bảng; bảng nào thiếu thì CI đỏ, kèm tên bảng.
2. Given hai workspace A và B có dữ liệu, When dùng phiên của thành viên A đọc, sửa, xoá dữ liệu của B qua mọi API, Then đều không thấy, không đổi được gì.
3. Given không đặt workspace trong kết nối database, When đọc bảng có `workspace_id`, Then không trả dòng nào.
4. Given ghi một dòng mang `workspace_id` của B trong khi đang ở workspace A, Then database từ chối.
5. Role database của ứng dụng không có quyền bỏ qua RLS. CI kiểm điều này.
6. Bộ test chạy trên Postgres thật trong CI ở mọi PR.

**Agent:** công cụ của agent đi qua cùng API nên được phủ ở tiêu chí 2; thêm ca riêng khi có C08.
**Phụ thuộc:** S03. **Size:** core.
