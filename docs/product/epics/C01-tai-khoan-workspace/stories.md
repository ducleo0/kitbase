# C01 · Task và tiêu chí nghiệm thu

> Trạng thái: **đã duyệt (24/10/2026)**, cập nhật 24/10/2026 theo 8 quyết định ở bước kỹ thuật (PR #12) · PM · Spec: `brief.md` · Task kỹ thuật: `docs/architecture/epics/C01.md` · Thay đổi: cuối file.
> "Workspace" là tên kỹ thuật; giao diện gọi là "doanh nghiệp". Hai vai trò: "Chủ", "Nhân viên" (Q1, Q2).
> Email khi chạy local được bắt bởi Mailpit, nên tiêu chí "nhận email" kiểm bằng hộp thư Mailpit.

## Thứ tự làm

C01 chia hai đợt, vì mọi thay đổi workspace và thành viên phải đi qua Lớp lệnh (luật 1), mà Lớp lệnh thuộc C03 (brief Q5, sửa 24/10/2026).

| Đợt | Task | Chờ gì |
|---|---|---|
| 1 · trước C03 | S00 → S01 → S08 | Không |
| 2 · sau C03-S01, S02 | S03 → S07 ‖ S09 → S04 → S05 → S06 | C03-S01 (lô lệnh), C03-S02 (nhật ký) đã merge |

`→` là phải xong trước, `‖` là làm song song được. S02 không làm trong C01 (Q3).

---

### C01-S00 · Nền móng code

**Là** product owner, **tôi muốn** có khung code chạy được trên máy và CI kiểm mọi PR **để** các task sau chỉ việc thêm tính năng, và luật tách dữ liệu giữa các workspace được kiểm ngay từ đầu.

Task này không có giao diện và không phải lát dọc: nó là nền cho mọi task sau (quyết định 2 ở PR #12).

**Tiêu chí chấp nhận**
1. Given máy đã cài Docker và các công cụ ghi trong README, When chạy `pnpm install` rồi `docker compose up` theo README, Then Postgres và Mailpit chạy; mở http://localhost:8025 thấy hộp thư Mailpit.
2. Given database vừa dựng, When chạy lệnh migration theo README, Then database có đủ role và schema nền; chạy lệnh migration lần hai không lỗi và không đổi gì.
3. Given code vừa clone, When chạy `pnpm lint`, `pnpm typecheck`, `pnpm test`, Then cả ba xanh. `pnpm test` chạy trên Postgres thật, không giả lập database.
4. Given role database mà ứng dụng dùng, Then không role nào bỏ qua được RLS. Có test kiểm điều này trong `pnpm test`.
5. Given một kết nối database vừa phục vụ workspace A rồi được dùng lại, When đọc một bảng có `workspace_id` mà không đặt workspace, Then không thấy dòng nào của A. Có test kiểm điều này trong `pnpm test`.
6. Given mở một PR, Then CI chạy lint, typecheck và test; một bước đỏ thì PR đỏ.
7. Given chạy API và admin theo README, Then API trả lời được yêu cầu kiểm tra sức khoẻ, và admin mở được trang khung trên trình duyệt, kể cả trình duyệt điện thoại.
8. Repo không chứa file `.env`; có `.env.example` liệt kê đủ biến để chạy trên máy.

**Agent:** không liên quan.
**Ngoài phạm vi:** bảng nghiệp vụ thật; đăng nhập (S01); hàm đăng ký bảng nghiệp vụ và chặn ghi ngoài lệnh (C03-S02); staging, triển khai (C14).
**Phụ thuộc:** không. **Size:** core.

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
**Phụ thuộc:** S00. **Size:** core.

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
4. Given đã có workspace, When tạo thêm workspace mới, Then người tạo là Chủ của workspace mới; workspace cũ không đổi. Mọi tài khoản đã đăng nhập đều tạo được workspace, kể cả tài khoản đăng ký nhờ lời mời khi danh sách cho phép đang bật (S08-3; brief, quyết định 8).
5. Given là Chủ, When đổi tên workspace, Then tên mới hiện ở mọi nơi và có dòng nhật ký. Given là Nhân viên, Then không thấy thao tác đổi tên; gọi thẳng API thì bị từ chối.
6. Given workspace vừa tạo, Then nó trống: chưa cài module nào (việc cài thuộc C02).

**Agent:** không có công cụ tạo hay đổi tên workspace.
**Ngoài phạm vi:** xoá workspace; chuyển quyền sở hữu; ảnh đại diện workspace.
**Phụ thuộc:** S01, C03-S01, C03-S02 (cả task chờ C03, không riêng tiêu chí 5; brief Q5 đã sửa). **Size:** core.

---

### C01-S04 · Mời thành viên

**Là** Chủ, **tôi muốn** mời người khác vào workspace với vai trò Chủ hoặc Nhân viên **để** cùng làm việc.

**Tiêu chí chấp nhận**
1. Given là Chủ, When nhập email và chọn vai trò rồi mời, Then người đó nhận email mời có liên kết, lời mời hiện trong danh sách "Đang chờ" kèm hạn 7 ngày.
2. Given email đã là thành viên đang hoạt động, When mời, Then báo "đã là thành viên", không tạo lời mời.
3. Given email đã có lời mời đang chờ, When mời lại (cùng vai trò hoặc vai trò khác), Then dùng chính lời mời đó và gửi lại email, không tạo lời mời thứ hai. Vai trò của lời mời đổi theo lần mời mới, email mới ghi đúng vai trò đó, hạn tính lại 7 ngày, liên kết cũ hết hiệu lực. Nhật ký giữ cả hai lần mời (brief, quyết định 6).
4. Given lời mời đang chờ, When Chủ bấm "Gửi lại", Then email mới được gửi và hạn tính lại 7 ngày; liên kết cũ hết hiệu lực.
5. Given lời mời đang chờ, When Chủ bấm "Huỷ", Then liên kết trong email không còn dùng được.
6. Given là Nhân viên, Then không thấy chức năng mời; gọi thẳng API thì bị từ chối và có dòng nhật ký "bị từ chối vì thiếu quyền".
7. Mỗi lần mời, gửi lại, huỷ đều có dòng nhật ký: ai, lúc nào, mời email nào, vai trò gì.
8. C01 chưa có tên người dùng (brief, quyết định 7). Given một thành viên, Then mọi chỗ trong admin cần gọi tên người đó (danh sách thành viên, xác nhận gỡ, thông báo đổi vai trò) dùng phần trước `@` của email; danh sách thành viên hiện thêm email đầy đủ, để hai người cùng phần trước `@` (ví dụ `lan@a.vn`, `lan@b.vn`) vẫn phân biệt được. Email mời và trang lời mời ghi người mời bằng email đầy đủ.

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
6. Given lời mời đã được gửi lại (S04-3, S04-4), When mở liên kết trong email cũ, Then báo lời mời đã được gửi lại và nhắc mở email mới nhất; không báo là lời mời bị huỷ. Given liên kết sai, bị cắt hoặc bị sửa, When mở, Then báo liên kết chưa đúng và gợi ý nhờ người mời gửi lại; trang không lộ tên workspace, người mời hay email được mời (brief, quyết định 5).

**Agent:** không liên quan.
**Phụ thuộc:** S01, S04. **Size:** core.

---

### C01-S06 · Đổi vai trò, gỡ thành viên

**Là** Chủ, **tôi muốn** đổi vai trò hoặc gỡ một thành viên **để** quản lý ai được làm gì.

**Tiêu chí chấp nhận**
1. Given là Chủ, When đổi Nhân viên thành Chủ (hoặc ngược lại), Then quyền mới có hiệu lực ở request kế tiếp của người đó.
2. Given là Chủ, When gỡ một thành viên vẫn còn thuộc ít nhất một workspace khác, Then người đó mất quyền ở request kế tiếp: trang đang mở báo họ không còn là thành viên của workspace đó, không xem tiếp được dữ liệu; các workspace còn lại của họ vẫn vào được.
3. Given workspace chỉ còn một Chủ đang hoạt động, When gỡ hoặc hạ vai trò người đó (kể cả tự gỡ mình), Then bị từ chối kèm lý do "workspace cần ít nhất một Chủ".
4. Given người bị gỡ không còn thuộc workspace nào, When Chủ gỡ, Then mọi phiên của họ trên mọi thiết bị bị thu hồi ngay sau khi gỡ, không chờ họ gửi request; request kế tiếp ở bất kỳ thiết bị nào đưa họ về màn đăng nhập, không xem tiếp được dữ liệu. Họ không thấy màn báo bị gỡ ở tiêu chí 2. Đăng nhập lại thì như tài khoản chưa thuộc workspace nào (S03-1) (brief, quyết định 4).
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
**Phụ thuộc:** S03; C03-S01 (lệnh kiểm quyền theo tập khoá của người gọi), C03-S02 (ghi lần bị từ chối vì thiếu quyền, tiêu chí 4). **Size:** core.

---

### C01-S08 · Chỉ cho đăng ký theo danh sách email

**Là** đội Kitbase, **chúng tôi muốn** chỉ những email được duyệt mới tạo được tài khoản **để** kiểm soát chi phí và tránh tài khoản rác khi chưa mở rộng.

**Tiêu chí chấp nhận**
1. Given danh sách đang bật và email không có trong danh sách, When đăng nhập lần đầu, Then không tạo tài khoản và báo "Kitbase đang mở cho số ít người dùng" kèm cách liên hệ.
2. Given email có trong danh sách, Then đăng ký được như S01.
3. Given email đến từ lời mời còn hiệu lực, Then đăng ký được dù không có trong danh sách (S05-4). Tài khoản này dùng được như mọi tài khoản khác, kể cả tự tạo workspace riêng (S03-4). Ở pilot chấp nhận đây là một đường vòng qua danh sách (brief, quyết định 8).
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

---

## Thay đổi sau khi duyệt

**24/10/2026 · theo 8 quyết định người dùng chốt ở PR #12** (`docs/architecture/epics/C01.md` §8). Không hạ tiêu chí nào; các câu sửa chỉ nói rõ thêm hoặc thêm ca.

| Chỗ | Trước | Sau | Quyết định |
|---|---|---|---|
| Đầu file | Không có thứ tự làm | Thêm mục "Thứ tự làm": đợt 1 (S00, S01, S08) trước C03; đợt 2 sau C03-S01, S02 | 1 |
| S00 | Không có | Thêm task "Nền móng code", 8 tiêu chí | 2 |
| S01 · Phụ thuộc | không | S00 | 2 |
| S03-4 | "…người tạo là Chủ của workspace mới; workspace cũ không đổi." | Thêm: mọi tài khoản đã đăng nhập đều tạo được workspace, kể cả tài khoản đăng ký nhờ lời mời khi danh sách đang bật | 8 |
| S03 · Phụ thuộc | S01; nhật ký ở tiêu chí 5 cần C03-S01, S02 | S01, C03-S01, C03-S02 (cả task chờ C03) | 1 |
| S04-3 | "…dùng chính lời mời đó và gửi lại email, không tạo lời mời thứ hai." | Thêm: mời lại với vai trò khác thì vai trò đổi theo lần mời mới; email mới ghi đúng vai trò; hạn tính lại 7 ngày; liên kết cũ hết hiệu lực; nhật ký giữ cả hai lần | 6 |
| S04-8 | Không có | Mới: chỗ gọi tên thành viên dùng phần trước `@` của email; danh sách thành viên hiện thêm email đầy đủ; email mời và trang lời mời ghi người mời bằng email đầy đủ | 7 |
| S05-6 | Không có | Mới: liên kết cũ sau "Gửi lại" báo "đã được gửi lại", không báo "bị huỷ"; liên kết sai báo "chưa đúng" và không lộ thông tin lời mời | 5 |
| S06-2 | "…người đó mất quyền ở request kế tiếp: trang đang mở báo không còn quyền, không xem tiếp được dữ liệu." | Chỉ áp cho người còn thuộc workspace khác; thêm: các workspace còn lại của họ vẫn vào được | 4 |
| S06-4 | "Given người bị gỡ không còn thuộc workspace nào, Then mọi phiên của họ bị thu hồi." | Thu hồi ngay sau khi gỡ, trên mọi thiết bị; request kế tiếp về màn đăng nhập; không thấy màn báo bị gỡ; đăng nhập lại như tài khoản mới (S03-1) | 4 |
| S07 · Phụ thuộc | S03 | S03; C03-S01, C03-S02 | 1 |
| S08-3 | "…đăng ký được dù không có trong danh sách (S05-4)." | Thêm: tài khoản này tự tạo được workspace riêng (S03-4); ở pilot chấp nhận đường vòng này | 8 |

Quyết định 3 (bảng sự kiện và ghi sự kiện làm ở C03) không đổi tiêu chí C01; ghi ở `brief.md` và `roadmap.md`.
