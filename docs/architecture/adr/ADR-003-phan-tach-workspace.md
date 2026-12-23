# ADR-003 · Phân tách workspace: `workspace_id`, RLS, vai trò

Trạng thái: đã duyệt (23/10/2026); bổ sung bởi ADR-014, ADR-015
Ngày: 2026-10-23
Liên quan: ADR-001 (Postgres, Kysely), ADR-002 (Lớp lệnh, quyền), ADR-004 (worker), ADR-006 (đăng nhập) · `overview.md` §2.2, §5, §8 · `prd-mvp.md` M7 · E01 · `CLAUDE.md` luật 2

> **Ghi chú tự host (23/12/2026, #168).** Quyết định giữ nguyên trong bản cài của khách (PDR-005 mục 2). Role trong bản cài: ADR-022 §2 (đã duyệt). ADR-023 §6 (đã duyệt 23/12/2026) thêm role chỉ đọc `kitbase_backup` có `BYPASSRLS` cho sao lưu, là **ngoại lệ duy nhất** của §3 "không role nào `BYPASSRLS`": chỉ dịch vụ `backup` dùng cho `pg_dump`, không ghi ngoài `platform.ops_run`, không owner, không superuser; khôi phục chạy bằng quyền migration. Test T2 đổi theo ADR-023 §6. Thêm nơi dùng hay quyền cho role này cần ADR mới. Câu "quy trình truy cập khẩn cấp … ADR-008 / E15" ở §6: với tự host, đội Kitbase không có quyền vào dữ liệu khách trừ khi khách cho vào máy chủ; đó là thoả thuận dịch vụ, không viết ADR-008.

## Bối cảnh

- Một workspace = một shop. Mọi shop dùng chung một database (`overview.md` §5).
- M7 yêu cầu **0 lần lộ dữ liệu giữa workspace**. Lộ dữ liệu khách (tên, SĐT, địa chỉ) của shop này sang shop khác là sự cố pháp lý (NĐ 13/2023), không chỉ là lỗi.
- **Lối vào dữ liệu:**
  - admin: người dùng đã đăng nhập;
  - agent: chạy thay người đang chat;
  - website: khách ẩn danh, xác định shop theo tên miền;
  - webhook GHN, thanh toán;
  - worker xử lý việc nền;
  - việc bảo trì của hệ thống.
- **Code do agent viết.** Không thể dựa vào việc "nhớ thêm `WHERE workspace_id = …`" ở mọi truy vấn. Cần một lớp chặn ở database và test tự động bắt chỗ thiếu.
- **E01 có 2 vai trò cố định:** Chủ shop, Nhân viên. Vai trò tuỳ chỉnh nằm ngoài MVP (N27).
- **Quy mô:** 10 shop lúc pilot; thiết kế không chặn hàng nghìn shop.

## Các phương án

### A. Mô hình tách dữ liệu

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A1. Bảng chung, cột `workspace_id` + Row Level Security** | Một schema, một lần migration cho mọi shop. Rẻ. Lên hàng nghìn shop vẫn ổn. Workspace lớn tách sang database riêng được về sau | Phải giữ kỷ luật: biến RLS cho từng transaction, test rò rỉ | Rất cao (đây là quyết định khó đảo nhất) |
| A2. Mỗi workspace một schema Postgres | Tách rõ hơn | Migration chạy N lần; hàng nghìn schema làm chậm catalog và công cụ; pool khó | Rất cao |
| A3. Mỗi workspace một database | Tách tuyệt đối | Đắt; vận hành N database; vượt xa nhu cầu pilot | Rất cao |

### B. Báo cho database biết workspace hiện tại

| Phương án | Ưu | Nhược |
|---|---|---|
| **B1. `set_config('app.workspace_id', …, true)` đầu mỗi transaction** (biến cục bộ, tự mất khi transaction kết thúc) | An toàn với pool: không rò sang request sau. Chạy được cả qua pooler kiểu transaction | Mọi truy cập DB, kể cả đọc, phải nằm trong transaction |
| B2. `SET` theo phiên kết nối | Ít code | Kết nối trả về pool vẫn giữ workspace cũ, nên request sau của shop khác đọc nhầm. **Cấm** |
| B3. Mỗi workspace một role Postgres | Tách bằng quyền DB | Hàng nghìn role; pool theo role; quá nặng |
| B4. Chỉ lọc trong code, không RLS | Đơn giản | Một truy vấn quên lọc là lộ dữ liệu; trái luật 2 |

### C. Việc của hệ thống cần đọc xuyên workspace (chuyển phát outbox, tra phiên đăng nhập, tra tên miền → shop)

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Role có `BYPASSRLS` | Đơn giản | Một lỗi ở đường code này là đọc được dữ liệu của mọi shop |
| C2. Policy có điều kiện "nếu biến `app.bypass` bật thì cho qua" | Không cần role mới | Code nào cũng bật được biến đó |
| **C3. Role hệ thống riêng, không `BYPASSRLS`, chỉ có policy trên một danh sách bảng hạ tầng ghi rõ** (outbox, hàng đợi, phiên, tên miền) và **không có quyền gì trên bảng nghiệp vụ** | Ít quyền nhất; kiểm được bằng test | Thêm một pool kết nối thứ hai |

## Quyết định

**Nói gọn:**

- Mọi shop dùng chung một database, nhưng **mỗi dòng dữ liệu nghiệp vụ mang mã shop** (`workspace_id`).
- **Chính database** chặn việc đọc hoặc ghi dữ liệu của shop khác (Row Level Security). Code có quên lọc thì database vẫn không trả dữ liệu shop khác.
- Mỗi lần xử lý một yêu cầu hay một việc nền, hệ thống báo cho database "đang làm cho shop nào". Báo theo cách tự xoá khi xong, nên không thể dính sang yêu cầu sau.
- **Không biết đang làm cho shop nào thì database trả về rỗng**, không phải trả về tất cả.
- Hai vai trò Chủ shop và Nhân viên do ứng dụng kiểm, theo từng thao tác.
- **Mỗi lần sửa code, CI chạy test tự động** chứng minh shop A không đọc, không sửa được dữ liệu shop B, và mọi bảng mới đều được bảo vệ.

Chọn **A1 + B1 + C3**.

### 1. Cột và ràng buộc

- Mọi bảng nghiệp vụ và mọi bảng hạ tầng chứa dữ liệu của shop có `workspace_id uuid NOT NULL`. Bảng hạ tầng gồm `changeset`, `command_run`, `audit_change`, `outbox_event`, `idempotency_key`, `webhook_inbox`, `processed_event`, `conversation`…
- Mỗi bảng có `UNIQUE (workspace_id, id)`. **Khoá ngoại tới bảng nghiệp vụ luôn gồm cả hai cột:** `FOREIGN KEY (workspace_id, customer_id) REFERENCES customers.customer (workspace_id, id)`.
  - Lý do: Postgres kiểm khoá ngoại không qua RLS. Khoá ngoại một cột cho phép một dòng của shop A trỏ vào dòng của shop B nếu biết ID.
- **Mọi unique index có `workspace_id` đứng đầu.** Ví dụ SĐT khách là duy nhất **trong một shop**.
  - Lý do: unique toàn cục làm lộ thông tin qua lỗi trùng ("SĐT này đã có", nhưng là ở shop khác).
- **Index dùng để lọc đặt `workspace_id` đứng đầu.**
- **Mã đơn dễ đọc** (`DH0042`) lấy từ bộ đếm theo từng workspace, không dùng sequence chung (sequence chung lộ số đơn của cả hệ thống).

### 2. Policy RLS

Hàm và policy mẫu. Hàm `platform.register_business_table(…)` sinh ra cho từng bảng (ADR-002 §7):

```sql
CREATE FUNCTION platform.current_workspace_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid $$;
-- NULLIF: sau transaction đầu tiên, biến chưa đặt trả về '' chứ không phải NULL.

ALTER TABLE orders.sales_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders.sales_order FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON orders.sales_order
  TO kitbase_app
  USING      (workspace_id = (SELECT platform.current_workspace_id()))
  WITH CHECK (workspace_id = (SELECT platform.current_workspace_id()));
```

- Biến chưa đặt → hàm trả NULL → `workspace_id = NULL` không bao giờ đúng → **không thấy dòng nào**.
- `(SELECT …)` để Postgres tính hàm một lần mỗi câu lệnh, không tính lại mỗi dòng.
- `WITH CHECK` chặn ghi dòng mang `workspace_id` khác.

### 3. Role Postgres

| Role | Dùng bởi | Quyền |
|---|---|---|
| `kitbase_owner` | Bước migration lúc deploy | Sở hữu mọi schema và bảng. Không dùng lúc chạy |
| `kitbase_app` | `api`, `workers` cho mọi việc của một shop | DML trên bảng nghiệp vụ và bảng hạ tầng theo workspace. `NOBYPASSRLS`, không sở hữu bảng nào, không DDL. `idle_in_transaction_session_timeout = 10s` |
| `kitbase_sys` | Tra phiên đăng nhập, tra thành viên, tra tên miền → shop, tra token webhook → shop, bộ chuyển phát outbox, hàng đợi pg-boss, việc dọn dẹp | `NOBYPASSRLS`. Chỉ có quyền và policy trên danh sách bảng hạ tầng ghi trong `packages/platform/tenancy/system-tables.ts`: `auth.*`, `identity.member` (chỉ đọc), `identity.site_domain`, `platform.webhook_endpoint`, `platform.outbox_event`, `platform.webhook_inbox`, `platform.changeset` (hết hạn), `platform.idempotency_key` và `platform.processed_event` (dọn dẹp), schema pg-boss. **Không có quyền gì trên schema của module** (`customers`, `catalog`, `orders`…) |

Danh sách bảng toàn cục (không có `workspace_id`), giữ trong `global-tables.ts`. Thêm bảng mới vào đây phải có review của Tech Lead.

- `auth.*`: tài khoản, phiên (Better Auth, ADR-006).
- `identity.workspace`: RLS theo `id`.
- `identity.site_domain`: tên miền → shop.
- `platform.webhook_endpoint`: token → shop.
- `platform.module_version`, `platform.kit_version`: registry, chỉ đọc với app.
- Schema của pg-boss.

### 4. Đặt workspace cho từng yêu cầu và từng việc nền

Chỉ `packages/platform/tenancy` được tạo kết nối DB. Mọi chỗ khác dùng hai hàm:

```ts
withWorkspace(workspaceId: string, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T>
  // BEGIN; SELECT set_config('app.workspace_id', $1, true), set_config('app.actor', $2, true); fn(tx); COMMIT
withSystem(purpose: SystemPurpose, fn: (tx: SysTx) => Promise<T>): Promise<T>
  // pool kitbase_sys; purpose ghi vào log để biết ai dùng
```

ESLint cấm import `pg`, `Kysely` (constructor) hoặc pool ở ngoài `packages/platform/tenancy`.

| Lối vào | Cách xác định workspace |
|---|---|
| Admin, agent | URL `/api/w/:workspaceId/…` → phiên đăng nhập → kiểm thành viên (`withSystem`): `identity.member` có `(workspace_id, account_id)` đang hoạt động thì lấy vai trò, không có thì **404** (không phải 403, để không lộ workspace có tồn tại). Sau đó `withWorkspace` |
| Agent | Dùng workspace của request chat. **Công cụ của agent không có tham số `workspace_id`**, nên LLM không thể chọn shop khác |
| Website | Header `Host` → `identity.site_domain` (`withSystem`) → `withWorkspace`, actor `customer` |
| Webhook | `/hooks/:connector/:endpointToken` → `platform.webhook_endpoint` (`withSystem`) → ghi `webhook_inbox` (cột `workspace_id` lấy từ token, không lấy từ body) và tạo việc xử lý trong cùng transaction `withSystem`. Việc xử lý chạy bằng `withWorkspace` (ADR-004 §8) |
| Việc nền | Payload luôn có `workspaceId`. Wrapper của worker gọi `withWorkspace(job.workspaceId, systemActor)` trước khi chạy handler. Handler đọc sự kiện theo ID qua RLS: sai shop thì không thấy và việc lỗi rõ ràng |
| Việc bảo trì xuyên shop (hết hạn bản nháp, dọn khoá chống trùng) | `withSystem` trên bảng hạ tầng có trong danh sách. Việc cần dữ liệu nghiệp vụ thì lặp theo từng workspace bằng `withWorkspace` |

### 5. Bẫy với pool kết nối (và cách tránh)

1. **Không bao giờ `SET` theo phiên.** Chỉ `set_config(…, true)` trong `withWorkspace`. Code không có cách nào khác để đặt biến.
2. **Mọi truy cập DB, kể cả đọc, nằm trong transaction.** Truy vấn ngoài transaction không có workspace nên trả rỗng: lỗi lộ ra ngay khi dev, không âm thầm rò.
3. **Không giữ transaction khi chờ I/O chậm** (LLM, HTTP, email). Giữ là cạn pool và giữ khoá lâu. Role `kitbase_app` có `idle_in_transaction_session_timeout = 10s`.
4. **Pooler kiểu transaction** (PgBouncer, pooler của nhà cung cấp Postgres có quản lý): `set_config` cục bộ vẫn đúng. Nhưng `LISTEN/NOTIFY`, advisory lock theo phiên và `SET` theo phiên **không** đi qua được.
   - Kết nối `LISTEN` của `api`/`workers` và khoá của bộ chuyển phát outbox (ADR-004) phải dùng **kết nối trực tiếp**.
   - Pilot không dùng pooler ngoài: pool của Node nối thẳng Postgres.
   - Ngân sách kết nối: `api` ≈ app 10 + sys 3 + listen 1; `workers` ≈ app 5 + sys 5 + listen 1. Tổng < 30.
5. **View chạy bằng quyền chủ sở hữu, nên bỏ qua RLS.** Mọi view phải `WITH (security_invoker = true)`. Hàm `SECURITY DEFINER` bị cấm, trừ danh sách do Tech Lead duyệt.
6. **Materialized view không có RLS.** Read model là bảng thường có `workspace_id` + RLS, cập nhật bởi consumer.
7. **Cache trong tiến trình** (manifest, luật) luôn có khoá chứa `workspace_id`.
8. **Đường dẫn tệp** trong kho tệp có tiền tố `workspace_id/`. Link tải là link ký có hạn.

### 6. Vai trò Chủ shop / Nhân viên (E01)

- `identity.member(workspace_id, account_id, role, status, invited_by, created_at)`.
  - `role ∈ {owner, staff}`.
  - `status ∈ {active, removed}`.
- **Bất biến:** mỗi workspace luôn có ít nhất một Chủ shop đang hoạt động. Giữ bằng lệnh `identity.change_member_role` và `identity.remove_member`, và một trigger kiểm sau cùng.
- **Quyền là khoá do module khai báo** (ví dụ `orders.manage`, `catalog.edit_price`, `reports.view_revenue`).
  - Chủ shop có mọi khoá của các module đã cài.
  - Nhân viên có tập khoá mà **kit** cấp (ADR-005, `roles.staff`). MVP không cho chỉnh (N27).
- Quyền kiểm ở **Lớp lệnh** (ADR-002 §6) và **Lớp truy vấn**: mỗi truy vấn cũng khai báo khoá quyền. Ví dụ Nhân viên không gọi được truy vấn doanh thu, nên agent của Nhân viên cũng không trả lời được câu hỏi doanh thu.
- **RLS không xét vai trò**, chỉ xét workspace. Giữ policy đơn giản và nhanh.
- Lệnh quản lý thành viên (mời, đổi vai trò, xoá) chỉ Chủ shop gọi được, `agent: 'forbidden'` (PRD §7).
- Mô hình cho phép một tài khoản thuộc nhiều workspace (N31 không làm thành tính năng, nhưng không cần sửa dữ liệu khi làm).
- **Đội Kitbase không có "cửa sau"** vào dữ liệu shop trong ứng dụng. Truy cập database production để hỗ trợ đi theo quy trình khẩn cấp có ghi lại ai, lúc nào, vì sao (sẽ viết ở ADR-008 / E15).

### 7. Test chứng minh không rò rỉ (chạy trong CI mỗi PR, Postgres thật qua testcontainers)

| # | Test | Bắt lỗi gì |
|---|---|---|
| T1 | **Quét schema** từ `pg_catalog`. Mọi bảng ngoài danh sách toàn cục phải có: `workspace_id NOT NULL`; RLS bật và ép; policy `tenant_isolation` có cả `USING` lẫn `WITH CHECK`; mọi unique có `workspace_id`; mọi khoá ngoại tới bảng nghiệp vụ gồm `workspace_id`. Bảng trong schema của module và `identity` còn phải có trigger nhật ký và trigger chặn ghi ngoài lệnh (ADR-002 §7). Không có view thiếu `security_invoker`, không có hàm `SECURITY DEFINER` ngoài danh sách | Bảng mới quên RLS, quên trigger, khoá ngoại một cột, unique toàn cục |
| T2 | **Kiểm role:** `kitbase_app` và `kitbase_sys` không phải superuser, không `BYPASSRLS`, không sở hữu bảng. `kitbase_sys` không có quyền trên schema module | Cấu hình role sai |
| T3 | **Rò rỉ tổng quát.** Tạo workspace A và B có dữ liệu mẫu ở **mọi** bảng. Với từng bảng, trong ngữ cảnh A: đọc chỉ thấy A; `count(*) WHERE workspace_id = B` = 0; `INSERT` dòng mang B → lỗi; `UPDATE`/`DELETE` dòng của B → 0 dòng. Không đặt workspace → mọi bảng trả 0 dòng | Tự phủ mọi bảng mới, không phải viết thêm |
| T4 | **Pool:** pool cỡ 1, xen kẽ 100 transaction A và B, cộng transaction không đặt workspace | Biến workspace rò qua kết nối dùng lại |
| T5 | **Hợp đồng:** với mỗi lệnh và truy vấn mới, ít nhất một test gọi trong ngữ cảnh A với ID của B → "không tìm thấy" hoặc bị từ chối (`dev.md` đã yêu cầu) | Logic bỏ qua RLS (ví dụ đi qua `withSystem`) |
| T6 | **Việc nền:** việc mang workspace A nhưng trỏ tới sự kiện của B → lỗi, không xử lý | Payload việc nền sai |
| T7 | **E2E (QA):** đăng nhập thành viên của B, gọi URL và API của A → 404; token webhook của A không ghi được vào B; tên miền website của A không lấy được sản phẩm của B | Rò ở tầng HTTP |

T1–T6 do Dev dựng cùng E01/E03, chạy trong `pnpm test`. T7 do QA dựng trong `tests/e2e/`. CI đỏ ở bất kỳ test nào thì không merge.

## Hệ quả

**Với bạn (product owner):**

- Chỉ số "0 lần lộ dữ liệu giữa workspace" (M7) được giữ bằng ba lớp:
  - database tự chặn;
  - code chỉ có một cách mở kết nối;
  - test tự động quét mọi bảng mỗi lần sửa code.

  Bảng mới mà quên bảo vệ thì CI đỏ, không chờ ai phát hiện.
- Vai trò Nhân viên giới hạn được cả việc **xem** (ví dụ doanh thu) lẫn việc **làm**. Agent của Nhân viên cũng bị giới hạn y hệt.
- Thêm shop không cần tạo database mới, nên chi phí không tăng theo số shop. Một shop rất lớn về sau có thể chuyển sang database riêng mà không đổi code module.

**Với đội:**

- Dễ: module không phải tự lọc workspace; quên lọc cũng không lộ.
- Khó hơn:
  - Mọi khoá ngoại và unique phải có `workspace_id`.
  - Mọi truy cập DB phải trong transaction.
  - Có hai pool kết nối.
  - Không dùng view thường hay materialized view tuỳ tiện.
- Việc phải làm (E01/E03):
  - `packages/platform/tenancy` (`withWorkspace`, `withSystem`, luật ESLint).
  - Migration tạo role và các hàm `current_workspace_id`, `register_business_table`.
  - `global-tables.ts`, `system-tables.ts`.
  - Test T1–T6.

## Cần kiểm khi dựng

- `current_setting('app.workspace_id', true)` trả `''` (không phải NULL) sau khi biến từng được đặt cục bộ trong cùng phiên. `NULLIF` xử lý cả hai trường hợp; test T4 phủ.
- pg-boss tạo hoặc nâng schema của nó lúc khởi động. Cần tắt việc này lúc chạy (chạy bằng `kitbase_owner` ở bước deploy), để `kitbase_sys` chỉ cần DML.
- Better Auth chạy được với role `kitbase_sys` chỉ có DML trên schema `auth` (bảng tạo bằng migration, không tạo lúc chạy).

## Câu hỏi cho PM

1. **"Nhân viên không xem tiền" (J7) gồm những gì?** Kỹ thuật chặn được theo từng truy vấn: báo cáo doanh thu, COD chờ đối soát, tài khoản nhận tiền. Nhân viên vẫn cần thấy tổng tiền từng đơn để thu COD.
   - *Đề xuất:* chặn truy vấn doanh thu/đối soát và cài đặt thanh toán; giữ tổng tiền trên từng đơn.
   - PM liệt kê trong story E01.
   - **Áp dụng đề xuất từ 23/10/2026**, chưa trình riêng cho product owner; PM nêu lại khi viết story liên quan nếu cần đổi.

## Khi nào xem lại

- Một workspace chiếm > 20% dòng của các bảng lớn, hoặc > 30% tải database: tách workspace đó sang database riêng (cùng schema, cùng code). Cần thêm lớp chọn kết nối theo workspace.
- Tổng số workspace > 5.000, hoặc database > 200 GB: xem lại partition theo `workspace_id` cho các bảng lớn (`audit_change`, `outbox_event`, `order_line`).
- Cần vai trò tuỳ chỉnh (N27 mở lại): chuyển "vai trò → khoá quyền" từ kit sang bảng dữ liệu của workspace. RLS không đổi.
- Cần pooler ngoài (số kết nối > 80% `max_connections`): đưa PgBouncer kiểu transaction vào cho pool `kitbase_app`; giữ kết nối trực tiếp cho `LISTEN` và bộ chuyển phát.
