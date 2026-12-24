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
| `commands.draft.created` | Tạo lúc {time} · {date} |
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
| `commands.history.source_agent` | Nguồn: Agent đề xuất · bạn duyệt |
| `commands.history.source_admin` | Nguồn: thao tác trực tiếp |
| `commands.history.source_undo` | Nguồn: hoàn tác |
| `commands.history.reason` | Không có quyền sửa dữ liệu. |
| `commands.history.reason_code` | Mã lý do: {code} |
| `commands.history.fields` | Dữ liệu đã đổi |
| `commands.history.draft_link` | Xem bản nháp liên quan |
| `commands.history.run` | Lần chạy {id} |
| `commands.history.more_done` | Đã tải thêm hoạt động |
| `commands.history.loading_more` | Đang tải thêm… |
| `commands.demo.label` | C03 · Xem thử thiết kế |
| `commands.demo.state` | Tình huống |
| `commands.demo.theme` | Giao diện |
| `commands.demo.system` | Hệ thống |
| `commands.demo.light` | Sáng |
| `commands.demo.dark` | Tối |
| `commands.demo.note` | Dữ liệu mẫu · Chỉ mô phỏng thao tác |
| `commands.demo.signs` | Kiểm dấu: Ước lượng tổng đơn hàng · Ỷ · ỹ |
| `commands.demo.preview` | D1 · Bản nháp |
| `commands.demo.changed` | D2 · Dữ liệu đã đổi |
| `commands.demo.expired` | D3 · Hết hạn |
| `commands.demo.replaced` | D4 · Đã thay thế |
| `commands.demo.applied` | D5 · Đã áp dụng |
| `commands.demo.business` | D6 · Bị chặn nghiệp vụ |
| `commands.demo.permission` | D7 · Không đủ quyền duyệt |
| `commands.demo.missing` | D8 · Không tìm thấy bản nháp |
| `commands.demo.external` | D9 · Hiệu ứng ngoài |
| `commands.demo.loading` | D10 · Đang tải bản nháp |
| `commands.demo.error` | D11 · Lỗi tải bản nháp |
| `commands.demo.empty_draft` | D12 · Chưa có bản nháp |
| `commands.demo.undo` | U1 · Bản nháp hoàn tác |
| `commands.demo.conflict` | U2 · Xung đột hoàn tác |
| `commands.demo.no_undo` | U3 · Không thể hoàn tác |
| `commands.demo.undo_external` | U4 · Hoàn tác có cảnh báo |
| `commands.demo.history` | L1 · Nhật ký |
| `commands.demo.detail` | L2 · Chi tiết |
| `commands.demo.empty` | L3 · Nhật ký rỗng |
| `commands.demo.history_loading` | L4 · Đang tải nhật ký |
| `commands.demo.history_error` | L5 · Lỗi tải nhật ký |
| `commands.demo.history_denied` | L6 · Không đủ quyền xem |
| `commands.demo.history_missing` | L7 · Hoạt động không tìm thấy |
| `commands.demo.history_undone` | L8 · Đã hoàn tác |
| `commands.draft.discard` | Bỏ bản nháp |
| `commands.draft.discarded` | Bản nháp đã được bỏ |
| `commands.draft.discarded_body` | Dữ liệu chưa thay đổi. Bản nháp đã bỏ không thể duyệt lại. |
| `commands.demo.discarded` | D13 · Bản nháp đã bỏ |
| `commands.demo.apply_denied` | D14 · Quyền bị thu hồi lúc duyệt |
| `commands.demo.external_done` | D15 · Hiệu ứng không hoàn tác được |
| `commands.nav.label` | Điều hướng doanh nghiệp |
| `commands.history.view_undo` | Xem lần hoàn tác |
| `commands.draft.pending_other` | Chờ người có quyền duyệt |
| `commands.demo.revoked` | D16 · Quyền duyệt vừa bị thu hồi |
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
| `apps.demo.label` | C06 · Xem thử màn Ứng dụng |
| `apps.demo.other_screen` | Màn này đã có ở demo C01 và C03. Demo C06 chỉ dựng Trang chính và Ứng dụng. |
| `apps.demo.a1` | A1 · Chưa cài · Chủ |
| `apps.demo.a2` | A2 · Đang tải màn |
| `apps.demo.a3` | A3 · Lỗi tải màn |
| `apps.demo.a4` | A4 · Danh mục rỗng |
| `apps.demo.a5` | A5 · Đã cài · đang bật hết |
| `apps.demo.a6` | A6 · Đã cài · Công việc đang tắt |
| `apps.demo.a7` | A7 · Chưa cài · Nhân viên |
| `apps.demo.a8` | A8 · Đã cài · Nhân viên |
| `apps.demo.a9` | A9 · Mất mạng khi tạo bản nháp |
| `apps.demo.d1` | D1 · Bản nháp cài bộ |
| `apps.demo.d1a` | D1a · Bản nháp do agent soạn |
| `apps.demo.d2` | D2 · Dữ liệu đã đổi |
| `apps.demo.d3` | D3 · Bản nháp hết hạn |
| `apps.demo.d4` | D4 · Bản nháp đã bị thay |
| `apps.demo.d7` | D7 · Không đủ quyền duyệt |
| `apps.demo.d13` | D13 · Đã bỏ bản nháp |
| `apps.demo.f1` | F1 · Đã cài ở phiên khác |
| `apps.demo.f3` | F3 · Mất mạng khi duyệt |
| `apps.demo.h1` | H1 · Trang chính chưa cài (đề xuất) |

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
| `admin.left` | {name} · đã rời |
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
| `admin.view_count` | {view} · {count} |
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
| `admin.select_row` | Chọn {name} |
| `admin.select_all` | Chọn mọi dòng đang hiện |
| `admin.selected` | Đã chọn {count} |
| `admin.clear_selection` | Bỏ chọn tất cả |
| `admin.bulk_change_state` | Đổi trạng thái {count} bản ghi |
| `admin.bulk_changed` | Đã đổi trạng thái {count} bản ghi |
| `admin.bulk_no_common` | Các bản ghi đã chọn không có trạng thái chung để chuyển tới. Bỏ bớt lựa chọn rồi thử lại. |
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
| `admin.option_archived` | {name} · đã ẩn |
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
| `admin.fields_title` | Trường dữ liệu · {entity} |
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
| `admin.demo.twenty_title` | C05 · Admin kiểu bảng tính (đề xuất #232) |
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
| `admin.demo.title` | C05 · Xem thử admin dùng chung |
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
| `admin.demo.signs` | Ước lượng tổng đơn hàng · Ỷ · ỹ |
