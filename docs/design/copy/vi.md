# Chữ trên giao diện · tiếng Việt

> Vùng của `ux`. Dev dùng qua khoá. Thêm thuật ngữ vào bảng trước khi dùng.
> Giọng: thân thiện, ngắn, xưng "bạn"; nút là động từ; lỗi nói chuyện gì xảy ra và làm gì tiếp.

## Thuật ngữ

| Dùng | Không dùng | Ghi chú |
|---|---|---|
| doanh nghiệp | workspace, không gian làm việc, tổ chức | Kit đổi được thành "shop", "quán", "spa"… (C02-S07) |
| Chủ | Owner, quản trị viên, admin | Vai trò |
| Nhân viên | Staff, thành viên thường | Vai trò |
| thành viên | người dùng, user | Người thuộc doanh nghiệp |
| lời mời | invite | |
| mã đăng nhập | OTP, mã xác thực | 6 số |
| liên kết đăng nhập | magic link | |
| đăng xuất | log out, thoát | |
| bản nháp | ChangeSet, chạy thử | Thay đổi chưa được áp dụng |
| duyệt thay đổi | apply, thực thi lệnh | Người có quyền xác nhận bản đã xem |
| lần chạy | command run | Một lô thay đổi cùng kết quả |
| hoàn tác | undo, khôi phục thẳng dữ liệu | Tạo bản nháp thay đổi ngược để duyệt |
| bộ ứng dụng | kit, App Kit, gói | Nhóm ứng dụng cài một lần cho doanh nghiệp (C06). Tên bộ đứng sau: "bộ Khởi đầu" |
| ứng dụng | module, phân hệ, tính năng | Một phần dùng được riêng, ví dụ Liên hệ, Công việc (C06) |
| cài | install, kích hoạt | Thêm bộ ứng dụng vào doanh nghiệp, qua bản nháp |
| đang bật, đang tắt | enabled, disabled, active, inactive | Trạng thái của một ứng dụng đã cài |
| liên hệ | contact, khách hàng (khi nói chung) | Người hoặc đơn vị trong danh bạ chung của doanh nghiệp |
| công việc, việc | task, nhiệm vụ | "Công việc" là tên ứng dụng; trong câu dùng "việc" |
| chế độ xem | view, góc nhìn, khung nhìn | Cách lọc có tên sẵn của một danh sách, do ứng dụng khai: "Tất cả", "Của tôi", "Trễ hạn" (#232) |
| xem nhanh | side panel, quick view, bảng bên | Khung bên phải mở bản ghi mà vẫn giữ bảng (#232) |
| trường | field, thuộc tính, cột (khi nói về dữ liệu) | Một thông tin của bản ghi: Tên, Số điện thoại. "Cột" chỉ dùng khi nói về cách hiện trên bảng (#232) |
| tên kiểu trường (Text, Number, Select…) | dịch sang tiếng Việt | Giữ tên tiếng Anh như Twenty, theo quyết định product owner 24/12/2026 (#232); câu xung quanh vẫn tiếng Việt |
| lưu trữ (trường) | xoá, archive | Ẩn trường khỏi mọi nơi, dữ liệu vẫn giữ, khôi phục được (ADR-021) |
| dữ liệu cá nhân | PII, thông tin nhạy cảm | Theo Nghị định 13/2023: tên, SĐT, địa chỉ, ngày sinh… của một người |
| đơn, đơn hàng | order, hoá đơn | "Hoá đơn" để dành cho hoá đơn bán hàng, hoá đơn điện tử (N65, N71). "Đơn hàng" là tên ứng dụng; trong câu dùng "đơn" (K01) |
| biến thể | variant, phân loại, mẫu mã | Một loại cụ thể của sản phẩm theo thuộc tính: "Áo thun basic (Đen / M)" (K01-S02) |
| thuộc tính, giá trị (của biến thể) | option, phân loại hàng, trường (khi nói về Màu, Size) | Thuộc tính: Màu, Size; giá trị: Đen, M. Chỉ dùng cho biến thể; dữ liệu của bản ghi vẫn là "trường" (K01-S02, #241) |
| mã hàng (SKU) | SKU đứng một mình, mã sản phẩm | Nhãn trường viết "Mã hàng (SKU)"; trong câu dùng "mã hàng" (K01) |
| tồn thực | tồn kho thực tế, on hand | Hàng đang nằm trong kho (K01) |
| đang giữ | tạm giữ, committed, reserved | Hàng đã xác nhận cho đơn nhưng chưa giao đi (K01) |
| có thể bán | khả dụng, available | Tồn thực trừ đang giữ (K01) |
| sổ biến động tồn | lịch sử kho, thẻ kho | Mọi lần tồn thực hoặc đang giữ đổi, mỗi lần một dòng (K01) |
| kiểm kho, điều chỉnh tồn | cân kho, stocktake, adjust | Kiểm kho: đặt theo số đếm thực tế. Cộng hoặc trừ: thay đổi một số có lý do. Điều chỉnh tồn là tên chung của hai việc này, không còn là tên lệnh (K01-S05, B6 duyệt 25/12/2026) |
| giao đi | ship, xuất kho giao hàng | Đơn rời kho cho hãng giao hoặc người giao của shop (K01-S09) |
| hãng giao | đơn vị vận chuyển, nhà vận chuyển | GHN, GHTK, Tự giao… (K01) |
| tiền thu hộ (COD) | COD đứng một mình | Tiền hãng giao thu của khách rồi trả lại shop (K01) |
| khách lẻ | khách vãng lai | Đơn không gắn liên hệ nào (K01-S07) |
| bán tại quầy | POS, bán lẻ | Khách mua trực tiếp, xong đơn trong một lần lưu (K01-S11) |
| phiếu trả | phiếu trả hàng, refund | Khách trả lại hàng của đơn đã hoàn thành (K01-S12) |
| phiếu nhập | phiếu nhập kho, purchase receipt | Hàng về từ nhà cung cấp hoặc mua lẻ (K01-S14) |
| nhà cung cấp | NCC, vendor, supplier | Không viết tắt trên giao diện (K01) |
| còn nợ | công nợ (trên nhãn), dư nợ | Số tiền shop còn phải trả nhà cung cấp (K01-S15) |
| sổ quỹ, tồn quỹ, số dư đầu | quỹ tiền, số dư, opening balance | Sổ quỹ: danh sách khoản thu chi. Tồn quỹ: tiền còn theo phương thức. Số dư đầu: tiền có lúc bắt đầu dùng sổ (K01-S16) |
| khoản thu, khoản chi | giao dịch, transaction, phiếu thu, phiếu chi | Mã khoản thu bắt đầu PT, khoản chi PC (K01) |

## C01 · Chung (`common.*`, `nav.*`)

| Khoá | Chữ |
|---|---|
| `common.later` | Để sau |
| `common.char_count` | {count}/{max} |
| `nav.home` | Trang chính |
| `nav.settings` | Cài đặt |
| `nav.apps` | Ứng dụng |
| `common.loading` | Đang tải… |
| `common.retry` | Thử lại |
| `common.close` | Đóng |
| `common.offline` | Mất kết nối mạng. |

## C01 · Đăng nhập (`auth.*`)

| Khoá | Chữ |
|---|---|
| `auth.login.title` | Đăng nhập Kitbase |
| `auth.login.subtitle` | Nhập email, Kitbase gửi mã đăng nhập cho bạn. Không cần mật khẩu. |
| `auth.login.email_label` | Email |
| `auth.login.submit` | Gửi mã đăng nhập |
| `auth.login.sending` | Đang gửi… |
| `auth.login.error_invalid` | Email chưa đúng. Kiểm tra lại giúp mình nhé, ví dụ lan@gmail.com. |
| `auth.login.error_rate_limited` | Bạn đã yêu cầu 5 mã trong một giờ. Thử lại sau {time}. |
| `auth.code.title` | Kiểm tra email |
| `auth.code.subtitle` | Mình vừa gửi mã 6 số tới **{email}**. Gõ mã vào đây, hoặc bấm liên kết trong email. |
| `auth.code.label` | Mã đăng nhập |
| `auth.code.submit` | Đăng nhập |
| `auth.code.resend` | Gửi lại mã |
| `auth.code.resend_wait` | Gửi lại mã sau {seconds} giây |
| `auth.code.change_email` | Đổi email |
| `auth.code.hint_spam` | Không thấy email? Xem thử mục Thư rác hoặc Quảng cáo. |
| `auth.code.error_wrong` | Mã chưa đúng. Bạn còn {n} lần thử. |
| `auth.code.error_locked` | Bạn đã nhập sai 5 lần nên mã này bị khoá. Bấm "Gửi mã mới" để nhận mã khác. |
| `auth.code.error_expired` | Mã đã quá 15 phút. Bấm "Gửi mã mới" để nhận mã khác. |
| `auth.code.send_new` | Gửi mã mới |
| `auth.link.invalid_title` | Liên kết này không còn dùng được |
| `auth.link.invalid_body` | Liên kết đăng nhập chỉ dùng một lần và có hạn 15 phút. Nhập email để nhận liên kết mới. |
| `auth.link.back` | Nhận liên kết mới |
| `auth.allowlist.title` | Bản cài này chỉ dành cho người được mời |
| `auth.allowlist.body` | Email {email} chưa được mời vào đây. Nhờ người quản trị bản cài này gửi lời mời cho bạn. |
| `auth.email.subject` | Mã đăng nhập Kitbase: {code} |
| `auth.email.body` | Bấm nút dưới để đăng nhập, hoặc gõ mã {code}. Mã và liên kết có hạn 15 phút, chỉ dùng một lần. Nếu bạn không yêu cầu, bỏ qua email này. |
| `auth.email.button` | Đăng nhập Kitbase |
| `auth.account.menu` | Tài khoản |
| `auth.account.logout` | Đăng xuất |
| `auth.account.logout_all` | Đăng xuất mọi thiết bị |
| `auth.account.logout_all_confirm_title` | Đăng xuất mọi thiết bị? |
| `auth.account.logout_all_confirm_body` | Bạn sẽ phải đăng nhập lại trên điện thoại, máy tính và mọi trình duyệt đang dùng Kitbase. |
| `auth.account.logout_all_confirm` | Đăng xuất hết |

## C01 · Doanh nghiệp (`workspace.*`)

| Khoá | Chữ |
|---|---|
| `workspace.create.title` | Tạo doanh nghiệp của bạn |
| `workspace.create.subtitle` | Đặt tên mà nhân viên của bạn nhận ra. Đổi được sau. |
| `workspace.create.name_label` | Tên doanh nghiệp |
| `workspace.create.name_placeholder` | Ví dụ: Tiệm Bánh Cô Ba |
| `workspace.create.submit` | Tạo doanh nghiệp |
| `workspace.create.error_empty` | Bạn chưa nhập tên doanh nghiệp. |
| `workspace.create.error_long` | Tên dài quá 80 ký tự, rút gọn giúp mình nhé. |
| `workspace.name_hint` | Tối đa 80 ký tự. |
| `workspace.home.empty_title` | {name} chưa có ứng dụng nào |
| `workspace.home.empty_body` | Bước tiếp theo là chọn bộ ứng dụng cho ngành của bạn. Phần này sẽ có ở bản sau. |
| `workspace.home.empty_body_apps` | Bước tiếp theo là cài một bộ ứng dụng cho doanh nghiệp. Bạn xem trước mọi thay đổi rồi mới cài. |
| `workspace.home.open_apps` | Xem bộ ứng dụng |
| `workspace.switcher.label` | Chọn doanh nghiệp |
| `workspace.switcher.create` | Tạo doanh nghiệp mới |
| `workspace.settings.title` | Cài đặt doanh nghiệp |
| `workspace.settings.name_label` | Tên doanh nghiệp |
| `workspace.settings.save` | Lưu tên |
| `workspace.settings.saved` | Đã đổi tên doanh nghiệp |
| `workspace.settings.owner_only` | Chỉ Chủ đổi được tên doanh nghiệp. |
| `workspace.role.owner` | Chủ |
| `workspace.role.staff` | Nhân viên |
| `workspace.role.owner_desc` | Làm được mọi việc, kể cả mời và gỡ thành viên. |
| `workspace.role.staff_desc` | Làm các việc hằng ngày mà bộ ứng dụng cho phép. Không quản lý thành viên. |
| `workspace.removed.title` | Bạn không còn là thành viên của {name} |
| `workspace.removed.body` | Chủ của doanh nghiệp đã gỡ bạn. Nếu nhầm, nhờ họ mời lại. |
| `workspace.removed.switch` | Sang doanh nghiệp khác |
| `workspace.forbidden.title` | Bạn chưa có quyền làm việc này |
| `workspace.forbidden.body` | Việc này cần vai trò Chủ. Nhờ Chủ của {name} làm giúp, hoặc đổi vai trò cho bạn. |
| `workspace.forbidden.home` | Về trang chính |

## C01 · Thành viên (`members.*`, `invite.*`)

C01 chưa có tên hiển thị (quyết định 7, `docs/architecture/epics/C01.md` mục 8): `{name}` là phần trước `@` của email thành viên; `{inviter}` là email đầy đủ của người mời.

| Khoá | Chữ |
|---|---|
| `members.title` | Thành viên |
| `members.invite` | Mời thành viên |
| `members.owner_only` | Chỉ Chủ mời, đổi vai trò hay gỡ được thành viên. |
| `members.actions_for` | Thao tác với {name} |
| `members.actions_for_invite` | Thao tác với lời mời gửi {email} |
| `members.section_active` | Đang tham gia |
| `members.section_pending` | Lời mời đang chờ |
| `members.you` | Bạn |
| `members.pending_expires` | Hết hạn {date} |
| `members.resend` | Gửi lại |
| `members.revoke` | Huỷ lời mời |
| `members.revoke_confirm_title` | Huỷ lời mời gửi {email}? |
| `members.revoke_confirm_body` | Liên kết trong email sẽ không dùng được nữa. Mời lại được bất cứ lúc nào. |
| `members.revoked` | Đã huỷ lời mời |
| `members.resend_failed` | Chưa gửi lại được email. Lời mời vẫn còn. |
| `members.resent` | Đã gửi lại lời mời tới {email}, hạn mới {date} |
| `members.change_role` | Đổi vai trò |
| `members.remove` | Gỡ khỏi doanh nghiệp |
| `members.remove_confirm_title` | Gỡ {name} khỏi {workspace}? |
| `members.remove_confirm_body` | {name} sẽ mất quyền ngay, kể cả trên thiết bị đang mở. Mời lại được sau. |
| `members.removed` | Đã gỡ {name} |
| `members.role_changed` | {name} giờ là {role} |
| `members.error_last_owner` | Doanh nghiệp cần ít nhất một Chủ. Thêm Chủ khác trước rồi mới đổi được. |
| `members.empty_pending` | Không có lời mời nào đang chờ. |
| `members.load_error` | Chưa tải được danh sách thành viên |
| `invite.form.title` | Mời thành viên |
| `invite.form.email_label` | Email người được mời |
| `invite.form.role_label` | Vai trò |
| `invite.form.submit` | Gửi lời mời |
| `invite.form.note` | Lời mời có hạn 7 ngày. Người được mời phải đăng nhập bằng đúng email này. |
| `invite.form.error_member` | {email} đã là thành viên của doanh nghiệp. |
| `invite.form.resent_existing` | {email} đã có lời mời đang chờ. Mình gửi lại lời mời đó, hạn mới {date}. |
| `invite.form.resent_role_changed` | {email} đã có lời mời đang chờ. Mình gửi lại lời mời đó với vai trò {role}, hạn mới {date}. |
| `invite.email_failed` | Đã lưu lời mời nhưng chưa gửi được email. |
| `invite.sent` | Đã gửi lời mời tới {email} |
| `invite.email.subject` | {inviter} mời bạn vào {workspace} trên Kitbase |
| `invite.email.body` | {inviter} mời bạn tham gia {workspace} với vai trò {role}. Lời mời có hạn tới {date}. |
| `invite.email.button` | Nhận lời mời |
| `invite.page.title` | {inviter} mời bạn vào {workspace} |
| `invite.page.role` | Vai trò của bạn: {role} |
| `invite.page.login_as` | Đăng nhập bằng {email} để nhận lời mời. |
| `invite.page.accept` | Nhận lời mời |
| `invite.page.after_login` | Sau khi nhập mã, bạn vào thẳng {workspace}. |
| `invite.wrong_account.title` | Lời mời này gửi cho địa chỉ khác |
| `invite.wrong_account.body` | Bạn đang đăng nhập bằng {current}. Lời mời gửi cho {invited}. Đăng xuất rồi đăng nhập bằng {invited} để nhận. |
| `invite.wrong_account.logout` | Đăng xuất và đổi tài khoản |
| `invite.invalid.title` | Lời mời không còn dùng được |
| `invite.invalid.expired` | Lời mời đã hết hạn ngày {date}. Nhờ {inviter} gửi lại. |
| `invite.invalid.revoked` | Lời mời đã bị huỷ. Nếu bạn vẫn cần vào, nhờ {inviter} mời lại. |
| `invite.invalid.used` | Lời mời này đã được dùng. Đăng nhập để vào {workspace}. |
| `invite.invalid.superseded` | Lời mời này đã được gửi lại. Mở email mới nhất từ Kitbase. |
| `invite.invalid.unknown_title` | Không mở được lời mời này |
| `invite.invalid.unknown` | Liên kết chưa đúng. Kiểm tra lại liên kết trong email, hoặc nhờ người mời gửi lại. |
| `invite.invalid.login` | Đăng nhập |
| `invite.welcome` | Chào mừng bạn đến {workspace} |

## C01 · Nhật ký và quyền (`identity.*`, `permissions.*`)

Lý do không hoàn tác được, hiện ở màn Nhật ký (C03) cạnh thao tác tương ứng (`docs/architecture/epics/C01.md` mục 3.2).

| Khoá | Chữ |
|---|---|
| `identity.inverse.workspace_created` | Chưa hoàn tác được vì Kitbase chưa cho xoá doanh nghiệp. |
| `identity.inverse.invitation_sent` | Email mời đã gửi đi nên không hoàn tác được. Muốn người này không vào được thì huỷ lời mời. |
| `identity.inverse.invite_again` | Không hoàn tác được. Muốn người này vào lại thì mời lại. |
| `identity.inverse.member_joined` | Thành viên đã tự nhận lời mời nên không hoàn tác được. Chủ có thể gỡ người này khỏi doanh nghiệp. |

Nhãn khoá quyền, hiện từ C02 khi xem quyền của Nhân viên (ADR-015 §2).

| Khoá | Chữ |
|---|---|
| `permissions.identity.view_workspace` | Xem thông tin doanh nghiệp |
| `permissions.identity.view_members` | Xem danh sách thành viên |
| `permissions.identity.manage_workspace` | Sửa thông tin doanh nghiệp |
| `permissions.identity.manage_members` | Mời, gỡ và đổi vai trò thành viên |


## C03 · Bản nháp, duyệt, hoàn tác và nhật ký (`commands.*`)

Dữ liệu ví dụ (tên công việc, ngày hẹn, tên doanh nghiệp) không phải chữ giao diện. Các khoá `commands.demo.*` chỉ dùng trong khung xem thử, không đưa vào sản phẩm.

| Khoá | Chữ |
|---|---|
| `commands.nav.drafts` | Bản nháp |
| `commands.nav.history` | Nhật ký |
| `commands.draft.title` | Xem lại thay đổi |
| `commands.draft.lead` | Bạn duyệt thì thay đổi mới được lưu. |
| `commands.draft.summary` | Đổi ngày hẹn của 1 công việc |
| `commands.draft.pending` | Chờ bạn duyệt |
| `commands.draft.actor` | Bạn đề xuất |
| `commands.draft.created` | Tạo lúc {time} ngày {date} |
| `commands.draft.expires` | Có thể duyệt đến {date}, {time} |
| `commands.draft.before` | Trước |
| `commands.draft.after` | Sau |
| `commands.draft.field` | Ngày hẹn |
| `commands.draft.approve` | Duyệt thay đổi |
| `commands.draft.later` | Để sau |
| `commands.draft.events` | Sau khi duyệt |
| `commands.draft.event` | Ghi nhận thay đổi ngày hẹn của công việc. |
| `commands.draft.undoable` | Có thể đề nghị hoàn tác nếu dữ liệu chưa bị sửa tiếp. |
| `commands.draft.none` | Chưa có bản nháp cần duyệt |
| `commands.draft.none_body` | Khi có thay đổi cần duyệt, bản nháp sẽ xuất hiện ở đây. |
| `commands.draft.loading` | Đang chuẩn bị bản nháp… |
| `commands.draft.error` | Chưa tải được bản nháp |
| `commands.draft.error_body` | Kiểm tra kết nối mạng rồi thử lại. |
| `commands.draft.failed` | Chưa áp dụng được thay đổi |
| `commands.draft.failed_body` | Một công việc đã được lưu trữ. Thay đổi chưa được lưu. Nhờ người đề xuất xem lại. |
| `commands.draft.no_permission` | Bạn chưa có quyền duyệt bản nháp này |
| `commands.draft.no_permission_body` | Nhờ người có quyền sửa những công việc này duyệt giúp. Dữ liệu chưa thay đổi. |
| `commands.draft.not_found` | Không tìm thấy bản nháp |
| `commands.draft.not_found_body` | Kiểm tra liên kết hoặc mở bản nháp từ đúng doanh nghiệp. |
| `commands.draft.expired` | Bản nháp đã hết hạn |
| `commands.draft.expired_body` | Bản nháp chưa được duyệt trong 7 ngày. Nhờ người đề xuất tạo lại để xem dữ liệu mới nhất. |
| `commands.draft.replaced` | Bản nháp này đã được thay thế |
| `commands.draft.changed` | Dữ liệu đã đổi, bạn cần xem lại |
| `commands.draft.changed_body` | Chưa có thay đổi nào được lưu. Ngày hẹn của một công việc đã đổi sau lúc bạn xem bản nháp. |
| `commands.draft.open_new` | Xem bản nháp mới |
| `commands.draft.new_note` | Đây là bản nháp mới trên dữ liệu hiện tại. Hãy xem lại trước khi duyệt. |
| `commands.draft.applied` | Đã áp dụng thay đổi |
| `commands.draft.applied_body` | Ngày hẹn đã được cập nhật. Bạn có thể xem lại trong nhật ký. |
| `commands.draft.already_applied` | Bản nháp này đã được áp dụng |
| `commands.draft.already_applied_body` | Thay đổi đã được lưu lúc 14:32, 26/10/2026. Duyệt lại không tạo thêm thay đổi. |
| `commands.draft.applying` | Đang áp dụng… |
| `commands.external.title` | Có việc không hoàn tác được |
| `commands.external.body` | Thông báo sẽ được gửi qua kết nối sau khi bạn duyệt. Thông báo đã gửi không tự thu hồi được khi hoàn tác dữ liệu. |
| `commands.external.action` | Duyệt và gửi thông báo |
| `commands.external.effect` | Gửi thông báo về ngày hẹn mới. |
| `commands.external.cost` | Chưa có phí ước tính; xem lại trước khi duyệt. |
| `commands.external.reason` | Thông báo đã gửi không thể tự thu hồi. |
| `commands.undo.action` | Đề nghị hoàn tác |
| `commands.undo.title` | Xem lại lần hoàn tác |
| `commands.undo.summary` | Khôi phục ngày hẹn của công việc |
| `commands.undo.lead` | Bạn duyệt thì hệ thống mới khôi phục các giá trị dưới đây. |
| `commands.undo.approve` | Duyệt hoàn tác |
| `commands.undo.done` | Đã hoàn tác thay đổi |
| `commands.undo.done_body` | Ngày hẹn đã được khôi phục. Lần hoàn tác cũng được ghi vào nhật ký. |
| `commands.undo.conflict` | Chưa thể hoàn tác vì dữ liệu đã đổi |
| `commands.undo.conflict_body` | Công việc “Chuẩn bị tài liệu” đã được minh sửa lúc 15:10, 26/10/2026. Không có dữ liệu nào bị ghi đè. |
| `commands.undo.unavailable` | Không thể hoàn tác lần chạy này |
| `commands.undo.original` | Xem lần thay đổi gốc |
| `commands.undo.linked` | Đã hoàn tác lúc 14:38, 26/10/2026 |
| `commands.undo.warning` | Dữ liệu sẽ được khôi phục; thông báo đã gửi vẫn còn. |
| `commands.history.title` | Nhật ký |
| `commands.history.lead` | Những thay đổi trong doanh nghiệp của bạn. |
| `commands.history.detail` | Chi tiết lần thay đổi |
| `commands.history.view` | Xem chi tiết |
| `commands.history.back` | Về nhật ký |
| `commands.history.more` | Xem thêm hoạt động |
| `commands.history.empty` | Chưa có hoạt động |
| `commands.history.empty_body` | Khi bạn hoặc thành viên thay đổi dữ liệu, lịch sử sẽ xuất hiện ở đây. |
| `commands.history.error` | Chưa tải được nhật ký |
| `commands.history.error_body` | Kiểm tra kết nối rồi thử lại. Các thay đổi đã lưu vẫn được giữ. |
| `commands.history.denied` | Bạn chưa có quyền xem nhật ký |
| `commands.history.denied_body` | Nhờ Chủ doanh nghiệp kiểm tra quyền xem nhật ký cho bạn. |
| `commands.history.missing` | Không tìm thấy hoạt động |
| `commands.history.missing_body` | Hoạt động này không thuộc doanh nghiệp đang mở hoặc bạn chưa được phép xem. |
| `commands.history.applied` | Đã áp dụng |
| `commands.history.rejected` | Bị từ chối |
| `commands.history.undone` | Đã hoàn tác |
| `commands.history.failed` | Chưa thực hiện được |
| `commands.history.source_agent` | Nguồn: Agent đề xuất, bạn duyệt |
| `commands.history.source_admin` | Nguồn: thao tác trực tiếp |
| `commands.history.source_undo` | Nguồn: hoàn tác |
| `commands.history.reason` | Không có quyền sửa dữ liệu. |
| `commands.history.reason_code` | Mã lý do: {code} |
| `commands.history.fields` | Dữ liệu đã đổi |
| `commands.history.draft_link` | Xem bản nháp liên quan |
| `commands.history.run` | Lần chạy {id} |
| `commands.history.more_done` | Đã tải thêm hoạt động |
| `commands.history.loading_more` | Đang tải thêm… |
| `commands.demo.label` | C03: Xem thử thiết kế |
| `commands.demo.state` | Tình huống |
| `commands.demo.theme` | Giao diện |
| `commands.demo.system` | Hệ thống |
| `commands.demo.light` | Sáng |
| `commands.demo.dark` | Tối |
| `commands.demo.note` | Dữ liệu mẫu, Chỉ mô phỏng thao tác |
| `commands.demo.signs` | Kiểm dấu: Ước lượng tổng đơn hàng, Ỷ, ỹ |
| `commands.demo.preview` | D1: Bản nháp |
| `commands.demo.changed` | D2: Dữ liệu đã đổi |
| `commands.demo.expired` | D3: Hết hạn |
| `commands.demo.replaced` | D4: Đã thay thế |
| `commands.demo.applied` | D5: Đã áp dụng |
| `commands.demo.business` | D6: Bị chặn nghiệp vụ |
| `commands.demo.permission` | D7: Không đủ quyền duyệt |
| `commands.demo.missing` | D8: Không tìm thấy bản nháp |
| `commands.demo.external` | D9: Hiệu ứng ngoài |
| `commands.demo.loading` | D10: Đang tải bản nháp |
| `commands.demo.error` | D11: Lỗi tải bản nháp |
| `commands.demo.empty_draft` | D12: Chưa có bản nháp |
| `commands.demo.undo` | U1: Bản nháp hoàn tác |
| `commands.demo.conflict` | U2: Xung đột hoàn tác |
| `commands.demo.no_undo` | U3: Không thể hoàn tác |
| `commands.demo.undo_external` | U4: Hoàn tác có cảnh báo |
| `commands.demo.history` | L1: Nhật ký |
| `commands.demo.detail` | L2: Chi tiết |
| `commands.demo.empty` | L3: Nhật ký rỗng |
| `commands.demo.history_loading` | L4: Đang tải nhật ký |
| `commands.demo.history_error` | L5: Lỗi tải nhật ký |
| `commands.demo.history_denied` | L6: Không đủ quyền xem |
| `commands.demo.history_missing` | L7: Hoạt động không tìm thấy |
| `commands.demo.history_undone` | L8: Đã hoàn tác |
| `commands.draft.discard` | Bỏ bản nháp |
| `commands.draft.discarded` | Bản nháp đã được bỏ |
| `commands.draft.discarded_body` | Dữ liệu chưa thay đổi. Bản nháp đã bỏ không thể duyệt lại. |
| `commands.demo.discarded` | D13: Bản nháp đã bỏ |
| `commands.demo.apply_denied` | D14: Quyền bị thu hồi lúc duyệt |
| `commands.demo.external_done` | D15: Hiệu ứng không hoàn tác được |
| `commands.nav.label` | Điều hướng doanh nghiệp |
| `commands.history.view_undo` | Xem lần hoàn tác |
| `commands.draft.pending_other` | Chờ người có quyền duyệt |
| `commands.demo.revoked` | D16: Quyền duyệt vừa bị thu hồi |
| `commands.history.workspace_created` | Tạo doanh nghiệp {name} |
| `commands.history.rename_workspace` | Đổi tên doanh nghiệp thành {name} |
| `commands.history.invite_member` | Mời một thành viên vào doanh nghiệp |
| `commands.history.resend_invitation` | Gửi lại lời mời thành viên |
| `commands.history.revoke_invitation` | Thu hồi một lời mời thành viên |
| `commands.history.accept_invitation` | Chấp nhận lời mời vào doanh nghiệp |
| `commands.history.change_member_role` | Đổi vai trò của một thành viên |
| `commands.history.remove_member` | Xoá một thành viên khỏi doanh nghiệp |
| `commands.history.unknown` | Thay đổi dữ liệu doanh nghiệp |
| `commands.history.actor_system` | Hệ thống |
| `commands.history.actor_agent` | Agent |
| `commands.history.actor_unknown` | Người dùng không xác định |
| `commands.history.install_kit` | Cài bộ ứng dụng {kit} |
| `commands.history.install_module` | Bật ứng dụng {module} |
| `commands.history.uninstall_module` | Tắt ứng dụng {module} |

## C06 · Ứng dụng và bộ ứng dụng (`apps.*`, `kits.*`, nhãn module)

Màn Ứng dụng (C06-S08). `workspace.home.empty_body_apps` và `workspace.home.open_apps` thay `workspace.home.empty_body` khi S08 xong (người dùng chốt 03/11/2026, `flows/C06.md` Q2). Tên, mô tả module và nhãn quyền là khoá khai trong manifest (`labelKey`); màn Ứng dụng chỉ đọc khoá, không biết module nào. Khoá `apps.demo.*` chỉ dùng trong khung xem thử.

| Khoá | Chữ |
|---|---|
| `apps.title` | Ứng dụng |
| `apps.lead_available` | Chọn bộ ứng dụng để bắt đầu. Bạn xem trước mọi thay đổi rồi mới cài. |
| `apps.lead_installed` | Những gì doanh nghiệp của bạn đang dùng. |
| `apps.kit.group` | bộ ứng dụng |
| `apps.kit.will_add` | sẽ thêm |
| `apps.kit.includes` | gồm |
| `apps.kit.installed` | Đã cài |
| `apps.kit.installed_on` | Cài lúc {time} ngày {date} |
| `apps.kit.preview` | Xem trước khi cài |
| `apps.kit.owner_only` | Chỉ Chủ cài được bộ ứng dụng. Nhờ Chủ của {name} cài giúp. |
| `apps.module.enabled` | Đang bật |
| `apps.module.disabled` | Đang tắt |
| `apps.module.not_installed` | Chưa cài |
| `apps.module.staff_can` | Nhân viên được: {permissions} |
| `apps.module.staff_none` | Nhân viên chưa được dùng ứng dụng này. |
| `apps.module.disabled_note` | Đang tắt nên chưa ai mở được {module}. Dữ liệu cũ vẫn được giữ. |
| `apps.draft.summary` | Cài bộ {kit} |
| `apps.draft.field_kit` | Bộ ứng dụng |
| `apps.draft.field_state` | Trạng thái |
| `apps.draft.field_staff` | Quyền của Nhân viên |
| `apps.draft.no_undo_body` | Mỗi doanh nghiệp hiện chỉ dùng được một bộ ứng dụng và chưa gỡ được sau khi cài. Lần cài này không hoàn tác được. |
| `apps.draft.event` | Bật lần lượt: {modules}. Lần cài được ghi vào nhật ký. |
| `apps.draft.approve` | Duyệt và cài bộ {kit} |
| `apps.draft.changed_body` | Chưa có gì được cài. Ứng dụng của doanh nghiệp đã đổi sau lúc bạn xem bản nháp. |
| `apps.draft.replaced_body` | Bạn đã tạo một bản nháp mới hơn. Chưa có gì được cài. |
| `apps.draft.expired_body` | Bản nháp chưa được duyệt trong 7 ngày nên đã hết hạn. Chưa có gì được cài. Tạo bản nháp mới ở màn Ứng dụng. |
| `apps.draft.no_permission_body` | Chỉ Chủ duyệt được việc cài bộ ứng dụng. Chưa có gì được cài. |
| `apps.back` | Về Ứng dụng |
| `apps.view_installed` | Xem ứng dụng đang dùng |
| `apps.installed_toast` | Đã cài bộ {kit} |
| `apps.installed_toast_body` | Đã bật: {modules}. |
| `apps.error.already_installed` | Bộ {kit} đã được cài ở phiên khác |
| `apps.error.already_installed_body` | Có người trong doanh nghiệp vừa cài bộ này. Lần duyệt của bạn không thay đổi gì thêm. |
| `apps.error.apply_offline` | Chưa gửi được lần duyệt |
| `apps.error.apply_offline_body` | Mất kết nối mạng. Bấm Thử lại khi có mạng, Kitbase không cài hai lần. |
| `apps.error.preview_offline` | Chưa tạo được bản nháp |
| `apps.error.preview_offline_body` | Mất kết nối mạng. Chưa có gì thay đổi. |
| `apps.load_error` | Chưa tải được danh sách ứng dụng |
| `apps.catalog_empty` | Chưa có bộ ứng dụng nào để cài |
| `apps.catalog_empty_body` | Đội Kitbase đang chuẩn bị. Bạn quay lại sau nhé. |
| `platform.inverse.install_kit` | Chưa hoàn tác được vì Kitbase chưa cho gỡ bộ ứng dụng. |
| `permissions.platform.manage_modules` | Cài và tắt ứng dụng |
| `kits.starter.name` | Khởi đầu |
| `kits.starter.summary` | Ghi lại khách, đối tác và việc cần làm. Hợp với mọi ngành. |
| `kits.starter.error.has_kit` | Doanh nghiệp đã cài một bộ ứng dụng nên chưa cài thêm bộ Khởi đầu được. Mỗi doanh nghiệp hiện dùng một bộ. |
| `contacts.module.label` | Liên hệ |
| `contacts.module.summary` | Danh bạ chung của doanh nghiệp: tên, số điện thoại, email, ghi chú. |
| `tasks.module.label` | Công việc |
| `tasks.module.summary` | Việc cần làm, có hạn và người phụ trách. Gắn được với một liên hệ. |
| `permissions.contacts.view` | Xem liên hệ |
| `permissions.contacts.edit` | Thêm và sửa liên hệ |
| `permissions.tasks.view` | Xem công việc |
| `permissions.tasks.edit` | Thêm và sửa công việc |
| `contacts.field.name` | Tên liên hệ |
| `contacts.field.phone` | Số điện thoại |
| `contacts.field.email` | Email |
| `contacts.field.note` | Ghi chú |
| `contacts.error.name_required` | Nhập tên liên hệ. |
| `contacts.error.name_too_long` | Tên liên hệ không được quá 200 ký tự. |
| `contacts.error.invalid_phone` | Nhập số di động 10 số hoặc số cố định 11 số bắt đầu bằng 02. |
| `contacts.error.invalid_email` | Email chưa đúng. Kiểm tra lại nhé. |
| `contacts.error.note_too_long` | Ghi chú không được quá 5.000 ký tự. |
| `contacts.error.nothing_to_update` | Chọn ít nhất một thông tin cần cập nhật. |
| `contacts.error.phone_taken` | Số điện thoại này đã được dùng. Kiểm tra liên hệ đang dùng trước khi lưu. |
| `contacts.error.contact_not_found` | Không tìm thấy liên hệ. Tải lại danh sách rồi thử lại. |
| `tasks.field.title` | Tên công việc |
| `tasks.field.status` | Trạng thái |
| `tasks.field.assignee` | Người phụ trách |
| `tasks.field.contact` | Liên hệ |
| `tasks.field.due_date` | Hạn hoàn thành |
| `tasks.field.note` | Ghi chú |
| `tasks.task.status.todo` | Cần làm |
| `tasks.task.status.doing` | Đang làm |
| `tasks.task.status.done` | Xong |
| `tasks.task.status.cancelled` | Đã huỷ |
| `tasks.due.overdue` | Trễ hạn |
| `tasks.error.title_required` | Nhập tên công việc. |
| `tasks.error.title_too_long` | Tên công việc không được quá 200 ký tự. |
| `tasks.error.nothing_to_update` | Chọn ít nhất một thông tin cần cập nhật. |
| `tasks.error.note_too_long` | Ghi chú không được quá 5.000 ký tự. |
| `tasks.error.transition_not_allowed` | Không chuyển được công việc sang trạng thái này. Tải lại danh sách rồi chọn trạng thái khác. |
| `tasks.error.assignee_unavailable` | Không thể giao việc cho thành viên này. Chọn thành viên đang hoạt động. |
| `tasks.error.contact_unavailable` | Không thể gắn liên hệ này. Chọn liên hệ khác để tiếp tục. |
| `tasks.error.task_not_found` | Không tìm thấy công việc. Tải lại danh sách rồi thử lại. |
| `apps.demo.label` | C06: Xem thử màn Ứng dụng |
| `apps.demo.other_screen` | Màn này đã có ở demo C01 và C03. Demo C06 chỉ dựng Trang chính và Ứng dụng. |
| `apps.demo.a1` | A1: Chưa cài, Chủ |
| `apps.demo.a2` | A2: Đang tải màn |
| `apps.demo.a3` | A3: Lỗi tải màn |
| `apps.demo.a4` | A4: Danh mục rỗng |
| `apps.demo.a5` | A5: Đã cài, đang bật hết |
| `apps.demo.a6` | A6: Đã cài, Công việc đang tắt |
| `apps.demo.a7` | A7: Chưa cài, Nhân viên |
| `apps.demo.a8` | A8: Đã cài, Nhân viên |
| `apps.demo.a9` | A9: Mất mạng khi tạo bản nháp |
| `apps.demo.d1` | D1: Bản nháp cài bộ |
| `apps.demo.d1a` | D1a: Bản nháp do agent soạn |
| `apps.demo.d2` | D2: Dữ liệu đã đổi |
| `apps.demo.d3` | D3: Bản nháp hết hạn |
| `apps.demo.d4` | D4: Bản nháp đã bị thay |
| `apps.demo.d7` | D7: Không đủ quyền duyệt |
| `apps.demo.d13` | D13: Đã bỏ bản nháp |
| `apps.demo.f1` | F1: Đã cài ở phiên khác |
| `apps.demo.f3` | F3: Mất mạng khi duyệt |
| `apps.demo.h1` | H1: Trang chính chưa cài (đề xuất) |

## C05 · Admin dùng chung (`admin.*`)

Khoá `admin.demo.*` chỉ phục vụ fixture và khung xem thử; module thật cung cấp nhãn trường, trạng thái và lỗi riêng. Không ánh xạ thay cho khoá contacts/tasks của C06.

| Khoá | Chữ |
|---|---|
| `admin.navigation` | Mở điều hướng |
| `admin.list` | Danh sách |
| `admin.detail` | Chi tiết bản ghi |
| `admin.form` | Form bản ghi |
| `admin.board` | Bảng theo trạng thái |
| `admin.search` | Tìm bản ghi |
| `admin.search_hint` | Gõ tên không dấu hoặc từ 4 số điện thoại. |
| `admin.refresh` | Làm mới danh sách |
| `admin.more` | Xem thêm |
| `admin.count` | {count} bản ghi |
| `admin.create` | Thêm bản ghi |
| `admin.edit` | Sửa bản ghi |
| `admin.save` | Lưu bản ghi |
| `admin.saving` | Đang lưu… |
| `admin.cancel` | Huỷ chỉnh sửa |
| `admin.back` | Về danh sách |
| `admin.all` | Tất cả |
| `admin.mine` | Của tôi |
| `admin.me` | Tôi |
| `admin.filter` | Lọc bản ghi |
| `admin.clear` | Xoá tìm và lọc |
| `admin.empty` | Chưa có bản ghi nào |
| `admin.empty_body` | Thêm bản ghi đầu tiên để bắt đầu. |
| `admin.no_results` | Không có kết quả cho {conditions}. Xoá tìm và lọc để xem lại danh sách. |
| `admin.load_error` | Chưa tải được dữ liệu. Kiểm tra kết nối rồi thử lại. |
| `admin.denied` | Bạn chưa có quyền xem mục này. Nhờ Chủ doanh nghiệp cấp quyền. |
| `admin.unavailable` | Mục này không còn dùng được. Dữ liệu cũ vẫn được giữ. |
| `admin.missing` | Không tìm thấy bản ghi. Về danh sách để chọn bản ghi khác. |
| `admin.related_empty` | Chưa có bản ghi liên quan. |
| `admin.related` | Bản ghi liên quan |
| `admin.no_access` | Không có quyền xem |
| `admin.left` | {name} (đã rời) |
| `admin.copy` | Sao chép |
| `admin.call` | Gọi điện |
| `admin.email` | Gửi thư |
| `admin.copied` | Đã sao chép |
| `admin.required` | {field} (bắt buộc) |
| `admin.required_error` | Điền {field} để lưu bản ghi. |
| `admin.invalid_email` | Email chưa đúng định dạng. Kiểm tra lại trước khi lưu. |
| `admin.duplicate` | Giá trị này đã được dùng. Mở bản ghi đang dùng để kiểm tra. |
| `admin.open_duplicate` | Mở bản ghi đang dùng |
| `admin.open_reference` | Mở bản ghi {name} |
| `admin.reference_loading` | Đang kiểm tra bản ghi liên quan… |
| `admin.reference_unavailable` | Bạn chưa mở được bản ghi đang dùng giá trị này. Nhờ Chủ doanh nghiệp kiểm tra. |
| `admin.save_error` | Chưa lưu được. Nội dung bạn nhập vẫn còn. Kiểm tra kết nối rồi bấm Lưu bản ghi để thử lại. |
| `admin.session_error` | Phiên đăng nhập đã hết hạn. Đăng nhập lại rồi lưu tiếp; nội dung bạn nhập vẫn còn. |
| `admin.sign_in` | Đăng nhập lại |
| `admin.saved` | Đã lưu bản ghi |
| `admin.undo` | Hoàn tác |
| `admin.undone` | Đã hoàn tác thay đổi |
| `admin.undo_blocked` | Chưa hoàn tác được vì còn {type} đang gắn. Bỏ liên kết trước rồi thử lại. |
| `admin.pick` | Chọn {field} |
| `admin.remove_choice` | Bỏ chọn |
| `admin.pick_denied` | Bạn chưa có quyền xem mục liên kết nên chưa chọn được. Nhờ Chủ cấp quyền. |
| `admin.choice_gone` | Lựa chọn này không còn dùng được. Chọn lại rồi lưu. |
| `admin.pick_empty` | Không tìm thấy lựa chọn. Thử từ khoá khác. |
| `admin.change_state` | Đổi trạng thái |
| `admin.changed` | Đã đổi trạng thái |
| `admin.change_error` | Chưa đổi được trạng thái. Thẻ đã trở về cột cũ. Thử lại khi có kết nối. |
| `admin.transition_denied` | Chưa thể chuyển thẳng tới trạng thái này. Chọn trạng thái được phép trong menu trên thẻ. |
| `admin.column_empty` | Chưa có bản ghi ở trạng thái này. |
| `admin.views` | Chế độ xem |
| `admin.filter_short` | Lọc |
| `admin.filter_by` | Lọc theo |
| `admin.filter_chip` | {field}: {value} |
| `admin.filter_remove` | Bỏ lọc {field} |
| `admin.sort` | Sắp xếp |
| `admin.sort_by` | Sắp xếp theo |
| `admin.sort_asc` | Tăng dần |
| `admin.sort_desc` | Giảm dần |
| `admin.sort_chip` | Sắp xếp: {field}, {direction} |
| `admin.sort_remove` | Bỏ sắp xếp |
| `admin.updated_at` | Lần cập nhật |
| `admin.grid_hint` | Dùng phím mũi tên để đi giữa các ô. Enter để sửa ô, hoặc mở xem nhanh khi đứng ở cột tên. |
| `admin.resize_column` | Đổi độ rộng cột {field} |
| `admin.quick_view` | Xem nhanh {name} |
| `admin.close_quick_view` | Đóng xem nhanh |
| `admin.open_full` | Mở trang đầy đủ |
| `admin.fields` | Thông tin |
| `admin.cell_save` | Lưu thay đổi |
| `admin.cell_saved` | Đã đổi {field} của {name} |
| `admin.cell_save_error` | Chưa lưu được {field}. Giá trị bạn nhập vẫn còn. Kiểm tra kết nối rồi bấm Lưu thay đổi để thử lại. |
| `admin.cell_unsaved` | Chưa lưu |
| `admin.undo_stale` | Chưa hoàn tác được vì {name} đã được sửa tiếp sau lần này. Sửa lại trực tiếp trên ô nếu cần. |
| `admin.stale_notice` | Có dòng vừa sửa không còn đúng thứ tự hoặc bộ lọc đang xem. Làm mới danh sách để sắp lại. |
| `admin.row_outside` | Ngoài bộ lọc |
| `admin.add_field` | Thêm trường |
| `admin.field_kind_choose` | Chọn kiểu dữ liệu |
| `admin.field_kind_back` | Chọn kiểu khác |
| `admin.field_name` | Tên trường |
| `admin.field_name_hint` | Tối đa 80 ký tự. Đổi tên sau được, dữ liệu vẫn giữ. |
| `admin.field_name_required` | Nhập tên trường. |
| `admin.field_name_too_long` | Tên trường không được quá 80 ký tự. |
| `admin.kind_locked` | Kiểu dữ liệu không đổi được sau khi tạo. Cần kiểu khác thì tạo trường mới. |
| `admin.kind.text` | Text |
| `admin.kind.longtext` | Long text |
| `admin.kind.number` | Number |
| `admin.kind.money` | Currency |
| `admin.kind.bool` | Boolean |
| `admin.kind.date` | Date |
| `admin.kind.datetime` | Date and Time |
| `admin.kind.enum` | Select |
| `admin.kind.multi` | Multi-select |
| `admin.kind.phone` | Phone |
| `admin.kind.email` | Email |
| `admin.kind.link` | Link |
| `admin.kind.rating` | Rating |
| `admin.kind.relation` | Relation |
| `admin.options` | Các lựa chọn |
| `admin.option_label` | Lựa chọn {n} |
| `admin.option_add` | Thêm lựa chọn |
| `admin.option_remove` | Bỏ lựa chọn {n} |
| `admin.option_archive` | Ẩn lựa chọn {n} |
| `admin.option_archived` | {name} (đã ẩn) |
| `admin.option_restore` | Hiện lại lựa chọn {n} |
| `admin.option_color` | Màu của lựa chọn {n} |
| `admin.options_required` | Thêm ít nhất một lựa chọn có tên. |
| `admin.color.none` | Không màu |
| `admin.color.1` | Xanh dương |
| `admin.color.2` | Tím |
| `admin.color.3` | Cam |
| `admin.color.4` | Xanh lá |
| `admin.color.5` | Xanh ngọc |
| `admin.color.6` | Xám |
| `admin.pii_question` | Trường này có chứa dữ liệu cá nhân không? |
| `admin.pii_hint` | Ví dụ ngày sinh, địa chỉ, số CCCD của khách. Kitbase đánh dấu để bảo vệ dữ liệu này khi gửi cho trợ lý. |
| `admin.pii_yes` | Có, chứa dữ liệu cá nhân |
| `admin.pii_no` | Không |
| `admin.pii_badge` | dữ liệu cá nhân |
| `admin.field_created` | Đã thêm trường {name} |
| `admin.field_saved` | Đã lưu trường {name} |
| `admin.field_save` | Lưu trường |
| `admin.field_cancel` | Huỷ |
| `admin.field_kind` | Kiểu dữ liệu |
| `admin.field_save_error` | Chưa lưu được trường. Nội dung bạn nhập vẫn còn. Kiểm tra kết nối rồi bấm lưu lại. |
| `admin.field_edit` | Sửa trường |
| `admin.field_archive` | Lưu trữ trường |
| `admin.field_archived` | Đã lưu trữ trường {name}. Dữ liệu vẫn được giữ. |
| `admin.field_restore` | Khôi phục trường |
| `admin.field_restored` | Đã khôi phục trường {name} |
| `admin.field_move_up` | Chuyển lên |
| `admin.field_move_down` | Chuyển xuống |
| `admin.field_limit` | Đã đủ {max} trường tự thêm. Lưu trữ bớt trường không dùng rồi thêm mới. |
| `admin.field_count` | {count}/{max} trường tự thêm |
| `admin.field_actions` | Việc khác với trường {name} |
| `admin.field_owner_only` | Chỉ Chủ doanh nghiệp thêm, sửa và lưu trữ được trường. |
| `admin.fields_manage` | Trường dữ liệu |
| `admin.fields_title` | Trường dữ liệu của {entity} |
| `admin.fields_builtin` | Có sẵn trong ứng dụng |
| `admin.fields_custom` | Doanh nghiệp tự thêm |
| `admin.fields_archived` | Đã lưu trữ |
| `admin.fields_empty` | Chưa có trường tự thêm. Thêm trường khi cần ghi thêm thông tin riêng của doanh nghiệp. |
| `admin.fields_archived_empty` | Chưa có trường nào bị lưu trữ. |
| `admin.page_more` | Việc khác |
| `admin.columns` | Cột |
| `admin.columns_title` | Cột trên bảng |
| `admin.columns_hint` | Chỉ đổi cách hiện trên trình duyệt này, không đổi dữ liệu. |
| `admin.column_drag` | Đổi thứ tự cột {name}. Dùng phím mũi tên lên xuống. |
| `admin.column_fixed` | luôn hiện |
| `admin.column_hide` | Ẩn cột |
| `admin.column_menu` | Tuỳ chọn cột {name} |
| `admin.columns_reset` | Về mặc định |
| `admin.column_moved` | Đã chuyển cột {name} tới vị trí {n} |
| `admin.bool_yes` | Có |
| `admin.bool_no` | Không |
| `admin.bool_label` | {field} của {name} |
| `admin.invalid_number` | Nhập số, phần thập phân dùng dấu phẩy, ví dụ 12,5. |
| `admin.invalid_whole` | Trường này chỉ nhận số nguyên, không có phần thập phân. |
| `admin.invalid_decimals` | Tối đa {n} chữ số sau dấu phẩy. |
| `admin.invalid_link` | Nhập địa chỉ web, ví dụ mocan.vn hoặc https://mocan.vn. |
| `admin.open_link` | Mở {url} trong tab mới |
| `admin.edit_value` | Sửa {field} |
| `admin.rating_value` | {n}/5 sao |
| `admin.rating_none` | Chưa chấm |
| `admin.rating_star` | {n} sao |
| `admin.filter_empty` | Trống |
| `admin.filter_not_empty` | Có giá trị |
| `admin.filter_equals` | Bằng… |
| `admin.filter_apply` | Lọc |
| `admin.option_create` | Tạo lựa chọn “{name}” |
| `admin.field_decimals` | Số chữ số thập phân |
| `admin.relation_target` | Liên kết tới ứng dụng |
| `admin.relation_cardinality` | Mỗi bản ghi liên kết được tới |
| `admin.relation_one` | Một bản ghi |
| `admin.relation_many` | Nhiều bản ghi |
| `admin.relation_locked` | Ứng dụng liên kết và số bản ghi không đổi được sau khi tạo. |
| `admin.invalid_money` | Nhập số tiền theo đồng, chỉ gồm chữ số. |
| `admin.invalid_long` | Không được quá {max} ký tự. |
| `admin.kit_group` | bộ {kit} |
| `admin.option_search` | Tìm lựa chọn |
| `admin.multi_max` | Chọn tối đa {max} mục. |
| `admin.field_moved` | Đã chuyển trường {name} tới vị trí {n} |
| `admin.field_move_error` | Chưa chuyển được trường {name}. Kiểm tra kết nối rồi thử lại. |
| `admin.field_order_changed` | Chưa chuyển được vì danh sách trường vừa được đổi ở nơi khác. Đây là thứ tự mới nhất, chuyển lại nếu cần. |
| `admin.field_undo_stale` | Chưa hoàn tác được vì trường {name} đã được đổi tiếp sau lần này. Dùng Chuyển lên, Chuyển xuống nếu cần. |
| `admin.custom_too_large` | Các trường tự thêm của bản ghi này đã quá dài. Rút ngắn bớt nội dung rồi lưu. |
| `admin.demo.twenty_title` | C05: Admin kiểu bảng tính (đề xuất #232) |
| `admin.demo.retail.kit` | Bán lẻ |
| `admin.demo.retail.products` | Sản phẩm |
| `admin.demo.retail.products.name` | Tên sản phẩm |
| `admin.demo.retail.products.price` | Giá bán |
| `admin.demo.retail.products.stock` | Tồn kho |
| `admin.demo.retail.products.category` | Danh mục |
| `admin.demo.retail.products.selling` | Đang bán |
| `admin.demo.retail.orders` | Đơn hàng |
| `admin.demo.retail.orders.code` | Mã đơn |
| `admin.demo.retail.orders.customer` | Khách |
| `admin.demo.retail.orders.total` | Tổng tiền |
| `admin.demo.retail.orders.state` | Tình trạng |
| `admin.demo.retail.orders.date` | Ngày đặt |
| `admin.demo.retail.stock` | Kho |
| `admin.demo.retail.stock.item` | Nguyên liệu |
| `admin.demo.retail.stock.qty` | Số lượng |
| `admin.demo.retail.stock.unit` | Đơn vị |
| `admin.demo.retail.stock.checked` | Ngày kiểm |
| `admin.demo.retail.suppliers` | Nhà cung cấp |
| `admin.demo.retail.suppliers.name` | Tên nhà cung cấp |
| `admin.demo.retail.suppliers.phone` | Số điện thoại |
| `admin.demo.retail.suppliers.email` | Email |
| `admin.demo.retail.cashbook` | Thu chi |
| `admin.demo.retail.cashbook.desc` | Nội dung |
| `admin.demo.retail.cashbook.type` | Loại |
| `admin.demo.retail.cashbook.amount` | Số tiền |
| `admin.demo.retail.cashbook.date` | Ngày |
| `admin.demo.retail.promos` | Khuyến mãi |
| `admin.demo.retail.promos.name` | Tên chương trình |
| `admin.demo.retail.promos.code` | Mã giảm giá |
| `admin.demo.retail.promos.percent` | Giảm (%) |
| `admin.demo.retail.promos.end` | Ngày kết thúc |
| `admin.demo.retail.promos.active` | Đang chạy |
| `admin.demo.width` | Khổ xem thử |
| `admin.demo.width_auto` | Theo cửa sổ |
| `admin.demo.undo_stale` | Hoàn tác khi đã sửa tiếp |
| `admin.demo.title` | C05: Xem thử admin dùng chung |
| `admin.demo.screen` | Màn xem thử |
| `admin.demo.state` | Trạng thái xem thử |
| `admin.demo.role` | Quyền xem thử |
| `admin.demo.owner` | Xem và sửa |
| `admin.demo.reader` | Chỉ xem |
| `admin.demo.theme` | Giao diện |
| `admin.demo.system` | Hệ thống |
| `admin.demo.light` | Sáng |
| `admin.demo.dark` | Tối |
| `admin.demo.data` | Có dữ liệu |
| `admin.demo.loading` | Đang tải |
| `admin.demo.empty` | Chưa có dữ liệu |
| `admin.demo.filtered` | Tìm và lọc không ra |
| `admin.demo.error` | Lỗi tải |
| `admin.demo.denied` | Thiếu quyền |
| `admin.demo.unavailable` | Ứng dụng đã tắt |
| `admin.demo.no_modules` | Chưa bật ứng dụng |
| `admin.demo.missing` | Không tìm thấy |
| `admin.demo.offline` | Lỗi khi lưu hoặc chuyển |
| `admin.demo.session` | Hết phiên khi lưu |
| `admin.demo.duplicate` | Giá trị trùng |
| `admin.demo.reference_unavailable` | Bản ghi lỗi chưa mở được |
| `admin.demo.pick_denied` | Thiếu quyền chọn liên kết |
| `admin.demo.choice_gone` | Lựa chọn đã mất |
| `admin.demo.left` | Người đã rời |
| `admin.demo.undo_blocked` | Hoàn tác còn liên kết |
| `admin.demo.workspace` | Doanh nghiệp Mộc An |
| `admin.demo.records` | Liên hệ |
| `admin.demo.items` | Công việc |
| `admin.demo.name` | Tên |
| `admin.demo.phone` | Số điện thoại |
| `admin.demo.email` | Email |
| `admin.demo.note` | Ghi chú |
| `admin.demo.information` | Thông tin chính |
| `admin.demo.assignment` | Liên kết và phân công |
| `admin.demo.date` | Ngày hẹn |
| `admin.demo.datetime` | Lần cập nhật |
| `admin.demo.status` | Trạng thái |
| `admin.demo.person` | Người phụ trách |
| `admin.demo.link` | Liên hệ liên kết |
| `admin.demo.todo` | Chưa làm |
| `admin.demo.doing` | Đang làm |
| `admin.demo.done` | Đã xong |
| `admin.demo.overdue` | Quá hạn |
| `admin.demo.other` | Màn lõi dùng mẫu đã duyệt C01, C03 và C06. Mở Liên hệ hoặc Công việc để thử admin tự sinh. |
| `admin.demo.no_modules_body` | Chưa có ứng dụng đang bật. Vào Ứng dụng để bắt đầu. |
| `admin.demo.signs` | Ước lượng tổng đơn hàng, Ỷ, ỹ |

Bổ sung khi soát trước C16-S06 đến S09 (25/12/2026, `flows/C05.md` mục "Soát trước C16-S06 đến S09"): `admin.option_search` là ô tìm trong lớp chọn nhiều của Multi-select (Relation giữ `admin.search`); `admin.field_moved`, `admin.field_move_error` là toast sau Chuyển lên/Chuyển xuống ở trang Trường dữ liệu (admin điền `{name}`, `{n}` từ danh sách đang hiện, không lấy từ lời từ chối); `admin.custom_too_large` cho mã `platform.custom_field.too_large`. `admin.multi_max` hiện dưới ô tìm khi Multi-select hoặc Relation nhiều đã đủ số mục tối đa (C1, duyệt 25/12/2026); admin điền `{max}` từ cấu hình trường, không lấy từ lời từ chối.

Mã từ chối của lõi cho giá trị trường tự thêm (ADR-021 §4, ADR-025) dùng khoá có sẵn, không thêm khoá trùng chữ:

| Mã từ chối | Dùng khoá |
|---|---|
| Mã `platform.custom_field.relation_unavailable` (C16-S07 ca 5) | `admin.choice_gone`, hiện tại ô, mở lại lớp chọn được |
| Mã `platform.custom_field.invalid_<kiểu>` khi máy chủ từ chối (C16-S06) | Câu admin kiểm trước khi gửi cho cùng kiểu: `admin.invalid_number`, `admin.invalid_whole`, `admin.invalid_decimals`, `admin.invalid_money`, `admin.invalid_link`, `admin.invalid_email`, `admin.invalid_long`; Select, Multi-select, Rating, Relation dùng `admin.choice_gone`; kiểu khác dùng câu chung của ô (ADR-019 §8.1) |
| Mã `platform.custom_field.too_large` | `admin.custom_too_large` |

Bổ sung #340 (27/12/2026, form trường C16, `flows/C05.md` T20, T21). `admin.options_duplicate` hiện dưới dòng lựa chọn trùng thứ hai (không phân biệt hoa thường), thay khoá tạm `admin.field_save_error`. `admin.field_kind_search` là chữ gợi ý trong ô tìm của danh sách 14 kiểu, thay `admin.field_kind_choose` (chữ đó vẫn là tiêu đề bước chọn kiểu). `admin.decimals_locked` là câu khoá dưới "Số chữ số thập phân" ở form sửa trường Number, cùng chỗ với `admin.kind_locked`.

| Khoá | Chữ |
|---|---|
| `admin.options_duplicate` | Hai lựa chọn đang trùng tên. Đổi tên một lựa chọn. |
| `admin.field_kind_search` | Tìm kiểu dữ liệu |
| `admin.decimals_locked` | Số chữ số thập phân không đổi được sau khi tạo. Cần số khác thì tạo trường mới. |

## K01 · Quản lý bán hàng: luồng và màn mới (`sales.*`, `orders.*`, `inventory.*`, `purchasing.*`, `cashbook.*`, `catalog.*`)

Chữ cho các màn mới của luồng K01 (`flows/K01.md`, issue #275). Nhãn trường của danh sách, bộ lọc còn lại, lỗi từng lệnh và quyền do khoá chữ K01 (#276) bổ sung vào mục này; giữ đúng khoá đã có ở đây. Không dùng `·` nối chữ (KV10). Khoá `k01.demo.*` chỉ cho khung xem thử.

| Khoá | Chữ |
|---|---|
| `kits.sales.name` | Quản lý bán hàng |
| `kits.sales.summary` | Ghi đơn, giữ hàng, nhập hàng và thu chi cho shop nhỏ. |
| `catalog.module.label` | Sản phẩm |
| `inventory.module.label` | Kho |
| `orders.module.label` | Đơn hàng |
| `purchasing.module.label` | Nhập hàng |
| `cashbook.module.label` | Thu chi |
| `catalog.variant_name` | {product} ({values}) |
| `catalog.field.sku` | Mã hàng (SKU) |
| `catalog.field.price` | Giá bán |
| `catalog.field.cost` | Giá vốn |
| `catalog.status.stopped` | Ngừng bán |
| `sales.overview.period` | Khoảng thời gian |
| `sales.overview.period.today` | Hôm nay |
| `sales.overview.period.week` | 7 ngày |
| `sales.overview.period.month` | Tháng này |
| `sales.overview.sales` | Bán hàng |
| `sales.overview.revenue` | Doanh thu |
| `sales.overview.revenue_hint` | Tổng tiền đơn hoàn thành, đã trừ giá trị hàng trả. |
| `sales.overview.orders_done` | Đơn hoàn thành |
| `sales.overview.collected` | Tiền đã thu |
| `sales.overview.todo` | Cần xử lý |
| `sales.overview.money` | Tiền |
| `sales.overview.cash` | Tồn quỹ tiền mặt |
| `sales.overview.bank` | Tồn quỹ chuyển khoản |
| `sales.overview.supplier_debt` | Còn nợ nhà cung cấp |
| `sales.overview.open` | Mở danh sách {name}: {count} |
| `sales.overview.as_of` | Số liệu lúc {time} ngày {date} |
| `sales.overview.empty` | Chưa có đơn nào. Tạo đơn đầu tiên, số liệu sẽ hiện ở đây. |
| `sales.overview.load_error` | Chưa tải được số liệu. Kiểm tra kết nối rồi thử lại. |
| `orders.view.pending` | Chờ xác nhận |
| `orders.view.shipping` | Đang giao |
| `orders.view.bounced` | Hoàn về |
| `orders.view.unpaid` | Chưa thu đủ |
| `inventory.view.low` | Sắp hết |
| `inventory.view.out` | Hết hàng |
| `purchasing.view.draft` | Nháp |
| `purchasing.view.owing` | Còn nợ |
| `orders.create` | Tạo đơn |
| `orders.counter` | Bán tại quầy |
| `orders.new_title` | Đơn mới |
| `orders.code_on_save` | Mã cấp khi lưu |
| `orders.view.customers` | Khách đã mua |
| `orders.customers.orders_count` | Số đơn |
| `orders.customers.total_spent` | Tổng mua |
| `orders.customers.last_order` | Lần mua gần nhất |
| `orders.edit_title` | Sửa đơn {code} |
| `orders.save` | Lưu đơn |
| `orders.mode` | Cách bán |
| `orders.mode.delivery` | Giao hàng |
| `orders.mode.counter` | Tại quầy |
| `orders.field.code` | Mã đơn |
| `orders.search` | Tìm theo mã đơn, mã vận đơn, tên hoặc số điện thoại |
| `orders.field.channel` | Kênh bán |
| `orders.channel.counter` | Tại quầy |
| `orders.channel.facebook` | Facebook |
| `orders.channel.zalo` | Zalo |
| `orders.channel.shopee` | Shopee |
| `orders.channel.tiktok` | TikTok |
| `orders.channel.website` | Website |
| `orders.channel.phone` | Điện thoại |
| `orders.channel.other` | Khác |
| `orders.field.customer` | Khách |
| `orders.walk_in` | Khách lẻ |
| `orders.buyer.walk_in` | Khách lẻ |
| `orders.pick_customer` | Chọn khách |
| `orders.search_customer` | Tìm theo tên hoặc số điện thoại |
| `orders.field.recipient` | Người nhận |
| `orders.field.recipient_phone` | Số điện thoại người nhận |
| `orders.field.address` | Địa chỉ giao |
| `orders.address_hint` | Ghi đủ số nhà, đường, phường hoặc xã, tỉnh. Tối đa 500 ký tự. |
| `orders.create_contact` | Lưu người nhận thành liên hệ mới |
| `orders.create_contact_hint` | Số đã là của một liên hệ thì đơn gắn vào liên hệ đó, không tạo thêm. |
| `orders.contact_exists` | Số này đang là của liên hệ {name}. Đơn sẽ gắn với liên hệ đó. |
| `orders.block.lines` | Hàng |
| `orders.block.customer` | Khách và giao hàng |
| `orders.block.money` | Tiền |
| `orders.block.payments` | Các lần thu, hoàn tiền |
| `orders.block.returns` | Phiếu trả |
| `orders.block.history` | Lịch sử |
| `orders.payments_empty` | Chưa thu lần nào. |
| `orders.block.more` | Ghi chú, người phụ trách |
| `orders.add_item` | Thêm hàng |
| `orders.pick_items` | Chọn hàng |
| `orders.search_items` | Tìm theo tên, mã hàng hoặc mã vạch |
| `orders.available` | Có thể bán {n} |
| `orders.untracked` | Không theo dõi tồn |
| `orders.backorder` | Cho đặt khi hết hàng |
| `orders.picked` | Đã chọn {n} |
| `orders.pick_submit` | Thêm {n} món vào đơn |
| `orders.pick_none` | Chạm vào một món để chọn. Chạm lần nữa để thêm số lượng. |
| `orders.line.qty` | Số lượng |
| `orders.line.price` | Đơn giá |
| `orders.line.amount` | Thành tiền |
| `orders.line.math` | {qty} × {price} |
| `orders.line.decrease` | Bớt một {name} |
| `orders.line.increase` | Thêm một {name} |
| `orders.line.remove` | Bỏ {name} khỏi đơn |
| `orders.line.edit_price` | Sửa đơn giá {name} |
| `orders.line.list_price` | Giá bán {price} |
| `orders.line.held` | Đang giữ {n} |
| `orders.line.short` | Không đủ hàng: có thể bán {n} |
| `orders.lines_empty` | Đơn chưa có hàng. Bấm Thêm hàng để chọn. |
| `orders.field.subtotal` | Tiền hàng |
| `orders.field.discount` | Giảm giá |
| `orders.discount_unit` | Giảm theo |
| `orders.discount.amount` | Số tiền |
| `orders.discount.percent` | Phần trăm |
| `orders.discount_note` | Giảm {percent}%, làm tròn xuống: {amount} |
| `orders.field.shipping_fee` | Phí giao thu khách |
| `orders.field.total` | Tổng tiền |
| `orders.field.paid` | Đã thu |
| `orders.field.refunded` | Đã hoàn |
| `orders.field.due` | Còn phải thu |
| `orders.overpaid` | Thu thừa {amount} |
| `orders.field.assignee` | Người phụ trách |
| `orders.field.note` | Ghi chú |
| `orders.field.status` | Trạng thái đơn |
| `orders.field.payment` | Thanh toán |
| `orders.field.placed_at` | Thời điểm đặt |
| `orders.status.new` | Mới |
| `orders.status.confirmed` | Đã xác nhận |
| `orders.status.shipping` | Đang giao |
| `orders.status.completed` | Hoàn thành |
| `orders.status.bounced` | Hoàn về |
| `orders.status.cancelled` | Đã huỷ |
| `orders.payment.unpaid` | Chưa thanh toán |
| `orders.payment.partial` | Thanh toán một phần |
| `orders.payment.paid` | Đã thanh toán |
| `orders.payment.refunded` | Đã hoàn tiền |
| `orders.has_return` | Có trả hàng |
| `orders.pay.title` | Thu tiền |
| `orders.pay.cash_given` | Khách đưa |
| `orders.pay.received` | Số tiền nhận |
| `orders.pay.exact` | Vừa đủ |
| `orders.pay.change` | Trả lại khách |
| `orders.pay.short` | Khách còn nợ {amount}. Đơn vẫn hoàn thành và nằm trong Chưa thu đủ. |
| `orders.submit_counter` | Thu {amount} và xong đơn |
| `orders.cmd.confirm` | Xác nhận đơn |
| `orders.cmd.unconfirm` | Bỏ xác nhận |
| `orders.cmd.ship` | Giao đi |
| `orders.cmd.pickup` | Khách nhận tại chỗ |
| `orders.cmd.delivered` | Giao thành công |
| `orders.cmd.bounced` | Giao không thành công |
| `orders.cmd.reship` | Giao lại |
| `orders.cmd.collect` | Thu tiền |
| `orders.cmd.edit` | Sửa đơn |
| `orders.cmd.return` | Trả hàng |
| `orders.cmd.refund` | Hoàn tiền |
| `orders.cmd.cancel` | Huỷ đơn |
| `orders.more` | Việc khác với đơn {code} |
| `orders.done.created` | Đã tạo đơn {code} |
| `orders.done.saved` | Đã lưu đơn {code} |
| `orders.done.counter` | Đã bán xong đơn {code} |
| `orders.done.change` | Trả lại khách {amount}. |
| `orders.done.confirm` | Đã xác nhận đơn {code} |
| `orders.done.confirm_body` | Đang giữ {n} món cho đơn này. |
| `orders.done.unconfirm` | Đã bỏ xác nhận đơn {code}. Hàng giữ đã được nhả. |
| `orders.done.ship` | Đã giao đi đơn {code} |
| `orders.done.pickup` | Đơn {code} đã hoàn thành |
| `orders.done.delivered` | Đơn {code} đã giao thành công |
| `orders.done.bounced` | Đơn {code} hoàn về. Hàng đã về kho. |
| `orders.done.reship` | Đã giao lại đơn {code} |
| `orders.done.collect` | Đã thu {amount} cho đơn {code} |
| `orders.done.collect_saved` | Đã ghi khoản thu cho đơn {code} |
| `orders.done.cancel` | Đã huỷ đơn {code} |
| `orders.done.cancel_paid` | Đơn đã thu {amount}. Chủ hoàn tiền cho khách bằng Hoàn tiền trên đơn. |
| `orders.done.refund` | Đã hoàn {amount} cho đơn {code} |
| `orders.done.refund_saved` | Đã ghi khoản hoàn tiền cho đơn {code} |
| `orders.ship.title` | Giao đơn {code} |
| `orders.field.carrier` | Hãng giao |
| `orders.carrier.self` | Tự giao |
| `orders.carrier.ghn` | GHN |
| `orders.carrier.ghtk` | GHTK |
| `orders.carrier.vtp` | Viettel Post |
| `orders.carrier.jt` | J&T |
| `orders.carrier.ahamove` | Ahamove |
| `orders.carrier.other` | Khác |
| `orders.field.tracking` | Mã vận đơn |
| `orders.tracking_hint` | Không bắt buộc khi tự giao. |
| `orders.field.cod` | Tiền thu hộ (COD) |
| `orders.cod_hint` | Mặc định là số còn phải thu. Từ 0 ₫ đến {max}. |
| `orders.field.carrier_fee` | Phí trả hãng giao |
| `orders.carrier_fee_hint` | Chỉ để biết chi phí, không tự ghi vào sổ quỹ. |
| `orders.collect.title` | Thu tiền đơn {code} |
| `orders.collect.submit` | Thu {amount} |
| `orders.cancel.title` | Huỷ đơn {code}? |
| `orders.cancel.body` | Đơn chuyển sang Đã huỷ và không mở lại được. Hàng đang giữ được nhả cho đơn khác. |
| `orders.cancel.body_paid` | Đơn chuyển sang Đã huỷ và không mở lại được. Hàng đang giữ được nhả cho đơn khác. Đơn đã thu tiền nên sau khi huỷ, Chủ hoàn tiền cho khách bằng Hoàn tiền trên đơn. |
| `orders.field.cancel_reason` | Lý do huỷ |
| `orders.cancel_reason.customer` | Khách huỷ |
| `orders.cancel_reason.out_of_stock` | Hết hàng |
| `orders.cancel_reason.unreachable` | Không liên lạc được |
| `orders.cancel_reason.other` | Khác |
| `orders.cancel.paid_note` | Đơn đã thu {amount}. Huỷ xong, Chủ hoàn tiền cho khách bằng Hoàn tiền trên đơn. |
| `orders.refund.title` | Hoàn tiền đơn {code} |
| `orders.refund.submit` | Hoàn {amount} |
| `orders.refund.hint` | Tối đa {max}, là số đã thu còn lại của đơn. |
| `orders.return.title` | Trả hàng đơn {code} |
| `orders.return.unit_price` | Đơn giá {price} |
| `orders.return.bought` | Đã mua {bought}, đã trả {returned} |
| `orders.return.qty` | Số lượng trả của {name} |
| `orders.return.restock` | Hàng trả về |
| `orders.return.restock_yes` | Nhập lại kho |
| `orders.return.restock_no` | Không nhập, hàng hỏng |
| `orders.return.reason` | Lý do trả |
| `orders.return_reason.defect` | Lỗi hàng |
| `orders.return_reason.wrong` | Sai mẫu, size |
| `orders.return_reason.changed_mind` | Khách đổi ý |
| `orders.return_reason.other` | Khác |
| `orders.return.refund` | Tiền hoàn khách |
| `orders.return.refund_hint` | Tính theo đơn giá: {amount}. Tối đa {max}. Để 0 ₫ nếu đổi hàng hoặc hoàn sau. |
| `orders.return.method` | Hoàn bằng |
| `orders.return.submit` | Lập phiếu trả, hoàn {amount} |
| `orders.return.submit_zero` | Lập phiếu trả |
| `orders.return.done` | Đã lập phiếu trả {code} |
| `orders.return.line` | Trả {qty} {name} |
| `orders.history.created` | {who} tạo đơn |
| `orders.history.confirmed` | {who} xác nhận đơn, giữ {n} món |
| `orders.history.shipped` | {who} giao đi qua {carrier} |
| `orders.history.delivered` | {who} đánh dấu giao thành công |
| `orders.history.bounced` | {who} đánh dấu giao không thành công |
| `orders.history.collected` | {who} thu {amount}, {method} |
| `orders.history.refunded` | {who} hoàn {amount}, {method} |
| `orders.history.returned` | {who} lập phiếu trả {code} |
| `orders.history.cancelled` | {who} huỷ đơn, lý do: {reason} |
| `orders.history.counter` | {who} bán tại quầy |
| `orders.empty` | Chưa có đơn nào |
| `orders.empty_body` | Tạo đơn khi khách nhắn đặt hàng. Khách mua trực tiếp thì dùng Bán tại quầy. |
| `orders.error.out_of_stock` | Chưa xác nhận được đơn {code} vì không đủ hàng |
| `orders.error.out_of_stock_line` | {name}: cần {need}, có thể bán {available} |
| `orders.error.out_of_stock_body` | Đơn vẫn ở trạng thái Mới. Bớt số lượng, đổi món hoặc nhập thêm hàng rồi xác nhận lại. |
| `orders.error.counter_stock` | Chưa bán được vì không đủ hàng. Chưa có đơn hay khoản thu nào được ghi. |
| `orders.error.no_lines` | Thêm ít nhất một món vào đơn. |
| `orders.error.qty` | Số lượng phải là số nguyên lớn hơn 0. |
| `orders.error.price` | Đơn giá không được âm. |
| `orders.error.stopped` | Món này đã ngừng bán. Bỏ món này hoặc chọn món khác. |
| `orders.error.discount_over` | Giảm giá không được lớn hơn tiền hàng. |
| `orders.error.percent` | Nhập phần trăm từ 0 đến 100. |
| `orders.error.fee` | Phí giao không được âm. |
| `orders.error.address_long` | Địa chỉ không được quá 500 ký tự. |
| `orders.error.invalid_phone` | Nhập số di động 10 số hoặc số cố định 11 số bắt đầu bằng 02. |
| `orders.error.recipient_name_long` | Tên người nhận không được quá 200 ký tự. |
| `orders.error.ship_missing` | Đơn còn thiếu người nhận, số điện thoại hoặc địa chỉ. Sửa đơn để điền, hoặc chọn Khách nhận tại chỗ nếu khách lấy ở shop. |
| `orders.error.pay_over` | Số tiền vượt số còn phải thu của đơn. Xem Còn phải thu ở khối Tiền. |
| `orders.error.amount` | Nhập số tiền lớn hơn 0, theo đồng. |
| `orders.error.future_date` | Ngày không được sau hôm nay. |
| `orders.error.reason_note` | Ghi rõ lý do khi chọn Khác. |
| `orders.error.return_qty` | Số lượng trả vượt số còn trả được của món này. |
| `orders.error.return_none` | Chọn ít nhất một món để trả. |
| `orders.error.refund_over` | Tiền hoàn không được lớn hơn số đã thu còn lại của đơn. Xem Đã thu ở khối Tiền. |
| `orders.error.offline` | Chưa gửi được. Nội dung bạn nhập vẫn còn. Kiểm tra kết nối rồi bấm lại, Kitbase không ghi trùng. |
| `orders.error.undo_conflict` | Chưa hoàn tác được vì đơn {code} đã chuyển sang {status}. |
| `inventory.field.variant` | Hàng |
| `inventory.field.on_hand` | Tồn thực |
| `inventory.field.reserved` | Đang giữ |
| `inventory.field.available` | Có thể bán |
| `inventory.available_short` | có thể bán |
| `inventory.row_sub` | Tồn thực {on}, đang giữ {res} |
| `inventory.on_hand_hint` | Hàng đang nằm trong kho. |
| `inventory.reserved_hint` | Đã xác nhận cho đơn, chưa giao đi. |
| `inventory.available_hint` | Tồn thực trừ đang giữ. Số còn nhận đơn được. |
| `inventory.threshold` | Ngưỡng sắp hết: {n} |
| `inventory.low` | Sắp hết |
| `inventory.out` | Hết hàng |
| `inventory.ledger` | Sổ biến động tồn |
| `inventory.ledger_after` | Tồn sau {n} |
| `inventory.ledger_reserved` | Đang giữ {n} |
| `inventory.reason.opening` | Tồn ban đầu |
| `inventory.reason.receipt` | Nhập hàng |
| `inventory.reason.receipt_cancel` | Huỷ phiếu nhập |
| `inventory.reason.reserve` | Giữ cho đơn |
| `inventory.reason.release` | Nhả giữ |
| `inventory.reason.ship` | Xuất giao đơn |
| `inventory.reason.counter` | Bán tại quầy |
| `inventory.reason.bounced` | Hàng giao không thành công về kho |
| `inventory.reason.customer_return` | Khách trả hàng |
| `inventory.reason.stocktake` | Kiểm kho |
| `inventory.reason.damaged` | Hàng hỏng |
| `inventory.reason.lost` | Hàng mất |
| `inventory.reason.internal` | Tặng, dùng nội bộ |
| `inventory.reason.other` | Khác |
| `inventory.adjust` | Điều chỉnh tồn |
| `inventory.adjust.title` | Điều chỉnh tồn {name} |
| `inventory.adjust.mode` | Cách điều chỉnh |
| `inventory.adjust.count` | Đặt theo số đếm |
| `inventory.adjust.delta` | Cộng hoặc trừ |
| `inventory.adjust.current` | Tồn thực hiện tại: {n} |
| `inventory.adjust.counted` | Số đếm thực tế |
| `inventory.adjust.delta_field` | Số thay đổi |
| `inventory.adjust.delta_hint` | Ví dụ −2 khi hỏng 2 món, 1 khi tìm thấy thêm 1 món. |
| `inventory.adjust.diff` | Chênh lệch: {n} |
| `inventory.adjust.no_diff` | Số đếm bằng tồn thực hiện tại, không có chênh lệch để ghi. |
| `inventory.adjust.below_reserved` | Đang giữ {reserved} món cho đơn, nhiều hơn số đếm. Có thể bán sẽ thành {available}. |
| `inventory.adjust.reason` | Lý do |
| `inventory.adjust.note` | Ghi chú |
| `inventory.adjust.submit` | Lưu điều chỉnh |
| `inventory.adjust.done` | Đã điều chỉnh {name}: {change}, tồn thực còn {n} |
| `inventory.adjust.error_count` | Nhập số nguyên từ 0 trở lên. |
| `inventory.adjust.error_delta` | Nhập số nguyên khác 0, ví dụ −2 hoặc 3. |
| `inventory.count` | Kiểm kho |
| `inventory.count.title` | Kiểm kho {name} |
| `inventory.count.submit` | Lưu số đếm |
| `inventory.count.done` | Đã lưu số đếm {name} |
| `inventory.delta.title` | Cộng hoặc trừ tồn {name} |
| `inventory.delta.done` | Đã ghi thay đổi tồn {name} |
| `inventory.opening.done_saved` | Đã nhập tồn đầu {name} |
| `inventory.empty` | Chưa có hàng nào theo dõi tồn |
| `inventory.empty_body` | Thêm sản phẩm ở Sản phẩm, tồn của từng biến thể sẽ hiện ở đây. |
| `purchasing.create` | Lập phiếu nhập |
| `purchasing.search` | Tìm theo mã phiếu hoặc nhà cung cấp |
| `purchasing.new_title` | Phiếu nhập mới |
| `purchasing.field.code` | Mã phiếu |
| `purchasing.field.supplier` | Nhà cung cấp |
| `purchasing.no_supplier` | Mua lẻ, không có nhà cung cấp |
| `purchasing.pick_supplier` | Chọn nhà cung cấp |
| `purchasing.field.date` | Ngày nhập |
| `purchasing.field.status` | Trạng thái |
| `purchasing.field.total` | Tổng tiền hàng |
| `purchasing.field.paid` | Đã trả |
| `purchasing.field.owing` | Còn nợ |
| `purchasing.owing_text` | Còn nợ {amount} |
| `purchasing.field.note` | Ghi chú |
| `purchasing.status.draft` | Nháp |
| `purchasing.status.received` | Đã nhập |
| `purchasing.status.cancelled` | Đã huỷ |
| `purchasing.line.cost` | Giá nhập |
| `purchasing.line.cost_now` | Giá vốn hiện tại {cost} |
| `purchasing.line.remove` | Bỏ {name} khỏi phiếu |
| `purchasing.lines_empty` | Phiếu chưa có hàng. Bấm Thêm hàng để chọn. |
| `purchasing.pick_submit` | Thêm {n} món vào phiếu |
| `purchasing.prepay` | Trả trước |
| `purchasing.prepay_hint` | Không bắt buộc. Trả sau được ở phiếu. |
| `purchasing.receive` | Nhập kho |
| `purchasing.save_draft` | Lưu nháp |
| `purchasing.done.draft` | Đã lưu nháp phiếu {code} |
| `purchasing.done.receive` | Đã nhập kho phiếu {code} |
| `purchasing.done.receive_body` | Tồn tăng {n} món, giá vốn đổi theo giá nhập. |
| `purchasing.cmd.pay` | Trả tiền |
| `purchasing.cmd.cancel` | Huỷ phiếu |
| `purchasing.more` | Việc khác với phiếu {code} |
| `purchasing.pay.title` | Trả tiền phiếu {code} |
| `purchasing.pay.submit` | Trả {amount} |
| `purchasing.done.pay` | Đã trả {amount} cho phiếu {code} |
| `purchasing.cancel.title` | Huỷ phiếu nhập {code}? |
| `purchasing.cancel.body` | Tồn giảm lại đúng số đã nhập, giá vốn giữ nguyên. Hàng đã bán bớt thì có thể bán sẽ âm; xem ở Kho, mục Hết hàng. |
| `purchasing.cancel.draft_body` | Phiếu nháp chưa đổi tồn. Huỷ xong vẫn xem lại được phiếu. |
| `purchasing.cancel.blocked` | Phiếu đã trả {amount} cho nhà cung cấp nên chưa huỷ được. Hoàn tác các lần trả, hoặc ghi thu lại số đã trả, rồi huỷ phiếu. |
| `purchasing.done.cancel` | Đã huỷ phiếu nhập {code} |
| `purchasing.block.payments` | Các lần trả tiền |
| `purchasing.payments_empty` | Chưa trả lần nào. |
| `purchasing.error.no_lines` | Thêm ít nhất một món vào phiếu. |
| `purchasing.error.pay_over` | Số tiền vượt số còn nợ của phiếu. Xem Còn nợ trên phiếu nhập. |
| `purchasing.error.prepay_over` | Trả trước không được lớn hơn tổng tiền hàng của phiếu. |
| `purchasing.empty` | Chưa có phiếu nhập nào |
| `purchasing.empty_body` | Lập phiếu nhập khi hàng về để tồn và giá vốn luôn đúng. |
| `cashbook.title` | Thu chi |
| `cashbook.create` | Ghi thu chi |
| `cashbook.new_title` | Ghi khoản thu chi |
| `cashbook.balance` | Tồn quỹ |
| `cashbook.method.cash` | Tiền mặt |
| `cashbook.method.bank` | Chuyển khoản |
| `cashbook.opening_line` | Số dư đầu: tiền mặt {cash}, chuyển khoản {bank} |
| `cashbook.opening.title` | Khai số dư đầu |
| `cashbook.opening.body` | Nhập số tiền đang có lúc bắt đầu dùng sổ quỹ. Chỉ khai một lần; sau đó tồn quỹ tự tính từ các khoản thu chi. |
| `cashbook.opening.cash` | Tiền mặt đang có |
| `cashbook.opening.bank` | Tiền trong tài khoản |
| `cashbook.opening.submit` | Lưu số dư đầu |
| `cashbook.opening.done` | Đã lưu số dư đầu |
| `cashbook.period_in` | Tổng thu |
| `cashbook.period_out` | Tổng chi |
| `cashbook.field.code` | Mã |
| `cashbook.field.date` | Ngày |
| `cashbook.field.type` | Loại |
| `cashbook.type.in` | Thu |
| `cashbook.type.out` | Chi |
| `cashbook.field.category` | Hạng mục |
| `cashbook.field.method` | Phương thức |
| `cashbook.field.amount` | Số tiền |
| `cashbook.field.ref` | Gắn với |
| `cashbook.field.party_in` | Người nộp |
| `cashbook.field.party_out` | Người nhận |
| `cashbook.field.note` | Ghi chú |
| `cashbook.category.order` | Thu tiền đơn |
| `cashbook.category.other_in` | Thu khác |
| `cashbook.category.refund` | Hoàn tiền khách |
| `cashbook.category.supplier` | Trả nhà cung cấp |
| `cashbook.category.shipping` | Phí giao hàng |
| `cashbook.category.ads` | Quảng cáo |
| `cashbook.category.salary` | Lương |
| `cashbook.category.rent` | Mặt bằng |
| `cashbook.category.other_out` | Chi khác |
| `cashbook.submit_in` | Ghi khoản thu |
| `cashbook.submit_out` | Ghi khoản chi |
| `cashbook.edit_title` | Sửa khoản {code} |
| `cashbook.save` | Lưu khoản {code} |
| `cashbook.done` | Đã ghi {code}: {amount} |
| `cashbook.done_saved` | Đã lưu {code} |
| `cashbook.linked_note` | Khoản này gắn với {ref}. Sửa hoặc hoàn tác ở chứng từ đó. |
| `cashbook.open_ref` | Mở {ref} |
| `cashbook.empty` | Chưa có khoản thu chi nào trong khoảng này. |
| `k01.demo.title` | K01: Quản lý bán hàng (đề xuất #275) |
| `k01.demo.screen` | Màn xem thử |
| `k01.demo.s.overview` | Tổng quan |
| `k01.demo.s.orders` | Đơn hàng |
| `k01.demo.s.create` | Tạo đơn |
| `k01.demo.s.counter` | Bán tại quầy |
| `k01.demo.s.order` | Chi tiết đơn |
| `k01.demo.s.return` | Trả hàng |
| `k01.demo.s.stock` | Tồn kho |
| `k01.demo.s.variant` | Tồn một biến thể |
| `k01.demo.s.receipts` | Phiếu nhập |
| `k01.demo.s.receipt_new` | Phiếu nhập mới |
| `k01.demo.s.receipt` | Chi tiết phiếu nhập |
| `k01.demo.s.cashbook` | Sổ quỹ |
| `k01.demo.out_of_stock` | Không đủ hàng khi xác nhận |
| `k01.demo.no_opening` | Sổ quỹ chưa khai số dư |
| `k01.demo.undo_conflict` | Hoàn tác khi đơn đã đi tiếp |
| `k01.demo.owner` | Chủ (Lan) |
| `k01.demo.staff` | Nhân viên (Hoa) |
| `k01.demo.workspace` | Tiệm Lan |
| `k01.demo.c05` | Màn này theo mẫu C05 đã duyệt (bảng, xem nhanh, sửa trên ô, form). Mở C05-twenty-demo.html để thử. |

### K01 · Khoá chữ bổ sung (#276)

Bổ sung cho 18 story K01 và P1 đến P4. Khoá ở bảng trên giữ nguyên. Chỗ cùng chữ đã có khoá thì dùng khoá có sẵn, xem bảng "Dùng khoá có sẵn" cuối mục. Tên khoá quyền `permissions.*` theo manifest do Dev đặt (ADR-026 §7): đổi tên khoá quyền thì đổi khoá chữ cùng PR.

Lõi P1 đến P4 (`admin.*`, chữ chung cho module khác dùng lại, không nhắc K01):

| Khoá | Chữ |
|---|---|
| `admin.invalid_int` | Nhập số nguyên, chỉ gồm chữ số, ví dụ 1.096. |
| `admin.derived_hint` | Số này tự tính, không sửa trực tiếp. |
| `admin.lines_min` | Thêm ít nhất {min} dòng. |
| `admin.lines_max` | Tối đa {max} dòng. Tách phần còn lại sang một chứng từ khác. |
| `admin.line_title` | Dòng {n} |
| `admin.line_error` | Dòng {n}: {message} |
| `admin.line_add` | Thêm dòng |
| `admin.line_remove` | Bỏ dòng {n} |
| `admin.line_remove_named` | Bỏ {name} |
| `admin.lines_empty` | Chưa có dòng nào. |
| `admin.range` | Khoảng thời gian |
| `admin.range_today` | Hôm nay |
| `admin.range_week` | 7 ngày |
| `admin.range_month` | Tháng này |
| `admin.range_custom` | Chọn khoảng ngày |
| `admin.range_from` | Từ ngày |
| `admin.range_to` | Đến ngày |
| `admin.range_value` | {from} đến {to} |
| `admin.range_since` | Từ {from} |
| `admin.range_until` | Đến {to} |
| `admin.range_invalid` | Từ ngày phải trước hoặc bằng Đến ngày. |
| `admin.figures_as_of` | Số liệu lúc {time} ngày {date} |
| `admin.figures_error` | Chưa tải được số liệu. Kiểm tra kết nối rồi thử lại. |
| `admin.figure_open` | Mở danh sách {name}: {value} |
| `admin.quote_loading` | Đang tính lại tiền… |
| `admin.quote_error` | Chưa tính được tiền. Kiểm tra kết nối. Khi bạn lưu, tiền sẽ được tính lại. |
| `admin.action_conflict` | Chưa làm được vì {name} đã chuyển sang {status}. Tải lại trang rồi thử lại. |
| `admin.action_denied` | Bạn chưa có quyền làm việc này. Nhờ Chủ cấp quyền. |
| `admin.parent_done` | Đã lưu vào {parent} |
| `admin.parent_back` | Về {parent} |
| `admin.board_reverted` | Chưa chuyển {name}. Thẻ về lại cột {status}. |

Chung cho K01 (`sales.*`):

| Khoá | Chữ |
|---|---|
| `sales.overview.title` | Tổng quan bán hàng |
| `sales.overview.todo_zero` | Không có việc cần xử lý. |
| `sales.ref.order` | đơn hàng |
| `sales.ref.receipt` | phiếu nhập |
| `sales.ref.ledger` | sổ biến động tồn |
| `sales.ref.return` | phiếu trả |
| `sales.ref.cashbook` | khoản thu chi |
| `catalog.module.summary` | Sản phẩm, giá bán, giá vốn, nhóm hàng và biến thể theo màu, size. |
| `inventory.module.summary` | Tồn thực, đang giữ, có thể bán của từng loại hàng, kèm sổ biến động. |
| `orders.module.summary` | Ghi đơn, giữ hàng, giao, thu tiền, bán tại quầy và trả hàng. |
| `purchasing.module.summary` | Nhà cung cấp, phiếu nhập hàng và công nợ. |
| `cashbook.module.summary` | Khoản thu chi, tồn quỹ tiền mặt và chuyển khoản. |
| `permissions.catalog.view` | Xem sản phẩm |
| `permissions.catalog.view_cost` | Xem giá vốn |
| `permissions.catalog.edit` | Thêm và sửa sản phẩm |
| `permissions.inventory.view` | Xem tồn kho |
| `permissions.inventory.adjust` | Nhập tồn đầu và điều chỉnh tồn |
| `permissions.orders.view` | Xem đơn hàng |
| `permissions.orders.edit` | Tạo, sửa và xử lý đơn hàng |
| `permissions.orders.refund` | Trả hàng và hoàn tiền |
| `permissions.purchasing.view` | Xem phiếu nhập và nhà cung cấp |
| `permissions.purchasing.edit` | Lập phiếu nhập, sửa nhà cung cấp, trả tiền nhà cung cấp |
| `permissions.cashbook.view` | Xem sổ quỹ |
| `permissions.cashbook.edit` | Ghi thu chi khác |
| `kits.sales.config.title` | Cấu hình của bộ |
| `kits.sales.config.order_prefix` | Tiền tố mã đơn |
| `kits.sales.config.return_prefix` | Tiền tố phiếu trả |
| `kits.sales.config.receipt_prefix` | Tiền tố phiếu nhập |
| `kits.sales.config.in_prefix` | Tiền tố phiếu thu |
| `kits.sales.config.out_prefix` | Tiền tố phiếu chi |
| `kits.sales.config.channels` | Kênh bán |
| `kits.sales.config.carriers` | Hãng giao |
| `kits.sales.config.categories` | Hạng mục thu chi |
| `kits.sales.config.low_stock` | Ngưỡng sắp hết mặc định |
| `kits.sales.error.has_kit` | Doanh nghiệp đã cài một bộ ứng dụng nên chưa cài thêm bộ Quản lý bán hàng được. Mỗi doanh nghiệp hiện dùng một bộ. |

Sản phẩm và biến thể, S01 và S02 (`catalog.*`):

| Khoá | Chữ |
|---|---|
| `catalog.product` | Sản phẩm |
| `catalog.category` | Nhóm hàng |
| `catalog.variant` | Biến thể |
| `catalog.search` | Tìm theo tên, mã hàng hoặc mã vạch |
| `catalog.field.name` | Tên sản phẩm |
| `catalog.field.category` | Nhóm hàng |
| `catalog.field.status` | Trạng thái |
| `catalog.field.barcode` | Mã vạch |
| `catalog.field.track_stock` | Theo dõi tồn |
| `catalog.field.backorder` | Cho đặt khi hết hàng |
| `catalog.field.variants` | Biến thể |
| `catalog.field.variant_count` | Số biến thể |
| `catalog.category.name` | Tên nhóm hàng |
| `catalog.category.pick` | Chọn nhóm hàng |
| `catalog.category.create` | Thêm nhóm hàng “{name}” |
| `catalog.status.selling` | Đang bán |
| `catalog.cost_note` | Giá vốn chỉ Chủ xem được. |
| `catalog.empty` | Chưa có sản phẩm nào |
| `catalog.empty_body` | Thêm sản phẩm đầu tiên để ghi giá và theo dõi tồn. |
| `catalog.done.created` | Đã thêm {name} |
| `catalog.done.saved` | Đã lưu {name} |
| `catalog.done.price` | Đã đổi giá {name}: {price} |
| `catalog.done.status` | Đã chuyển {name} sang {status} |
| `catalog.stopped_note` | Ngừng bán: xem được và còn trong đơn cũ, nhưng không chọn được khi tạo đơn mới. |
| `catalog.option.title` | Thuộc tính |
| `catalog.option.name` | Tên thuộc tính |
| `catalog.option.name_hint` | Ví dụ Màu, Size. Tối đa hai thuộc tính. |
| `catalog.option.values` | Giá trị |
| `catalog.option.add` | Thêm thuộc tính |
| `catalog.option.add_value` | Thêm giá trị |
| `catalog.option.remove_value` | Bỏ giá trị {value} |
| `catalog.option.preview` | Sẽ có {total} biến thể: thêm {added}, giữ nguyên {kept}. |
| `catalog.option.first_variant` | Loại hiện có thành {name}, giữ nguyên đơn và tồn cũ. |
| `catalog.done.options` | Đã tạo {n} biến thể cho {name} |
| `catalog.variant.remove` | Xoá biến thể {name} |
| `catalog.variant.in_use` | Biến thể đã có đơn, phiếu nhập hoặc biến động tồn nên không xoá được. Giữ lại và chuyển sang Ngừng bán. |
| `catalog.error.name_required` | Nhập tên sản phẩm. |
| `catalog.error.name_too_long` | Tên sản phẩm không được quá 200 ký tự. |
| `catalog.error.price_required` | Nhập giá bán, theo đồng. |
| `catalog.error.price_negative` | Giá bán không được âm. |
| `catalog.error.cost_negative` | Giá vốn không được âm. |
| `catalog.error.category_taken` | Đã có nhóm hàng tên {name}. Dùng nhóm đó hoặc đặt tên khác. |
| `catalog.error.category_required` | Nhập tên nhóm hàng. |
| `catalog.error.category_too_long` | Tên nhóm hàng không được quá 200 ký tự. |
| `catalog.error.sku_taken` | Mã hàng này đang là của {name}. Dùng mã khác hoặc để trống. |
| `catalog.error.barcode_taken` | Mã vạch này đang là của {name}. Dùng mã khác hoặc để trống. |
| `catalog.error.option_third` | Chỉ có tối đa hai thuộc tính. |
| `catalog.error.option_name` | Nhập tên thuộc tính. |
| `catalog.error.value_dup` | Có hai giá trị trùng nhau (chữ hoa, chữ thường tính là một). Bỏ bớt một giá trị. |
| `catalog.error.variants_max` | Một sản phẩm có tối đa 100 biến thể. Bớt giá trị hoặc tách thành sản phẩm khác. |

Bổ sung #241 (form Thuộc tính, chờ duyệt; chi tiết ở `flows/K01.md` mục "Sửa thuộc tính"). Hai khoá trên (`catalog.variant.in_use`, `catalog.error.value_dup`) đã bỏ chỗ trống vì lời từ chối của lệnh không mang tên biến thể, giá trị (ADR-019 §4).

| Khoá | Chữ |
|---|---|
| `catalog.option.edit` | Sửa thuộc tính |
| `catalog.option.legend` | Thuộc tính {n} |
| `catalog.option.remove` | Bỏ thuộc tính {n} |
| `catalog.option.value_label` | Giá trị {n} |
| `catalog.option.values_hint` | Gõ dấu phẩy để sang giá trị mới, ví dụ S, M, L. |
| `catalog.option.saved_hint` | Giá trị đã lưu chỉ bỏ được. Muốn đổi chữ thì bỏ rồi thêm giá trị mới. |
| `catalog.option.preview_removed` | Sẽ có {total} biến thể: thêm {added}, giữ nguyên {kept}, xoá {removed}. |
| `catalog.option.preview_single` | Sản phẩm sẽ còn một loại, xoá {removed} biến thể. |
| `catalog.option.save` | Lưu thuộc tính |
| `catalog.done.options_saved` | Đã lưu thuộc tính của {name} |
| `catalog.error.last_variant` | Sản phẩm cần ít nhất một biến thể. Chuyển sản phẩm sang Ngừng bán nếu không bán nữa. |
| `catalog.error.option_dup` | Hai thuộc tính đang trùng tên. Đổi tên một thuộc tính. |
| `catalog.error.option_name_too_long` | Tên thuộc tính không được quá 200 ký tự. |
| `catalog.error.values_required` | Nhập ít nhất một giá trị. |
| `catalog.error.value_too_long` | Giá trị không được quá 200 ký tự. |
| `catalog.error.option_save` | Chưa lưu được thuộc tính. Nội dung bạn nhập vẫn còn. Kiểm tra kết nối rồi bấm Lưu thuộc tính để thử lại. |
| `k01.demo.options_title` | K01-S02: Sửa thuộc tính (đề xuất #241) |
| `k01.demo.options_first` | Thêm lần đầu |
| `k01.demo.options_saved` | Đã có thuộc tính |
| `k01.demo.options_dup` | Giá trị trùng |
| `k01.demo.options_in_use` | Bỏ giá trị đã có đơn |
| `k01.demo.options_max` | Quá 100 biến thể |
| `k01.demo.options_saving` | Đang lưu |
| `k01.demo.options_offline` | Mất mạng khi lưu |
| `k01.demo.product_page` | Trang sản phẩm |

Bổ sung #341 (27/12/2026, QA PR #320). Form Thuộc tính dùng khoá theo Luồng 10 đã duyệt, không thêm khoá: tiêu đề `catalog.option.title` ("Thuộc tính"), nút thêm khối dưới các khối `catalog.option.add` ("Thêm thuộc tính"), nút lưu `catalog.option.save` ("Lưu thuộc tính"), toast `catalog.done.options` (lần đầu) hoặc `catalog.done.options_saved`, banner mất mạng `catalog.error.option_save`. Mục trong "…" của trang sản phẩm là `catalog.option.add` hoặc `catalog.option.edit`. `catalog.variant.remove` là lệnh trong "…" của trang biến thể (Luồng 10, mục Xoá biến thể). Giữ cả sáu khoá này. Trên form Sửa bản ghi của sản phẩm có từ hai biến thể, ô giá bán, giá vốn, mã hàng, mã vạch ẩn đi và thay bằng dòng `catalog.variant_fields_note`; giá và mã sửa ở từng biến thể (`flows/K01.md` Luồng 10, mục Sửa sản phẩm nhiều biến thể). Lời từ chối của lệnh catalog:

| Khoá | Chữ |
|---|---|
| `catalog.variant_fields_note` | Sản phẩm có nhiều biến thể nên giá và mã sửa ở từng biến thể. |
| `catalog.error.product_not_found` | Không tìm thấy sản phẩm. Tải lại danh sách rồi thử lại. |
| `catalog.error.variant_not_found` | Không tìm thấy biến thể. Tải lại sản phẩm rồi thử lại. |
| `catalog.error.nothing_to_update` | Chọn ít nhất một thông tin cần cập nhật. |
| `catalog.error.snapshot_not_found` | Chưa hoàn tác được vì không còn bản lưu của lần sửa đó. Sửa lại trực tiếp nếu cần. |

Tồn kho, S04 và S05 (`inventory.*`):

| Khoá | Chữ |
|---|---|
| `inventory.opening` | Nhập tồn đầu |
| `inventory.opening.title` | Nhập tồn đầu {name} |
| `inventory.opening.hint` | Chỉ nhập một lần. Lần sau dùng Kiểm kho để đặt lại theo số đếm. |
| `inventory.opening.field` | Số lượng tồn đầu |
| `inventory.opening.submit` | Lưu tồn đầu |
| `inventory.opening.done` | Đã nhập tồn đầu {name}: {n} |
| `inventory.opening.suggest` | Biến thể này chưa có tồn. Nhập tồn đầu để bắt đầu theo dõi. |
| `inventory.ledger.when` | Thời gian |
| `inventory.ledger.reason` | Lý do |
| `inventory.ledger.change` | Thay đổi |
| `inventory.ledger.doc` | Chứng từ |
| `inventory.ledger.actor` | Người làm |
| `inventory.ledger_empty` | Chưa có biến động nào. |
| `inventory.ledger_note` | Sổ chỉ ghi thêm, không sửa hay xoá được. Ghi sai thì điều chỉnh bằng một dòng mới. |
| `inventory.error.opening_exists` | Biến thể này đã có tồn đầu. Dùng Kiểm kho để đặt lại theo số đếm. |
| `inventory.error.untracked` | Biến thể này đang không theo dõi tồn. Bật Theo dõi tồn ở sản phẩm trước. |
| `inventory.untracked_note` | Biến thể này không theo dõi tồn nên không có số tồn. |
| `inventory.error.opening_qty` | Nhập số nguyên lớn hơn 0. |
| `inventory.adjust.reason_required` | Chọn lý do điều chỉnh. |
| `inventory.error.insufficient_stock` | Chưa làm được vì không đủ hàng có thể bán. Bớt số lượng, đổi món hoặc nhập thêm hàng rồi thử lại. |
| `inventory.error.later_movement_exists` | Chưa hoàn tác được vì hàng này đã có biến động tồn sau lần đó. Ghi sai thì điều chỉnh tồn bằng một dòng mới. |

Bổ sung #341 (27/12/2026, K01-S04): nhãn cột cho manifest Kho, không có chỗ trống. Khoá có `{n}` ở trên (`inventory.threshold`, `inventory.ledger_after`, `inventory.ledger_reserved`) vẫn dùng cho dòng sổ và trang biến thể như màn đã duyệt. Nhãn giá trị `stock_status` theo dạng khoá enum chung của module `<module>.<cột>.<giá trị>` (như `catalog.status.selling`, `inventory.reason.*`), admin tự tra qua `enumLabelKey`; "Còn hàng" chỉ hiện ở bộ lọc, ô sửa và cột, danh sách và trang biến thể vẫn không gắn nhãn khi đủ hàng như màn đã duyệt. `inventory.low`, `inventory.out` giữ cho picker và dòng hàng như cũ.

| Khoá | Chữ |
|---|---|
| `inventory.field.stock_status` | Tình trạng tồn |
| `inventory.stock_status.ok` | Còn hàng |
| `inventory.stock_status.low` | Sắp hết |
| `inventory.stock_status.out` | Hết hàng |
| `inventory.field.low_threshold` | Ngưỡng sắp hết |
| `inventory.ledger.reserved_change` | Thay đổi đang giữ |
| `inventory.ledger.on_hand_after` | Tồn sau |
| `inventory.ledger.reserved_after` | Đang giữ sau |

Đơn hàng, S06 đến S12 (`orders.*`):

| Khoá | Chữ |
|---|---|
| `orders.error.line_invalid` | Món này không còn chọn được. Tải lại rồi chọn món khác. |
| `orders.error.contact_denied` | Bạn chưa có quyền tạo liên hệ. Bỏ chọn Lưu người nhận thành liên hệ mới, đơn vẫn lưu được. |
| `orders.done.contact` | Đã tạo liên hệ mới cùng đơn. |
| `orders.error.status_locked` | Đơn đã giao đi, hoàn thành hoặc đã huỷ nên không sửa dòng được. |
| `orders.error.cancelled_final` | Đơn đã huỷ không chuyển sang trạng thái khác được. |
| `orders.error.cod` | Tiền thu hộ phải từ 0 ₫ đến tổng tiền đơn. |
| `orders.error.cod_locked` | Đơn đã hoàn thành nên không sửa tiền thu hộ được. |
| `orders.cmd.edit_shipping` | Sửa thông tin giao |
| `orders.done.shipping_saved` | Đã lưu thông tin giao đơn {code} |
| `orders.field.completed_at` | Hoàn thành lúc |
| `orders.field.pay_date` | Ngày thu |
| `orders.field.overpaid` | Thu thừa |
| `orders.error.collect_cancelled` | Đơn đã huỷ nên không ghi thu thêm được. |
| `orders.error.return_not_completed` | Chỉ trả hàng được khi đơn đã hoàn thành. Đơn chưa giao thì huỷ hoặc sửa dòng. |
| `orders.error.refund_unpaid` | Đơn chưa thu đồng nào nên không có gì để hoàn. |
| `orders.customers.empty` | Chưa có khách nào mua xong |
| `orders.customers.empty_body` | Khách xuất hiện ở đây khi có đơn hoàn thành. |
| `orders.customers.row_sub` | {count} đơn, {date} |
| `orders.customers.open` | Mở liên hệ {name} |
| `orders.customers.read_only` | Số này tự tính từ đơn hoàn thành, không sửa được. |
| `orders.customer_block.title` | Mua hàng |
| `orders.customer_block.list` | Đơn của khách |
| `orders.customer_block.empty` | Khách chưa có đơn nào. |

Nhập hàng và nhà cung cấp, S13 đến S15 (`purchasing.*`):

| Khoá | Chữ |
|---|---|
| `purchasing.supplier.title` | Nhà cung cấp |
| `purchasing.supplier.create` | Thêm nhà cung cấp |
| `purchasing.supplier.name` | Tên nhà cung cấp |
| `purchasing.supplier.phone` | Số điện thoại |
| `purchasing.supplier.email` | Email |
| `purchasing.supplier.address` | Địa chỉ |
| `purchasing.supplier.note` | Ghi chú |
| `purchasing.supplier.owing` | Còn nợ |
| `purchasing.supplier.empty` | Chưa có nhà cung cấp nào |
| `purchasing.supplier.empty_body` | Thêm nhà cung cấp để chọn khi lập phiếu nhập và biết còn nợ ai. |
| `purchasing.supplier.done` | Đã lưu nhà cung cấp {name} |
| `purchasing.error.supplier_name` | Nhập tên nhà cung cấp. |
| `purchasing.error.supplier_name_long` | Tên nhà cung cấp không được quá 200 ký tự. |
| `purchasing.block.lines` | Hàng nhập |
| `purchasing.error.cost` | Giá nhập không được âm. |
| `purchasing.error.not_draft` | Phiếu đã nhập hoặc đã huỷ nên không sửa được. Nhập sai thì huỷ phiếu rồi lập phiếu mới. |
| `purchasing.cancel.negative` | Sau khi huỷ, {names} sẽ có thể bán âm vì hàng đã bán bớt. Vẫn huỷ được. |
| `purchasing.error.undo_conflict` | Chưa hoàn tác được vì hàng trên phiếu đã có biến động tồn sau lần nhập này. Dùng Huỷ phiếu. |
| `purchasing.done.receive_paid` | Đã nhập kho phiếu {code} và trả trước {amount} |
| `purchasing.pay.hint` | Tối đa {max}, là số còn nợ của phiếu. |
| `purchasing.error.pay_status` | Chỉ trả tiền được cho phiếu đã nhập. Phiếu nháp hoặc đã huỷ thì chưa. |

Thu chi, S16 (`cashbook.*`):

| Khoá | Chữ |
|---|---|
| `cashbook.field.from` | Từ ngày |
| `cashbook.field.to` | Đến ngày |
| `cashbook.period.custom` | Chọn khoảng ngày |
| `cashbook.error.opening_exists` | Sổ quỹ đã có số dư đầu. Muốn đổi thì hoàn tác lần khai hoặc ghi thêm khoản thu chi. |
| `cashbook.error.opening_negative` | Số dư không được âm. |
| `cashbook.error.category` | Chọn hạng mục trong danh sách. |
| `cashbook.error.linked` | Khoản này gắn với {ref} nên không sửa hay xoá ở đây được. Mở {ref} để xử lý. |

Bổ sung khi soát trước K01-S11 đến S18 (`flows/K01.md` mục "Soát trước S11 đến S18") và #298. Khoá `<module>.<cột>.<giá trị>` là nhãn enum, admin tự tra theo tên cột (`enumLabelKey`), nên cột trong bảng phải đặt đúng tên ghi ở đây.

| Khoá | Chữ |
|---|---|
| `orders.method.cash` | Tiền mặt |
| `orders.method.bank` | Chuyển khoản |
| `orders.error.order_not_found` | Không tìm thấy đơn. Tải lại danh sách rồi thử lại. |
| `orders.field.settlement` | Tình trạng thu tiền |
| `orders.settlement.owing` | Chưa thu đủ |
| `orders.settlement.refund_due` | Cần hoàn tiền |
| `orders.settlement.settled` | Đã đủ |
| `orders.field.returned` | Giá trị hàng trả |
| `orders.error.transfer_over` | Số tiền chuyển khoản không được lớn hơn tổng tiền. |
| `orders.error.refund_over_due` | Chỉ hoàn được phần thu thừa của đơn. Xem Thu thừa ở khối Tiền. |
| `orders.error.nothing_to_refund` | Đơn không có tiền thu thừa để hoàn. Khách trả hàng thì dùng Trả hàng. |
| `orders.error.later_return_exists` | Chưa hoàn tác được vì đơn đã có phiếu trả hoặc lần hoàn tiền sau phiếu này. Hoàn tác lần mới nhất trước. |
| `orders.error.payment_refunded` | Chưa hoàn tác được vì tiền của lần thu này đã hoàn cho khách. Hoàn tác lần hoàn tiền trước. |
| `orders.error.later_refund_exists` | Chưa hoàn tác được vì đơn đã có phiếu trả hoặc lần hoàn tiền sau bước này. Hoàn tác lần mới nhất trước. |
| `orders.error.refund_not_closed` | Chỉ hoàn tiền được cho đơn đã hoàn thành hoặc đã huỷ. |
| `permissions.orders.view_revenue` | Xem doanh thu và tiền đã thu |
| `orders.return.code` | Mã phiếu trả |
| `orders.return.order` | Đơn gốc |
| `orders.return.returned_at` | Thời điểm trả |
| `orders.return.lines` | Hàng trả |
| `orders.return.field.qty` | Số lượng trả |
| `orders.return.field.bought` | Đã mua |
| `orders.return.field.returned` | Đã trả |
| `orders.return.field.returnable` | Còn trả được |
| `orders.return.done_saved` | Đã lập phiếu trả cho đơn {code} |
| `orders.error.return_done` | Đơn này đã trả hết hàng, không còn món nào để trả. |
| `purchasing.receipt` | Phiếu nhập |
| `purchasing.view.received` | Đã nhập |
| `purchasing.pick_cost` | giá vốn |
| `purchasing.cmd.edit` | Sửa phiếu |
| `purchasing.done.saved` | Đã lưu phiếu {code} |
| `purchasing.receive.title` | Nhập kho phiếu {code} |
| `purchasing.receive.body` | Tồn tăng theo số lượng trên phiếu, giá vốn đổi theo giá nhập. Trả trước thì ghi luôn một khoản chi. |
| `purchasing.field.pay_date` | Ngày trả |
| `purchasing.done.pay_saved` | Đã ghi khoản trả tiền cho phiếu {code} |
| `purchasing.field.payment_status` | Thanh toán |
| `purchasing.payment_status.none` | Chưa cần trả |
| `purchasing.payment_status.owing` | Còn nợ |
| `purchasing.payment_status.paid` | Đã trả đủ |
| `purchasing.method.cash` | Tiền mặt |
| `purchasing.method.bank` | Chuyển khoản |
| `purchasing.error.invalid_phone` | Nhập số di động 10 số hoặc số cố định 11 số bắt đầu bằng 02. |
| `purchasing.error.invalid_email` | Email chưa đúng. Kiểm tra lại nhé. |
| `purchasing.error.note_too_long` | Ghi chú không được quá 5.000 ký tự. |
| `purchasing.error.address_long` | Địa chỉ không được quá 500 ký tự. |
| `purchasing.error.supplier_not_found` | Không tìm thấy nhà cung cấp. Tải lại danh sách rồi thử lại. |
| `purchasing.error.receipt_not_found` | Không tìm thấy phiếu nhập. Tải lại danh sách rồi thử lại. |
| `purchasing.error.nothing_to_update` | Chọn ít nhất một thông tin cần cập nhật. |
| `purchasing.error.qty` | Số lượng phải là số nguyên lớn hơn 0. |
| `purchasing.error.line_invalid` | Món này không còn chọn được. Tải lại rồi chọn món khác. |
| `purchasing.error.amount` | Nhập số tiền lớn hơn 0, theo đồng. |
| `purchasing.error.future_date` | Ngày không được sau hôm nay. |
| `purchasing.error.cancelled_final` | Phiếu đã huỷ không chuyển sang trạng thái khác được. |
| `purchasing.error.cancel_paid` | Phiếu đã trả tiền nhà cung cấp nên chưa huỷ được. Hoàn tác các lần trả tiền trước, rồi huỷ phiếu. |
| `cashbook.field.party` | Người nộp hoặc nhận |
| `cashbook.field.entry_kind` | Nguồn |
| `cashbook.entry_kind.manual` | Ghi tay |
| `cashbook.entry_kind.linked` | Gắn chứng từ |
| `cashbook.cmd.edit` | Sửa khoản |
| `cashbook.error.entry_locked_by_document` | Khoản này gắn với chứng từ nên không sửa hay xoá ở đây được. Mở chứng từ ở Gắn với để xử lý. |
| `cashbook.error.amount` | Nhập số tiền lớn hơn 0, theo đồng. |
| `cashbook.error.future_date` | Ngày không được sau hôm nay. |
| `cashbook.error.entry_not_found` | Không tìm thấy khoản thu chi. Tải lại danh sách rồi thử lại. |
| `cashbook.error.nothing_to_update` | Chọn ít nhất một thông tin cần cập nhật. |
| `cashbook.error.note_too_long` | Ghi chú không được quá 5.000 ký tự. |

- Lời từ chối tra theo module của mã (`purchasing.qty` ra `purchasing.error.qty`), nên Nhập hàng và Thu chi có câu riêng dù cùng chữ với `orders.error.*`, `contacts.error.*`. Bốn dòng "Số điện thoại hoặc email sai", "Số lượng không hợp lệ", "Số tiền không hợp lệ", "Ngày ở tương lai" ở bảng "Dùng khoá có sẵn" chỉ còn đúng cho Đơn hàng (và Liên hệ).
- Giả định: giới hạn địa chỉ 500, ghi chú 5.000 ký tự của nhà cung cấp, phiếu nhập, thu chi lấy theo Đơn hàng và Liên hệ; tiêu chí chưa ghi số.
- Bỏ chỗ trống theo quyết định B2 (25/12/2026): `orders.error.return_qty`, `orders.error.refund_over`, `purchasing.error.pay_over`, `purchasing.error.prepay_over`, `purchasing.error.not_draft`, `purchasing.error.undo_conflict`, `purchasing.cancel.body`.
- Admin tự sinh không dùng, giữ cho agent và demo: `orders.return.done` (`{code}` của form cha là mã đơn, không phải mã phiếu trả), `orders.return.refund_hint`, `orders.return.submit`, `orders.pay.short`, `orders.submit_counter`, `orders.done.change`, `purchasing.done.pay`, `purchasing.pay.submit`, `purchasing.pay.hint`, `purchasing.done.receive_body`, `purchasing.done.receive_paid`, `purchasing.cancel.blocked`, `purchasing.cancel.negative`, `cashbook.done`, `cashbook.save`, `cashbook.edit_title`, `cashbook.linked_note`, `cashbook.open_ref`, `cashbook.error.linked`.
- Khoá chung cho hợp đồng ADR-026 §9 (K01-P8, S18): `admin.range*` cho lọc theo ngày và bộ chọn kỳ, `admin.figure*` cho dải số và Trang chính. `sales.overview.period.*`, `sales.overview.as_of`, `load_error`, `open`, `cashbook.field.from`, `cashbook.field.to`, `cashbook.period.custom` cùng chữ, chỉ còn cho demo. Thu thừa dùng `orders.field.overpaid`, khai số dư đầu dùng `cashbook.opening.*`, tiêu đề Trang chính dùng `nav.home`: đã có, không thêm.
- #298: `admin.line_add` thay `admin.create` ở nút thêm dòng khi form không có ô chọn hàng; `admin.line_remove` là nhãn trình đọc của nút bỏ dòng, thay cặp `admin.remove_choice` + `admin.line_title`; dòng đã có tên món thì dùng `admin.line_remove_named`; `admin.lines_empty` là câu của bảng chưa có dòng. `admin.lines_min` chỉ còn là câu lỗi khi lưu. Bốn khoá cũ vẫn giữ vì chỗ khác đang dùng.

Dùng khoá có sẵn, không thêm khoá mới (cùng chữ, một nơi giữ):

| Chỗ cần chữ | Dùng khoá |
|---|---|
| Lỗi mất mạng khi gửi form thao tác (P4) | `orders.error.offline` |
| Thiếu ô bắt buộc khi gửi form thao tác (P4) | `admin.required_error` |
| Hoàn tác bị chặn vì bản ghi đã sửa tiếp hoặc còn bản ghi đang gắn (S01, S02, S04, S05, S06, S07, S11, S12, S13, S14, S16) | `admin.undo_stale`, `admin.undo_blocked` với {type} lấy từ `sales.ref.*` |
| Số điện thoại hoặc email sai (S07, S13) | `contacts.error.invalid_phone`, `contacts.error.invalid_email` |
| Số lượng không hợp lệ (S06, S14) | `orders.error.qty` |
| Số tiền không hợp lệ (S10, S15, S16) | `orders.error.amount` |
| Ngày ở tương lai (S10, S16) | `orders.error.future_date` |
| Lý do Khác thiếu ghi chú (S05, S08, S12) | `orders.error.reason_note` |
| Không đủ hàng (S04, S08, S09, S11) | Admin tự sinh: `inventory.error.insufficient_stock` (B3); bán tại quầy: `orders.error.counter_stock`. `orders.error.out_of_stock*` chỉ cho agent (M3) |
| Thiếu hàng khi lập phiếu nhập hoặc đơn | `orders.error.no_lines`, `purchasing.error.no_lines` |
| Mã vạch, SKU, tìm trong Kho và picker | `orders.search_items` |
| Tìm khách, nhà cung cấp theo tên hoặc số điện thoại (S07, S13) | `orders.search_customer` |
| Phương thức trên phiếu thu, chi, trả tiền | `cashbook.field.method`, `cashbook.method.*` |
| Nhãn Sắp hết, Hết hàng ở danh sách Kho | `inventory.view.low`, `inventory.view.out`; nhãn trạng thái trên từng hàng dùng `inventory.low`, `inventory.out` |
| Nháp, Còn nợ ở danh sách Nhập hàng | `purchasing.view.draft`, `purchasing.view.owing`; nhãn trạng thái phiếu dùng `purchasing.status.draft` |
| Chờ xác nhận, Đang giao, Hoàn về, Chưa thu đủ ở Tổng quan | `orders.view.*` |
| Thiếu quyền, rỗng, lỗi tải, không có kết quả | `admin.denied`, `admin.empty`, `admin.load_error`, `admin.no_results` |
| Khai báo P2 (số chứng từ, cột suy ra, hoàn tác lồng) | Không có chữ giao diện mới; lỗi `workspace.forbidden` dùng `workspace.forbidden.*` |
| Nhãn đã có đủ cho S18 ca 5 (Nhân viên ẩn khối, không hiện số 0) | Không cần khoá mới |

Soát trước K01-S04 đến S10 (25/12/2026, `flows/K01.md` mục "Soát trước S04 đến S10"): thêm `inventory.error.insufficient_stock`, `inventory.error.later_movement_exists` (mã từ chối ADR-026 §2.2, §3.3, trước đây chưa có chữ) và nhãn cột `orders.field.overpaid` (cột thu thừa trên trang đơn; `orders.overpaid` có `{amount}` chỉ dùng khi chữ do module tự dựng). Bỏ `{name}` khỏi `inventory.error.opening_exists`, `inventory.error.untracked`, `orders.error.stopped`, `orders.error.line_invalid`: admin hiện lời từ chối nguyên văn, không điền chỗ trống, và lời từ chối không mang tên (ADR-019 §4, như `catalog.variant.in_use` ở #241); lỗi dòng hiện dưới đúng dòng nên không cần tên.

Chữ duyệt 25/12/2026 (quyết định trên PR #334, #335; `flows/K01.md` mục B, `flows/C05.md` C1):

- B2 (b): lời từ chối không chỗ trống, số nằm trong `details` cho agent. Đổi chữ `orders.error.pay_over`, `orders.error.discount_over`, `orders.error.cod`, `orders.error.ship_missing`, `orders.error.status_locked`. Chữ đúng bảng đề xuất đã duyệt.
- B6: hai form Kiểm kho (`inventory.count`, lệnh chính) và Cộng hoặc trừ (nhãn `inventory.adjust.delta`, tiêu đề `inventory.delta.title`, nút `inventory.adjust.submit`, trong "…"). Ô và lý do giữ khoá `inventory.adjust.*`. `inventory.adjust`, `inventory.adjust.title`, `inventory.adjust.mode`, `inventory.adjust.count` chỉ còn ở demo cũ và chữ của agent. `inventory.opening.hint`, `inventory.error.opening_exists` chỉ sang Kiểm kho.
- B7: `inventory.opening.suggest` không hiện ở admin tự sinh.
- B9: `orders.create_contact_hint` (mới) dưới ô `orders.create_contact`.
- B10: `orders.cancel.body_paid` (mới) cho form Huỷ của đơn đã thu; `orders.cancel.paid_note`, `orders.done.cancel_paid` chỉ cho agent.
- B1 (`form.doneKey`, có ở K01-P6): chỗ trống chỉ `{code}`, `{name}`. Lệnh có chữ xong mang số dùng câu không số: Thu tiền `orders.done.collect_saved`, Hoàn tiền `orders.done.refund_saved`, Nhập tồn đầu `inventory.opening.done_saved`, Kiểm kho `inventory.count.done`, Cộng hoặc trừ `inventory.delta.done` (mới). Lệnh khác dùng nguyên khoá `orders.done.*` đã có. Khoá có `{amount}`, `{n}`, `{change}` giữ cho agent.
- C1: `admin.multi_max` (mới), xem mục C05.

Khoá đổi hoặc bỏ: không bỏ khoá nào. Đổi chữ một khoá: `orders.search` thành "Tìm theo mã đơn, mã vận đơn, tên hoặc số điện thoại" (S09 ca 7 tìm theo mã vận đơn). Đã sửa cả demo `screens/K01-demo.html`.

Bổ sung #245 (27/12/2026, K01-S06): thêm `orders.buyer.walk_in` ("Khách lẻ"), là alias nhãn enum của `orders.walk_in` để cột "Khách" ở danh sách đơn tra được theo dạng `<module>.<cột>.<giá trị>`, không phải chữ mới.

Bổ sung K01-S07 (02/01/2027, PR #385): thêm `orders.error.invalid_phone` (alias cùng chữ với `contacts.error.invalid_phone`) và `orders.error.recipient_name_long`, vì lỗi schema của lệnh chỉ giữ khoá cùng module.
