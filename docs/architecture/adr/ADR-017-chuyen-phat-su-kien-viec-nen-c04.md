# ADR-017 · Chuyển phát sự kiện, việc nền và vòng đời module trong C04

Trạng thái: **đã duyệt** · người dùng · 30/10/2026 (PR #79). Chưa áp dụng vào sản phẩm; triển khai qua các story C04.
Ngày: 2026-10-30
Liên quan: [ADR-004](ADR-004-outbox-su-kien-hang-doi.md) §2–§11, [ADR-003](ADR-003-phan-tach-workspace.md) §3–§5, §7, [ADR-002](ADR-002-lop-lenh.md) §6, §10, [ADR-014](ADR-014-thao-tac-ngoai-workspace.md) §3, §6, [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §1, §2, §7 · spec C04 ([PR #77](https://github.com/ducleo0/kitbase/pull/77), nhánh `c04/spec`): `docs/product/epics/C04-su-kien-viec-nen/brief.md` mục "Cổng kỹ thuật", `stories.md` S01–S06 · luật kiến trúc 1–6 trong `CLAUDE.md`

> **Ghi chú tự host (23/12/2026, #168).** "Người của đội có quyền truy cập máy chủ" (§3) và "đội đọc bằng `pnpm ops:jobs`" (§5) đọc là người quản trị bản cài, qua `./kitbase jobs` (ADR-022, đã duyệt). "C14 nối báo động ra kênh ngoài; ADR-012 chọn dịch vụ theo dõi lỗi" (§5): không có dịch vụ theo dõi lỗi tập trung; ADR-023 §8 (đã duyệt 23/12/2026) chỉ hiện `ops_alert`, `job_failure` trong `./kitbase status` và gói `report`, **không gửi email cảnh báo ở C14** (N62, hướng làm sau ở ADR-023 §8). Quyết định giữ nguyên.

**Quan hệ với ADR đã duyệt** (không sửa ADR cũ):

- Bổ sung ADR-004 §3 (subscriber được nghe sự kiện của ai, kiểu subscriber nào được phép ở C04), §4 (khoá của bộ chuyển phát, lọc theo module đang active), §7 (hàng việc lỗi, gỡ kẹt), §10–§11 (lịch và thời gian giữ trong C04).
- **Thay một phần ADR-004 §5 bước 3**: quy tắc "`seq = last_seq + 1` mới xử lý" đổi thành so với số thứ tự của sự kiện **trước đó đã giao cho chính subscriber này** (mục 3). Quy tắc cũ chặn vĩnh viễn subscriber chỉ nghe một phần loại sự kiện của bản ghi.
- Bổ sung ADR-003 §3: thêm quyền cho `kitbase_sys` và hai bảng toàn cục hạ tầng (mục 4).
- **Thay một phần ADR-014 §6**: cột "Từ C04" của dòng email đăng nhập và thu hồi phiên giữ như cột "Trước C04"; ý "một bản `Mailer` gửi qua hàng đợi" bỏ, thay bằng subscriber đọc dữ liệu lúc gửi (mục 7).
- Bổ sung ADR-016 §7: việc nền theo vòng đời module (mục 2).

## Phạm vi sản phẩm đã chốt (Q1–Q3)

Người dùng chốt Q1–Q3 của brief C04 ngày **30/10/2026**, đúng theo phương án PM đề xuất ([comment duyệt](https://github.com/ducleo0/kitbase/pull/79#issuecomment-6520372477)). ADR này dựa trên các lựa chọn đó:

| Câu | Đã chốt | Phần ADR phải đổi nếu sau này đổi lựa chọn |
|---|---|---|
| Q1 | Không thêm trạng thái "chưa gửi được email" cho lời mời | Mục 7 thêm: cột trạng thái giao trên `identity.invitation` ghi bằng một lệnh nội bộ `identity.record_invitation_delivery` (nguồn `system`, `inverse: none`), gọi từ bộ xử lý hàng việc lỗi của subscriber email trong `withWorkspace`; cần UX-lite và khoá copy. Mục 1–6 không đổi |
| Q2 | Email đăng nhập và thu hồi phiên giữ như hiện tại | Mục 7 thêm: hàng đợi `auth.send_email` không có workspace, payload chứa mã đăng nhập dạng rõ, nên cần ngoại lệ "việc xong xoá ngay" (ADR-014 §6) và ngoại lệ luật "payload không dữ liệu cá nhân" ở mục 5; subscriber `identity.revoke_orphaned_sessions` dùng quyền xoá `auth.session` đã có của `kitbase_sys` |
| Q3 | Webhook vào chuyển sang C10 | Áp dụng nguyên ADR-004 §8 và quyền `platform.webhook_inbox`/`webhook_endpoint` đã có trong `system-tables.ts`; mục 8 bỏ dòng webhook. Không cần quyết định kiến trúc mới |

## Bối cảnh

Đối chiếu `origin/main` tại `913845a` (v0.2.0):

- `platform.outbox_event` và `platform.aggregate_seq` đã có (migration `0004`), `kitbase_sys` có `SELECT, UPDATE` trên outbox, chưa có `DELETE`. Chưa có `processed_event`, `consumer_cursor`, `job_failure`, schema pg-boss, tiến trình `workers`, trigger `NOTIFY`.
- SDK (`packages/sdk/src/module.ts`) đã có khai báo `subscriptions` (`id`, `on`, `ordered`, `kind`, `retry: 'internal' | 'external'`, `handler`) nhưng chỉ cho `on` trỏ sự kiện **của chính module**. Ví dụ ở ADR-004 §3 nghe sự kiện module khác. Mỗi sự kiện khai một `version`.
- `platform.module_install` là bảng nghiệp vụ (ghi qua lệnh, có trigger nhật ký). `kitbase_sys` không có quyền gì trên bảng này, nên bộ chuyển phát chạy bằng `kitbase_sys` chưa biết module nào đang active.
- Email mời: `createInvitationDelivery` trong API đọc outbox của lần chạy lệnh rồi gửi SMTP ngay; phản hồi HTTP có `emailFailed`. Payload sự kiện `identity.member_invited` / `identity.invitation_resent` đã có `invitationId`, `sendSeq`, không có email hay token.
- Lệnh do hệ thống gọi: actor `{ kind: 'system', name }`, nguồn `{ kind: 'system', job }`; Lớp lệnh cho phép mọi lệnh có `system` trong `sources`, chưa giới hạn theo module của người gọi.
- **Lỗ hổng trong ADR-004 §5:** `aggregate_seq` đếm mọi loại sự kiện của một bản ghi. Subscriber `ordered` chỉ nghe `order_confirmed` và `order_completed` sẽ thấy seq 1, 3 (bỏ 2 là `order_note_added`) và theo quy tắc "`seq > last_seq + 1` → chờ" thì chờ mãi. Module bị tắt rồi bật lại cũng tạo khoảng trống tương tự.
- Tải: không đổi so với ADR-004 (pilot ≈ 0,04 sự kiện/giây, đỉnh lô 500 sự kiện).

## Các phương án

### 1. Subscriber được nghe sự kiện của ai

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| Chỉ sự kiện của chính module và lõi | Đơn giản nhất | Không làm được ví dụ "thông báo nghe đơn hàng" của ADR-004; module phải tự phát lại sự kiện | Thấp |
| **Chính module + module trong `dependsOn` trực tiếp + lõi** | Nghe sự kiện là phụ thuộc vào hợp đồng nên phải khai; dùng lại kiểm vòng phụ thuộc, semver và chặn gỡ module có dependent (ADR-016 §7) | Module muốn nghe phải khai phụ thuộc, kể cả khi chỉ cần "nếu có thì nghe" | Thấp: thêm phụ thuộc tuỳ chọn sau bằng ADR |
| Mọi module đã đăng ký | Linh hoạt | Phụ thuộc ngầm, không có trong đồ thị phụ thuộc; gỡ module bên phát không bị chặn; semver không bắt được | Cao |

### 2. Việc nền khi module bị tắt hoặc cài lại

| Phương án | Ưu | Nhược |
|---|---|---|
| **Lọc lúc chuyển phát theo trạng thái active; việc đã xếp hàng kiểm lại lúc chạy, module đã tắt thì bỏ qua có ghi dấu; cài lại không nhận bù** | Khớp "gỡ = ẩn, giữ dữ liệu" (ADR-016); không có phản ứng muộn bất ngờ sau nhiều ngày; không cần công cụ phát lại | Sự kiện lúc module tắt không bao giờ tới module đó |
| Giữ việc chờ tới khi module bật lại | Không mất phản ứng | Hàng đợi phình không giới hạn; phản ứng trễ hàng tuần (ví dụ gửi tin cho đơn đã xong); phải định nghĩa hết hạn |
| Cài lại thì phát bù từ outbox | Đầy đủ | Cần công cụ phát lại, giới hạn 90 ngày giữ outbox, khó đoán với Chủ |

### 3. Gỡ kẹt subscriber `ordered`

| Phương án | Ưu | Nhược |
|---|---|---|
| **Đội gỡ bằng lệnh vận hành `retry` hoặc `skip` trên bản ghi việc lỗi, có nhật ký; pg-boss `key_strict_fifo` giữ các việc sau đứng chờ, con trỏ của platform giữ đúng thứ tự** | Không cần màn mới; không tốn lượt thử của việc đứng sau; đúng thứ tự không phụ thuộc thư viện | Cần người của đội thao tác; Chủ không tự gỡ được |
| Tự bỏ qua sự kiện lỗi sau N giờ | Không cần người | Âm thầm mất phản ứng, trái mục tiêu "không âm thầm biến mất" |
| Màn gỡ kẹt cho Chủ | Chủ tự xử lý | Ngoài phạm vi C04; Chủ không đủ thông tin để quyết |

### 4. Bộ chuyển phát biết module nào active

| Phương án | Ưu | Nhược |
|---|---|---|
| **Cấp `kitbase_sys` quyền đọc ba cột `(workspace_id, module_id, status)` của `platform.module_install`** | Đạt S02-3 "chỉ workspace có module active mới có việc"; chỉ metadata, không dữ liệu cá nhân; cùng kiểu ngoại lệ chỉ đọc với `identity.member` (ADR-003 §3) | Thêm một quyền đọc trên bảng ghi qua lệnh |
| Tạo việc cho mọi subscriber, consumer tự bỏ qua | Không thêm quyền | Tạo việc thừa cho mọi workspace; trái S02-3 |
| Bộ chuyển phát chạy `withWorkspace` cho từng workspace | Không thêm quyền | Lô 100 sự kiện của nhiều workspace thành nhiều transaction; không còn một transaction cho "tạo việc + đánh dấu" |

### 5. Báo cho đội trước C14

| Phương án | Ưu | Nhược |
|---|---|---|
| Chỉ log | Không thêm bảng | Không truy vấn được "đang kẹt gì"; không chống lặp cảnh báo giữa nhiều tiến trình |
| **Bảng `job_failure` + bảng `ops_alert` (chống lặp) + log có cấu trúc với mã cố định, đọc bằng lệnh vận hành** | Tối thiểu, kiểm được trong test; C14 nối báo động ra kênh ngoài từ cùng nguồn | Hai bảng toàn cục mới |
| Dịch vụ theo dõi lỗi ngoài | Đầy đủ | Chọn nhà cung cấp là việc của ADR-012/C14 |

### 6. Schema pg-boss

| Phương án | Ưu | Nhược |
|---|---|---|
| **SQL tạo schema sinh từ đúng phiên bản pg-boss đã ghim, commit thành migration, chạy bằng `kitbase_owner`; hàng đợi tạo ở bước deploy; runtime tắt tự tạo/nâng schema** | Runtime không cần DDL (ADR-003); review được SQL; nâng phiên bản là migration mới | Nâng pg-boss phải sinh thêm migration |
| Để pg-boss tự tạo schema lúc chạy | Ít việc | `kitbase_sys` cần DDL, trái ADR-003 §3 |

### 7. Email mời

| Phương án | Ưu | Nhược |
|---|---|---|
| `Mailer` hàng đợi chung: API đẩy thư đã dựng vào việc nền | Đúng chữ ADR-014 §6 | Payload việc chứa email và liên kết có token, trái ADR-014 §3 và luật 6 |
| **Subscriber `identity.send_invitation_email` nghe sự kiện, đọc lời mời trong DB lúc gửi, dựng token tại chỗ** | Payload chỉ có ID; tự bỏ liên kết cũ theo `send_seq`; thử lại theo bộ `external` | API không còn biết email gửi được hay chưa |

## Quyết định

**Nói gọn:**

- Có thêm một tiến trình chạy nền tên `workers`, chạy cạnh `api`. Nó đọc các sự kiện đã lưu và giao việc cho đúng module, **chỉ ở doanh nghiệp đang bật module đó**. Mọi thứ vẫn nằm trong Postgres.
- Một module chỉ được nghe sự kiện của chính nó, của module nó đã khai là phụ thuộc, và của lõi. Nhờ vậy không thể gỡ module A khi module B còn đang nghe A.
- Module bị tắt thì không nhận việc mới; việc đang chờ bị bỏ qua có ghi lại. Bật lại thì nhận sự kiện từ lúc đó, **không nhận bù** những gì xảy ra lúc tắt.
- Việc lỗi tự thử lại. Hết lượt thì được ghi vào một bảng để đội xem bằng một lệnh vận hành. Khi một việc cần giữ thứ tự bị lỗi hẳn, các việc sau của **cùng bản ghi** đứng chờ (bản ghi khác vẫn chạy); đội chọn "chạy lại" hoặc "bỏ qua", có ghi ai làm, lúc nào, vì sao.
- Email mời được gửi nền và tự thử lại trong khoảng 2–3 giờ. Chủ không còn thấy báo lỗi email ngay khi bấm Mời; giao diện giữ như đã duyệt. Email đăng nhập vẫn gửi ngay như hiện tại.
- Tài khoản database của hệ thống được thêm vài quyền hẹp (đọc module nào đang bật, xoá dữ liệu hạ tầng đã quá hạn giữ). **Vẫn không đọc được dữ liệu nghiệp vụ** của doanh nghiệp nào; database tự chặn xoá sự kiện chưa giao.

### 1. Subscriber được nghe sự kiện của ai (cổng kỹ thuật 1)

- `subscriptions[].on` của module `M` chỉ được trỏ tới sự kiện:
  - của chính `M`;
  - của module có trong `M.dependsOn` (trực tiếp, không bắc cầu);
  - của manifest lõi `core: true` có nguồn nền tảng tin cậy (`identity`, `commands`, `platform`, ADR-016 §2).
- Kiểm hai lớp, cùng thông báo lỗi chỉ rõ `subscriber` và sự kiện sai (S02-10):
  - validator một manifest (`packages/sdk`): tiền tố namespace của sự kiện phải là `M`, một khoá trong `dependsOn` hoặc ID lõi;
  - registry kiểm cả tập (`packages/platform/registry`): sự kiện phải tồn tại trong manifest đích; dải phiên bản trong `dependsOn` đã chấp nhận code hiện tại theo ADR-016 §5.
- Đổi hoặc bỏ sự kiện đang có subscriber ở module khác là đổi hợp đồng không tương thích: major theo ADR-016 §5. CI C02-S10 đã bắt.
- **Kiểu subscriber được phép ở C04:**
  - `kind: 'internal'`: mọi module.
  - `kind: 'external'`: **chỉ manifest lõi tin cậy**, vì khung gọi ra ngoài 3 bước (ADR-004 §6, `outbound_request`) chuyển sang C10. Module thường khai `external` bị validator từ chối tới khi C10 có khung đó. Lõi dùng `external` phải ghi trong ADR lý do hiệu ứng "ít nhất một lần" chấp nhận được (mục 7 cho email mời).
- `retry` trong SDK giữ hai giá trị: `internal` là bộ `internal` của ADR-004 §7; `external` là bộ ADR-004 §7 gọi là `connector`. Không đổi tên trong SDK.
- Subscriber nền tảng `platform.rules` (nghe theo luật của workspace, không theo danh sách cố định) do ADR-011/C09 quyết định; C04 không mở ngoại lệ "nghe mọi sự kiện".
- **Phiên bản sự kiện:** chưa có hàm nâng cấp payload (ADR-004 §2) ở C04. Để hoãn mà an toàn:
  - registry từ chối manifest khai sự kiện `version` khác `1` cho tới khi story nâng cấp payload được làm (trước sự kiện đầu tiên lên phiên bản 2);
  - consumer gặp sự kiện trong outbox có `version` khác phiên bản đang khai thì lỗi không thử lại (`event.version_unsupported`), không gọi handler.

### 2. Việc nền theo vòng đời module (cổng kỹ thuật 2, bổ sung ADR-016 §7)

| Thời điểm | Module của subscriber | Xử lý |
|---|---|---|
| Lúc chuyển phát | Lõi | Luôn tạo việc |
| Lúc chuyển phát | Module thường `active` ở workspace của sự kiện | Tạo việc |
| Lúc chuyển phát | Chưa cài hoặc `disabled` | **Không tạo việc**, không đổi con trỏ chuyển phát (mục 3). Sự kiện vẫn được đánh dấu `dispatched_at` khi đã xét xong mọi subscriber |
| Lúc chạy việc | Không còn active hoặc code không qua gate ADR-016 §7 | Không gọi handler. Ghi `processed_event` với `outcome = 'skipped_inactive'`; với `ordered` nâng con trỏ xử lý lên `seq` của sự kiện, để lần bật lại không bị kẹt. Log `subscriber.skipped_inactive` (không dữ liệu cá nhân) |
| Cài lại / bật lại | | Nhận sự kiện **chuyển phát sau lúc bật**. Không nhận bù, không phát lại |

- Trạng thái được đọc **lúc chuyển phát** và **lúc chạy**, không cache xuyên transaction (giống ADR-016 §7). Module bật trong vài giây giữa lúc sự kiện commit và lúc chuyển phát có thể nhận sự kiện đó; chấp nhận.
- Gate lúc chạy là gate hiện có của Lớp lệnh/truy vấn (ADR-016 §7), chạy trong cùng transaction với lô lệnh của handler; wrapper chỉ kiểm thêm một lần trước khi gọi handler để không tốn công đọc dữ liệu.
- Module bên phát không thể bị gỡ khi module nghe nó còn active, vì phụ thuộc đã khai ở mục 1 và ADR-016 §7 chặn gỡ khi còn dependent.
- Việc chạy bù cho module bật lại (nếu sau này cần, ví dụ đồng bộ read model) là công cụ phát lại riêng, cần ADR mới.

### 3. Bộ chuyển phát, consumer và thứ tự (cổng kỹ thuật 3; bổ sung ADR-004 §4, thay một phần §5)

**Bộ chuyển phát** (trong `workers`, giữ ADR-004 §4 trừ các điểm dưới):

- Bầu một bản chạy: `pg_try_advisory_lock` theo phiên trên **một kết nối trực tiếp** `kitbase_sys`; kết nối này cũng `LISTEN outbox_event`. Tiến trình dự phòng thử lấy khoá mỗi 5 giây. Kết nối bật TCP keepalive (nhàn 10 giây, cách 5 giây, 3 lần) để khoá của tiến trình chết được nhả trong khoảng 25 giây. Mục tiêu tiếp quản ≤ 30 giây (S02-5).
- Mỗi vòng là một transaction `withSystem('outbox.dispatch')`, mở đầu bằng `pg_advisory_xact_lock` cùng khoá. Nhờ vậy kể cả một bản "zombie" còn chạy dở cũng không chuyển phát song song. Chọn `WHERE dispatched_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE` (không cần `SKIP LOCKED` vì chỉ một transaction chuyển phát tại một thời điểm). Lặp tới khi hết sự kiện.
- Trigger `AFTER INSERT ... FOR EACH STATEMENT` trên `outbox_event` gọi `pg_notify('outbox_event', '')`. Payload rỗng ở C04: không có dữ liệu cá nhân và không cần ID. Payload cho đẩy thời gian thực (ADR-004 §9) quyết định ở C05.
- Quét dự phòng mỗi 2 giây khi không nhận được tín hiệu (S02-6 ≤ 3 giây).
- Thêm việc bằng API thêm theo lô của pg-boss qua adapter Kysely trên transaction của vòng (`fromKysely(trx)`), không gọi `send` từng việc.
- Mỗi việc chỉ mang `{ eventId, workspaceId, prevSeq? }`. Không có payload sự kiện, không dữ liệu cá nhân.

**Con trỏ thứ tự** (thay ADR-004 §5 bước 3):

- Bảng `platform.dispatch_cursor(workspace_id, subscriber, aggregate_type, aggregate_id, last_seq)`: số thứ tự của sự kiện **gần nhất đã giao cho subscriber này** trên bản ghi gốc. Chỉ bộ chuyển phát ghi.
- Với subscriber `ordered`, trong transaction chuyển phát: `prevSeq` của việc = `last_seq` hiện tại (0 nếu chưa có); rồi đặt `last_seq = seq` của sự kiện. Việc dùng `singletonKey = aggregate_type:aggregate_id` trên hàng đợi `key_strict_fifo`.
- Vì `aggregate_seq` khoá dòng của bản ghi tới khi commit (ADR-004 §1), sự kiện seq N luôn commit trước khi seq N+1 được ghi, nên bộ chuyển phát luôn thấy seq N trước. Sự kiện không có trong `on` và sự kiện lúc module tắt không làm thay đổi `dispatch_cursor`, nên không tạo khoảng trống.
- Consumer dùng `platform.consumer_cursor(workspace_id, subscriber, aggregate_type, aggregate_id, last_seq)`, khoá dòng này trong transaction xử lý:
  - `seq ≤ last_seq` → cũ hoặc trùng: ghi `processed_event`, không gọi handler (S04-2);
  - `prevSeq > last_seq` → sự kiện trước đã giao mà chưa xử lý: lỗi **có thử lại** `ordered.waiting`. Bình thường không xảy ra vì `key_strict_fifo` giữ việc sau đứng chờ; nếu xảy ra (thư viện đổi hành vi, việc bị xoá ngoài lệnh vận hành) thì việc đi vào hàng lỗi và hiện ra cho đội, **không bao giờ chạy sai thứ tự**;
  - `prevSeq = last_seq` → xử lý, đặt `last_seq = seq` trong cùng transaction.
- Đúng/sai thứ tự chỉ dựa vào hai con trỏ (C3); `key_strict_fifo` chỉ để việc sau không tốn lượt thử khi việc trước còn đang thử hoặc đã lỗi hẳn (ADR-004 C3 giữ nguyên tinh thần).

**Consumer `internal`: một sự kiện, một transaction** (làm rõ ADR-004 §5 bước 5–6):

- Wrapper chạy trong `withWorkspace(job.workspaceId, { kind: 'system', name: 'subscriber:<id>' })`. Đọc sự kiện theo `eventId` qua RLS; không thấy (T6, sự kiện đã quá hạn giữ) → lỗi không thử lại `event.not_found`, không gọi handler.
- Kiểm `type ∈ on` của subscriber và `version` (mục 1).
- Handler nhận `ctx.event`, `ctx.query(...)` (truy vấn công khai, transaction đọc riêng) và `ctx.execute(commands)` **gọi được tối đa một lần cho mỗi sự kiện** (một lô có thể có nhiều lệnh). Gọi lần hai → lỗi không thử lại `subscriber.multiple_batches`.
- `ctx.execute` gọi `CommandBus.applyDirect` với:
  - actor `{ kind: 'system', name: 'subscriber:<id>' }`, nguồn `{ kind: 'system', job: 'subscriber:<id>' }`. Không thêm loại nguồn mới vào ADR-002; nhật ký lệnh C03-S06 hiện `subscriber:<id>` từ trường `job` (S03-4);
  - khoá chống trùng `<subscriber>:<eventId>` (ADR-002 §10);
  - một tham số **chỉ platform dùng được** (không có trong SDK) để ghi `processed_event` và cập nhật `consumer_cursor` **trong cùng transaction** với lô lệnh, sau khi kiểm thứ tự lại dưới khoá. Lỗi ở bất kỳ bước nào → rollback cả lô và dấu xử lý, việc được thử lại (S03-5).
- Handler không gọi lệnh nào → wrapper tự ghi `processed_event` và con trỏ trong một transaction riêng.
- **Giới hạn lệnh của subscriber** (bổ sung ADR-002 §6): khi nguồn là `system` với `job` bắt đầu bằng `subscriber:`, Lớp lệnh chỉ cho lệnh có `system` trong `sources` **và** thuộc chính module của subscriber, module trong `dependsOn` của nó hoặc lõi; danh sách lấy từ registry. Trái → `command.source_forbidden`, ghi nhật ký từ chối như ADR-002 §7, việc vào hàng lỗi không thử lại (S03-7).
- Hai việc trùng chạy song song: lần sau chờ ở khoá `consumer_cursor` / unique của `processed_event` và `idempotency_key`, rồi thấy đã xử lý (S03-3).

**Hàng việc lỗi và gỡ kẹt** (cổng kỹ thuật 3, bổ sung ADR-004 §7):

- Lỗi không nên thử lại (dữ liệu sai, T6, bị từ chối quyền/nguồn, phiên bản không hỗ trợ) → việc vào trạng thái lỗi hẳn ngay, không thử lại (S01-4).
- Hết lượt thử hoặc lỗi hẳn → hàng việc lỗi `dlq.<subscriber>`; consumer của hàng này ghi `platform.job_failure` (mục 5). Việc lỗi gốc vẫn ở trạng thái lỗi trong pg-boss (giữ 30 ngày), nên với `ordered` nó tiếp tục chặn các việc sau **cùng `singletonKey`**; bản ghi khác không bị ảnh hưởng (S04-3, S04-4).
- **Gỡ kẹt bằng lệnh vận hành** `pnpm ops:jobs` (cùng kiểu `pnpm admin:allowlist`), chỉ người của đội có quyền truy cập máy chủ chạy; không có API, màn admin hay công cụ agent:
  - `list [--unresolved]`: liệt kê việc lỗi; dòng có `ordered` là "bản ghi R đang kẹt ở subscriber X" (S04-4).
  - `retry <failureId> --reason <mã>`: cho việc lỗi gốc chạy lại với lượt thử mới. Thành công thì con trỏ tiến, các việc sau chạy tiếp đúng thứ tự (S04-5).
  - `skip <failureId> --reason <mã>`: (1) `withWorkspace(workspace, { kind: 'system', name: 'ops:<OPS_ACTOR>' })` ghi `processed_event` `outcome = 'skipped_by_operator'` và, với `ordered`, đặt `consumer_cursor.last_seq = seq` **chỉ khi** `last_seq = prevSeq` của việc đó (nếu không thì từ chối, báo lệch); (2) `withSystem('ops.jobs')` xoá việc lỗi gốc khỏi pg-boss để nhả khoá. Chạy lại lệnh sau khi chết giữa (1) và (2) là an toàn.
  - Từ chối `retry` việc đã quá 29 ngày (sau đó dấu chống trùng 30 ngày có thể đã bị dọn).
  - `OPS_ACTOR` bắt buộc (như `DEPLOY_ACTOR`). Mỗi lần `retry`/`skip` ghi vào `job_failure` các cột `resolution`, `resolved_by`, `resolved_at`, `resolution_reason` (mã trong danh sách cố định, không văn bản tự do) và một dòng log `ops.job_resolved`. Đây là nhật ký gỡ kẹt (S04-5).
- Việc theo lịch và việc không có workspace dùng cùng cơ chế, `workspace_id` để trống.

### 4. Quyền `kitbase_sys` và bảng mới (cổng kỹ thuật 4, bổ sung ADR-003 §3)

| Đối tượng | Quyền `kitbase_sys` | Policy / ràng buộc | Dùng cho |
|---|---|---|---|
| `platform.outbox_event` | Đã có `SELECT, UPDATE`; **thêm `DELETE`** | Thêm policy `AS RESTRICTIVE FOR DELETE` chỉ cho dòng `dispatched_at IS NOT NULL AND dispatched_at < now() - interval '90 days'`. Database tự chặn xoá sự kiện chưa chuyển phát | Chuyển phát, dọn |
| `platform.module_install` | **Thêm `SELECT (workspace_id, module_id, status)`** | Policy `FOR SELECT` | Lọc module active lúc chuyển phát |
| `platform.dispatch_cursor` (**mới**, theo workspace) | `SELECT, INSERT, UPDATE` | `register_tenant_table` + policy cho `kitbase_sys`; chỉ bộ chuyển phát ghi | Con trỏ chuyển phát |
| `platform.processed_event` (**mới**, theo workspace) | `SELECT, DELETE` (đã có trong `system-tables.ts`) | Policy `AS RESTRICTIVE FOR DELETE` chỉ dòng quá 30 ngày | Dọn |
| `platform.idempotency_key` | Đã có `SELECT, DELETE` | Thêm policy `AS RESTRICTIVE FOR DELETE` chỉ dòng quá 30 ngày (ADR-002 §10) | Dọn |
| `platform.job_failure` (**mới, toàn cục**) | `SELECT, INSERT, UPDATE, DELETE` | Không RLS, `kitbase_app` không có quyền. Có cột `workspace_id` (có thể trống) chỉ để tra cứu | Ghi nhận việc lỗi |
| `platform.ops_alert` (**mới, toàn cục**) | `SELECT, INSERT, UPDATE, DELETE` | Như trên | Cảnh báo cho đội có chống lặp |
| Schema `pgboss` | Đã có DML; **không DDL** | | Hàng đợi |

- `platform.consumer_cursor` (**mới**) và `processed_event` là bảng hạ tầng theo workspace (`register_tenant_table`), `kitbase_app` ghi trong `withWorkspace`. `dispatch_cursor` cũng đăng ký như vậy để T1/T3 phủ chung; code chỉ ghi nó từ bộ chuyển phát.
- `kitbase_sys` **vẫn không có quyền gì trên schema của module** và không ghi được bảng ghi qua lệnh. T2 cập nhật đúng bảng trên, không hơn.
- Thêm `platform.job_failure`, `platform.ops_alert` vào `global-tables.ts` (review của Tech Lead là ADR này). Thêm purpose `ops.jobs` vào `systemPurposeSchema`; dùng lại `outbox.dispatch`, `job.queue`, `maintenance`.
- Việc dọn (`maintenance`) chỉ chạm các bảng hạ tầng trên, xoá theo lô 5.000 dòng mỗi transaction để không giữ khoá lâu; S05-6 kiểm bằng T2 và một test chạy dọn rồi so số dòng mọi bảng nghiệp vụ.
- Payload việc không chứa dữ liệu cá nhân, nên ngoại lệ "xoá việc ngay khi xong" của ADR-014 §6 không cần ở C04.

### 5. Báo cho đội trước C14 (cổng kỹ thuật 5)

- `platform.job_failure`: `id, failed_at, queue, subscriber (null với việc của nền tảng), job_id, workspace_id null, event_id null, aggregate_type null, aggregate_id null, ordered, error_code, attempts` + các cột gỡ kẹt ở mục 3. **Chỉ mã lỗi**, không lưu thông điệp lỗi, payload hay stack (thông điệp của Postgres/SMTP có thể chứa email). Đủ cho S01-3.
- Mã lỗi là chuỗi cố định do code đặt (`event.not_found`, `command.rejected:<mã>`, `smtp.unavailable`, `job.timeout`…). Lỗi không phân loại được ghi `unknown`.
- `platform.ops_alert(key, kind, opened_at, last_notified_at, resolved_at, details jsonb)`: một dòng cho mỗi tình trạng đang mở. `details` chỉ số đếm và thời lượng.
- Log: pino JSON, mỗi cảnh báo một dòng mức `error` với trường `alert` là mã cố định (`outbox.lag`, `job.failed`, `ordered.blocked`, `ops.job_resolved`). Không ghi payload sự kiện, đầu vào lệnh, email hay token (luật 6); test S01-7, S06-8 kiểm bằng dữ liệu fixture có tên/email/SĐT.
- Đội đọc bằng `pnpm ops:jobs list` và log. C14 nối báo động ra kênh ngoài từ cùng bảng và mã log; ADR-012 chọn dịch vụ theo dõi lỗi.

### 6. pg-boss, tiến trình `workers` và cách chạy (cổng kỹ thuật 6)

- **Ghim chính xác** một bản pg-boss 12 (≥ 12.20, không dùng `^`), như ADR-004 rủi ro.
- **Schema qua migration:** SQL tạo schema `pgboss` sinh bằng hàm sinh SQL của chính bản đã ghim, commit thành một file migration mới, chạy bằng `kitbase_owner` trong `pnpm db:migrate`, kèm `GRANT` DML cho `kitbase_sys`. Nâng pg-boss = migration mới sinh từ hàm nâng cấp của bản mới; không sửa migration đã merge.
- **Hàng đợi tạo ở bước deploy:** sau khi đăng ký snapshot (ADR-016 §6), `db:migrate` tạo hàng đợi cho mọi subscriber trong registry của bản build, hàng việc lỗi `dlq.<subscriber>` và hàng của việc theo lịch. Không chia partition theo hàng đợi. Thêm subscriber mới = deploy, không sửa `packages/platform` (S02-9).
- **Runtime:** pg-boss chạy với tự tạo/nâng schema **tắt**, dùng pool `kitbase_sys`. Lúc khởi động `workers` kiểm: phiên bản schema `pgboss` khớp bản code, đủ hàng đợi cho registry, snapshot khớp như API (ADR-016 §5). Thiếu → không sẵn sàng và thoát mã lỗi; không tự ghi gì (S01-1).
- `apps/workers` (ADR-001): một tiến trình gồm bộ chuyển phát, consumer, việc theo lịch. Biến môi trường như `api` (`DATABASE_APP_URL`, `DATABASE_SYS_URL`, SMTP, `INVITATION_TOKEN_SECRET`, `APP_ORIGIN`) và `WORKERS_HEALTH_PORT` cho `/healthz` (sẵn sàng sau kiểm khởi động). `api` không chạy pg-boss ở C04.
- **Chạy trên máy:** `pnpm db:migrate`, rồi `pnpm dev:api` và `pnpm dev:workers` song song; README chạy máy cập nhật.
- **Trong CI:** test tích hợp dựng runtime `workers` trong cùng tiến trình Vitest trên Postgres testcontainers, với khoảng thử lại/quét rút ngắn qua cấu hình. E2E: `packages/config/e2e-server.ts` khởi động thêm tiến trình `workers` và chờ `/healthz`.
- **Ngân sách kết nối** giữ ADR-003 §5: `workers` ≈ app 5 + sys 5 + 1 kết nối trực tiếp (khoá + LISTEN). Song song mỗi hàng đợi: `internal` 5, `external` 3 (ADR-004 §7); vượt pool thì việc chờ kết nối, không mở thêm.
- **Thời gian chạy tối đa một việc:** 2 phút (cấu hình được); quá giờ coi là lỗi tạm thời và thử lại. Tiến trình chết giữa chừng → việc được chạy lại sau khi hết hạn (S01-5).
- **Dừng bình thường** (`SIGTERM`/`SIGINT`): nhả khoá chuyển phát, ngừng nhận việc mới, chờ việc đang chạy tối đa **25 giây**, rồi thoát (S01-6). Việc chưa xong được chạy lại như trường hợp chết.
- **Việc theo lịch** (bổ sung ADR-004 §10, §11), giờ cron tính theo UTC:

  | Việc | Lịch | Làm gì |
  |---|---|---|
  | `platform.cleanup` | Hằng ngày 20:00 UTC (03:00 giờ Việt Nam) | Xoá `outbox_event` đã chuyển > 90 ngày; `processed_event`, `idempotency_key` > 30 ngày; `job_failure` và `ops_alert` đã giải quyết > 90 ngày. Việc pg-boss: xong giữ 7 ngày, lỗi giữ 30 ngày bằng cơ chế dọn của pg-boss |
  | `platform.outbox_lag` | Mỗi phút; chạy thêm một lần lúc khởi động | Sự kiện chưa chuyển cũ nhất chờ > 60 giây → mở `ops_alert` `outbox.lag` và log; còn mở thì nhắc lại **mỗi 60 phút**; dưới ngưỡng thì đóng và log một lần (S05-3) |
  | `platform.custom_scale` (thêm 27/12/2026, ADR-021 làm rõ #327) | Hằng ngày 20:30 UTC (03:30 giờ Việt Nam) | Bảng có `custom` có workspace vượt 200.000 dòng → mở `ops_alert` `custom.scale:<module>.<bảng>`; hết vượt thì đóng. Cách đếm (lọc bằng `reltuples`, đếm có chặn trên qua RLS từng workspace) ở đầu ADR-021 |

  - Mỗi khung giờ chạy đúng một lần dù nhiều tiến trình (cơ chế lịch của pg-boss). Lỗi thử lại theo bộ `internal`.
  - Không chạy bù khung giờ đã lỡ: hai việc trên xét theo tuổi dữ liệu, lần kế tiếp tự làm phần còn thiếu (S05-5 "nhiều nhất một lần" được thoả với 0 lần).
  - Đánh dấu ChangeSet hết hạn (ADR-004 §10) **không cần**: C03 đã tính `expired` lúc đọc và lúc duyệt.

### 7. Email mời qua subscriber (cổng kỹ thuật 7, thay một phần ADR-014 §6)

- Subscriber lõi `identity.send_invitation_email`: nghe `identity.member_invited`, `identity.invitation_resent`; `kind: 'external'`, `retry: 'external'` (10 lần, khoảng 2–3 giờ), **không** `ordered`.
- Mỗi lần chạy, trong `withWorkspace` đọc lời mời, tên workspace, email người mời. Chỉ gửi khi: `status = 'pending'`, chưa hết hạn, và `send_seq` trong DB **bằng** `sendSeq` của sự kiện. `send_seq` trong DB lớn hơn → liên kết đã cũ, bỏ qua (S06-3); đã huỷ/nhận/hết hạn → bỏ qua (S06-4). Bỏ qua thì ghi `processed_event` `outcome = 'skipped_stale'`.
- Token dựng ngay lúc gửi từ `invitation_id` và `send_seq` (ADR-014 §3). Payload việc, `job_failure`, log không có email hay token.
- Gửi SMTP **ngoài transaction**, rồi ghi `processed_event` trong transaction riêng. Header `Message-ID` cố định theo `invitationId` + `sendSeq` để dịch vụ thư có thể gộp bản trùng.
- **Hiệu ứng "ít nhất một lần":** nếu tiến trình chết sau khi SMTP nhận thư mà trước khi ghi dấu xử lý, lần chạy lại gửi thêm một thư cùng liên kết. Chấp nhận vì không tốn tiền, liên kết vẫn đúng, khe thời gian rất hẹp. Lời mời gửi lỗi thông thường (SMTP từ chối hoặc không kết nối) không tạo thư trùng (S06-2).
- **Một cổng `Mailer` duy nhất** (`smtpMailer`), gọi từ `workers`. Bỏ ý "bản `Mailer` gửi qua hàng đợi": thư đã dựng chứa email và token, không được vào hàng đợi.
- **API:** bỏ `createInvitationDelivery`; lệnh mời/gửi lại trả kết quả ngay sau commit, không chờ SMTP. **Bỏ trường `emailFailed`** khỏi phản hồi của hai lệnh này; admin bỏ nhánh hiện C2f/C3f dựa trên trường đó, C2f/C3f chỉ còn cho lỗi lưu lời mời. Admin và API deploy cùng nhau nên không cần giữ tương thích.
- Hết lượt thử → `job_failure` (`error_code` như `smtp.unavailable`) và log `job.failed`; lời mời vẫn ở "Lời mời đang chờ", Chủ bấm "Gửi lại" (Q1).
- Email đăng nhập: giữ gửi thẳng trong yêu cầu (Q2). Thu hồi phiên sau khi gỡ thành viên cuối: giữ chạy ngay sau commit trong API (Q2). Xem lại theo điều kiện ở mục "Khi nào xem lại".

### 8. Các phần dời đi không trái ADR-004 và ADR-014 §6 (cổng kỹ thuật 8)

| Phần | ADR gốc | Kết luận |
|---|---|---|
| `webhook_inbox`, endpoint token, xác thực chữ ký | ADR-004 §8 | Không trái: ADR-004 không gắn với epic nào. C10 áp dụng nguyên §8; quyền đã có sẵn trong `system-tables.ts` |
| `outbound_request`, `partner_key`, `lookup_then_create`, báo lỗi kết nối cho Chủ | ADR-004 §6, §7 | Không trái, với điều kiện ở mục 1: module thường chưa được khai `external` cho tới C10 |
| Nâng cấp payload giữa phiên bản | ADR-004 §2 | Không trái, với chốt chặn ở mục 1: chưa có sự kiện phiên bản 2 thì chưa cần; registry từ chối phiên bản ≠ 1 cho tới khi có |
| Đẩy thời gian thực lên admin | ADR-004 §9 | Không trái: C05 quyết định payload `NOTIFY` và SSE; C04 để payload rỗng |
| Lịch do module/kit khai, đối soát GHN | ADR-004 §10 | Không trái: thêm khi module đầu tiên cần (C06/C09/C10) |
| Email đăng nhập, thu hồi phiên vẫn chạy trong `api` | ADR-014 §6 | **Thay một phần** ADR-014 §6 như mục 7 (Q2 đã chốt 30/10/2026). Vẫn đúng luật 5: gửi ngoài transaction |
| `job_failure` trước khi có báo động ra kênh ngoài | ADR-004 §7 "báo đội qua theo dõi lỗi" | Một phần: C04 ghi bảng + log; kênh ngoài ở C14/ADR-012 |

## Hệ quả

**Với bạn (product owner):**

- Không thêm dịch vụ hạ tầng hay chi phí: vẫn chỉ Postgres, thêm một tiến trình chạy cùng mã nguồn.
- Chủ mời thành viên thấy kết quả ngay; email tự gửi lại khi hệ thống thư lỗi tạm thời. Đổi lại, Chủ **không còn thấy báo lỗi email ngay**; nếu sau 2–3 giờ vẫn lỗi, đội thấy, Chủ vẫn bấm "Gửi lại" như cũ.
- Hiếm khi (tiến trình chết đúng lúc vừa gửi), người được mời có thể nhận hai email giống nhau.
- Module tắt rồi bật lại không "nhớ" những gì xảy ra lúc tắt.
- Gỡ kẹt là việc của đội kỹ thuật qua lệnh vận hành, chưa có màn hình.

**Với đội:**

- Dễ: viết subscriber chỉ cần khai trong manifest và viết handler; thứ tự, chống trùng, workspace, thử lại do platform lo; thêm subscriber không sửa lõi.
- Khó hơn:
  - Muốn nghe sự kiện module khác phải khai phụ thuộc.
  - Handler `internal` chỉ gọi được một lô lệnh cho mỗi sự kiện.
  - Module thường chưa gọi ra ngoài được tới C10.
  - Nâng pg-boss phải sinh migration.
- Việc phải làm (theo story):

  | Story | Mục ADR | Việc chính |
  |---|---|---|
  | S01 | 4, 5, 6 | `apps/workers`, pg-boss ghim + migration schema, tạo hàng đợi ở `db:migrate`, kiểm khởi động, thử lại/hàng lỗi, `job_failure`, dừng bình thường, log không PII |
  | S02 | 1, 2, 3, 4 | Trigger `NOTIFY`, bộ chuyển phát (khoá phiên + khoá transaction), lọc module active, `dispatch_cursor`, kiểm `on` theo `dependsOn`, chặn `external` ở module thường, chặn phiên bản ≠ 1 |
  | S03 | 3 | Wrapper consumer, `processed_event`, tham số platform-only của `CommandBus`, giới hạn lệnh theo module, một lô/sự kiện, T6 |
  | S04 | 3, 5 | `consumer_cursor` với `prevSeq`, `key_strict_fifo`, `pnpm ops:jobs list/retry/skip` |
  | S05 | 4, 5, 6 | `platform.cleanup`, `platform.outbox_lag`, `ops_alert`, policy xoá giới hạn tuổi |
  | S06 | 7 | Subscriber email mời, bỏ gửi trong API và `emailFailed`, `Message-ID` cố định |

- Ghi chú thay đổi: `packages/sdk` (quy tắc `on`, chặn `external`/phiên bản), `packages/platform` (CommandBus, registry) cần changelog theo ADR-016 §5.

## Cần kiểm khi dựng

- Tên chính xác của tuỳ chọn tắt tự tạo/nâng schema, hàm sinh SQL tạo và nâng schema, thêm việc theo lô qua `fromKysely` trong bản pg-boss được ghim.
- Cách đưa một việc vào trạng thái lỗi hẳn **không thử lại** (lỗi không nên thử lại) mà vẫn chuyển sang hàng việc lỗi và vẫn chặn khoá `key_strict_fifo`. Không có API thì Dev nêu trong issue trước khi tự làm cách khác.
- `key_strict_fifo`: việc ở trạng thái thử lại (có `startAfter`) và lỗi hẳn có chặn việc sau cùng khoá không; `retry`/xoá việc lỗi có nhả khoá không. Sai thì đúng/sai thứ tự không đổi (mục 3), chỉ thêm việc vào hàng lỗi; ghi kết quả vào PR S04.
- `createQueue` của bản ghim có chạy DDL không (chia partition theo hàng đợi). Đã đặt việc tạo hàng đợi ở bước deploy để không phụ thuộc kết quả này.
- Khoá phiên được nhả trong ≤ 30 giây khi tiến trình giữ khoá bị `SIGKILL` và khi mất mạng, với cấu hình keepalive ở mục 3.
- p95 commit → bắt đầu handler ≤ 1 giây và lô 500 sự kiện ≤ 10 giây trên testcontainers (S02-1, S02-8).

## Khi nào xem lại

- Các điều kiện của ADR-004 "Khi nào xem lại" (độ trễ, số sự kiện/giây, số dòng).
- Có module cần nghe sự kiện của module không phụ thuộc trực tiếp (phụ thuộc tuỳ chọn) → ADR bổ sung mục 1.
- Có module cần nhận bù sự kiện lúc tắt (read model, đồng bộ) → công cụ phát lại, ADR mới.
- Số lần gỡ kẹt bằng tay > 5 lần/tháng → cân nhắc tự xử lý hoặc màn cho Chủ.
- Tỉ lệ thư trùng do khe "ít nhất một lần" được báo lại, hoặc chuyển sang dịch vụ email có khoá chống trùng (C14/ADR-008) → dùng khoá đó.
- Email đăng nhập gửi lỗi > 1% hoặc thấy lần thu hồi phiên lỗi trong log → xem lại Q2.
- C10 có khung gọi ra ngoài 3 bước → mở `kind: 'external'` cho module thường.
