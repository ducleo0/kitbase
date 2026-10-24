# ADR-002 · Lớp lệnh: chạy thử, bản nháp, áp dụng, nhật ký, hoàn tác

Trạng thái: đã duyệt (23/10/2026); bổ sung bởi ADR-014, ADR-015
Ngày: 2026-10-23
Liên quan: ADR-001 (stack), ADR-003 (workspace, quyền), ADR-004 (outbox), ADR-005 (manifest) · `overview.md` §2.5, §2.11, §4 · `prd-mvp.md` §6–8 · `CLAUDE.md` luật 1, 3, 5

## Bối cảnh

Luật 1: mọi thay đổi dữ liệu nghiệp vụ đi qua Lớp lệnh. Lối vào gồm agent, admin, website, luật tự động, webhook connector, việc nền.

Yêu cầu rút từ PRD và overview:

| # | Yêu cầu | Nguồn |
|---|---|---|
| R1 | Agent chỉ đề xuất; mọi ghi của agent thành bản nháp chờ người duyệt. **0 thay đổi áp dụng mà không có người duyệt** | PRD §7, M7 |
| R2 | Bản nháp cho thấy đúng những gì sẽ đổi, kể cả tự động hoá sẽ chạy và việc gọi ra ngoài (phí, không hoàn tác) | PRD §6 bước 6, 10 |
| R3 | Agent chỉ làm được điều người đang chat có quyền làm; nhân viên không duyệt được thao tác ngoài quyền | PRD §7, ca biên §6 |
| R4 | Nhật ký: ai tạo, ai duyệt, agent đề xuất gì, GHN báo gì, ZNS gửi lúc nào; trước/sau | PRD §6 bước 13 |
| R5 | Hoàn tác được; thao tác gọi ra ngoài đánh dấu rõ là không hoàn tác được | PRD §5, NT §3 |
| R6 | Chặn thao tác sai nghiệp vụ và nói lý do (ví dụ huỷ đơn đã giao xong) | PRD §6 ca biên |
| R7 | Bấm hai lần, mạng chập chờn, webhook gửi trùng không tạo hai đơn hay hai vận đơn | `overview.md` §8 |
| R8 | Nguồn của mỗi thay đổi đo được (M5: % thay đổi có nguồn agent; M6: % bản nháp duyệt không sửa) | PRD §8 |

Prototype (`kitbase.html`) đã có `applyOp`, `buildDraft` và hoàn tác bằng ảnh chụp toàn bộ state. Bản thật cần giữ hành vi đó nhưng chạy trên Postgres, nhiều người dùng cùng lúc.

Quy mô: vài trăm lệnh/ngày cho cả pilot. Lô lớn nhất dự kiến là đổi giá hàng loạt khoảng 500 biến thể.

## Các phương án

### A. Ghi nhận thay đổi (cho nhật ký trước/sau, bản diff, lệnh đảo ngược)

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A1. Trigger Postgres chung trên mọi bảng nghiệp vụ** ghi từng dòng thay đổi vào `audit_change` | Không handler nào quên ghi được. Bắt cả thay đổi của lệnh lồng và luật nội bộ. Kèm một trigger chặn mọi ghi không mang mã lệnh, tức luật 1 được giữ ngay ở database | Code trigger viết bằng PL/pgSQL; mỗi dòng ghi thêm một dòng nhật ký | Thấp |
| A2. Handler ghi qua helper repository, helper tự ghi diff | Toàn TypeScript | Handler dùng thẳng transaction là lọt nhật ký; phải có luật lint và review để giữ | Thấp |
| A3. Event sourcing (sự kiện là nguồn sự thật, bảng là bản chiếu) | Lịch sử đầy đủ, chiếu lại được | Phức tạp hơn hẳn cho đội nhỏ: projection, snapshot, đổi schema sự kiện; Dev agent dễ sai | Rất cao |

### B. Áp dụng bản nháp

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| B1. Lưu diff, khi duyệt thì áp diff | Áp đúng điều đã xem | Diff cũ áp lên dữ liệu mới có thể sai (tồn kho, giá đã đổi); bỏ qua kiểm tra nghiệp vụ | Trung bình |
| B2. Chạy lại lô lệnh trên dữ liệu mới nhất, áp luôn dù kết quả khác (prototype) | Luôn đúng nghiệp vụ hiện tại | Có thể áp điều người duyệt chưa thấy, vi phạm R1 | Thấp |
| **B3. Chạy lại lô lệnh trên dữ liệu mới nhất, so "dấu vân tay" với bản đã duyệt; khác thì không lưu mà trả bản nháp mới để duyệt lại** | Đúng nghiệp vụ hiện tại **và** không bao giờ áp điều chưa được xem | Thỉnh thoảng phải duyệt lại; cần ID tạo mới lặp lại được giữa hai lần chạy | Thấp |
| B4. Khoá dữ liệu từ lúc chạy thử tới lúc duyệt | Không bao giờ lệch | Giữ khoá hàng phút tới hàng giờ, chặn người khác và website | Cao |

### C. Hoàn tác

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| C1. Ảnh chụp toàn bộ dữ liệu (prototype) | Đơn giản | Không dùng được khi nhiều người cùng sửa; nặng | — |
| C2. Khôi phục từng dòng từ nhật ký | Tổng quát, không cần code từng lệnh | Bỏ qua máy trạng thái và kiểm tra nghiệp vụ; sự kiện phát ra chung chung nên consumer (website, luật) không biết phản ứng gì | Trung bình |
| **C3. Lệnh đảo ngược do từng lệnh khai báo, đầu vào lấy từ nhật ký trước/sau; nền tảng kiểm xung đột trước khi chạy** | Hoàn tác đi qua đúng Lớp lệnh: kiểm quyền, phát sự kiện thật, có nhật ký. Đúng quy ước sẵn có trong `dev.md` | Mỗi lệnh phải khai báo phần đảo ngược (hoặc nói rõ là không có) | Thấp |

### D. Mức cô lập transaction

| Phương án | Ưu | Nhược |
|---|---|---|
| **D1. READ COMMITTED + khoá dòng tường minh** (`SELECT … FOR UPDATE` trên bản ghi gốc) + cập nhật có điều kiện (`stock = stock - n WHERE stock >= n`) | Mặc định của Postgres, ai cũng hiểu, ít lỗi phải chạy lại | Handler phải nhớ khoá bản ghi gốc. Có `ctx.lock()` và test |
| D2. SERIALIZABLE | Tự bắt mọi xung đột | Nhiều lỗi chạy lại giả; khó hiểu khi gỡ lỗi |

## Quyết định

**Nói gọn:**

- **Mọi thay đổi dữ liệu đi qua một cửa gọi là "lệnh".** Không có lối tắt. Database tự chặn mọi lần ghi không đi qua cửa này.
- **Agent chỉ được "chạy thử".** Hệ thống làm thử toàn bộ rồi huỷ, ra một **bản nháp** cho bạn xem trước đúng những gì sẽ đổi, gồm cả tin ZNS sẽ gửi, phí GHN và thao tác nào không hoàn tác được.
- **Khi bạn bấm duyệt, hệ thống làm lại thật trên dữ liệu mới nhất.** Nếu kết quả khác bản bạn đã xem (ví dụ có người vừa sửa giá), hệ thống **không lưu** mà đưa bản nháp mới để bạn duyệt lại. Không bao giờ áp dụng điều bạn chưa thấy.
- **Agent không có nút "áp dụng".** Chỉ người bấm duyệt trên admin mới áp dụng được. Người đó phải có quyền làm **từng** thay đổi trong bản nháp.
- **Mọi lần áp dụng đều ghi nhật ký:** ai làm, lúc nào, từ đâu (agent đề xuất, ai duyệt, GHN báo, tự động hoá), giá trị trước và sau. Lần bị từ chối vì thiếu quyền cũng được ghi.
- **Hoàn tác = chạy "lệnh ngược".** Nếu sau đó đã có người sửa tiếp đúng chỗ đó, hệ thống từ chối hoàn tác và nói rõ vì sao, thay vì ghi đè.
- **Thao tác gọi ra ngoài** (tạo vận đơn, gửi ZNS) được đánh dấu **"không hoàn tác được"** ngay trên bản nháp. Muốn huỷ thì dùng thao tác huỷ riêng, ví dụ huỷ vận đơn khi GHN còn cho phép.
- **Bấm hai lần, mạng chập chờn, GHN gửi trùng:** không bao giờ tạo hai đơn hay hai vận đơn.

Chọn **A1 + B3 + C3 + D1**. Chi tiết cho Dev bên dưới.

### 1. Định nghĩa một lệnh

Mỗi lệnh khai báo trong manifest module (ADR-005) bằng `defineCommand`:

| Trường | Ý nghĩa |
|---|---|
| `name` | `<module>.<động từ>_<thực thể>`, ví dụ `orders.confirm_order` |
| `input`, `output` | Schema zod. Đầu vào luôn được kiểm trước khi chạy |
| `permission` | Khoá quyền do module khai báo (ví dụ `orders.manage`), hoặc `public` cho lệnh của website |
| `sources` | Nguồn được gọi lệnh ở cấp trên cùng: `admin`, `agent`, `storefront`, `rule`, `connector`, `system`, `undo` |
| `visibility` | `public` (client gọi được) hoặc `internal` (chỉ lệnh khác, luật, hoàn tác gọi) |
| `risk` | `write` hoặc `external` (sinh hiệu ứng ra ngoài, không hoàn tác được). Đọc dữ liệu không phải lệnh mà là **truy vấn** |
| `agent` | `propose` (agent được soạn nháp) hoặc `forbidden` (agent không được chạy cả chạy thử) |
| `destructive` | Lệnh xoá. Mỗi lô của agent có tối đa 1 lệnh loại này (PRD §7: agent không xoá hàng loạt) |
| `emits` | Danh sách sự kiện có thể phát, dùng để xem trước và kiểm vòng lặp luật |
| `external` | Mô tả hiệu ứng ngoài để hiện trên bản nháp: connector, hành động, có tốn phí không |
| `inverse` | Cách đảo ngược, hoặc `none` kèm lý do (khoá chữ để giải thích cho chủ shop) |
| `handler` | Hàm xử lý. Chỉ dùng `ctx` (không có HTTP, không đọc bảng của module khác) |

Lệnh `agent: 'forbidden'` trong MVP, theo PRD §7:

- Đổi tài khoản nhận tiền.
- Kết nối hoặc ngắt GHN, ZNS, cổng thanh toán.
- Mời thành viên, đổi vai trò.
- Xoá hàng loạt.

### 2. Lô lệnh

Đầu vào luôn là **một lô** (`CommandBatch`):

- Danh sách lệnh chạy theo thứ tự.
- `source`, `actor`, `idempotencyKey`.

Lệnh sau tham chiếu được kết quả lệnh trước bằng `{ "$ref": "c1.productId" }`. Ví dụ: tạo sản phẩm rồi tạo biến thể cho chính sản phẩm đó.

Lô là **nguyên khối**: một lệnh bị từ chối thì cả lô không lưu. Bản nháp cho biết lệnh nào bị chặn và vì sao.

### 3. Luồng thực thi và ranh giới transaction

Một lô ở cấp trên cùng = **một transaction Postgres**.

1. Kiểm phong bì lô (zod). Tra định nghĩa lệnh trong registry, chỉ các module **đã cài** cho workspace.
2. (Áp dụng) Tra khoá chống trùng; đã có thì trả lại kết quả cũ (mục 10).
3. Mở transaction READ COMMITTED. Đặt biến cho transaction bằng `set_config(…, true)`:
   - `app.workspace_id` (RLS, ADR-003);
   - `app.command_run_id`, `app.actor`;
   - `statement_timeout = 5s`, `lock_timeout = 3s`.
4. Ghi dòng `command_run`.
5. Với từng lệnh, theo thứ tự:
   1. Thay `$ref`, kiểm `input`.
   2. Kiểm nguồn, quyền và chính sách agent (mục 6).
   3. Chạy `handler`. Handler có thể:
      - khoá bản ghi gốc (`ctx.lock`);
      - gọi lệnh lồng của module khác qua hợp đồng công khai (`ctx.execute`, cùng transaction, không kiểm quyền lại; lệnh gọi ở cấp trên cùng chịu trách nhiệm);
      - đọc qua truy vấn công khai (`ctx.query`);
      - phát sự kiện (`ctx.emit` → outbox, ADR-004);
      - từ chối có lý do (`ctx.reject`).
   4. Chạy các luật nội bộ đồng bộ khớp với sự kiện vừa phát, nếu có (luật chỉ đụng dữ liệu nội bộ; chi tiết ở ADR-011). Độ sâu tối đa 3; tối đa 20 lệnh do luật sinh mỗi lô.
6. Trigger ghi `audit_change` cho từng dòng bị đổi (mục 7).
7. Kết thúc:
   - **Chạy thử:** đọc `audit_change` và `outbox_event` của lần chạy, dựng bản xem trước, rồi **ROLLBACK**. Lưu ChangeSet trong một transaction riêng.
   - **Áp dụng:** so dấu vân tay (mục 5), ghi khoá chống trùng, đánh dấu ChangeSet `applied`, **COMMIT**.
8. Gặp lỗi deadlock, serialization hoặc hết thời gian chờ khoá: chạy lại **cả lô** tối đa 3 lần, có jitter. Chạy lại an toàn vì ID lặp lại được (mục 4) và có khoá chống trùng.

**Nằm trong transaction:** lệnh, lệnh lồng, luật nội bộ đồng bộ, nhật ký, outbox, khoá chống trùng, trạng thái ChangeSet.

**Không bao giờ nằm trong transaction (luật 5):** gọi GHN, ZNS, cổng thanh toán, LLM, gửi email, luật bất đồng bộ, cập nhật read model. Những việc này chạy sau khi commit, qua outbox và worker (ADR-004).

**Giữ luật 5 bằng công cụ:**

- `ctx` không có HTTP client.
- ESLint cấm `fetch` và import client connector trong thư mục `commands/` của module.
- Agent gọi LLM trước, xong mới gọi chạy thử.

### 4. Chạy thử → bản nháp (ChangeSet)

**Bản xem trước gồm:**

- Kết quả từng lệnh: được, hoặc bị chặn kèm mã lý do.
- Danh sách dòng đổi (trước/sau), gom theo thực thể cho admin hiển thị.
- Sự kiện sẽ phát.
- **Hệ quả tiếp theo:**
  - tự động hoá bất đồng bộ sẽ chạy: xét điều kiện luật trên sự kiện, không chạy hành động;
  - việc gọi ra ngoài: connector, hành động, phí ước tính, **không hoàn tác**.
- Danh sách lệnh không đảo ngược được.

**ID lặp lại được.** Mọi ID mới sinh bằng `ctx.newId()` (UUIDv7). Khi chạy thử, các ID đã cấp được lưu theo thứ tự vào `idAllocations` của ChangeSet. Khi áp dụng, `newId()` trả lại đúng các ID đó theo cùng thứ tự. Nhờ vậy bản nháp và lần áp dụng tham chiếu cùng một bản ghi. Website có thể xem trước sản phẩm mới bằng chính ID sẽ dùng.

**Dấu vân tay** = hash của:

- các dòng đổi, sắp xếp theo (bảng, id, thao tác, cột → giá trị mới), **bỏ** các cột thời gian `created_at`, `updated_at`;
- loại sự kiện + bản ghi gốc;
- các hiệu ứng ngoài.

ChangeSet hết hạn sau **7 ngày** chưa duyệt (việc nền theo lịch đánh dấu `expired`).

**Xem trước trên website** (PRD §5): `storefront` gọi API với mã ChangeSet. API chạy lại lô trong transaction, chạy truy vấn của website trên dữ liệu đó, rồi ROLLBACK. Trang xem trước vì vậy đúng tới từng giá, không phải dựng giả.

### 5. Áp dụng

Áp dụng một ChangeSet = chạy lại lô trên dữ liệu mới nhất, với các ID đã cấp.

- **Dấu vân tay trùng** → COMMIT, ChangeSet chuyển `applied`, trỏ tới `command_run`.
- **Dấu vân tay khác** → ROLLBACK. Lưu một ChangeSet mới; bản cũ chuyển `superseded`. Trả `needs_reapproval` kèm bản mới, admin hiện "Dữ liệu đã thay đổi, xem lại bản nháp".
- **Một lệnh bị từ chối** (ví dụ đơn đã sang trạng thái khác) → trả `rejected` kèm lý do.

Thao tác tay trên admin, đặt hàng trên website, lệnh do luật hay connector gửi tới thì **áp dụng thẳng** (`applyDirect`): người bấm hoặc hệ thống chính là người quyết định. Admin vẫn có thể gọi chạy thử trước để hiện hộp xác nhận cho thao tác lớn.

### 6. Quyền

- **Người thực hiện (`actor`):**
  - `user`: thành viên workspace, có vai trò Chủ shop hoặc Nhân viên;
  - `customer`: khách ẩn danh trên website;
  - `system`: luật, connector, việc nền.
- **Agent hành động thay người đang chat.** Actor là chính user đó, kèm `via: { agent, agentRunId, conversationId }`. Quyền kiểm theo vai trò của user. Agent thiếu quyền thì chạy thử bị từ chối, và agent nói lại lý do cho user.
- **Agent không áp dụng được, theo hai lớp:**
  - Package agent chỉ nhận `AgentCommandBus` (chỉ có `dryRun`), nên không có hàm áp dụng để gọi.
  - API từ chối mọi yêu cầu áp dụng có `via.kind = 'agent'`.
  - Có test tích hợp chứng minh cả hai.
- **Ai được duyệt ChangeSet:**
  - người tạo bản nháp, hoặc Chủ shop;
  - và tại thời điểm áp dụng, người đó phải có quyền cho **mọi** lệnh cấp trên cùng trong lô. Quyền kiểm lại với vai trò hiện tại; vai trò đã đổi thì quyền mới có hiệu lực ngay.
- **Nhân viên** soạn và duyệt được bản nháp của chính mình trong phạm vi quyền kit cấp cho vai trò Nhân viên (ADR-003, ADR-005). Họ không bao giờ thấy nút duyệt cho lệnh ngoài quyền.
- **Website:** chỉ gọi được các lệnh `permission: 'public'` có `sources` chứa `storefront`, ví dụ `orders.place_storefront_order`.
- **Connector:** mỗi connector chỉ gọi được các lệnh liệt kê cho nó, ví dụ `connector:ghn` → `shipping.apply_carrier_update`.
- Quyền kiểm ở ứng dụng (Lớp lệnh, Lớp truy vấn). RLS chỉ giữ ranh giới workspace (ADR-003).

### 7. Nhật ký

| Bảng (schema `platform`) | Ghi gì |
|---|---|
| `command_run` | Một dòng mỗi lần chạy lô. Gồm: nguồn, actor, `via_agent_run_id`, người duyệt, `changeset_id`, `idempotency_key`, độ sâu, trạng thái (`applied` / `rejected` / `failed`), mã lỗi, thời gian, `undo_of_run_id`, `undone_by_run_id`. Lần bị từ chối vì quyền được ghi trong transaction riêng |
| `command_run_item` | Từng lệnh trong lô (kể cả lệnh lồng và lệnh do luật sinh): thứ tự, lệnh cha, tên, input, output |
| `audit_change` | Từng dòng bị đổi: bảng, id, thao tác, **chỉ các cột đổi** (trước/sau), lệnh nào gây ra |

Trigger `platform.capture_change()` (AFTER INSERT/UPDATE/DELETE, FOR EACH ROW) ghi `audit_change`. Trigger `platform.require_command()` (BEFORE) báo lỗi nếu transaction không có `app.command_run_id`. Role migration (ADR-003) được miễn.

Một hàm SQL `platform.register_business_table('<schema>.<bảng>')` gắn cả hai trigger, bật và ép RLS, tạo policy (ADR-003). Mọi migration tạo bảng nghiệp vụ (bảng trong schema của module và `identity`) phải gọi hàm này.

Bảng hạ tầng của platform có `workspace_id` nhưng do platform tự ghi ngoài lệnh dùng `platform.register_tenant_table(…)`: chỉ RLS, **không** trigger nhật ký. Ví dụ `changeset`, `command_run`, `audit_change`, `outbox_event`, `idempotency_key`, `processed_event`, `webhook_inbox`. Gắn trigger nhật ký lên `audit_change` sẽ gọi đệ quy vô hạn.

Test CI quét `pg_catalog` để bắt bảng thiếu.

Màn "nhật ký" cho chủ shop là một **truy vấn** ghép: `command_run`, `audit_change`, `rule_run` (luật), `webhook_inbox` (GHN báo gì), `outbound_request` (ZNS gửi lúc nào; ADR-004).

**Dữ liệu cá nhân trong nhật ký:**

- Cột chứa dữ liệu cá nhân được đánh dấu `pii: true` trong manifest (ADR-005).
- Lệnh xử lý yêu cầu xoá dữ liệu (E16) chạy một việc nền làm sạch các cột đó trong `audit_change`, `command_run_item.input`, `changeset.preview` và `webhook_inbox`.
- Log ứng dụng không bao giờ chứa giá trị trước/sau (luật 6).

### 8. Hoàn tác

`undo(runId)` tạo một bản nháp lệnh ngược.

1. Lấy các lệnh của lần chạy gốc, gồm cả lệnh lồng và lệnh do luật sinh trong cùng transaction.
2. Có lệnh nào `inverse: none` → không hoàn tác được. Admin ẩn nút "Hoàn tác" và hiện lý do.
3. **Kiểm xung đột:** với mỗi dòng trong `audit_change` của lần chạy, giá trị **hiện tại** của các cột đã đổi phải bằng giá trị "sau" đã ghi. Khác → từ chối, kèm "đơn DH0042 đã được Lan sửa lúc 10:05". Không ghi đè.
4. Gọi `inverse.build({ input, output, changes })` của từng lệnh **theo thứ tự ngược**, được lô lệnh ngược (`source: undo`).
5. Lô lệnh ngược chạy thử như mọi lô, hiện hộp xác nhận. Nếu sự kiện của lần chạy gốc đã gây hiệu ứng ngoài thì cảnh báo, ví dụ "tin ZNS 'đã xác nhận' đã gửi, không thu hồi được". Người bấm hoàn tác chính là người duyệt.
6. Áp dụng. Lệnh ngược phát sự kiện thật (ví dụ `catalog.variant_price_changed`), nên website, luật và read model tự cập nhật. Lần chạy gốc được đánh dấu `undone_by_run_id`.

**Lệnh ngược nằm ngoài máy trạng thái thường.** Ví dụ đưa đơn từ "Đã xác nhận" về "Mới" không phải là chuyển trạng thái người dùng được làm. Module khai báo một lệnh `internal` chỉ nhận `sources: ['undo']` (ví dụ `orders.restore_order_status`). Máy trạng thái đánh dấu chuyển nào `undoable`.

Hoàn tác của hoàn tác chính là làm lại, không cần cơ chế riêng.

**Agent đề xuất hoàn tác được** ("hoàn tác thay đổi giá lúc nãy"). Kết quả là một bản nháp như mọi bản nháp khác.

### 9. Lệnh có hiệu ứng ngoài

Lệnh `risk: 'external'` **không gọi ra ngoài**. Nó chỉ ghi **ý định** và phát sự kiện. Worker làm phần còn lại (ADR-004).

Ví dụ `shipping.create_shipment`:

- Ghi `shipment` với trạng thái `requested` và phát `shipping.shipment_requested`.
- Worker gọi GHN với khoá chống trùng.
- Worker gửi kết quả lại thành lệnh `shipping.record_shipment_created` (mã vận đơn, phí thật) hoặc `shipping.record_shipment_failed` (báo chủ shop).

Còn lại:

- `inverse: none`. Bản nháp hiện "không hoàn tác được" và phí ước tính.
- Phí ước tính lấy từ một **truy vấn** gọi GHN (đọc, ngoài transaction) mà agent hoặc admin chạy trước. Giá trị được truyền vào input lệnh dưới dạng `expectedFee`.
- Muốn huỷ thì dùng lệnh riêng (`shipping.cancel_shipment`), lệnh đó cũng là `external`.

### 10. Chống trùng

| Lối vào | Khoá chống trùng |
|---|---|
| Admin, website | UUID do client sinh cho mỗi thao tác người dùng (gửi form, bấm nút) |
| Duyệt ChangeSet | `changeset:<id>` |
| Hoàn tác | `undo:<runId>` |
| Luật bất đồng bộ | `rule:<ruleId>:<eventId>` |
| Consumer của sự kiện | `<subscriber>:<eventId>` |
| Webhook | `<connector>:<khoá sự kiện của đối tác>` |

Bảng `platform.idempotency_key`:

- Khoá chính: `(workspace_id, key)`.
- Các cột khác: `request_hash`, `command_run_id`, `response`, `created_at`.
- Ghi **trong cùng transaction** với thay đổi.

Cách xử lý:

- Trùng khoá, cùng nội dung → trả lại kết quả cũ (HTTP 200, header `Idempotent-Replay: true`).
- Trùng khoá, khác nội dung → 409.
- Hai yêu cầu trùng đến cùng lúc → yêu cầu sau chờ ở unique index, rồi đọc kết quả của yêu cầu trước.
- Giữ 30 ngày.

### 11. Từ chối và lỗi

- `ctx.reject(code, details)` → lỗi nghiệp vụ có kiểu. `code` là khoá chữ trong `copy/vi.md` (ví dụ `orders.cannot_cancel_delivered`), nên admin và agent nói lại cùng một câu.
- Lỗi đầu vào → trả đường dẫn trường lỗi từ zod.
- Lỗi hệ thống → `failed`, có mã trace, không lộ chi tiết nội bộ.

### 12. Phác thảo TypeScript (hợp đồng, không phải code chạy được)

```ts
// packages/sdk/src/command.ts — phác thảo
import type { z } from 'zod';

type ModuleId = string;                               // 'orders'
type CommandName = `${ModuleId}.${string}`;           // 'orders.confirm_order'
type EventName = `${ModuleId}.${string}`;             // 'orders.order_confirmed'
type PermissionKey = `${ModuleId}.${string}`;         // 'orders.manage'

type Source =
  | { kind: 'admin' } | { kind: 'agent' } | { kind: 'storefront' }
  | { kind: 'rule'; ruleId: string } | { kind: 'connector'; connector: string }
  | { kind: 'system'; job: string } | { kind: 'undo'; runId: string };

type UserActor = {
  kind: 'user'; accountId: string; role: 'owner' | 'staff';
  via?: { kind: 'agent'; agentRunId: string; conversationId: string };
};
type Actor = UserActor | { kind: 'customer' } | { kind: 'system'; name: string };

interface AggregateRef { type: string; id: string }   // 'order', '<uuid>'

interface RowChange {
  table: string; rowId: string; op: 'insert' | 'update' | 'delete';
  before?: Record<string, unknown>; after?: Record<string, unknown>;   // chỉ các cột đổi
}

interface CommandCall { ref?: string; name: CommandName; input: unknown }  // input có thể chứa { $ref: 'c1.productId' }

type InverseSpec<I, O> =
  | { kind: 'command'; build(a: { input: I; output: O; changes: RowChange[] }): CommandCall[] }
  | { kind: 'none'; reason: string };                 // khoá chữ giải thích cho chủ shop

interface ExternalEffectDecl { connector: string; action: string; costly: boolean }

interface CommandDef<I, O> {
  name: CommandName;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  permission: PermissionKey | 'public';
  sources: Source['kind'][];
  visibility: 'public' | 'internal';
  risk: 'write' | 'external';
  agent: 'propose' | 'forbidden';
  destructive?: boolean;
  emits: EventName[];
  external?: ExternalEffectDecl[];
  inverse: InverseSpec<I, O>;
  handler(ctx: CommandContext, input: I): Promise<O>;
}

interface CommandContext {
  readonly workspaceId: string;
  readonly actor: Actor;
  readonly source: Source;
  readonly mode: 'dry_run' | 'apply';
  readonly db: ModuleDb;                              // Kysely transaction, chỉ có kiểu bảng của module này
  newId(): string;                                    // UUIDv7, lặp lại đúng thứ tự khi áp dụng
  now(): Date;
  lock(ref: AggregateRef): Promise<void>;             // SELECT … FOR UPDATE bản ghi gốc
  emit<E extends EventName>(type: E, payload: EventPayload<E>, aggregate: AggregateRef): void;
  execute<I2, O2>(cmd: CommandContract<I2, O2>, input: I2): Promise<O2>;  // lệnh lồng, cùng transaction
  query<I2, O2>(q: QueryContract<I2, O2>, input: I2): Promise<O2>;         // đọc trong cùng transaction
  reject(code: string, details?: Record<string, unknown>): never;
}

interface CommandBatch {
  workspaceId: string;
  commands: CommandCall[];
  source: Source;
  actor: Actor;
  idempotencyKey: string;
}

interface ChangeSet {
  id: string;
  status: 'draft' | 'applied' | 'discarded' | 'superseded' | 'expired';
  batch: CommandBatch;
  idAllocations: string[];
  preview: {
    results: Array<{ ref?: string; name: CommandName } & ({ ok: true; output: unknown } | { ok: false; code: string })>;
    changes: RowChange[];
    events: Array<{ type: EventName; aggregate: AggregateRef }>;
    followUps: Array<
      | { kind: 'automation'; ruleId: string; summaryKey: string }
      | { kind: 'external'; connector: string; action: string; costly: boolean; estimatedFee?: number; reversible: false }>;
    irreversible: Array<{ name: CommandName; reason: string }>;
  };
  fingerprint: string;
  createdBy: Actor;
  expiresAt: Date;
}

type ApplyResult =
  | { status: 'applied'; runId: string; outputs: unknown[] }
  | { status: 'needs_reapproval'; changeSet: ChangeSet }   // dữ liệu đã đổi so với bản đã xem
  | { status: 'rejected'; code: string; details?: unknown };

interface CommandBus {
  dryRun(batch: CommandBatch): Promise<ChangeSet>;
  applyChangeSet(id: string, approver: UserActor, idempotencyKey: string): Promise<ApplyResult>;
  applyDirect(batch: CommandBatch): Promise<ApplyResult>;   // thao tác tay, website, luật, connector
  undo(runId: string, actor: UserActor): Promise<ChangeSet>; // ra bản nháp lệnh ngược
}

type AgentCommandBus = Pick<CommandBus, 'dryRun'>;          // agent chỉ có cái này

declare function defineCommand<I, O>(def: CommandDef<I, O>): CommandContract<I, O> & CommandDef<I, O>;
```

## Hệ quả

**Với bạn (product owner):**

- Chỉ số an toàn M7 ("0 thay đổi áp dụng mà không có người duyệt") được giữ bằng cấu trúc, không bằng sự cẩn thận của từng story:
  - agent không có đường áp dụng;
  - database chặn mọi lần ghi ngoài Lớp lệnh;
  - bản đã duyệt mà lệch thì phải duyệt lại.
- Đôi khi bạn sẽ thấy "dữ liệu đã thay đổi, xem lại bản nháp", ví dụ khi khách vừa đặt mua làm tồn kho đổi. Đó là cố ý.
- Hoàn tác không phải lúc nào cũng được: bị từ chối nếu ai đó đã sửa tiếp, và không áp dụng cho thao tác gọi ra ngoài. Lý do luôn hiện rõ.
- M5, M6, M12 đo được trực tiếp từ `command_run` (nguồn agent, người duyệt) và `changeset` (duyệt nguyên, bị thay, bị bỏ).

**Với đội:**

- Dễ:
  - Một chỗ duy nhất cho kiểm tra, quyền, nhật ký, sự kiện.
  - Story mới chỉ việc khai báo lệnh.
  - Test tích hợp một lệnh = chạy thử + áp dụng + hoàn tác trên Postgres thật.
- Khó hơn:
  - Mỗi lệnh phải viết `inverse` (hoặc lý do không có) và khoá bản ghi gốc khi sửa.
  - Handler phải tất định trừ `ctx.now()` và `ctx.newId()`, để chạy lại cho cùng kết quả.
  - Mỗi dòng ghi có thêm một dòng nhật ký. Ở quy mô pilot không đáng kể.
- Việc phải làm (E03):
  - `packages/platform/command` với `CommandBus`.
  - Các hàm SQL `register_business_table`, `capture_change`, `require_command`.
  - Các bảng `changeset`, `command_run`, `command_run_item`, `audit_change`, `idempotency_key`.
  - Việc nền hết hạn ChangeSet.
  - Truy vấn nhật ký.
  - Test mẫu cho một lệnh (chạy thử, áp dụng, lệch → duyệt lại, hoàn tác, xung đột hoàn tác, chống trùng, agent không áp dụng được).

## Cần kiểm khi dựng

- Chi phí trigger `capture_change` trên lô 500 dòng: mục tiêu chạy thử < 2 giây. Nếu chậm thì gom bằng statement-level trigger với transition table.
- `set_config` biến tuỳ chỉnh trong cùng transaction được trigger đọc đúng khi chạy qua pool (ADR-003).
- Tạo UUIDv7 ở Node (thư viện hoặc tự viết theo RFC 9562).

## Câu hỏi cho PM

1. **Dữ liệu đổi giữa lúc xem và lúc duyệt → bắt duyệt lại** thay vì áp dụng theo dữ liệu mới.
   - *Đề xuất:* giữ như vậy (an toàn hơn nhanh, `vision.md` §7).
   - UX cần một trạng thái "bản nháp đã cũ" trên thẻ duyệt.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
2. **Nhân viên duyệt được bản nháp của chính mình** trong phạm vi quyền của vai trò Nhân viên (trả lời câu hỏi mở NT §10).
   - *Đề xuất:* đồng ý.
   - Tạo vận đơn GHN (tốn phí) nằm trong quyền mặc định của Nhân viên kit Bán lẻ, vì J7 giao xử lý đơn cho nhân viên. Chủ shop tắt được.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
3. **Thời hạn hoàn tác.** Kỹ thuật không giới hạn thời gian: chỉ chặn khi có xung đột.
   - *Đề xuất:* UI chỉ hiện nút hoàn tác trên nhật ký 7 ngày gần nhất, cho đỡ rối.
   - **Áp dụng đề xuất từ 23/10/2026**, chưa trình riêng cho product owner; PM nêu lại khi viết story liên quan nếu cần đổi.
4. **Bản nháp hết hạn sau 7 ngày** không duyệt.
   - *Đề xuất:* đồng ý. Agent nhắc lại khi chủ shop hỏi.
   - **Áp dụng đề xuất từ 23/10/2026**, chưa trình riêng cho product owner; PM nêu lại khi viết story liên quan nếu cần đổi.

## Khi nào xem lại

- Chạy thử p95 > 2 giây, hoặc lô > 2.000 dòng thường xuyên: xem lại trigger theo dòng và giới hạn kích thước lô.
- Tỷ lệ "duyệt lại vì dữ liệu đã đổi" > 10% số lần duyệt trong pilot: xem lại cách tính dấu vân tay (có thể bỏ qua cột không quan trọng với người duyệt).
- Bảng `audit_change` > 50 triệu dòng: chia partition theo tháng, chuyển dữ liệu cũ sang kho lưu trữ.
- Có đối tác viết module (N26): xem lại `ctx.execute` lồng không kiểm quyền.
