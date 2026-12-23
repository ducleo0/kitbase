# ADR-014 · Thao tác ngoài một workspace: tạo và chọn workspace, lời mời

Trạng thái: đã duyệt (24/10/2026)
Ngày: 2026-10-24
Liên quan: ADR-002 (Lớp lệnh, actor), ADR-003 (RLS, role `kitbase_sys`, lối vào), ADR-004 (subscriber), ADR-006 (đăng nhập, mời), ADR-015 (khoá quyền) · C01 `brief.md`, `stories.md` (S03, S04, S05, S06, S08) · `docs/design/flows/C01.md` · task kỹ thuật: `docs/architecture/epics/C01.md`

> **Ghi chú tự host (23/12/2026, #168).** "Trên staging và production" (Hệ quả) đọc là "trên mỗi bản cài": `INVITATION_TOKEN_SECRET` do `./kitbase init` tự sinh (ADR-022 §4, đã duyệt). C14 không có lệnh đổi khoá sau khi chạy (ADR-023 §9, N59); đổi tay thì lời mời đang chờ hết dùng được, Chủ bấm "Gửi lại". Quyết định giữ nguyên.

> [ADR-017](ADR-017-chuyen-phat-su-kien-viec-nen-c04.md) **đã duyệt 30/10/2026**, thay một phần §6: email đăng nhập và thu hồi phiên giữ như cột "Trước C04"; email mời gửi qua subscriber đọc dữ liệu lúc gửi, bỏ ý "một bản `Mailer` gửi qua hàng đợi". Chỗ nào mâu thuẫn, ADR-017 thắng.

**Quan hệ với ADR đã duyệt** (không sửa ADR cũ; mục 7 có bảng đối chiếu):

- Bổ sung ADR-002 §6: thêm actor `account` và giá trị quyền `account`.
- Bổ sung ADR-003 §3: thêm quyền đọc cho `kitbase_sys`, thêm một bảng toàn cục. Bổ sung ADR-003 §4: thêm hai loại lối vào.
- Thay một phần ADR-006 §3 (chọn workspace; bỏ tên miền con) và ADR-006 §4 (cách làm token lời mời).
- Tạm khác ADR-006 §1 (gửi email qua hàng đợi) cho tới khi có C04.

> Số ADR: 007–013 đã được giữ chỗ trong `README.md` và được các ADR đã duyệt nhắc tới (ví dụ ADR-006 nhắc ADR-008 cho dịch vụ email). ADR mới phát sinh từ epic lấy số từ 014.

## Bối cảnh

ADR-003 mô tả kỹ lối vào **trong** một workspace: URL `/api/w/:workspaceId/…` → phiên → kiểm thành viên → `withWorkspace`. C01 có năm việc xảy ra khi người dùng **chưa ở trong workspace nào**, hoặc **nhìn qua nhiều workspace**:

| Việc | Story, màn | Vướng gì với ADR hiện có |
|---|---|---|
| Tạo workspace | S03-1, S03-4 · B1 | Người tạo chưa là thành viên, nên không có vai trò để Lớp lệnh kiểm quyền. ADR-002 §6 chỉ có actor `user` (thành viên), `customer`, `system`. ADR-006 §3 nói cách đặt `app.workspace_id`, chưa nói cách kiểm quyền |
| Danh sách workspace của tôi; vào workspace dùng gần nhất | S03-3 · B3 | Phải đọc xuyên workspace: tôi là thành viên ở đâu, tên workspace là gì. `kitbase_sys` đọc được `identity.member` nhưng **không** đọc được `identity.workspace` (ADR-003 §3). Chưa có chỗ lưu "dùng gần nhất". ADR-006 §3 ghi "không có màn chọn shop", C01 có |
| Trang lời mời trước khi đăng nhập | S05-1, S05-3 · D2, D4x/r/u | Phải đọc lời mời theo token khi chưa có phiên, chưa biết workspace. `kitbase_sys` không có quyền trên `identity.invitation` |
| Nhận lời mời | S05 · D5 | Người nhận chưa là thành viên, giống tạo workspace |
| Người được mời được đăng ký dù không có trong danh sách cho phép | S05-4, S08-3 | Hook đăng ký (chạy bằng `kitbase_sys`) phải tìm lời mời theo email ở mọi workspace |

Hai chỗ hở trong ADR-006 §4:

- **Token lời mời và email gửi nền không đi cùng nhau.** ADR-006 chọn "token 32 byte ngẫu nhiên, chỉ lưu bản băm", và email mời do subscriber gửi sau khi commit. Subscriber chỉ thấy bản băm nên không dựng lại được liên kết. Đưa token gốc vào payload sự kiện hoặc việc nền thì token nằm dạng rõ trong `outbox_event` 90 ngày (ADR-004 §11). Ai đọc được database là nhận được lời mời thay người khác, trong khi lời mời sống 7 ngày.
- **"Gửi lại" phải làm liên kết cũ hết hiệu lực** (S04-4), và trang lời mời phải nói rõ vì sao liên kết không dùng được (S05-3).

Một chỗ hở về dữ liệu hiển thị:

- Màn Thành viên cần email của từng người (C1, C5). Lệnh mời phải kiểm "email này đã là thành viên chưa" (S04-2) **ngay trong transaction của lệnh**.
- Nhưng email nằm ở `auth.user`, và role ứng dụng `kitbase_app` không có quyền gì trên schema `auth` (ADR-003 §3).

Ràng buộc: luật 1, 2, 3, 5, 6 trong `CLAUDE.md`. Agent không làm được việc nào ở đây (brief C01). Quy mô pilot vài chục tài khoản, nên chọn cách đơn giản nhất mà vẫn an toàn.

## Các phương án

### A. Kiểm quyền cho người chưa là thành viên (tạo workspace, nhận lời mời)

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Làm thẳng ở API, không qua Lớp lệnh | Ít code | Trái luật 1. Mất nhật ký (S05-5 cần nhật ký). Trigger chặn ghi ngoài lệnh (ADR-002 §7) sẽ báo lỗi | Trung bình |
| A2. Cho người đó vai trò giả `owner` trong lúc chạy lệnh | Không đổi Lớp lệnh | Người được mời làm Nhân viên lại chạy một lệnh với quyền Chủ. Dễ thành lỗ hổng khi về sau có lệnh khác đi chung đường này | Trung bình |
| **A3. Thêm actor `account` (đã đăng nhập, chưa là thành viên workspace đích) và giá trị quyền `account`, chỉ dùng cho một danh sách lệnh cố định của nền tảng** | Đi đúng Lớp lệnh: nhật ký, chống trùng, sự kiện. Quyền hẹp: lệnh tự kiểm điều kiện riêng (email khớp lời mời). Module không dùng được | Thêm một loại actor và một giá trị quyền | Thấp |

### B. Token lời mời

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| B1. Token ngẫu nhiên, lưu băm; đưa token gốc vào payload việc nền để subscriber gửi | Giữ nguyên ADR-006 | Token dạng rõ nằm trong bảng việc nền 7–30 ngày, có thể cả trong outbox | Thấp |
| B2. Token ngẫu nhiên, lưu băm; mỗi lần gửi email thì bên gửi tự sinh token mới và lưu băm mới | Không cần khoá bí mật | Mỗi lần thử lại sau lỗi mạng sinh liên kết mới: email trước, nếu đã tới, thành liên kết chết. Mỗi lần gửi là một lần ghi qua lệnh, làm rối nhật ký | Thấp |
| **B3. Token = mã lời mời + số lần gửi + chữ ký HMAC bằng khoá bí mật của máy chủ. Database chỉ lưu số lần gửi, không lưu token** | Bên gửi dựng lại đúng liên kết bất cứ lúc nào, nên thử lại không đổi liên kết. "Gửi lại" tăng số lần gửi, liên kết cũ tự hết hiệu lực. Phân biệt được "liên kết cũ đã được gửi lại" với "liên kết giả". Có bản sao database cũng không làm giả được token | Thêm một khoá bí mật (biến môi trường). Đổi khoá thì mọi lời mời đang chờ phải gửi lại | Thấp |
| B4. Lưu token đã mã hoá (AES) trong database | Như B3 | Thêm mã hoá, giải mã, quản lý khoá; không được gì hơn B3 | Thấp |

### C. Đọc xuyên workspace và "workspace dùng gần nhất"

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Cột `last_active_at` trên `identity.member`, cập nhật khi mở workspace | Không thêm bảng | `identity.member` là bảng nghiệp vụ: mỗi lần mở workspace thành một lệnh có nhật ký |
| C2. Lưu ở trình duyệt (localStorage) | Không đụng database | Máy mới, trình duyệt mới không biết workspace gần nhất. S03-3 nói "khi đăng nhập" |
| **C3. Bảng toàn cục `identity.account_state` (mỗi tài khoản một dòng), chỉ `kitbase_sys` đọc ghi. Cho `kitbase_sys` thêm quyền đọc tối thiểu trên `identity.workspace` (id, tên) và `identity.invitation`** | Đúng chỗ: đây là trạng thái của tài khoản, không phải dữ liệu nghiệp vụ của workspace nào. Không làm rối nhật ký | Thêm một bảng toàn cục; `kitbase_sys` rộng thêm một chút |

### D. Email (và sau này tên) của thành viên, để hiển thị và kiểm trùng

| Phương án | Ưu | Nhược |
|---|---|---|
| D1. Cho `kitbase_app` đọc `auth.user` qua RLS "chỉ người cùng workspace" | Một nguồn | Đụng bảng của thư viện đăng nhập; policy phức tạp; lệnh vẫn phải nối sang schema `auth` |
| D2. Đọc `auth.user` bằng `kitbase_sys` mỗi lần hiển thị | Không chép dữ liệu | Lệnh mời không kiểm trùng được trong transaction của mình; truy vấn thành hai bước qua hai pool |
| **D3. Chép email đã chuẩn hoá vào `identity.member` khi người đó vào workspace** | Đọc và kiểm trùng ngay trong transaction có RLS. Ngoài phần đăng nhập, không ai chạm schema `auth` | Một bản sao. Hiện không có tính năng đổi email (email là khoá tài khoản, ADR-006), nên bản sao không lệch |

## Quyết định

**Nói gọn:**

- Khi đã đăng nhập có ba loại việc:
  - làm **trong** một doanh nghiệp (như trước);
  - việc **của tài khoản**: xem mình thuộc doanh nghiệp nào, tạo doanh nghiệp mới;
  - **lời mời**: mở liên kết, nhận lời mời.
- **Tạo doanh nghiệp và nhận lời mời vẫn đi qua Lớp lệnh**, nên có nhật ký như mọi thao tác khác. Người làm được ghi là "tài khoản đã đăng nhập", chưa phải thành viên. Hai lệnh này tự kiểm điều kiện của mình, ví dụ email phải khớp lời mời. Chỉ hai lệnh này được làm thế; module không dùng được.
- **Liên kết mời được ký bằng khoá bí mật của máy chủ** và không lưu trong database. Bấm "Gửi lại" thì liên kết cũ hết hiệu lực ngay. Ai có bản sao database cũng không làm giả được liên kết.
- **Trang lời mời chỉ hiện tên doanh nghiệp và người mời khi liên kết là thật.** Liên kết giả hay gõ bừa chỉ thấy "không dùng được".
- **Doanh nghiệp dùng gần nhất được lưu theo tài khoản** trên máy chủ. Đăng nhập trên máy mới vẫn vào đúng chỗ.
- **Email của thành viên được chép vào danh sách thành viên** của từng doanh nghiệp khi họ vào. Màn Thành viên và việc kiểm "đã là thành viên" không phải đọc sang phần đăng nhập.
- Tới khi có hàng đợi việc nền (C04), email gửi ngay sau khi lưu, trong cùng yêu cầu. Có C04 thì chuyển sang gửi nền có thử lại. Liên kết giữ nguyên giữa các lần thử.

Chọn **A3 + B3 + C3 + D3**.

### 1. Ba loại lối vào cho người đã đăng nhập (bổ sung ADR-003 §4)

| Lối vào | Đường dẫn (phác thảo) | Phiên | Workspace | Pool |
|---|---|---|---|---|
| Trong workspace | `/api/w/:workspaceId/*` | Bắt buộc | Như ADR-003 §4: kiểm thành viên (`withSystem`) rồi `withWorkspace` | app |
| Tài khoản | `GET /api/me`, `PUT /api/me/last-workspace`, `POST /api/workspaces` | Bắt buộc | Không có, trừ lệnh tạo workspace (mục 2) | sys để đọc; app cho lệnh |
| Lời mời | `GET /api/invitations/:token`, `POST /api/invitations/:token/accept` | `GET` không bắt buộc; `accept` bắt buộc | Lấy từ token (mục 3), rồi `withWorkspace` cho lệnh nhận | sys để tra; app cho lệnh |

- `GET /api/me` trả: email của tài khoản, các workspace đang là thành viên kèm vai trò, `lastWorkspaceId`. Đọc bằng `withSystem('account.overview')`: `identity.member` theo `account_id` (đang hoạt động) nối `identity.workspace` (id, tên).
- `PUT /api/me/last-workspace` chỉ nhận workspace mà tài khoản đang là thành viên.
- Gọi `/api/w/:id/*` mà không phải thành viên: trả **404** như ADR-003 §4. Riêng khi tài khoản **từng** là thành viên ở đó (có dòng `identity.member` trạng thái `removed`), trả 404 kèm mã `workspace.removed` và tên workspace, để admin hiện màn C6. Người này vốn biết workspace tồn tại, nên không lộ gì thêm.
- `accept` luôn là `POST`, do người dùng bấm hoặc do admin gọi ngay sau khi đăng nhập xong. **Không bao giờ nhận lời mời bằng `GET`**: trình quét liên kết của hộp thư công ty có thể tự mở liên kết.
- Endpoint chung `/api/w/:id/commands` **từ chối** lệnh có `permission: 'account'`. Hai lệnh này chỉ chạy qua lối vào riêng của chúng.

### 2. Actor `account` và quyền `account` (bổ sung ADR-002 §6)

```ts
type AccountActor = { kind: 'account'; accountId: string; email: string };  // đã đăng nhập, chưa là thành viên workspace đích
type Actor = UserActor | AccountActor | { kind: 'customer' } | { kind: 'system'; name: string };
// CommandDef.permission: PermissionKey | 'public' | 'account'
```

- Chỉ lối vào "tài khoản" và "lời mời" (mục 1) tạo được `AccountActor`, từ phiên đăng nhập. Client không gửi actor.
- Lệnh `permission: 'account'` có `sources: ['admin']`, `agent: 'forbidden'`.
- **Danh sách cố định**, giữ trong `packages/platform/identity`:
  - lệnh `identity.create_workspace`;
  - lệnh `identity.accept_invitation`;
  - truy vấn `identity.get_account_overview` (phần đọc của `GET /api/me`).

  Test manifest (ADR-005 §6) báo lỗi nếu lệnh hay truy vấn nào khác, kể cả của module, khai `account`. Thêm vào danh sách phải sửa ADR này.
- **`identity.create_workspace`:**
  - nền tảng cấp ID workspace mới bằng `ctx.newId()` (lặp lại được khi chạy lại, ADR-002 §4);
  - chạy lô bằng `withWorkspace(<id mới>, accountActor)` như ADR-006 §3;
  - lệnh ghi `identity.workspace` và một dòng `identity.member` vai trò `owner` cho người tạo.
- **`identity.accept_invitation`:**
  - lối vào kiểm chữ ký token (mục 3) để biết workspace, rồi chạy lô bằng `withWorkspace(<workspace của lời mời>, accountActor)`;
  - **đầu vào lệnh là `{ invitationId, sendSeq }`, không phải token**, vì đầu vào lệnh được lưu trong `command_run_item` (ADR-002 §7);
  - trong lệnh: khoá dòng lời mời, kiểm lại trạng thái, hạn, `send_seq`, và **email của phiên trùng email lời mời**. Kiểm email là điều kiện quyết định, nên lệnh vẫn an toàn kể cả khi ai đó biết `invitationId`;
  - tạo dòng `identity.member` mới, hoặc bật lại dòng cũ nếu người này từng bị gỡ khỏi workspace.
- `command_run.actor` ghi tài khoản đã làm, nên S05-5 có "ai nhận lời mời, lúc nào".

### 3. Token lời mời (thay ADR-006 §4, dòng "Token 32 byte ngẫu nhiên, chỉ lưu bản băm")

```
token = base64url(invitation_id) "." send_seq "." base64url(HMAC-SHA256(INVITATION_TOKEN_SECRET, "invite:v1:" + invitation_id + ":" + send_seq))
```

- `identity.invitation` có cột `send_seq int`. Không có cột token, không có cột băm token.
- **Mời lần đầu:** `send_seq = 1`.
- **Gửi lại** (S04-4) và **mời lại email đang có lời mời chờ** (S04-3): `send_seq + 1`, hạn mới là 7 ngày tính từ lúc đó.
- **Kiểm token** bằng `withSystem('invitation.lookup')`, so chữ ký bằng phép so sánh thời gian hằng:

  | Chữ ký | `send_seq` trong token | Trạng thái lời mời | Kết quả |
  |---|---|---|---|
  | Sai, sai định dạng, hoặc không có lời mời | | | `invalid` |
  | Đúng | nhỏ hơn hiện tại | | `superseded` (đã có liên kết mới hơn) |
  | Đúng | bằng hiện tại | `revoked` | `revoked` |
  | Đúng | bằng hiện tại | `accepted` | `used` |
  | Đúng | bằng hiện tại | `pending`, quá hạn | `expired` |
  | Đúng | bằng hiện tại | `pending`, còn hạn | `valid` |

- **Chỉ khi chữ ký đúng** mới trả tên workspace, người mời, vai trò, email được mời và hạn (màn D2, D4). `invalid` không trả gì ngoài trạng thái.
- Chữ cho `superseded` và `invalid` chưa có trong `copy/vi.md` (câu hỏi mở trong `epics/C01.md`).
- **Khoá** `INVITATION_TOKEN_SECRET`: 32 byte ngẫu nhiên, biến môi trường, mỗi môi trường một khoá khác nhau.
  - Đổi khoá thì mọi liên kết đang chờ thành `invalid`; Chủ bấm "Gửi lại".
  - Muốn đổi khoá mà không gián đoạn thì nhận thêm khoá cũ trong 7 ngày (`INVITATION_TOKEN_SECRET_PREVIOUS`). Pilot chưa cần.
- Trang `/invite/<token>` và trang đăng nhập bằng liên kết đặt `Referrer-Policy: no-referrer`, để token không lọt sang trang khác qua header `Referer`.
- Token **không bao giờ** nằm trong payload sự kiện, payload việc nền, đầu vào/kết quả lệnh hay log. Bên gửi email dựng token ngay lúc gửi, từ `invitation_id` và `send_seq` đọc trong database.

### 4. Quyền thêm cho `kitbase_sys`, bảng toàn cục mới (bổ sung ADR-003 §3)

| Đối tượng | Quyền thêm cho `kitbase_sys` | Dùng cho |
|---|---|---|
| `identity.workspace` | `SELECT (id, name)` | Danh sách workspace của tôi (B3), trang lời mời (D2), màn C6 |
| `identity.invitation` | `SELECT`, không ghi | Kiểm token (mục 3); hook đăng ký tìm lời mời còn hiệu lực theo email (S05-4, S08-3) |
| `identity.account_state` (**bảng toàn cục mới**) | `SELECT`, `INSERT`, `UPDATE` | Workspace dùng gần nhất |
| `identity.signup_allowlist` (bảng toàn cục, ADR-006) | `SELECT`; `INSERT`, `DELETE` cho lệnh quản trị của S08 | Danh sách cho phép |

- `identity.account_state(account_id uuid PRIMARY KEY REFERENCES auth.user, last_workspace_id uuid NULL REFERENCES identity.workspace, updated_at timestamptz)`.
  - Thêm vào `global-tables.ts`. Không có `workspace_id` nên không RLS.
  - Chỉ `kitbase_sys` có quyền; `kitbase_app` không có.
  - Ghi khi: tạo workspace xong, nhận lời mời xong, người dùng chọn workspace khác (B3). Không ghi ở mỗi request.
- **Sau khi đăng nhập**, admin vào:
  1. `last_workspace_id`, nếu còn là thành viên đang hoạt động;
  2. nếu không, workspace mà tài khoản vào gần nhất;
  3. không có workspace nào thì màn tạo workspace (B1).
- `kitbase_sys` vẫn **không ghi được** `identity.workspace`, `identity.member`, `identity.invitation`, và vẫn không có quyền gì trên schema của module. Các bảng này chỉ ghi qua lệnh, bằng `kitbase_app`.
- **Index tra xuyên workspace**: `identity.member (account_id) WHERE status = 'active'` và `identity.invitation (email) WHERE status = 'pending'`. Đây là ngoại lệ có chủ ý với quy tắc "`workspace_id` đứng đầu" của ADR-003 §1, vì hai truy vấn này chạy bằng `kitbase_sys` để tìm qua mọi workspace.
- Test T2 (ADR-003 §7) kiểm đúng các quyền trong bảng trên, không hơn.

### 5. Email của thành viên (bổ sung ADR-003 §6)

- `identity.member` thêm cột `email`: đã chuẩn hoá (bỏ khoảng trắng hai đầu, chữ thường), chép từ tài khoản khi tạo workspace hoặc khi nhận lời mời. Đánh dấu dữ liệu cá nhân (`pii`) để C13 làm sạch được.
- Lệnh mời kiểm "đã là thành viên đang hoạt động" (S04-2) bằng cột này, trong transaction có RLS.
- Tên hiển thị: C01 chưa có chỗ nhập tên (câu hỏi mở trong `epics/C01.md`). Nếu thêm, tên thuộc tài khoản và cũng được chép vào `identity.member` theo cách này.

### 6. Gửi email và thu hồi phiên, trước và sau C04 (tạm khác ADR-006 §1)

| Việc | Trước C04 (theo brief C01, Q5) | Từ C04 |
|---|---|---|
| Email đăng nhập | Better Auth gọi `Mailer` ngay trong yêu cầu đăng nhập | Việc nền `auth.send_email`. Payload chứa mã và liên kết dạng rõ, nên hàng đợi này **xoá việc ngay khi xong**, không giữ 7 ngày như mặc định (ADR-004 §11) |
| Email mời | API gửi sau khi lệnh commit, ngoài transaction | Subscriber `identity.send_invitation_email` nghe `identity.member_invited`, `identity.invitation_resent`. Bỏ qua nếu `send_seq` trong database đã lớn hơn `send_seq` của sự kiện (đã có lần gửi mới hơn) |
| Thu hồi phiên của người bị gỡ khỏi workspace cuối cùng (S06-4) | API làm sau khi lệnh gỡ commit: `withSystem` xoá mọi `auth.session` của tài khoản nếu tài khoản không còn là thành viên đang hoạt động ở đâu | Subscriber `identity.revoke_orphaned_sessions` nghe `identity.member_removed` |

- `Mailer` là một cổng (interface) trong `packages/platform`: một bản gửi thẳng qua SMTP (Mailpit khi chạy máy), một bản gửi qua hàng đợi từ C04. Dịch vụ email thật chọn ở ADR-008 / C14.
- Cả hai cách đều nằm ngoài transaction (luật 5). Gửi thẳng mà lỗi thì lời mời vẫn được lưu; Chủ bấm "Gửi lại".
- Giữa lúc gỡ và lúc thu hồi phiên có một khoảng ngắn. Trong khoảng đó người bị gỡ vẫn không đọc được gì, vì mọi request đều kiểm thành viên (ADR-006 §2).

### 7. Các chỗ C01 khác ADR-006 (brief C01, mục "Chỗ khác so với ADR-006")

| ADR-006 ghi | Từ ADR này |
|---|---|
| §3: "Pilot không có màn chọn shop; nếu có nhiều thì vào shop gần nhất" | Có màn chọn workspace (B3). "Gần nhất" theo mục 4 |
| §3: tạo workspace kèm tên miền con mặc định cho website | Bỏ. Tên miền website thuộc C11 |
| "Chủ shop", "shop" | Giao diện gọi "Chủ", "doanh nghiệp" (`copy/vi.md`). Giá trị trong database giữ `owner`, `staff`; bảng giữ tên `workspace` |
| §4: token 32 byte ngẫu nhiên, lưu băm | Mục 3 |
| §1: email đăng nhập gửi qua hàng đợi | Mục 6: gửi thẳng tới khi có C04 |

Phần còn lại của ADR-006 giữ nguyên: Better Auth, không mật khẩu, liên kết + mã 6 số, phiên 30 ngày, cookie, chống CSRF, danh sách cho phép, lời mời 7 ngày, email phải khớp.

## Hệ quả

**Với bạn (product owner):**

- Tạo doanh nghiệp và nhận lời mời có nhật ký như mọi thao tác khác: biết ai vào doanh nghiệp lúc nào, qua lời mời của ai.
- Liên kết mời an toàn hơn bản cũ:
  - lộ bản sao database cũng không ai dùng được lời mời;
  - liên kết cũ chết ngay khi bạn bấm "Gửi lại".
- Đăng nhập trên máy mới vẫn vào đúng doanh nghiệp dùng gần nhất.
- Máy chủ cần thêm **một khoá bí mật** (`INVITATION_TOKEN_SECRET`).
  - Dev ghi cách tạo khoá vào hướng dẫn chạy máy.
  - Trên staging và production, giữ khoá này như mật khẩu.
  - Đổi khoá thì các lời mời đang chờ phải gửi lại.
- Tới khi có C04, gửi email lỗi thì hệ thống không tự thử lại; bạn bấm "Gửi lại". Khi chạy trên máy, email vào Mailpit nên gần như không lỗi.

**Với đội:**

- Dễ:
  - Tạo workspace và nhận lời mời dùng chung Lớp lệnh: nhật ký, chống trùng, sự kiện có sẵn.
  - Gửi email thử lại bao nhiêu lần cũng ra cùng một liên kết.
  - Không ai ngoài phần đăng nhập phải đọc schema `auth`.
- Khó hơn:
  - Thêm một loại actor và một giá trị quyền; test manifest phải chặn module dùng nó.
  - `kitbase_sys` có thêm ba quyền đọc và một bảng; test T2 phải kiểm.
  - Email thành viên là bản sao; khi có tính năng đổi email phải cập nhật ở mọi workspace.
- Việc phải làm: xem `docs/architecture/epics/C01.md`, mục S03, S04, S05, S06, S08, S09.

## Cần kiểm khi dựng

- Better Auth giữ được đường quay lại `/invite/<token>` sau khi đăng nhập (tham số `callbackURL` hoặc tương đương).
- Hook "trước khi tạo người dùng" của Better Auth đọc được `identity.invitation` và `identity.signup_allowlist` bằng pool `kitbase_sys`.
- ID tài khoản của Better Auth cấu hình được thành UUID, để `account_id uuid` khoá ngoại tới `auth.user`.

## Khi nào xem lại

- Có tính năng đổi email tài khoản: cập nhật `identity.member.email` ở mọi workspace qua lệnh, hoặc chuyển sang D1.
- Cần thêm lệnh hay truy vấn dùng quyền `account`: sửa danh sách ở mục 2 bằng ADR mới, không tự thêm.
- Mời hàng loạt, hoặc mời bằng liên kết công khai không gắn email (ngoài phạm vi C01): token mời phải thiết kế lại, vì "email phải khớp" không còn là điều kiện quyết định.
- `INVITATION_TOKEN_SECRET` bị lộ: đổi khoá ngay; mọi lời mời đang chờ phải gửi lại.
