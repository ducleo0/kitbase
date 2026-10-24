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

## C01 · Chung (`common.*`, `nav.*`)

| Khoá | Chữ |
|---|---|
| `common.later` | Để sau |
| `common.char_count` | {count}/{max} |
| `nav.home` | Trang chính |
| `nav.settings` | Cài đặt |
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
| `auth.allowlist.title` | Kitbase đang mở cho số ít người dùng |
| `auth.allowlist.body` | Email {email} chưa có trong danh sách dùng thử. Nhắn đội Kitbase để được thêm vào, hoặc nhờ một doanh nghiệp đang dùng Kitbase mời bạn. |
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
