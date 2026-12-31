# Chuẩn manifest module và kit

Trạng thái: đi kèm [ADR-005](adr/ADR-005-manifest-module-kit.md) (đã duyệt 23/10/2026); bổ sung bởi [ADR-009](adr/ADR-009-truy-van-api-doc.md) và [ADR-018](adr/ADR-018-tham-chieu-module-kieu-ngay.md) (đã duyệt 03/11/2026)
Phiên bản chuẩn: **1.1** · 03/11/2026 · lịch sử ở §9.1
Đề xuất tiếp theo: **1.2 — ADR-019 đã duyệt 21/11/2026**, hợp đồng chi tiết ở §3.4 và §3.5; chuẩn 1.1 vẫn là hiệu lực cho tới khi story hiện thực hoàn tất.
Bổ sung **1.4 — [ADR-026](adr/ADR-026-chung-tu-ban-hang-ton-kho.md) đã duyệt 24/12/2026**: cột `derived`, `autoNumber`, kiểu `docref` và phần Lớp lệnh đi kèm **đã có trong SDK** từ K01-P2 (PR #292), xem §3.6. Khối `form` có dòng con, `quote`, form `action`/`parent` và hộp lệnh (ADR-026 §6) đã có từ K01-P3, P4, P5 (§3.7); dòng giá trị (§3.8) đi cùng K01-S02.
Liên quan: [ADR-002](adr/ADR-002-lop-lenh.md) (lệnh), [ADR-003](adr/ADR-003-phan-tach-workspace.md) (quyền, RLS), [ADR-004](adr/ADR-004-outbox-su-kien-hang-doi.md) (sự kiện, subscriber), [ADR-009](adr/ADR-009-truy-van-api-doc.md) (truy vấn công khai, admin tự sinh), [ADR-018](adr/ADR-018-tham-chieu-module-kieu-ngay.md) (tham chiếu giữa module, thành viên, kiểu ngày)

Tài liệu này là spec cho Dev khi viết module hoặc kit, và cho QA khi viết contract test. Quyết định và lý do nằm ở ADR-005, ADR-009, ADR-018; ở đây là **hình dạng cụ thể** và **ví dụ**. Chỗ nào file này khác ADR, ADR thắng.

> Ví dụ dưới đây là hình mẫu. Tên trường và chữ ký hàm chốt khi dựng `packages/sdk` (E02). Đổi thì cập nhật file này trong cùng PR.
>
> **Phần thêm ở bản 1.1 chưa có trong SDK** cho tới khi story ghi ở §9.1 làm xong. Dev làm story khác thì không dùng trước các trường đó; validator hiện tại (`strictObject`) sẽ từ chối.

## 1. Vì sao TypeScript, không phải YAML

- **Module tham chiếu code:** schema zod của lệnh, handler, component màn hình. Viết bằng TS thì manifest trỏ thẳng vào đó: một nguồn sự thật, sai là typecheck đỏ. YAML phải trỏ bằng chuỗi, nên lỗi chỉ lộ ra lúc chạy.
- **Kit là dữ liệu thuần**, nhưng nó nhắc tới tên sự kiện, lệnh, section, quyền của module. Viết bằng TS với kiểu suy từ hợp đồng của module thì gõ sai `orders.order_confirmd` là CI đỏ. Người viết kit trong MVP là Dev agent, không phải người không biết code.
- **Kit vẫn xuất ra JSON được:** test bắt buộc kit tuần tự hoá được (không có hàm, không có giá trị lạ). Khi mở cho đối tác (N26), xuất JSON Schema của kit và cho soạn bằng YAML/JSON là việc cộng thêm, không phải viết lại.

## 2. Cấu trúc một package module

```
packages/modules/orders/
  package.json          name: @kitbase/mod-orders
                        exports: ./manifest  ./contract  ./admin   (không có gì khác)
                        dependencies: @kitbase/sdk, @kitbase/mod-customers, @kitbase/mod-catalog, @kitbase/mod-pricing
  CHANGELOG.md          bắt buộc khi đổi hợp đồng (ADR-005 §4)
  migrations/
    1010_orders.sql
  src/
    contract.ts         tên + schema zod của lệnh, truy vấn, sự kiện công khai; kiểu xuất ra ngoài
    manifest.ts         defineModule({...})
    db.generated.ts     kiểu Kysely sinh từ schema `orders` (pnpm db:types); không sửa tay
    state-machine.ts
    commands/           handler; không HTTP, không connector (ADR-002 §3)
    queries/
    subscribers/
    agent/
      description.md    mô tả dữ liệu cho agent (tiếng Việt)
      playbook.md       hướng dẫn nghiệp vụ cho agent (tiếng Việt)
    admin/              màn làm tay (React), xuất qua ./admin; chỉ apps/admin import
  test/                 test đơn vị + tích hợp (Postgres thật)
```

## 3. Hình dạng manifest module

```ts
// packages/sdk — phác thảo kiểu
interface ModuleManifest {
  id: ModuleId;                          // 'orders' = schema Postgres = tiền tố mọi tên
  version: SemVer;                       // '1.0.0'
  core?: boolean;                        // true: luôn cài, không gỡ được (ví dụ 'customers')
  labelKey: I18nKey;                     // khoá trong docs/design/copy/vi.md
  dependsOn: Record<ModuleId, SemVerRange>;

  permissions: Record<PermissionKey, { labelKey: I18nKey }>;
  tables: Record<TableName, TableMeta>;  // nghĩa của cột; cấu trúc thật ở migrations/
  extends?: ExtensionDef[];              // bảng phụ gắn vào thực thể của module khác
  stateMachines?: Record<string, StateMachineDef>;

  commands: CommandDef[];                // ADR-002 §1
  events: EventDef[];                    // ADR-004 §1–2
  queries: QueryDef[];                   // defineQuery (tự viết) hoặc defineCollectionQuery (khai báo), ADR-009 §1; xem §3.2
  subscriptions?: SubscriberDef[];       // ADR-004 §3

  rules?: { triggers: EventName[]; conditionFields: FieldPath[]; actions: CommandName[] };
  admin?: { views: AdminViewDef[]; screens?: AdminScreenRef[] };
  storefront?: { sections?: SectionDef[]; locked?: SectionId[] };
  agent?: AgentDef;
  checks?: CheckDef[];
  slots?: Record<string, { interface: string; required: boolean }>;
  migrations: string;                    // đường dẫn thư mục
}

interface TableMeta {
  labelKey: I18nKey;
  aggregateRoot?: boolean;               // bản ghi gốc của sự kiện (ADR-004)
  titleField?: string;                   // 1.1 (ADR-009 §6): cột làm tiêu đề khi bản ghi được tham chiếu hoặc hiện ở kanban
  columns: Record<string, ColumnMeta>;
}

interface ColumnMeta {
  kind: 'id' | 'ref' | 'member' | 'date' | 'text' | 'longtext' | 'int' | 'money' | 'bool' | 'enum'
      | 'datetime' | 'phone' | 'email' | 'address' | 'json'    // 1.1 (ADR-018 §1): thêm 'member', 'date'
      | 'docref';                                                 // 1.4 (ADR-026 §5)
  labelKey?: I18nKey;                    // bỏ trống cho cột kỹ thuật (workspace_id, created_at)
  pii?: boolean;                         // dữ liệu cá nhân: che trước LLM, làm sạch khi xoá (E16)
  enumValues?: readonly string[];        // nhãn từng giá trị: khoá i18n `<table>.<column>.<value>`
  ref?: `${ModuleId}.${TableName}`;      // chỉ với kind 'ref' (ADR-018 §1)
  searchable?: boolean;                  // 1.1 (ADR-009 §9): cột được ghép vào cột sinh `search_text` (§3.2)
  readOnly?: boolean;                    // admin không cho sửa trực tiếp (chỉ qua lệnh riêng)
  derived?: true;                        // 1.4 (ADR-026 §3.1): số dồn do lệnh của module duy trì; kéo theo chỉ đọc (§3.6)
  autoNumber?: true;                     // 1.4 (ADR-026 §4): số chứng từ cấp bằng ctx.nextNumber; chỉ 'text', kéo theo chỉ đọc
  docref?: { entityColumn: string };     // 1.4 (ADR-026 §5): bắt buộc khi kind 'docref'; cột text cùng bảng giữ '<module>.<bảng>'
}

interface ExtensionDef {                 // ADR-005 C3: bảng phụ gắn vào thực thể của module khác
  entity: `${ModuleId}.${TableName}`;    // thực thể được mở rộng
  table: TableName;                      // bảng phụ của chính module
  namespace: ModuleId;                   // trường hiện dưới `<entity>.<namespace>.*`
  fields: string[];
  key: string;                           // 1.1 (ADR-009 §6), bắt buộc: cột của bảng phụ trỏ tới id của entity
  permission: PermissionKey;             // 1.1 (ADR-009 §6), bắt buộc: khoá của module mở rộng để đọc các trường này
}

interface AdminViewDef {
  entity: `${ModuleId}.${TableName}`;
  kind: 'list' | 'detail' | 'form' | 'kanban';
  permission: PermissionKey;
  columns?: string[]; filters?: string[]; related?: TableName[];
  groupBy?: string; moveWith?: string; defaultSort?: Record<string, 'asc' | 'desc'>;
  query?: QueryName;                     // 1.1 (ADR-009 §6), bắt buộc với list | detail | kanban: truy vấn danh sách trên đúng entity
  command?: CommandName;                 // 1.1 (ADR-009 §6), bắt buộc với form: lệnh tạo hoặc sửa
  fields?: string[];                     // 1.1 (ADR-009 §6), cho form: thứ tự trường của input lệnh
}

interface AgentToolDef {
  use: CommandName | QueryName;          // mức rủi ro suy ra: truy vấn = read, lệnh write = draft, lệnh external = draft + cảnh báo
  descriptionKey?: string;               // mô tả cho LLM (mặc định lấy từ định nghĩa lệnh/truy vấn)
  needsPii?: string[];                   // trường cá nhân công cụ thật sự cần (cổng LLM không che)
}

interface CheckDef {
  id: string;                            // 'orders.missing_phone'
  target: `${ModuleId}.${TableName}` | 'site';
  severity: 'block' | 'warn';
  query: QueryName;                      // truy vấn trả về các bản ghi vi phạm
  messageKey: I18nKey;
}
```

### 3.1 Kiểu cột: lưu gì, kiểm gì, lọc và sắp thế nào

Bảng gộp ADR-009 §3 và ADR-018 §1, §6. Validator từ chối khai `filters`/`sorts` của truy vấn danh sách trái bảng này. Cột Postgres của `ref`, `member`, `date`, `datetime` do ADR-018 chốt; các dòng khác ghi theo ví dụ §4.1.

| `kind` | Cột Postgres | Validator kiểm | Toán tử lọc | Sắp được |
|---|---|---|---|---|
| `id` | `uuid` | | `eq`, `in`, `isNull` | không |
| `ref` | `uuid` | Có `ref`; `ref` trỏ bảng của chính module hoặc của module có trong `dependsOn`; bảng đích có `titleField` nếu đích ở module khác (ADR-018) | `eq`, `in`, `isNull` | không |
| `member` | `uuid` | Định danh `identity.member.id` cùng workspace. Không có `ref`, không có `enumValues` (ADR-018) | `eq`, `in`, `isNull`, `me: true` | không |
| `date` | `date` | Không có `ref`. JSON là chuỗi `YYYY-MM-DD` (zod `z.iso.date()`), nghĩa là ngày lịch giờ Việt Nam, không giờ (ADR-018 §7) | `eq`, `gt`, `gte`, `lt`, `lte`, `isNull`; giá trị `YYYY-MM-DD` hoặc `'today'` | được (`NULL` cuối) |
| `text` | `text` | | `eq`, `in` (khớp đúng; khớp một phần dùng `q`) | được |
| `phone`, `email` | `text` | | `eq`, `in` | không |
| `int`, `money` | `int`/`bigint` (tiền: đồng) | | `eq`, `gt`, `gte`, `lt`, `lte`, `isNull` | được |
| `datetime` | `timestamptz` | ISO 8601 UTC | `eq`, `gt`, `gte`, `lt`, `lte`, `isNull` | được |
| `enum` | `text` + `CHECK` | Có `enumValues` | `eq`, `in` (giá trị thuộc `enumValues`) | được (theo thứ tự khai) |
| `bool` | `boolean` | | `eq` | không |
| `docref` (1.4) | `uuid` + cột `text` cùng bảng ở `docref.entityColumn` | Có `docref.entityColumn` trỏ cột `text` khác của cùng bảng, không `derived`/`autoNumber`. Truy vấn danh sách có cột `docref` trong `fields` thì phải có cả cột entity. Index btree `(workspace_id, <cột entity>, <cột docref>)` (ADR-026 §5) | `eq` với giá trị `{ entity, id }` (`entity` dạng `<module>.<bảng>`, `id` UUID); không `in`, `isNull` | không |
| `longtext`, `address`, `json` | `text`/`jsonb` | | không lọc | không |

- `in` tối đa 50 giá trị. Cột sắp cho phép `NULL` thì `NULL` xếp cuối cả hai chiều (ADR-009 §4).
- `me: true`: máy chủ thay bằng định danh thành viên của actor trong workspace; actor không phải người dùng → `query.invalid_input`. `'today'`: máy chủ tính ngày hôm nay **theo giờ Việt Nam** từ đồng hồ tiêm được của ứng dụng, không dùng `now()` của Postgres (ADR-018 §6).
- **Luật 7** ("thời gian lưu UTC") áp dụng cho **thời điểm** (`datetime`). `date` là ngày lịch, không phải thời điểm; hiển thị không đổi múi giờ (ADR-018 §7).
- Sắp hai tầng (ADR-009 chỉ cho một trường cộng `id`): module thêm cột sinh `int` chỉ đọc rồi khai trong `sorts` (ví dụ `queue_rank`, ADR-018 §7).

### 3.2 Truy vấn công khai: hai loại (ADR-009 §1)

| Loại | Khai bằng | Dùng cho |
|---|---|---|
| **Truy vấn danh sách** | `defineCollectionQuery` | Danh sách, chi tiết, kanban, bản ghi liên quan, công cụ đọc của agent, `checks` |
| **Truy vấn tự viết** | `defineQuery` (giữ nguyên) | Tổng hợp, báo cáo, read model, truy vấn lõi (`identity.*`, `platform.*`) |

Cả hai: tên `<module>.<tên>`, `permission` bắt buộc (ADR-015), nằm trong `queries`, vào `contract_hash` (ADR-016 §5), qua `queryGate` (ADR-016 §7), gọi được bằng `ctx.query`.

```ts
// Ví dụ minh hoạ của ADR-009 §1; module tự đặt tên
export const listContacts = defineCollectionQuery({
  name: 'contacts.list_contacts',
  entity: 'contacts.contact',           // chỉ bảng của chính module
  permission: 'contacts.view',
  fields: ['name', 'phone', 'email', 'owner_member_id', 'stage', 'created_at', 'updated_at'],   // trường đọc được; `id` luôn có
  filters: ['owner_member_id', 'stage', 'created_at'],   // tập con của fields, theo §3.1
  sorts: ['created_at', 'name', 'updated_at'],           // tập con của fields, theo §3.1
  defaultSort: { field: 'created_at', dir: 'desc' },
  search: true,                          // tìm trên các cột `searchable` qua `search_text`
  countsBy: ['stage'],                   // đếm theo nhóm (kanban); tập con của fields
});
```

- Không có `handler`: bộ chạy chung (`packages/platform/query`) dựng SQL từ khai báo; tên bảng, cột lấy từ manifest, giá trị luôn là tham số bind. Cột không có trong `fields` không bao giờ ra khỏi máy chủ.
- Bảng thường có **một** truy vấn danh sách chính cho admin; được khai thêm truy vấn danh sách khác trên cùng bảng với quyền khác (ví dụ ít trường hơn cho website, quyền `public`).
- Input, kết quả, con trỏ, giới hạn (`limit` 1–100, mặc định 25; lô tối đa 20; đếm dừng ở 10.000): ADR-009 §3, §4, §8. `refs` có dạng `{ id, title, hidden, inactive? }` (ADR-018 §6).
- **Tìm kiếm** (`search: true`): migration của module thêm cột sinh và index; các cột ghép **đúng bằng** tập `searchable` trong manifest. `search_text` là cột kỹ thuật, không có trong `fields`, không bao giờ trả ra:

  ```sql
  search_text text GENERATED ALWAYS AS (platform.vn_fold(concat_ws(' ', name, phone, email))) STORED
  CREATE INDEX … USING gin (search_text gin_trgm_ops);
  ```

- **Dữ liệu cá nhân trên output:** truy vấn danh sách lấy `pii` từ cột. Truy vấn tự viết đánh dấu trên schema ra bằng `.meta({ pii: true })` của zod 4 (ADR-009 §7).
- **Trường mở rộng và tham chiếu** (`include.ext`, `include.refs`) do bộ chạy lõi đọc theo `extends`, `titleField` và truy vấn danh sách chính của module sở hữu bảng; module không import code của nhau (ADR-009 §6).

**Validator cho `admin.views`** (ADR-009 §6): `columns`/`filters`/`defaultSort` của view là tập con của `fields`/`filters`/`sorts` của truy vấn trong `query`; `groupBy` thuộc `countsBy` và là cột `enum`; với `kanban`, `groupBy` còn phải thuộc `filters` của truy vấn (ADR-019 §8.3, chờ duyệt); `related` là bảng có truy vấn danh sách lọc được theo cột `ref` trỏ về entity; `fields` của form có trong input của `command`.

### 3.3 Tham chiếu giữa module và tới thành viên (ADR-018)

Bước 1–2 áp dụng cho mọi cột `ref`, `member` (kể cả `ref` trong cùng module); bước 3–5 cho tham chiếu sang module khác hoặc tới thành viên:

1. **Khai cột** theo §3.1 (`kind: 'ref'` + `ref`, hoặc `kind: 'member'`). Bảng đích ở module khác phải có `titleField`.
2. **Khoá ngoại hai cột, `ON DELETE RESTRICT`**; không `CASCADE`, không `SET NULL` sang schema khác. Cột được phép `NULL` (khoá ngoại không kiểm khi rỗng). Mỗi cột `ref`, `member` có index btree `(workspace_id, <cột>)`:

   ```sql
   FOREIGN KEY (workspace_id, contact_id)         REFERENCES contacts.contact (workspace_id, id) ON DELETE RESTRICT,
   FOREIGN KEY (workspace_id, assignee_member_id) REFERENCES identity.member  (workspace_id, id) ON DELETE RESTRICT
   ```

3. **Thực thể bị trỏ tới khai một truy vấn kiểm tham chiếu** `<module>.resolve_<thực thể>`: input `{ ids: uuid[] }` (1–100), output `{ items: { id, … }[] }` chỉ có định danh và trạng thái, không dữ liệu cá nhân. Id không có hoặc khác workspace thì không có trong `items`. Lõi có `identity.resolve_members` (quyền `identity.view_members`, output `{ id, active }`).
4. **Lệnh ghi tham chiếu gọi `ctx.query(<resolve>, { ids })`** khi giá trị tham chiếu đổi sang một giá trị khác `null`. `ctx.query` chạy trên transaction của lệnh và **kiểm quyền của actor** như truy vấn cấp trên cùng; `ctx.execute` (lệnh lồng) thì **không** kiểm lại (ADR-002 §3). Thành viên phải `active: true`; mọi lý do "không dùng được" trả một mã lỗi `<module>.<lý do>` gắn đường dẫn trường.
5. **Lệnh xoá bản ghi có thể bị trỏ tới** (ví dụ lệnh ngược của "tạo") gọi `ctx.references({ table, id })` trước khi xoá (`table` là bảng của chính module); có kết quả thì `ctx.reject('<module>.<thực thể>_in_use', …)` kèm `referencedBy: ['<schema>.<bảng>']`. Khoá ngoại là chốt cuối: lõi đổi lỗi 23503 chưa xử lý thành `command.reference_conflict`.

```ts
// Ví dụ minh hoạ của ADR-018 §1; Dev đặt tên
task: { labelKey: 'tasks.task', titleField: 'title', columns: {
  assignee_member_id: { kind: 'member', labelKey: 'tasks.task.assignee' },
  contact_id:         { kind: 'ref', ref: 'contacts.contact', labelKey: 'tasks.task.contact' },   // contacts có trong dependsOn
  due_date:           { kind: 'date', labelKey: 'tasks.task.due_date' },
  …
} }
```

### 3.4 Hợp đồng admin 1.2 (ADR-019 đã duyệt, chờ hiện thực)

Phần này **chưa có trong SDK**, không dùng trước khi ADR-019 được duyệt và story tương ứng hiện thực. Kiểu hiện hành ở §3/§3.2 giữ nguyên cho tới lúc đó. Quyết định, ràng buộc và test nằm trong ADR-019 §1–§6.

```ts
// defineCollectionQuery bổ sung; Filter<Q> là filter hiện có, không thêm toán tử.
namedFilters?: Record<string, {
  labelKey: I18nKey; filter: Filter<Q>; markRows?: true;
}>;
// Input thêm namedFilter?: string; include.matches?: true.
// Item thêm matches: string[] khi xin include.matches.

// Máy được moveWith của view kanban hoặc list tham chiếu (ADR-024 §2, C05-S19)
// phải có StateMachineDef; record legacy không được tham chiếu vẫn là metadata
// trơ, không thành khả năng thao tác.
// Form `edit` không được bind vào `field` của máy được bất kỳ kanban hoặc list
// nào tham chiếu (một đường đổi trạng thái duy nhất). Form `create` vẫn đặt
// trạng thái đầu được; form `action` đi qua lệnh của cạnh, không bind `field`.
interface StateMachineDef {
  entity: EntityName; field: string;      // bảng sở hữu, cột enum
  transitions: Array<{
    from: string; to: string; command: CommandName;
    idInput: string; toInput: string; expectedFromInput: string;
    optional?: string;                   // config stateMachines.<machine>.optional.<key>
  }>;
}
// Bổ sung AdminViewDef (không là một interface thay thế):
namedFilters?: string[];                 // list/kanban: khoá của đúng query
// moveWith: `stateMachine:${string}` trên view kanban (thả thẻ) và list (ô
// trạng thái trên dòng, ADR-024 §2). Cùng luật máy: cùng entity, cạnh, lệnh
// public nguồn admin, inverse dạng command, ba input, cạnh có `form` (ADR-026
// §6.3). Kanban: `groupBy` = `field`, tối đa 19 giá trị enum. List: `field`
// nằm trong `columns` của view, không cần `groupBy`, không giới hạn 19.
// Metadata workspace trả khối `board` cho cả hai (chỉ cạnh người xem chạy được).
// `contract_hash` gồm kanban và list có `moveWith` (list nhận diện theo
// entity + query + moveWith): thêm minor; bỏ, đổi major (ADR-019 §6.1).
form?: {                                // bắt buộc cho form theo chuẩn mới
  mode: 'create' | 'edit';
  bindings: Record<string, string>;      // input → cột entity
  idInput?: string;                     // edit bắt buộc: UUID không null cấp đầu, ngoài fields/bindings
  idOutput: string;                     // UUID output mở trang chi tiết
};
// edit cũng có query; fields vẫn là tên INPUT theo thứ tự, không là tên cột.
// ModuleManifest.admin bổ sung (mapping do module sở hữu đích khai):
referenceQueries?: Record<EntityName, QueryName>;
// details của rejected bổ sung, giữ paths/referencedBy:
field?: string;
reference?: { entity: EntityName; id: UUID };
// Chỉ với command.invalid_input (ADR-019 §8.1, chờ duyệt): input cấp đầu → khoá copy
// mà chính module của lệnh đặt làm message của kiểm tra schema; không có giá trị.
fieldCodes?: Record<string, string>;
// CommandContext bổ sung (ADR-019 §8.2, chờ duyệt): cấu hình hiệu lực của module
// sở hữu lệnh, đọc trong transaction của lệnh; chỉ đọc, module tự parse.
config(): Promise<Readonly<Record<string, unknown>>>;
```

### 3.5 Icon module 1.2 (ADR-019 §7, đã duyệt; chờ hiện thực)

```ts
interface ModuleManifest {
  admin?: {
    icon?: ModuleIconName; // tên trong từ điển KI8; allowlist có kiểu trong @kitbase/sdk
  };
}
```

`ModuleIconName` chỉ gồm các tên ở mục “Khung và ứng dụng” trong [`docs/design/components/icons.md`](../design/components/icons.md). SDK duy trì union và validator từ chối tên ngoài union; runtime không đọc file Markdown và SDK không phụ thuộc package UI. Khoá optional, chỉ phục vụ biểu tượng mục module trong điều hướng; thiếu thì không vẽ icon. Không khai SVG/component hoặc icon theo từng view/screen. Trường và giá trị mới là phần bổ sung tương thích của 1.2, nằm trong snapshot/hash manifest và theo quy tắc minor tại ADR-005 §4. Chưa được dùng trong module cho tới khi story hoàn tất.

| Khả năng | Validator / bộ chạy phải giữ |
|---|---|
| Named filters | Cùng allowlist `collection.filters`, AND với filter thường, không overwrite cùng cột; `matches` do server tính cho `markRows` mà không cần cột đó trong select hay đọc từng dòng. Không thay cơ chế lookup/danh sách C05-S01. Metadata/schema/hash bao gồm khai báo; dữ liệu dẫn xuất từ PII vẫn đánh dấu PII. |
| Máy trạng thái | Cạnh duy nhất trên enum; groupBy/entity khớp, groupBy thuộc `filters` của query (§8.3); tối đa 19 cột kanban để giữ 20 query/lô, một request. Command public của module, source admin, risk write, có inverse command; ba input binding khác nhau đúng schema, không input bắt buộc khác. Metadata lọc cạnh theo quyền/cấu hình; handler kiểm lại cạnh, cấu hình (`ctx.config()`, §8.2) và expected source dưới khoá bản ghi. Không suy máy từ record metadata cũ. |
| Form | Một form/mode/entity; fields bind đủ và đúng kiểu, không readOnly. Edit query cùng entity và query.fields chứa mọi cột đích binding; idInput bắt buộc trỏ input.properties UUID không null cấp đầu, ngoài fields/bindings. Kiểm property tồn tại qua properties kể cả optional, không qua required; kiểm kiểu giá trị riêng với required/nullable, optional không tự cho phép null. Mọi ô sửa phải optional; optional sai kiểu vẫn bị từ chối. Tạo phủ required input và output UUID; không tự suy camelCase/snake_case. Sửa gửi id + ô đổi; omit giữ nguyên, null theo schema; không đổi thì không gửi. |
| Reference lỗi | Module đích khai query collection trên bảng chính nó, fields có titleField; mapping metadata chỉ khi active/được quyền. Reference lỗi chỉ trỏ entity của module phát lỗi hoặc dependency hợp lệ. Resolve qua endpoint/gate/RLS, không dùng resolve_* chỉ-id của ADR-018. Tên không nằm trong rejection/log; không xem được thì không tên/link; referencedBy chỉ đổi nhãn từ metadata được xem. |
| Kiểu admin | Chỉ text/longtext/phone/email/enum/date/datetime/ref/member trên cột hiển thị/binding/ext; id là kỹ thuật. Kind chưa hỗ trợ trả lỗi rõ view/field/kind, không cấm cột chỉ dùng qua API. Ví dụ orders bên dưới có money/address nên chưa phải fixture renderer C05 hợp lệ. |
| Nhãn G9 | **Hoãn tới kit ngành**; chỉ dùng labelKey mặc định, không thực thi override nhãn trong C05. |

Lỗi legacy `paths: ['phone', '<entity>/<uuid>']` chuẩn hoá ở adapter thành `field`/`reference` sau kiểm entity/UUID; giữ paths cho caller cũ, không coi chuỗi bất kỳ là link. Input `expectedStatus` của lệnh chuyển tasks là optional mới cho tương thích; admin kanban luôn gửi (ADR-019 §2). Các dạng chi tiết, giới hạn và bảng cổng → story → test ở ADR-019 là phần bắt buộc của hợp đồng này khi được duyệt.

### 3.6 Chứng từ 1.4: `derived`, `autoNumber`, `docref` (ADR-026 §3–§5, đã có trong SDK từ K01-P2)

Quyết định và lý do ở ADR-026 §3–§5 và ADR-002 §4, §8. Phần này là hình dạng cụ thể và luật validator đúng như code đã merge (`packages/sdk/src/module.ts`, `command.ts`, `collection-schema.ts`; `packages/platform/command/index.ts`). Mọi khoá mới là optional, bổ sung tương thích (minor theo ADR-005 §4); module cũ không khai vẫn hợp lệ.

**Cờ cột:**

| Cờ | Validator | Lõi làm gì | Người viết lệnh phải làm |
|---|---|---|---|
| `derived: true` | Chỉ trên `int`, `money`, `bool`, `enum`, `date`, `datetime` (`derivedColumnKinds`); không đi cùng `autoNumber`; `readOnly: false` bị từ chối; không được làm đích `bindings` của form | Kiểm xung đột khi hoàn tác bỏ qua cột này (ADR-002 §8 bước 3); dấu vân tay bản nháp bỏ qua cột này (ADR-002 §4) | Lệnh ngược cộng trừ đúng số chênh hoặc tính lại từ nguồn, không đặt lại giá trị trước. Lệnh chỉ đổi cột `derived` của chứng từ thì không tăng `revision` của chứng từ đó (quy ước, lõi không ép). Test hoàn tác khi có lệnh khác chen vào cùng dòng |
| `autoNumber: true` | Chỉ trên `text`; `readOnly: false` bị từ chối; không được làm đích `bindings`. Test manifest Postgres thật đòi index **unique** btree đúng hai cột `(workspace_id, <cột>)` | Dấu vân tay bỏ qua cột này | Lấy mã bằng `ctx.nextNumber`; làm lại (hoàn tác của hoàn tác) dựng lại với mã cũ từ nhật ký, không cấp số mới |
| `kind: 'docref'` + `docref: { entityColumn }` | Hai thứ đi cùng nhau; `entityColumn` là cột `text` khác của cùng bảng, không `derived`/`autoNumber`; truy vấn danh sách có cột `docref` thì `fields` có cả `entityColumn`. Test manifest đòi index btree `(workspace_id, <entityColumn>, <cột docref>)` | Lọc `eq` theo `{ entity, id }` (`docRefFilterSchema`); `include.refs` gom id theo `entity`, mỗi entity một câu đọc qua `admin.referenceQueries` của module sở hữu với quyền người xem; trả `{ entity, id, title, hidden }`, `title` đánh dấu `pii`. Không quyền, module tắt hoặc không có truy vấn tham chiếu thì `{ title: null, hidden: true }` | Chỉ lệnh `internal` chạy lồng nhận `source: DocRef` (`docRefSchema`) và gọi `checkDocRefSource(ctx, input.source)` trước khi ghi. Không chép mã chứng từ vào bảng tầng dưới |

**Lớp lệnh (SDK `command.ts`):**

```ts
// Bổ sung CommandDef.inverse
| { kind: 'caller' }                     // chỉ visibility 'internal'; defineCommand từ chối 'public'
// build của kind 'command' nhận thêm
nested: NestedRun[];                      // mọi con cháu, thứ tự chạy; ADR-002 §8 "Lệnh lồng khi hoàn tác"
interface NestedRun {
  name: string;
  depth: number;                          // tính từ lệnh đang dựng; con trực tiếp = 1
  input: unknown; output: unknown;        // bản nhật ký: chỉ trường vô hướng khai trong audit.input/audit.output
  changes: RowChange[];                   // dòng chính lệnh đó ghi, không gồm con cháu của nó
}
// CommandContext bổ sung
readonly callerModule: string | null;     // module của lệnh cha; null ở cấp trên cùng
execute(call: CommandCall, options?: { checkPermission?: boolean }): Promise<unknown>;
nextNumber(series: string, options: { prefix: string }): Promise<string>;
// Hàm tiện ích
checkDocRefSource(ctx, source: DocRef | null | undefined): void;  // ném command.invalid_source
```

- `ctx.nextNumber(series, { prefix })`: `series` khớp `<module>.<tên>` (chữ thường, số, `_`) và phải bắt đầu bằng module của lệnh đang chạy; `prefix` chỉ A–Z, 1–5 ký tự, lấy từ `ctx.config()` của module. Trả `prefix` + số đệm 0 tới tối thiểu 6 chữ số (`PV000001`; qua `999999` thì dài thêm). Đếm trong `platform.document_sequence` (migration `0023`, RLS, không trigger nhật ký); chạy thử và lô bị rollback trả số lại.
- **Lệnh lồng `caller`:** lệnh gọi nó dựng lệnh đảo qua `nested`. Quy tắc bắt buộc (chỉ dựng cho con `depth: 1` khai `caller`, không tự đảo lệnh lồng kiểu `command`, lệnh `caller` không gọi lồng `caller`, khai đủ trường `audit`) ở ADR-002 §8. Vi phạm thì đảo hai lần hoặc sai thứ tự khoá ngoại; validator không bắt được, chỉ test hoàn tác trên Postgres thật bắt được.
- **`audit` quyết định `nested[].input/output`.** Trường không khai trong `audit.input`/`audit.output`, giá trị không vô hướng (mảng, object) và trường có tên giống dữ liệu nhạy cảm không có ở đây. Lệnh `caller` phải khai đủ trường cha cần để dựng lệnh đảo; phần còn lại dựng từ `changes`.

**Mã từ chối mới** (`command.invalid_source` do hàm SDK `checkDocRefSource` ném, các mã còn lại do lõi ném; lỗi do module viết sai; người dùng chỉ gặp khi module có lỗi, nên chưa có khoá chữ riêng trong `copy/vi.md`):

| Mã | Khi nào |
|---|---|
| `command.caller_at_top_level` | Lệnh `inverse: caller` được gọi ở cấp trên cùng của lô, hoặc một lần chạy có lệnh `caller` ở cấp trên cùng được hoàn tác |
| `command.invalid_series` | `ctx.nextNumber` với `series` sai dạng hoặc không thuộc module của lệnh đang chạy |
| `command.invalid_prefix` | `ctx.nextNumber` với `prefix` không phải 1–5 chữ in hoa A–Z |
| `command.invalid_source` | `checkDocRefSource`: có `source` mà lệnh chạy ở cấp trên cùng, hoặc `source.entity` không thuộc `callerModule` |

Các mã cũ dùng lại: `workspace.forbidden` (lệnh lồng gọi kèm `checkPermission: true` khi actor thiếu khoá), `command.reference_conflict` (xoá chứng từ còn bị trỏ tới).

```ts
// Ví dụ minh hoạ; Dev đặt tên
sales_order: { labelKey: 'orders.sales_order', titleField: 'code', columns: {
  code:           { kind: 'text', autoNumber: true, labelKey: 'orders.sales_order.code' },
  total_amount:   { kind: 'money', derived: true, labelKey: 'orders.sales_order.total_amount' },
  paid_amount:    { kind: 'money', derived: true, labelKey: 'orders.sales_order.paid_amount' },
  …
} }
movement: { labelKey: 'inventory.movement', columns: {
  source_entity:  { kind: 'text' },                                           // '<module>.<bảng>'
  source_id:      { kind: 'docref', docref: { entityColumn: 'source_entity' }, labelKey: 'inventory.movement.source' },
  …
} }
```

### 3.7 Form thao tác và form có bản ghi cha 1.4: `key`, `labelKey`, hộp lệnh, `labels` (ADR-026 §6.3, làm rõ #283, #310, #244)

Hình dạng đầy đủ của khối `form` 1.4 ở ADR-026 §6. Phần này chỉ ghi luật nhãn, khoá và hộp lệnh mà validator ép (`key`, `labelKey`: K01-P4, PR #305; `titleKey`, `tone`, `bodyKey`, `prefill`: K01-P5, #316):

```ts
form?: {
  mode: 'create' | 'edit' | 'action';
  key?: string;          // bắt buộc khi mode 'action'
  labelKey?: I18nKey;    // bắt buộc khi mode 'action' hoặc có parent; tuỳ chọn với form khác
  // #310, đều tuỳ chọn. "Bản ghi nguồn" = bản ghi đang mở (action) hoặc bản ghi cha (parent)
  titleKey?: I18nKey;    // tiêu đề hộp; chỗ trống chỉ {code}, {name} = titleField của bản ghi nguồn
  bodyKey?: I18nKey;     // câu hậu quả đầu thân hộp; không chỗ trống
  tone?: 'danger';       // tông nguy hiểm; chỉ 'action'; bắt buộc bodyKey
  prefill?: Record<string, string>;   // input hiện trong form → cột của bản ghi nguồn
  labels?: Record<string, I18nKey>;   // #244, mọi mode: input trong fields → nhãn ô, ghi đè labelKey của cột
  // … bindings, idInput, idOutput, parent, lines, quote, availableWhen như ADR-026 §6
};
```

| Luật | Lỗi validator |
|---|---|
| Form `action` thiếu `key` | `<view>.key: action form requires key` |
| Form `action` hoặc có `parent` thiếu `labelKey` | `<view>.labelKey: requires labelKey` |
| `titleKey`, `bodyKey` hoặc `prefill` trên form không phải `action` và không có `parent` | `<view>.<khoá>: requires action or parent form` |
| `tone` trên form không phải `action` | `<view>.tone: requires action form` |
| `tone: 'danger'` thiếu `bodyKey` | `<view>.bodyKey: danger tone requires bodyKey` |
| `prefill` trên form có `parent` thuộc module khác (phụ thuộc) | `<view>.prefill: requires parent in this module` |
| Khoá của `prefill` không phải ô hiện trong form: không có trong `fields`, hoặc là `idInput`, `parent.input`, `lines.input`, `toInput`/`expectedFromInput` của cạnh mở form | `<view>.prefill.<input>: requires a shown form field` |
| Cột của `prefill` không có trên entity của bản ghi nguồn (`entity` với `action`, `parent.entity` với form cha) | `<view>.prefill.<input>: unknown column <cột>` |
| Kiểu input không hợp kiểu cột (cùng luật binding ADR-019 §3, `compatibleWithKind`) | `<view>.prefill.<input>: input type incompatible with <kind>` |
| Không có view `detail` của entity bản ghi nguồn có truy vấn đọc cột đó (cùng luật `availableWhen`) | `<view>.prefill.<input>: requires a detail view reading the field` |
| `labels` có khoá ngoài `fields` | `<view>.labels.<ô>: unknown field` |

Kiểm ở test copy, không ở SDK (SDK không có `copy/vi.md`), áp cho mọi module trong repo cùng chỗ kiểm `labelKey` có trong copy: `titleKey`, `bodyKey` có trong copy; chỗ trống của `titleKey` chỉ thuộc `{code}`, `{name}`; `bodyKey` không có chỗ trống. Hàm kiểm nhận manifest và bảng copy để test được bằng fixture.

- `labelKey` là chữ trên nút (trang chi tiết, panel xem nhanh) và tiêu đề hộp lệnh. Module trỏ vào khoá có sẵn trong `copy/vi.md`, ví dụ `orders.cmd.ship`, `orders.pay.title`, `inventory.opening`.
- Lõi không suy nhãn theo quy ước tên (`<module>.cmd.<key>`); khoá luôn khai tường minh như `labelKey` của bảng, cột, quyền, `namedFilters`.
- Thêm hoặc đổi `labelKey` không phá caller: không bao giờ là major (ADR-026 §6.6).

Admin dùng bốn khoá #310 như sau (màn đã duyệt: `docs/design/components/K01.md` §7.1):

- `titleKey`: admin điền `{code}` và `{name}` bằng cùng giá trị `titleField` của bản ghi nguồn, không điền chỗ trống nào khác. Có `titleKey` thì bỏ dòng phụ; vắng thì giữ cách P4 (tiêu đề là `labelKey`, dòng phụ là tên bản ghi). Ví dụ `orders.ship.title` "Giao đơn {code}", `inventory.adjust.title` "Điều chỉnh tồn {name}".
- `tone: 'danger'`: không bao giờ là thao tác chính trên trang chi tiết hay panel; luôn cuối menu "…", sau vạch ngăn `role="separator"`, chữ và icon `--kb-danger`; nút chính trong hộp dạng Nguy hiểm, chữ là `labelKey`. Mở từ cạnh kanban (thả thẻ sang Đã huỷ) vẫn cùng tông. Không liên quan cờ `destructive` của lệnh.
- `bodyKey`: thứ tự thân hộp là hộp lỗi (nếu có), câu `bodyKey`, rồi các ô. Ví dụ `orders.cancel.body`.
- `prefill`: lấy từ dòng admin đã đọc (trang chi tiết, panel, thẻ kanban), không gọi thêm yêu cầu. Giá trị đầu, sửa được, không làm form thành "đã sửa"; lệnh vẫn kiểm giới hạn. Dòng thiếu cột hoặc giá trị rỗng thì ô trống, không báo lỗi. Ví dụ Giao đi `cod` ← số còn phải thu, Thu tiền `amount` ← số còn phải thu, Hoàn tiền `amount` ← đã thu. Cột "số còn phải thu" do story đơn hàng (S07/S10) thêm thành cột `derived` (ADR-026 §7), không thuộc lõi.
- Chưa có nguồn (quyết định #310): không hiện gợi ý có `{max}`; nút không ghép số tiền.
- Cả bốn khoá vào phần admin của `contract_hash` và metadata workspace của form. Thêm, đổi hoặc bỏ đều **minor** (ADR-026 §6.6): `contract-check` không coi chúng là phá hợp đồng.

Nhãn ô và số âm (làm rõ #244, 30/12/2026):

- `labels`: ô không khai giữ `labelKey` của cột; khoá phải có trong `copy/vi.md` (kiểm ở test copy). Nằm trong `contract_hash`; thêm, đổi hoặc bỏ đều **minor**, `contract-check` phải bỏ qua khoá này như `titleKey`. Ví dụ `labels: { counted: 'inventory.adjust.counted' }`.
- `signed`: metadata workspace của ô, không khai trong manifest. Có khi ô bind cột `int` và JSON Schema của input có `minimum` âm khai tường minh; `z.number().int()` không `.min()` không tính (cận mặc định của zod), `.gt()` cũng không. Muốn admin nhận số âm thì khai `.min(-n)` ở input lệnh. Admin đọc dấu `-` hoặc `−` ở đầu, `-0` thành 0, và dùng bàn phím chữ trên điện thoại vì bàn phím số có thể thiếu dấu trừ.

### 3.8 Dòng giá trị, ô `text_list`, `quote.notices`, `placement` 1.4 (ADR-026 §6.7, làm rõ #241, đã duyệt 25/12/2026, PR #325)

Nghĩa và cách admin dựng ở ADR-026 §6.7. Ví dụ đủ cho form Thuộc tính của `catalog`:

```ts
{
  entity: 'catalog.product', kind: 'form', command: 'catalog.set_product_options', fields: [],
  form: {
    mode: 'action', key: 'options', labelKey: 'catalog.option.edit',
    placement: 'menu',
    availableWhen: { field: 'option_mode', in: ['options'] },   // cột enum của catalog, tên do Dev đặt
    idInput: 'productId', idOutput: 'productId', bindings: {},
    lines: {
      input: 'options', fields: ['name', 'values'], min: 0, max: 2,
      labels: { name: 'catalog.option.name', values: 'catalog.option.values' },
      hints: { name: 'catalog.option.name_hint', values: 'catalog.option.values_hint' },
      keys: {
        line: 'catalog.option.legend', add: 'catalog.option.add', remove: 'catalog.option.remove',
        value: 'catalog.option.value_label', addValue: 'catalog.option.add_value',
        removeValue: 'catalog.option.remove_value', savedHint: 'catalog.option.saved_hint',
      },
      query: 'catalog.get_product_options',
    },
    quote: 'catalog.quote_product_options',
  },
}
// form thứ hai: key 'add_options', labelKey 'catalog.option.add', availableWhen in ['single'], còn lại giống hệt
```

Luật SDK ép (đường dẫn lỗi `<view>` như §3.7, `<lines>` = `<view>.lines`):

| Luật | Lỗi validator |
|---|---|
| `lines` không có `entity` mà có `parentColumn`, `lineIdInput` hoặc `bindings` | `<lines>.<khoá>: not allowed on value lines` |
| Dòng giá trị trên form không phải `action` | `<lines>: value lines require action form` |
| `input` không phải input mảng object của lệnh, nằm trong `fields`, hoặc `maxItems`/`minItems` của input lệch `max`/`min` | như dòng bảng §6.1 (`requires array of objects input`, `exceeds input maxItems`, `below input minItems`) |
| `min`, `max` sai (số nguyên, 0 ≤ min ≤ max, 1 ≤ max ≤ 100) | như dòng bảng |
| `fields` rỗng, trùng, không có trong phần tử | `<lines>.fields: required`, `<lines>.fields.<ô>: duplicate field`, `unknown element property` |
| Ô có kiểu khác chuỗi và mảng chuỗi (kể cả chuỗi có `enum`, `format`, số, đúng/sai, object) | `<lines>.fields.<ô>: value lines take text or text_list` |
| Hơn một ô `text_list` | `<lines>.fields.<ô>: one text_list per line` |
| Thuộc tính bắt buộc của phần tử không có trong `fields` | `<lines>.fields.<ô>: required input not bound` |
| `labels` thiếu ô hoặc có khoá ngoài `fields`; `hints` có khoá ngoài `fields` | `<lines>.labels.<ô>: required` / `<lines>.<labels|hints>.<ô>: unknown field` |
| `keys.line`, `.add`, `.remove` thiếu; có `text_list` mà thiếu `.value`, `.addValue`, `.removeValue`, `.savedHint`; không có `text_list` mà khai bốn khoá đó | `<lines>.keys.<khoá>: required` / `<lines>.keys.<khoá>: requires text_list` |
| `query` không phải truy vấn công khai của module, là truy vấn danh sách, hoặc khác khoá quyền của view | `<lines>.query: requires a query of the module` / `requires permission <khoá>` |
| Input của `query` thiếu `idInput`; output thiếu `[input]` bắt buộc là mảng object, hoặc phần tử thiếu ô của `fields`, khác loại (chuỗi / mảng chuỗi) | `<lines>.query: input lacks <idInput>` / `<lines>.query: output lacks <input>` / `<lines>.query.<ô>: type differs from command` |
| `quote` của form có dòng giá trị: input thiếu `[input]` hoặc `idInput` | `<view>.quote: input lacks <tên>` (luật `idInput` nay áp cho cả `action`, không chỉ `edit`) |
| `quote` của form có dòng giá trị mà `lines[].values` hoặc `defaults` có khoá (không có cột dòng) | `<view>.quote.lines.values.<khoá>: unknown column` (như cũ) |
| `quote.notices` (mọi form) có mà không phải mảng `{ key: string; params?: object }` | `<view>.quote: output notices must be { key, params? }[]` |
| `placement` trên form không phải `action`, hoặc cùng `tone` (K01-P6 mở cho form `edit` và đổi chuỗi, xem §3.9) | `<view>.placement: requires action form` / `<view>.placement: not with tone` |

Kiểm ở test copy (như §3.7): mọi khoá trong `labels`, `hints`, `keys` có trong `copy/vi.md`; chỗ trống chỉ `{n}` với `keys.line`, `keys.remove`, `keys.value`; chỉ `{value}` với `keys.removeValue`; các khoá còn lại không chỗ trống. Khoá trong `notices` do module chọn lúc chạy, giống mã từ chối: test của module kiểm mọi khoá nó trả có trong copy; admin bỏ khoá lạ (ADR-026 §6.7).

Ô `text_list` **không** phải kiểu cột §3.1: không có trong `ColumnMeta`, không lưu, không lọc, không sắp; metadata workspace của form ghi `kind: 'text_list'` cho ô đó. Mọi khoá mới vào phần admin của `contract_hash`; minor/major theo ADR-026 §6.6 (hàng "Dòng giá trị").

### 3.9 Chọn hàng, giá trị đầu, toast riêng, sửa theo trạng thái, lệnh chạy ngay 1.4 (ADR-026 §6.8, K01-P6; hướng đã duyệt 25/12/2026 trên PR #334)

Nghĩa, nguồn dữ liệu và cách admin dựng ở ADR-026 §6.8. Ví dụ cho form tạo đơn và hai thao tác trên đơn (tên lệnh, truy vấn, cột do Dev đặt):

```ts
{
  entity: 'orders.sales_order', kind: 'form', command: 'orders.create_order',
  fields: ['channel', 'customerId', 'recipientName', 'recipientPhone', 'address'],
  form: {
    mode: 'create', doneKey: 'orders.done.created', bindings: { /* … */ }, idOutput: 'orderId',
    lines: {
      input: 'lines', entity: 'orders.sales_order_line', parentColumn: 'order_id',
      query: 'orders.list_order_lines', lineIdInput: 'lineId',
      fields: ['variantId', 'quantity', 'unitPrice'], bindings: { /* … */ }, min: 1, max: 100,
      picker: {
        input: 'variantId', quantityInput: 'quantity', query: 'orders.pick_variants',
        columns: [
          { field: 'sku', kind: 'code' },
          { field: 'price', kind: 'money' },
          { field: 'available', kind: 'int', labelKey: 'inventory.available_short' },
        ],
        status: { field: 'stock', values: {
          low: { key: 'inventory.low', tone: 'warning' },
          out: { key: 'inventory.out', tone: 'danger' },
        } },
        keys: { title: 'orders.pick_items', hint: 'orders.pick_none', picked: 'orders.picked',
                submit: 'orders.pick_submit', empty: 'catalog.empty', emptyBody: 'catalog.empty_body' },
      },
    },
    quote: 'orders.quote_order',     // output có thêm defaults cấp đầu: { recipientName, recipientPhone, address, channel }
  },
}
// Sửa đơn: mode 'edit', labelKey 'orders.cmd.edit', doneKey 'orders.done.saved', placement 'menu',
//   availableWhen { field: 'status', in: ['new', 'confirmed'] }
// Xác nhận đơn: mode 'action', key 'confirm', labelKey 'orders.cmd.confirm', doneKey 'orders.done.confirm',
//   fields: [] (không bodyKey, không tone) → bấm là chạy, toast + Hoàn tác
```

Luật SDK ép (`<view>` như §3.7, `<lines>` = `<view>.lines`, `<picker>` = `<lines>.picker`):

| Luật | Lỗi validator |
|---|---|
| `picker` trên dòng giá trị (không có `entity`) | `<lines>.picker: requires table lines` |
| `picker.input` không thuộc `lines.fields`, hoặc binding của nó không phải cột `ref` của `lines.entity` | `<picker>.input: requires a ref field of the line` |
| `picker.quantityInput` không thuộc `lines.fields`, trùng `input`, phần tử không phải `integer`, hoặc binding không phải cột `int` | `<picker>.quantityInput: requires an int field of the line` |
| `picker.query` không phải truy vấn công khai của module, là truy vấn danh sách, hoặc khác khoá quyền của view | `<picker>.query: requires a query of the module` / `<picker>.query: requires permission <khoá>` |
| Input của `picker.query` có thuộc tính ngoài `q` (chuỗi), `cursor` (chuỗi hoặc null), `limit` (số nguyên), hoặc có thuộc tính bắt buộc | `<picker>.query: input must be { q?, cursor?, limit? }` |
| Output thiếu `items` bắt buộc là mảng object có `id` (uuid), `title` (chuỗi), `values` (object) đều bắt buộc, hoặc thiếu `nextCursor` (chuỗi hoặc null) bắt buộc | `<picker>.query: output must be { items: { id, title, values }[], nextCursor }` |
| `columns` hơn 3 cột, trùng `field`, `kind` ngoài `text`, `code`, `int`, `money` | `<picker>.columns: at most 3` / `<picker>.columns.<field>: duplicate field` / `<picker>.columns.<field>: unknown kind <kind>` |
| `values` của output khai thuộc tính cụ thể mà thiếu `field` của một cột hoặc của `status` | `<picker>.columns.<field>: output values lack <field>` / `<picker>.status.field: output values lack <field>` |
| `status.values` rỗng; `tone` ngoài `warning`, `danger` | `<picker>.status.values: required` / `<picker>.status.values.<giá trị>: unknown tone <tone>` |
| Thiếu `keys.title`, `.hint`, `.picked`, `.submit`; có `keys.emptyBody` mà không có `keys.empty` | `<picker>.keys.<khoá>: required` / `<picker>.keys.emptyBody: requires empty` |
| Output `quote` có `defaults` mà không phải object | `<view>.quote: output defaults must be an object` |
| Form `create`: `defaults` của `quote` khai thuộc tính không phải ô hiện của form (`fields`, trừ `parent.input`, `lines.input`), hoặc khác kiểu input lệnh | `<view>.quote.defaults.<khoá>: unknown field` / `<view>.quote.defaults.<khoá>: type differs from command` |
| `availableWhen` trên form không phải `action` hoặc `edit` (thay chuỗi cũ `requires an action form`) | `<view>.availableWhen: requires an action or edit form` |
| Form `edit`: `query` của form không đọc cột `availableWhen.field` (các luật cột, `enum`, view `detail` giữ như form `action`) | `<view>.availableWhen.field: edit query lacks <field>` |
| `placement` trên form không phải `action` hoặc `edit` (thay chuỗi §3.8 `requires action form`), hoặc cùng `tone` | `<view>.placement: requires action or edit form` / `<view>.placement: not with tone` |
| `fields` rỗng trên form `create` hoặc `edit` (form `action` được rỗng: chạy ngay khi không `lines`, `bodyKey`, `tone`) | `<view>.fields: form requires fields` (như cũ) |

Kiểm ở test copy (như §3.7), hàm kiểm nhận manifest và bảng copy:

- `doneKey` có trong copy; chỗ trống chỉ thuộc `{code}`, `{name}`. Vì vậy `orders.done.collect`, `orders.done.refund` (có `{amount}`) không khai được vào `doneKey` cho tới khi UX đổi thành câu không số.
- `picker.keys.title`, `.hint`, `.empty`, `.emptyBody`, `columns[].labelKey`, `status.values[].key` có trong copy, không chỗ trống; `picker.keys.picked`, `.submit` chỉ chỗ trống `{n}`.

Metadata workspace của form thêm `doneKey`, `lines.picker` (đúng như khai), và `availableWhen`, `placement` cho form `edit`. Admin tự suy "chạy ngay" từ `fields`, `lines`, `bodyKey`, `tone`; không có cờ riêng. Mọi khoá mới vào phần admin của `contract_hash`; minor/major theo ADR-026 §6.6 (hàng "Chọn hàng" và "Giá trị đầu, toast, sửa theo trạng thái, chạy ngay"). Truy vấn chọn là truy vấn công khai bình thường: hình input/output nằm trong `contract_hash` của module, đổi theo semver của module; agent dùng được như công cụ đọc.

Lõi thêm `query(name, input)` vào bối cảnh của truy vấn tự viết (`defineQuery`), cùng luật kiểm quyền với `ctx.query` của lệnh (ADR-018 A3), để truy vấn chọn và `quote` đọc truy vấn công khai của module phụ thuộc (ADR-026 §6.2, §6.8 A).

### 3.10 Form có bản ghi cha và form tạo 1.4 (ADR-026 §6.9, K01-P7; làm rõ 29/12/2026, chờ hiện thực)

Ví dụ form Trả hàng trên trang đơn:

```ts
{
  entity: 'orders.sales_return', kind: 'form', command: 'orders.create_return',
  fields: ['orderId', 'refundAmount', 'method', 'reason', 'note'],
  form: {
    mode: 'create', labelKey: 'orders.cmd.return', doneKey: 'orders.return.done_saved', placement: 'menu',
    parent: { input: 'orderId', entity: 'orders.sales_order' },
    availableWhen: { field: 'status', in: ['completed'] },          // cột enum của bản ghi cha
    bindings: { /* … */ }, idOutput: 'returnId', quote: 'orders.quote_return',
    lines: {
      input: 'lines', entity: 'orders.return_line', parentColumn: 'return_id',
      query: 'orders.list_return_lines', lineIdInput: 'lineId',
      fields: ['orderLineId', 'quantity', 'restock'], bindings: { /* … */ }, min: 1, max: 100,
      initial: { query: 'orders.get_returnable_lines', input: 'orderLineId', quantityInput: 'quantity' },
    },
  },
}
```

| Luật | Lỗi validator |
|---|---|
| `availableWhen` trên form không phải `action`, `edit`, hoặc `create` có `parent` | `<view>.availableWhen: requires an action, edit or parent form` |
| Form có `parent`: bảng cha thuộc module khác; `field` không phải cột `enum` của bảng cha; giá trị ngoài `enumValues`; không view `detail` nào của bảng cha đọc cột đó | `<view>.availableWhen: parent must be in this module` / các chuỗi hiện có của `availableWhen`, xét trên bảng cha |
| `placement` trên form không phải `action`, `edit`, hoặc `create` có `parent` | `<view>.placement: requires action, edit or parent form` |
| `lines.initial` trên form không phải `create` có `parent`, trên dòng giá trị, hoặc cùng `picker` | `<lines>.initial: requires a parent create form` / `<lines>.initial: requires table lines` / `<lines>.initial: not with picker` |
| `initial.input` không thuộc `lines.fields` hoặc không bind vào cột `ref`; `initial.quantityInput` không phải ô số nguyên bind vào cột `int`, hoặc trùng `input` | như `picker.input`, `picker.quantityInput` (§3.9) với tiền tố `<lines>.initial` |
| `initial.query` không phải truy vấn công khai của module, là truy vấn danh sách, hoặc khác khoá quyền của view | như `picker.query` (§3.9) |
| Input của truy vấn không phải đúng `{ [parent.input] }`; output không phải `{ lines: { title, values }[] }`, hoặc `values` thiếu `initial.input` | `<lines>.initial.query: input must be { <parent.input> }` / `<lines>.initial.query: output must be { lines: { title, values }[] }` |
| Form `create` có `key`, không `parent`, thiếu `labelKey` | `<view>.labelKey: required` |

Phần tử dòng số lượng 0 là hợp lệ ở input lệnh khi form có `initial` (lệnh tự bỏ). Metadata workspace: form có `parent` thêm `availableWhen`, `placement`; `lines` thêm `initial`; form `create` thêm cờ cho biết output `quote` có khai `defaults` cấp đầu (admin gọi `quote` khi mở); `related[]` thêm `columns` (cùng hình với `columns` của view `list` bảng con).

### 3.11 Dải số, lọc theo ngày, khối liên quan sang module khác 1.4 (ADR-026 §9, K01-P8; chốt 29/12/2026, chờ hiện thực)

```ts
admin: {
  figures: {
    balance_cash: { labelKey: 'sales.overview.cash', kind: 'money', query: 'cashbook.balances', field: 'cash',
                    open: { entity: 'cashbook.cash_entry' } },
    period_in:    { labelKey: 'cashbook.period_in', kind: 'money', query: 'cashbook.period_totals', field: 'in', period: true },
  },
  views: [{
    entity: 'cashbook.cash_entry', kind: 'list', /* … */ filters: ['entry_date', 'category', 'method'],
    figures: { keys: ['balance_cash', 'balance_bank', 'period_in', 'period_out'], dateField: 'entry_date',
               prompt: { query: 'cashbook.balances', field: 'needsOpening', bodyKey: 'cashbook.opening.body',
                         form: { entity: 'cashbook.opening_balance' } } },
  }],
  relatedTo: [{ entity: 'contacts.contact', table: 'sales_order', labelKey: 'orders.customer_block.list' }],
}
```

| Luật | Lỗi validator |
|---|---|
| `figures.<k>.query` không phải truy vấn công khai tự viết của module | `admin.figures.<k>.query: requires a query of the module` |
| Input khác `{}`; với `period`: khác `{ from?, to? }` kiểu ngày | `admin.figures.<k>.query: input must be {}` / `… input must be { from?, to? }` |
| `field` không phải số nguyên bắt buộc của output | `admin.figures.<k>.field: requires an integer output field` |
| `open.entity` không có view `list` trong module; `namedFilter` không có trong view đó | `admin.figures.<k>.open: unknown list` / `… unknown named filter <tên>` |
| Danh sách: khoá không có trong `admin.figures`; có số `period` mà thiếu `dateField`; `dateField` không phải `date`, `datetime` nằm trong `filters` của view | `<view>.figures.keys.<k>: unknown figure` / `<view>.figures.dateField: required` / `<view>.figures.dateField: requires a date filter of the view` |
| `prompt`: `field` không phải `bool` bắt buộc; `form` không phải form `create` không `parent` của module | `<view>.figures.prompt.field: requires a boolean output field` / `<view>.figures.prompt.form: unknown create form` |
| `relatedTo`: `entity` không thuộc module trong `dependsOn`; `table` không thuộc module mình, không có view `list`, hoặc truy vấn danh sách không lọc được theo cột `ref` trỏ về `entity` | `admin.relatedTo.<i>.entity: requires a dependency` / `admin.relatedTo.<i>.table: requires a list filtered by a ref to <entity>` |
| `openRef` không phải cột `ref` nằm trong `columns` của view `list` | `<view>.openRef: requires a ref column of the list` |

`labelKey`, `hintKey`, `bodyKey` có trong copy, không chỗ trống. Metadata workspace chỉ trả số, `prompt`, `relatedTo` mà người xem có quyền và module đang bật. Mọi khoá mới vào phần admin của `contract_hash`, minor/major theo ADR-026 §6.6.

### 3.12 Mục trên thanh bên (#360, chốt 29/12/2026, chờ hiện thực)

Mỗi bảng có view `list` (hoặc chỉ `kanban`) là một mục trên thanh bên, **trừ** bảng nằm trong `related` của một view `detail` cùng module mà không khai `aggregateRoot: true`. Không thêm khoá manifest: `aggregateRoot` đã nói bảng nào là bản ghi gốc. Bảng bị ẩn vẫn có view, đường dẫn và khối liên quan như thường. Với manifest hiện có: ẩn Biến thể và Sổ biến động tồn; Sản phẩm, Nhóm hàng, Kho, Liên hệ, Công việc giữ nguyên. Với K01 sắp tới: dòng đơn, lần thu, dòng trả, dòng phiếu nhập, lần trả tiền không lên thanh bên; Đơn hàng, Khách đã mua, Phiếu trả, Phiếu nhập, Nhà cung cấp, Thu chi có mục riêng, miễn là chứng từ khai `aggregateRoot`.

## 4. Ví dụ: module `orders`

> Ví dụ `orders` chỉ minh hoạ cú pháp (ADR-016, `README.md`). Bản 1.1 sửa nó cho khớp ADR-009, ADR-018: khoá ngoại `RESTRICT` và index cho cột `ref`, `titleField`, truy vấn danh sách, `search_text`, `query` trên view, `key`/`permission` trên `extends`.

### 4.1 Migration (cấu trúc thật)

```sql
-- packages/modules/orders/migrations/1010_orders.sql
CREATE SCHEMA IF NOT EXISTS orders;

CREATE TABLE orders.sales_order (
  id               uuid PRIMARY KEY,                    -- UUIDv7 từ ctx.newId()
  workspace_id     uuid NOT NULL REFERENCES identity.workspace (id),
  order_number     text NOT NULL,                       -- 'DH0042', bộ đếm theo workspace
  status           text NOT NULL CHECK (status IN
                     ('new','confirmed','awaiting_pickup','in_transit','completed','returned','cancelled')),
  channel          text NOT NULL CHECK (channel IN ('manual','chat','storefront')),
  customer_id      uuid NOT NULL,
  payment_method   text NOT NULL CHECK (payment_method IN ('cod','bank_transfer')),
  items_total      bigint NOT NULL,                     -- đồng
  discount_total   bigint NOT NULL DEFAULT 0,
  shipping_fee     bigint NOT NULL DEFAULT 0,
  grand_total      bigint NOT NULL,
  cod_amount       bigint NOT NULL DEFAULT 0,
  recipient_name   text NOT NULL,
  recipient_phone  text NOT NULL,
  shipping_address jsonb NOT NULL,                      -- {line, ward, district, province}
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- cột kỹ thuật cho tìm kiếm (ADR-009 §5): ghép đúng các cột `searchable` của manifest
  search_text      text GENERATED ALWAYS AS
                     (platform.vn_fold(concat_ws(' ', order_number, recipient_name, recipient_phone))) STORED,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, order_number),
  FOREIGN KEY (workspace_id, customer_id) REFERENCES customers.customer (workspace_id, id) ON DELETE RESTRICT   -- ADR-018 §3
);
CREATE INDEX sales_order_ws_status_created ON orders.sales_order (workspace_id, status, created_at DESC);
CREATE INDEX sales_order_ws_created  ON orders.sales_order (workspace_id, created_at, id);   -- trường trong `sorts` (ADR-009 §8)
CREATE INDEX sales_order_ws_customer ON orders.sales_order (workspace_id, customer_id);      -- mọi cột `ref` (ADR-018 §3)
CREATE INDEX sales_order_search ON orders.sales_order USING gin (search_text gin_trgm_ops);
SELECT platform.register_business_table('orders.sales_order');   -- RLS + trigger nhật ký (ADR-002, ADR-003)

CREATE TABLE orders.order_line (
  id             uuid PRIMARY KEY,
  workspace_id   uuid NOT NULL REFERENCES identity.workspace (id),
  order_id       uuid NOT NULL,
  variant_id     uuid NOT NULL,
  product_name   text NOT NULL,                         -- chụp lại lúc đặt
  variant_label  text NOT NULL,
  unit_price     bigint NOT NULL,
  quantity       int    NOT NULL CHECK (quantity > 0),
  line_total     bigint NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, order_id)   REFERENCES orders.sales_order (workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, variant_id) REFERENCES catalog.variant (workspace_id, id)    ON DELETE RESTRICT
);
CREATE INDEX order_line_ws_order   ON orders.order_line (workspace_id, order_id);
CREATE INDEX order_line_ws_variant ON orders.order_line (workspace_id, variant_id);
SELECT platform.register_business_table('orders.order_line');

-- Bảng phụ gắn vào khách hàng (ADR-005 C3): hiển thị dưới customer.orders.*
CREATE TABLE orders.customer_stats (
  workspace_id   uuid NOT NULL,
  customer_id    uuid NOT NULL,
  order_count    int    NOT NULL DEFAULT 0,
  total_spent    bigint NOT NULL DEFAULT 0,
  last_order_at  timestamptz,
  PRIMARY KEY (workspace_id, customer_id),
  FOREIGN KEY (workspace_id, customer_id) REFERENCES customers.customer (workspace_id, id)
);
SELECT platform.register_business_table('orders.customer_stats');
```

Khoá ngoại sang schema khác chỉ được trỏ tới bảng của module có trong `dependsOn`, tới `identity.workspace`, hoặc tới `identity.member` (1.1, ADR-018 §3, bổ sung ADR-005 §6.5). Không khoá ngoại sang bảng lõi khác. Lint migration kiểm điều này.

### 4.2 Hợp đồng công khai

```ts
// packages/modules/orders/src/contract.ts — module khác chỉ được import file này
import { z } from 'zod';
import { defineCommandContract, defineEventContract, defineQueryContract } from '@kitbase/sdk';

export const OrderStatus = z.enum(['new', 'confirmed', 'awaiting_pickup', 'in_transit', 'completed', 'returned', 'cancelled']);
const Money = z.number().int().nonnegative();          // đồng

export const Address = z.object({ line: z.string().min(1), ward: z.string(), district: z.string(), province: z.string() });

export const createOrder = defineCommandContract('orders.create_order', {
  input: z.object({
    channel: z.enum(['manual', 'chat']),
    customer: z.object({ name: z.string().min(1), phone: z.string().regex(/^0\d{9}$/) }),
    shippingAddress: Address,
    paymentMethod: z.enum(['cod', 'bank_transfer']),
    lines: z.array(z.object({ variantId: z.string().uuid(), quantity: z.number().int().positive() })).min(1),
    note: z.string().max(500).optional(),
  }),
  output: z.object({ orderId: z.string().uuid(), orderNumber: z.string(), grandTotal: Money }),
});

// Lệnh nội bộ: module giao hàng gọi lồng (ctx.execute) khi trạng thái vận chuyển đổi
export const applyFulfillmentUpdate = defineCommandContract('orders.apply_fulfillment_update', {
  input: z.object({ orderId: z.string().uuid(), to: z.enum(['awaiting_pickup', 'in_transit', 'completed', 'returned', 'confirmed']) }),
  output: z.object({ from: OrderStatus, to: OrderStatus }),
});

export const orderConfirmed = defineEventContract('orders.order_confirmed', {
  version: 1,
  aggregate: 'order',
  payload: z.object({ orderId: z.string().uuid(), confirmedBy: z.string().uuid().optional() }),   // không có tên/SĐT/địa chỉ
});

export const orderStatusChanged = defineEventContract('orders.order_status_changed', {
  version: 1,
  aggregate: 'order',
  payload: z.object({ orderId: z.string().uuid(), from: OrderStatus, to: OrderStatus }),
});

export const getOrder = defineQueryContract('orders.get_order', {   // truy vấn tự viết
  input: z.object({ orderId: z.string().uuid() }),
  output: z.object({ /* … đơn + dòng + trường mở rộng do registry ghép (customer.orders.*, order.shipping.*, order.payments.*);
                        trường cá nhân đánh dấu, ví dụ recipientPhone: z.string().meta({ pii: true }) (ADR-009 §7) */ }),
});
// … confirmOrder, cancelOrder, placeStorefrontOrder, orderCreated, orderCancelled, orderCompleted, salesSummary
```

### 4.3 Manifest

```ts
// packages/modules/orders/src/manifest.ts
import { defineModule, defineCommand, defineCollectionQuery } from '@kitbase/sdk';
import * as c from './contract';
import * as customers from '@kitbase/mod-customers/contract';
import * as catalog from '@kitbase/mod-catalog/contract';
import * as pricing from '@kitbase/mod-pricing/contract';
import { orderStatusMachine } from './state-machine';
import { handlers } from './commands';
import { queries } from './queries';
import { refreshCustomerStats } from './subscribers/refresh-customer-stats';

export default defineModule({
  id: 'orders',
  version: '1.0.0',
  labelKey: 'modules.orders.name',                       // "Đơn hàng"
  dependsOn: { customers: '^1.0.0', catalog: '^1.0.0', pricing: '^1.0.0' },

  permissions: {
    'orders.view':         { labelKey: 'permissions.orders.view' },          // xem đơn
    'orders.manage':       { labelKey: 'permissions.orders.manage' },        // tạo, sửa, xác nhận, huỷ đơn
    'orders.view_revenue': { labelKey: 'permissions.orders.view_revenue' },  // xem doanh thu
  },

  tables: {
    sales_order: {
      labelKey: 'orders.sales_order', aggregateRoot: true, titleField: 'order_number',   // ADR-009 §6
      columns: {
        id:               { kind: 'id' },
        order_number:     { kind: 'text', labelKey: 'orders.sales_order.order_number', searchable: true, readOnly: true },
        status:           { kind: 'enum', labelKey: 'orders.sales_order.status', enumValues: c.OrderStatus.options, readOnly: true },
        channel:          { kind: 'enum', labelKey: 'orders.sales_order.channel', enumValues: ['manual', 'chat', 'storefront'], readOnly: true },
        customer_id:      { kind: 'ref', ref: 'customers.customer', labelKey: 'orders.sales_order.customer' },
        payment_method:   { kind: 'enum', labelKey: 'orders.sales_order.payment_method', enumValues: ['cod', 'bank_transfer'] },
        items_total:      { kind: 'money', labelKey: 'orders.sales_order.items_total', readOnly: true },
        discount_total:   { kind: 'money', labelKey: 'orders.sales_order.discount_total', readOnly: true },
        shipping_fee:     { kind: 'money', labelKey: 'orders.sales_order.shipping_fee' },
        grand_total:      { kind: 'money', labelKey: 'orders.sales_order.grand_total', readOnly: true },
        cod_amount:       { kind: 'money', labelKey: 'orders.sales_order.cod_amount' },
        recipient_name:   { kind: 'text',    labelKey: 'orders.sales_order.recipient_name',   pii: true, searchable: true },
        recipient_phone:  { kind: 'phone',   labelKey: 'orders.sales_order.recipient_phone',  pii: true, searchable: true },
        shipping_address: { kind: 'address', labelKey: 'orders.sales_order.shipping_address', pii: true },
        note:             { kind: 'longtext', labelKey: 'orders.sales_order.note', pii: true },  // ghi chú tự do có thể chứa dữ liệu cá nhân
        workspace_id:     { kind: 'id' },
        created_at:       { kind: 'datetime', labelKey: 'common.created_at', readOnly: true },
        updated_at:       { kind: 'datetime', labelKey: 'common.updated_at', readOnly: true },
      },
    },
    order_line:     { labelKey: 'orders.order_line', columns: { /* … */ } },
    customer_stats: { labelKey: 'orders.customer_stats', columns: {
      order_count:   { kind: 'int',      labelKey: 'customers.orders.order_count', readOnly: true },
      total_spent:   { kind: 'money',    labelKey: 'customers.orders.total_spent', readOnly: true },
      last_order_at: { kind: 'datetime', labelKey: 'customers.orders.last_order_at', readOnly: true },
      /* workspace_id, customer_id */
    } },
  },

  extends: [
    { entity: 'customers.customer', table: 'customer_stats', namespace: 'orders',
      fields: ['order_count', 'total_spent', 'last_order_at'],               // → customer.orders.total_spent
      key: 'customer_id',                                                     // ADR-009 §6; index (workspace_id, customer_id) = khoá chính
      permission: 'orders.view' },                                            // không có quyền thì không có namespace `orders`
  ],

  stateMachines: { order_status: orderStatusMachine },
  // Mới → Đã xác nhận → Chờ lấy hàng → Đang giao → Thành công | Hoàn hàng ; Mới/Đã xác nhận → Đã huỷ
  // Chuyển tuỳ chọn 'self_delivery': Đã xác nhận → Đang giao (shop tự giao); kit bật/tắt.
  // Chuyển nào undoable được khai trong state-machine.ts.

  commands: [
    defineCommand({
      ...c.createOrder,
      permission: 'orders.manage',
      sources: ['admin', 'agent'],
      visibility: 'public',
      risk: 'write',
      agent: 'propose',
      emits: ['orders.order_created'],
      inverse: {
        kind: 'command',
        // chỉ chạy được khi đơn còn ở 'new' (nền tảng kiểm xung đột trước, ADR-002 §8)
        build: ({ output }) => [{ name: 'orders.discard_created_order', input: { orderId: output.orderId } }],
      },
      handler: handlers.createOrder,
      // handler: ctx.execute(customers.upsertCustomerByPhone, …)   → khách tự tạo, chống trùng theo SĐT
      //          ctx.query(pricing.priceCart, …)                    → một nguồn tính giá (M9)
      //          ctx.execute(catalog.reserveStock, …)                → hết tồn thì ctx.reject('catalog.out_of_stock')
      //          ctx.emit('orders.order_created', { orderId }, { type: 'order', id: orderId })
    }),
    defineCommand({
      ...c.confirmOrder,
      permission: 'orders.manage', sources: ['admin', 'agent', 'rule'], visibility: 'public',
      risk: 'write', agent: 'propose',
      emits: ['orders.order_confirmed', 'orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ input }) => [{ name: 'orders.restore_order_status', input: { orderId: input.orderId, to: 'new' } }] },
      handler: handlers.confirmOrder,
    }),
    defineCommand({
      ...c.cancelOrder,
      permission: 'orders.manage', sources: ['admin', 'agent'], visibility: 'public',
      risk: 'write', agent: 'propose',
      emits: ['orders.order_cancelled', 'orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ changes, input }) => [{ name: 'orders.restore_order_status',
        input: { orderId: input.orderId, to: beforeStatus(changes) } }] },     // khôi phục giữ lại tồn kho; hết tồn thì bị từ chối kèm lý do
      handler: handlers.cancelOrder,      // đã có vận đơn đang hoạt động → ctx.reject('orders.cancel_shipment_first')
    }),
    defineCommand({
      ...c.placeStorefrontOrder,
      permission: 'public', sources: ['storefront'], visibility: 'public',
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_created'],
      inverse: { kind: 'none', reason: 'orders.inverse.customer_placed' },     // chủ shop huỷ đơn thay vì hoàn tác
      handler: handlers.placeStorefrontOrder,
    }),
    defineCommand({
      ...c.applyFulfillmentUpdate,
      permission: 'orders.manage', sources: ['undo'], visibility: 'internal',  // chỉ gọi lồng từ module shipping; schema đòi ≥ 1 nguồn, lệnh internal ở cấp trên cùng chỉ nguồn undo gọi được (ADR-002 §8 quy tắc 4)
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_status_changed', 'orders.order_completed', 'orders.order_returned'],
      inverse: { kind: 'none', reason: 'orders.inverse.carrier_driven' },
      handler: handlers.applyFulfillmentUpdate,
    }),
    defineCommand({
      ...c.restoreOrderStatus,
      permission: 'orders.manage', sources: ['undo'], visibility: 'internal',
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ input, changes }) => [{ name: 'orders.restore_order_status',
        input: { orderId: input.orderId, to: beforeStatus(changes) } }] },     // hoàn tác của hoàn tác = làm lại (ADR-002 §8)
      handler: handlers.restoreOrderStatus,    // tự trừ/hoàn tồn kho theo chuyển trạng thái; hết tồn thì ctx.reject
    }),
    // … discard_created_order (internal, undo), mark_self_delivering, mark_delivered, update_order_details, refresh_customer_stats (internal)
  ],

  events: [c.orderCreated, c.orderConfirmed, c.orderStatusChanged, c.orderCancelled, c.orderCompleted, c.orderReturned],

  queries: [
    defineCollectionQuery({                                  // truy vấn danh sách chính của sales_order (ADR-009 §1)
      name: 'orders.list_orders', entity: 'orders.sales_order', permission: 'orders.view',
      fields: ['order_number', 'status', 'channel', 'customer_id', 'payment_method', 'grand_total',
               'recipient_name', 'recipient_phone', 'created_at', 'updated_at'],
      filters: ['status', 'channel', 'customer_id', 'created_at'],
      sorts: ['created_at'],
      defaultSort: { field: 'created_at', dir: 'desc' },
      search: true,                                          // order_number, recipient_name, recipient_phone → search_text
      countsBy: ['status'],                                  // kanban
    }),
    defineCollectionQuery({                                  // cho `related: ['order_line']` của màn chi tiết
      name: 'orders.list_order_lines', entity: 'orders.order_line', permission: 'orders.view',
      fields: ['order_id', 'product_name', 'variant_label', 'unit_price', 'quantity', 'line_total'],
      filters: ['order_id'],                               // cột `ref` trỏ về sales_order; index ở §4.1
    }),
    { ...c.getOrder,      permission: 'orders.view',         handler: queries.getOrder },
    { ...c.salesSummary,  permission: 'orders.view_revenue', handler: queries.salesSummary },   // doanh thu theo ngày; Nhân viên không có quyền
    { ...c.ordersMissingPhone, permission: 'orders.view',    handler: queries.ordersMissingPhone },
  ],

  subscriptions: [
    { id: 'orders.refresh_customer_stats',
      on: ['orders.order_completed', 'orders.order_returned', 'orders.order_cancelled'],
      ordered: false,                       // tính lại từ dữ liệu gốc, không phụ thuộc thứ tự
      kind: 'internal', retry: 'internal',
      handler: refreshCustomerStats },      // gọi lệnh nội bộ orders.refresh_customer_stats
  ],

  rules: {
    triggers: ['orders.order_created', 'orders.order_confirmed', 'orders.order_status_changed', 'orders.order_completed'],
    conditionFields: ['order.status', 'order.channel', 'order.payment_method', 'order.grand_total', 'customer.orders.order_count'],
    actions: ['orders.confirm_order'],
  },

  admin: {
    views: [
      { entity: 'orders.sales_order', kind: 'list', permission: 'orders.view', query: 'orders.list_orders',
        columns: ['order_number', 'created_at', 'customer_id', 'grand_total', 'payment_method', 'status'],
        filters: ['status', 'channel', 'created_at'], defaultSort: { created_at: 'desc' } },
      { entity: 'orders.sales_order', kind: 'kanban', groupBy: 'status', permission: 'orders.view', query: 'orders.list_orders',
        moveWith: 'stateMachine:order_status' },   // kéo thả gọi đúng lệnh của chuyển trạng thái, sai thì bị chặn
      { entity: 'orders.sales_order', kind: 'detail', permission: 'orders.view', query: 'orders.list_orders', related: ['order_line'] },
      { entity: 'orders.sales_order', kind: 'form', permission: 'orders.manage', command: 'orders.update_order_details',
        fields: ['payment_method', 'shipping_fee', 'cod_amount', 'note'] },   // thứ tự trường của input lệnh
    ],
    screens: [
      { id: 'orders.create_from_chat', labelKey: 'orders.screens.create_from_chat', permission: 'orders.manage' },  // màn làm tay: dán đoạn chat
    ],
  },

  agent: {
    descriptionFile: './agent/description.md',
    playbookFile: './agent/playbook.md',      // "hỏi lại khi thiếu SĐT/địa chỉ, không đoán" (PDR-003)
    tools: [
      { use: 'orders.list_orders' },          // read: agent tự chạy
      { use: 'orders.get_order' },
      { use: 'orders.sales_summary' },
      { use: 'orders.create_order', needsPii: ['recipient_name', 'recipient_phone', 'shipping_address'] },  // write → bản nháp
      { use: 'orders.confirm_order' },
      { use: 'orders.cancel_order' },
      { use: 'orders.mark_self_delivering' },
    ],
    contextProviders: ['orders.get_order'],   // đơn đang mở trên màn hình
  },

  checks: [
    { id: 'orders.missing_phone', target: 'orders.sales_order', severity: 'warn',
      query: 'orders.orders_missing_phone', messageKey: 'orders.checks.missing_phone' },
  ],

  migrations: '../migrations',
});
```

Ghi chú:

- **Giao hàng tác động lên trạng thái đơn bằng lệnh lồng.** Module `shipping` (phụ thuộc `orders`) gọi `ctx.execute(orders.applyFulfillmentUpdate, …)` ngay trong lệnh `shipping.apply_carrier_update`. Trạng thái đơn và trạng thái vận đơn vì vậy đổi cùng một transaction. `orders` không biết `shipping` tồn tại.
- **Trường thanh toán và vận chuyển hiện trên đơn** (`order.payments.status`, `order.shipping.tracking_code`) do `payments` và `shipping` khai báo `extends: [{ entity: 'orders.sales_order', … }]`. Registry ghép khi đọc. Không có phụ thuộc vòng.
- **`needsPii`** ở `orders.create_order`: tạo đơn từ đoạn chat dán vào (PDR-003) cần LLM đọc tên, SĐT, địa chỉ. Cổng LLM chỉ để lộ các trường này cho công cụ này, và ghi lại lần gửi (E16; xem ADR-007 cần viết tiếp).

## 5. Danh sách module dự kiến cho MVP

| id | Tên (khoá chữ) | Sở hữu | Phụ thuộc | Epic |
|---|---|---|---|---|
| `customers` (`core`) | Khách hàng | `customer` (tên, SĐT duy nhất trong shop, địa chỉ) | — | E07 |
| `catalog` | Danh mục | `category`, `product`, `variant` (giá niêm yết, tồn), `product_image` | — | E06 |
| `pricing` | Giá & khuyến mãi | `promotion`; truy vấn `pricing.price_cart` (nguồn tính giá duy nhất) | `catalog` | E08 |
| `orders` | Đơn hàng | `sales_order`, `order_line`, `customer_stats` | `customers`, `catalog`, `pricing` | E07 |
| `shipping` | Giao hàng | `shipment`, khe `carrier`; mở rộng `sales_order` | `orders` | E10 |
| `payments` | Thanh toán | `payment` (VietQR, COD); mở rộng `sales_order` | `orders` | E11 |
| `notifications` | Báo khách và báo chủ shop | `message_log`, `owner_alert`; khe `customer_messaging` | `orders` | E12 |
| `storefront` | Website | `site_config`, `site_build`, định nghĩa section, vùng khoá | `catalog`, `pricing`, `orders` | E09 |

Connector (`packages/connectors/`): `ghn` (khe `carrier`), `vietqr` (PayOS hoặc SePay, chốt ở E11), `zns` (khe `customer_messaging`).

Danh sách này là đề xuất, sẽ chốt ở story E02/E06. Thêm, bớt hay đổi tên module thì sửa bảng này.

## 6. Hình dạng manifest kit

```ts
interface KitManifest<M extends ModuleId> {
  id: KitId; version: SemVer; labelKey: I18nKey;
  modules: Record<M, SemVerRange>;
  moduleOrder?: M[];                                  // thứ tự hiện trên thanh bên và thẻ kit, §6.1
  home?: KitHome<M>;                                  // Trang chính, §6.2
  config: { [K in M]?: ModuleConfig<K> };            // kiểu cấu hình suy từ module
  roles: { staff: PermissionKeyOf<M>[] };            // Chủ shop luôn có mọi quyền
  automations: AutomationTemplate<M>[];
  storefront: StorefrontPreset<M>;
  seed?: { optional: true; commands: Array<{ name: CommandNameOf<M>; input: unknown }> };
  onboarding: OnboardingQuestion[];
  agent?: { playbookFile: string };
}

interface AutomationTemplate<M> {
  id: string;
  titleKey: I18nKey;
  when: EventNameOf<M>[];
  if?: Array<{ field: FieldPathOf<M>; op: '=' | '!=' | '<' | '<=' | '>' | '>=' | 'in'; value: unknown }>;
  then: Array<{ command: CommandNameOf<M>; input: Record<string, unknown> }>;   // giá trị dạng '{{event.aggregate.id}}', '{{params.x}}'
  params?: Record<string, { type: 'int' | 'money' | 'bool' | 'enum'; default: unknown; min?: number; max?: number; labelKey: I18nKey }>;
  defaultEnabled: boolean;
  costWarningKey?: I18nKey;                           // hiện khi bật nếu hành động tốn phí (ZNS)
}
```

### 6.1 Thứ tự module `moduleOrder` (#360, chốt 29/12/2026, chờ hiện thực)

```ts
moduleOrder?: ModuleId[];   // ví dụ sales: ['orders', 'catalog', 'inventory', 'purchasing', 'cashbook', 'contacts', 'tasks']
```

`modules` là object, lưu `jsonb` nên không giữ thứ tự khoá; mảng thì giữ. Vì vậy thứ tự khai bằng một mảng riêng.

- **Luật:** không trùng; mọi id có trong `modules`. Lỗi: `moduleOrder.<i>: duplicate module <id>`, `moduleOrder.<i>: unknown module <id>`. Khoá không bắt buộc. Với kit trong repo có khai khoá này, test đòi danh sách đủ mọi module của kit, để thêm module mà quên xếp chỗ là test đỏ.
- **Sắp:** module có trong danh sách đứng trước theo đúng thứ tự; module không có trong danh sách (kể cả module bật thêm ngoài kit) đứng sau, theo id. Kit không khai: theo id như hiện nay.
- **Đọc từ kit trong bản code đang chạy**, theo id kit đã cài, không từ snapshot lúc cài. Đây là cách hiển thị, không phải nội dung đã cài. Workspace đã cài kit nhận thứ tự mới ngay sau khi cập nhật Kitbase, không cần cài lại, không migration (ADR-016 không cho đổi phiên bản kit đã cài). Code không còn kit đó: theo id.
- **Một hàm dùng chung** ở `packages/platform/registry` cho hai nơi: thẻ kit (`applications.ts`) và mảng `modules` của `platform.get_workspace_schema`. Admin giữ nguyên thứ tự nhận được, không tự sắp. `kit-install.ts` **giữ** sắp theo id: đó là thứ tự cài và khoá, không phải thứ tự hiện.
- **Phiên bản:** thêm hoặc đổi `moduleOrder` là minor của kit và phải tăng phiên bản kit (snapshot cùng phiên bản khác nội dung bị từ chối).

### 6.2 Trang chính `home` (ADR-026 §9.3, chốt 29/12/2026, làm trong K01-S18)

Hình ở ADR-026 §9.3; đọc từ kit trong code đang chạy như §6.1. Validator kit: mỗi `figures[]` là số có thật của module trong `modules`; khối có `period` chỉ chứa số khai `period` và ngược lại; `actions[]` là form `create` không `parent`, tối đa 3; tổng số khoá `figures` không quá 20. Lỗi: `home.blocks.<i>.figures.<j>: unknown figure <khoá>`, `home.blocks.<i>.figures.<j>: period mismatch`, `home.actions.<i>: unknown create form`.

## 7. Ví dụ: kit `retail`

```ts
// packages/kits/retail/src/kit.ts — chỉ dữ liệu: không hàm, không logic
import { defineKit } from '@kitbase/sdk';

export default defineKit({
  id: 'retail',
  version: '1.0.0',
  labelKey: 'kits.retail.name',                                   // "Bán lẻ online"
  modules: {
    customers: '^1.0.0', catalog: '^1.0.0', pricing: '^1.0.0', orders: '^1.0.0',
    shipping: '^1.0.0', payments: '^1.0.0', notifications: '^1.0.0', storefront: '^1.0.0',
  },

  config: {
    catalog:  { variantAxes: ['size', 'color'], lowStockThreshold: 3 },
    pricing:  { roundTo: 1000 },                                  // làm tròn 1.000đ
    orders:   { orderNumberPrefix: 'DH', stateMachines: { order_status: { optional: { self_delivery: true } } } },
    payments: { methods: ['cod', 'bank_transfer'] },
    notifications: { zns: { templates: ['order_confirmed', 'order_in_transit', 'order_completed'] } },
  },

  roles: {
    // J7: nhân viên xử lý đơn, không sửa giá, không xem doanh thu
    staff: ['orders.view', 'orders.manage', 'customers.view', 'catalog.view', 'shipping.create_shipment'],
  },

  automations: [
    {
      id: 'zns_order_status',
      titleKey: 'kits.retail.automations.zns_order_status',      // "Báo khách qua Zalo khi đơn đổi trạng thái"
      when: ['orders.order_confirmed', 'shipping.shipment_in_transit', 'orders.order_completed'],
      then: [{ command: 'notifications.send_order_status_zns',
               input: { orderId: '{{event.aggregate.id}}', trigger: '{{event.type}}' } }],
      defaultEnabled: false,                                      // bật ở bước 6 của hành trình, sau khi kết nối OA
      costWarningKey: 'kits.retail.automations.zns_cost_warning',
    },
    {
      id: 'auto_create_shipment',
      titleKey: 'kits.retail.automations.auto_create_shipment',  // "Tự tạo vận đơn GHN khi xác nhận đơn"
      when: ['orders.order_confirmed'],
      if: [{ field: 'order.channel', op: 'in', value: ['chat', 'storefront', 'manual'] }],
      then: [{ command: 'shipping.create_shipment', input: { orderId: '{{event.aggregate.id}}' } }],
      defaultEnabled: false,
      costWarningKey: 'kits.retail.automations.ghn_cost_warning',
    },
    {
      id: 'low_stock_alert',
      titleKey: 'kits.retail.automations.low_stock_alert',       // "Báo khi sắp hết hàng"
      when: ['catalog.stock_changed'],
      if: [{ field: 'variant.stock', op: '<=', value: '{{params.threshold}}' }],
      then: [{ command: 'notifications.raise_owner_alert',
               input: { kind: 'low_stock', variantId: '{{event.aggregate.id}}' } }],
      params: { threshold: { type: 'int', default: 3, min: 0, max: 1000, labelKey: 'kits.retail.automations.threshold' } },
      defaultEnabled: true,
    },
  ],

  storefront: {
    moods: ['fresh', 'minimal', 'sporty'],                        // UX định nghĩa token cho từng mood
    fontPairs: ['be_vietnam_pro__inter', 'lora__inter'],
    accentChoices: 8,                                             // số màu nhấn cho chọn; dải màu do hệ token sinh
    pages: {
      home:     [{ section: 'storefront.hero_split' },
                 { section: 'storefront.product_grid', settings: { source: 'featured', limit: 8 } },
                 { section: 'storefront.promo_banner' }],
      category: [{ section: 'storefront.product_grid', settings: { source: 'category' } }],
      product:  [{ section: 'storefront.product_gallery' }, { section: 'storefront.buy_box' }],
    },
    locked: ['storefront.cart', 'storefront.checkout', 'storefront.buy_box'],   // agent không sửa
  },

  seed: {
    optional: true,                                               // chỉ chạy khi chủ shop chọn "dùng dữ liệu mẫu"
    commands: [
      { name: 'catalog.create_category', input: { ref: 'c_ao', name: 'Áo chạy bộ' } },
      { name: 'catalog.create_product',  input: { categoryId: { $ref: 'c_ao.categoryId' }, name: 'Áo thun chạy bộ',
                                                  variants: [{ size: 'M', color: 'Đen', price: 250000, stock: 10 }] } },
    ],
  },

  onboarding: [
    { id: 'has_staff', kind: 'boolean', promptKey: 'kits.retail.onboarding.has_staff',
      apply: { 'roles.staff.enabled': '{{answer}}' } },
    { id: 'ships_with_ghn', kind: 'boolean', promptKey: 'kits.retail.onboarding.ships_with_ghn',
      apply: { 'checklist.connect_ghn': '{{answer}}' } },
  ],

  agent: { playbookFile: './agent/playbook.md' },                 // "xả hàng", "đồng giá", cách làm tròn giá…
});
```

- Mọi tên trong kit (`orders.order_confirmed`, `shipping.create_shipment`, `storefront.buy_box`, `orders.manage`…) được kiểm kiểu theo hợp đồng của các module đã liệt kê. Sai tên thì typecheck đỏ.
- Chữ hiển thị là khoá i18n. Dữ liệu mẫu (tên sản phẩm) là dữ liệu, không phải chữ giao diện, nên viết thẳng.

## 8. CI kiểm gì (tóm tắt ADR-005 §6, ADR-009 §8, ADR-018 §3)

- [ ] `exports` của package module chỉ gồm `./manifest`, `./contract`, `./admin`, `./storefront`.
- [ ] dependency-cruiser:
  - platform không biết module;
  - module chỉ import `/contract` của module khác;
  - không vòng;
  - kit chỉ import `sdk` và `/contract`.
- [ ] Kiểu Kysely của module chỉ chứa bảng của schema module; `pnpm db:types` không sinh ra khác biệt.
- [ ] Migration chỉ tạo hoặc sửa đối tượng trong schema của module. Khoá ngoại chỉ trỏ tới module trong `dependsOn`, `identity.workspace` hoặc `identity.member` (ADR-018 §3). Khoá ngoại sang schema khác không `CASCADE`, không `SET NULL`. Mọi bảng gọi `platform.register_business_table`.
- [ ] Manifest:
  - tiền tố tên đúng;
  - quyền đã khai;
  - lệnh có `inverse` hoặc lý do;
  - `emits` hợp lệ;
  - sự kiện có phiên bản;
  - công cụ agent trỏ tới thứ có thật;
  - cột manifest ↔ cột DB khớp hai chiều;
  - `ref` trỏ bảng của chính module hoặc module trong `dependsOn`; bảng đích ở module khác có `titleField`; `member`, `date` không có `ref` (ADR-018 §1);
  - truy vấn danh sách: `entity` là bảng của chính module; `filters`, `sorts`, `countsBy` là tập con của `fields` và đúng bảng §3.1 (ADR-009 §1, §3);
  - `admin.views`: có `query` (list, detail, kanban) hoặc `command` (form) và khớp truy vấn/lệnh đó (§3.2);
  - `extends` có `key`, `permission` (ADR-009 §6);
  - 1.4 (ADR-026, §3.6): `derived` đúng kiểu, `autoNumber` chỉ `text`, hai cờ không đi cùng, không `readOnly: false`, không làm đích binding form; `docref` có `entityColumn` hợp lệ và truy vấn đọc cột `docref` có cả `entityColumn`; `inverse: caller` chỉ cho lệnh `internal`.
- [ ] Test manifest có Postgres thật (ADR-009 §8, ADR-018 §3):
  - mỗi trường trong `sorts` có index btree bắt đầu bằng `(workspace_id, <trường>)`;
  - mỗi cột `ref`, `member` có index `(workspace_id, <cột>)` và đúng một khoá ngoại hai cột `(workspace_id, cột) → (workspace_id, id)`;
  - mỗi `extends.key` có index `(workspace_id, key)`;
  - bảng có truy vấn `search: true` có cột `search_text` ghép đúng tập `searchable` và index GIN trigram;
  - output truy vấn tự viết có trường trùng tên cột `pii` của chính module thì phải có `.meta({ pii: true })`;
  - 1.4: cột `autoNumber` có index unique btree đúng `(workspace_id, <cột>)`; cột `docref` có index btree `(workspace_id, <entityColumn>, <cột>)` (`inspectModuleContract`).
- [ ] Kit:
  - tham chiếu hợp lệ;
  - tự động hoá qua kiểm vòng lặp tĩnh (cạnh "lệnh → sự kiện trong `emits` → luật nghe sự kiện đó");
  - tuần tự hoá được.
- [ ] Hash hợp đồng: đổi phá hợp đồng thì phải tăng major và có `CHANGELOG.md`.

## 9. Ghi chú thay đổi

### 9.1 Thay đổi của chuẩn này

Mọi thay đổi ở bản 1.1 là **tương thích**: thêm trường, không bỏ trường nào. Riêng `extends.key`, `extends.permission` là bắt buộc mới; chưa module production nào khai `extends` (chỉ fixture test) nên không cần chuyển đổi dữ liệu (ADR-009 §9).

| Bản | Ngày | Nguồn | Thay đổi | Story đưa vào SDK |
|---|---|---|---|---|
| 1.0 | 23/10/2026 | ADR-005 | Bản đầu: hình dạng manifest module, kit, CI kiểm ranh giới | C02 |
| 1.1 | 03/11/2026 | ADR-009 §6, §9 | `TableMeta.titleField?`; `ExtensionDef.key`, `.permission` (bắt buộc); `AdminViewDef.query`, `.command`, `.fields`; nghĩa chính xác của `searchable`; `defineCollectionQuery` cạnh `defineQuery`; `contract_hash` gồm JSON Schema vào/ra của truy vấn danh sách (thêm trường/lọc/sắp = minor module, bỏ = major) | C05 (story SDK đầu tiên) |
| 1.1 | 03/11/2026 | ADR-018 §1, §3, §6, §7 | `kind: 'member'` (L3), `kind: 'date'` (L4); luật `ref` → chính module hoặc `dependsOn`, đích khác module có `titleField` (L5); khoá ngoại sang `identity.member`, hai cột `ON DELETE RESTRICT`, index mỗi cột `ref`/`member`; toán tử `me: true`, `'today'`, `refs.inactive` (L7); quy ước truy vấn `resolve_*`, `ctx.query`, `ctx.references` (§3.3) | L4: C06-S02; L1–L3: C06-S03; L5, L6: C06-S04; L7: bộ chạy C05 hoặc C06-S06 |
| **1.2 đã duyệt, chờ hiện thực** | 15/11/2026, bổ sung 21/11/2026 | ADR-019 §1–§7, issue #128, #149 | `namedFilters`, `namedFilter`/`include.matches`/`items.matches`; StateMachineDef có kiểu và input binding; form mode/bindings/id; lỗi field/reference và admin.referenceQueries; allowlist kiểu admin, G9 hoãn; `admin.icon?` với union `ModuleIconName` theo KI8. Đề xuất §8 (23/12/2026, chờ duyệt): `details.fieldCodes` cho lỗi schema, `CommandContext.config()`, kanban `groupBy ∈ filters`. Schema/hash/snapshot gồm metadata mới; thêm tương thích là minor, thay đổi phá caller là major; không migration dữ liệu | S07; S11 + C06-S09; S09; S06/S08/S10; S05; story schema + validator icon. Không dùng trường mới trước story tương ứng |
| **1.3 (C16) đang hiện thực** | 23–25/12/2026 | ADR-021 §3–§5, ADR-025 §2, §3.1, §5, §7; làm rõ 25/12/2026 (GIN dưới RLS, đầu ADR-021) | **S01** (PR #290): `TableMeta.custom?: true`, chỉ bảng chính có truy vấn danh sách; cờ vào `contract_hash`. **S02** (PR #304): bảng khai `custom` phải có cột `custom jsonb NOT NULL DEFAULT '{}'`, ràng buộc object ≤ 16 KB đã validate, index `GIN (custom)` `jsonb_ops`, không khai trong `columns` (kể cả bảng snapshot); input `custom` (`customValuesInput` của SDK), `ctx.customFields(entity)`. **S03** (PR #312): truy vấn danh sách trên bảng có `custom` tự sinh `include.custom`, khoá `filter['custom.<key>']` (`eq`, `in` 1–20, `isNull`), `sort.field: 'custom.<key>'`, output `custom?`; mọi phần `custom` trong JSON Schema mang `pii: true` (cờ đúng từng trường ở `customFields`); `get_workspace_schema` thêm `modules[].customFields[<entity>]`; `contract-check` so riêng hai mảnh sinh tự động: thêm minor, bỏ major. Bộ lọc có tên không tham chiếu `custom.<key>`. Lọc `custom` dưới RLS không dùng GIN, ngưỡng 200.000 dòng/workspace. Không migration dữ liệu | S01, S02, S03 đã merge. **S04** (#268, PR #333): `relationTarget`, `platform.register_relation_target` + trigger, nhánh Relation của `referencing_entities`, metadata `modules[].relationTargets` (làm rõ ADR-025 §3.2, 25/12/2026). **S05a** (#328, PR #332): `id` trong `customFields`, truy vấn `platform.list_custom_fields` |
| **1.4 (phần K01-P2) đã hiện thực** | 24/12/2026 | ADR-026 §3.1, §3.2, §3.4, §4, §5; ADR-002 §4, §8 (sửa cho khớp code) | `ColumnMeta.derived`, `.autoNumber`, kiểu `docref` + `docref.entityColumn`; lọc `docref` `eq` theo `{ entity, id }`, `include.refs` cho `docref`; `inverse: { kind: 'caller' }`, `build({ …, nested })` với `NestedRun { name, depth, input, output, changes }`; `ctx.callerModule`, `ctx.execute(call, { checkPermission })`, `ctx.nextNumber`; `checkDocRefSource`; mã từ chối `command.caller_at_top_level`, `command.invalid_series`, `command.invalid_prefix`, `command.invalid_source`. Bảng lõi `platform.document_sequence` (migration `0023`, chỉ thêm, không backfill). Minor, không migration dữ liệu module | K01-P2 (#281, PR #292). Khối `form` có dòng con, `quote` của ADR-026 §6: K01-P3/P4; form `action`, `parent`, `form.labelKey`, `key` bắt buộc với `action` (§3.7, làm rõ #283): K01-P4 (PR #305); `form.titleKey`, `.tone`, `.bodyKey`, `.prefill` (§3.7, làm rõ #310): K01-P5 (#316); dòng giá trị, ô `text_list`, `quote.notices`, `form.placement` (§3.8, làm rõ #241, đã duyệt PR #325): K01-S02 (#241, PR #320) |
| **1.4 bổ sung (K01-P6) hướng đã duyệt, chờ hiện thực** | 25/12/2026 | ADR-026 §6.8 (nhóm C trên PR #334; #245–#247, `flows/K01.md` B1, B4, B5) | `lines.picker` (`input`, `quantityInput`, `query` chọn của chính module với hình `{ q?, cursor?, limit? } → { items: { id, title, values }[], nextCursor }`, `columns` ≤ 3, `status`, `keys`); `defaults` cấp đầu trong output `quote` (form `create`); `form.doneKey` (chỗ trống `{code}`, `{name}`); `availableWhen`, `placement: 'menu'` cho form `edit`; form `action` được `fields` rỗng và chạy ngay khi không `lines`, `bodyKey`, `tone`; `query(name, input)` trong bối cảnh truy vấn tự viết. Thêm là minor; bỏ `picker`, đổi `picker.input`/`.quantityInput`/`.query` là major. Không migration | K01-P6 (issue PM tạo), trước K01-S06 |
| **1.4 bổ sung (29/12/2026) chờ hiện thực** | 29/12/2026 | ADR-026 §6.9, §9; #360; soát trước #250–#257, UX PR #364 | §3.10: `availableWhen`, `placement` cho form có `parent`; `lines.initial`; form `create` có `key` bắt buộc `labelKey`; `related[]` có `columns`. §3.11: `admin.figures`, `figures`/`openRef` của view `list`, `admin.relatedTo`, lọc `date`/`datetime`. §3.12: bảng con không lên thanh bên. Kit: `moduleOrder` (§6.1), `home` (§6.2). Đều tuỳ chọn, trừ `labelKey` của form `create` có `key` (chưa module nào khai form như vậy). Không migration | §3.12, §6.1: #360; §3.10: K01-P7; §3.11: K01-P8; §6.2: K01-S18 |
| 1.2 bổ sung (C05-S19) đã hiện thực | 25/12/2026 | ADR-024 §2 | View `list` khai `moveWith` (máy cùng luật kanban, `field` trong `columns`, không cần `groupBy`); form `edit` bind vào `field` của máy được kanban hoặc list tham chiếu bị từ chối; metadata workspace trả `board` cho list; `contract_hash` thêm `lists` (entity + query + moveWith). Thêm minor, bỏ/đổi major. Không migration | C05-S19 (#263, PR #326); Công việc 4.6.0 |

**C05-S01 · hiện thực hợp đồng SDK (PR #116, ADR-009 §1, §6, §7, §9; ADR-018 §6):**

| Chỗ | Hợp đồng được bổ sung |
|---|---|
| `defineCollectionQuery` | Ngoài `name`, `entity`, `permission`, `fields`, nhận `filters?`, `sorts?`, `defaultSort?: { field, dir }`, `search?: boolean`, `countsBy?`. `entity` thuộc module sở hữu; `filters`/`sorts`/`countsBy` là tập con của `fields`; `defaultSort.field` thuộc `sorts`; `countsBy` chỉ nhận cột `enum`. Kiểu cột quyết định toán tử và khả năng sắp, gồm `member`/`date` theo ADR-018. |
| `admin.views[]` | `query` bắt buộc với `list`/`detail`/`kanban`, trỏ truy vấn danh sách trên đúng `entity`; `columns`/`filters`/`defaultSort` nằm trong khai báo của truy vấn, `groupBy` thuộc `countsBy`. `form` phải có `command`; `fields` là các trường trong input của lệnh. `related` cần truy vấn danh sách lọc được theo cột `ref` trỏ ngược về entity. |
| JSON Schema và `contract_hash` | Schema input/output được sinh theo cột của manifest. Bộ lọc của cột `pii` và trường output tương ứng mang `pii: true`; `refs.title` cũng được đánh dấu. Truy vấn tự viết dùng `.meta({ pii: true })` trên output; validator kiểm trường trùng tên cột `pii` của module, kể cả trong object/mảng lồng nhau. JSON Schema vào/ra và metadata collection nằm trong `contract_hash`. |

**Tương thích với khai báo tra cứu ID của PR #114:** khai báo chỉ có `fields` cùng `name`, `entity`, `permission` giữ schema và bộ chạy lookup cũ: `ids` bắt buộc (1–100), chỉ có thêm `select` và `include.refs`, `nextCursor` là `null`. Khi khai **bất kỳ** thuộc tính nào trong `filters`, `sorts`, `defaultSort`, `search`, `countsBy` (kể cả `filters: []` hoặc `search: false`), SDK chuyển sang hợp đồng danh sách ở §3.2. Vì vậy, danh sách không cần lọc có thể khai `filters: []` để chọn đúng hợp đồng; không dùng lookup làm truy vấn danh sách của admin.

C05-S01 công bố schema và kiểm khai báo/catalog; chưa chạy danh sách, trường mở rộng hay tìm kiếm. Gọi loại danh sách trong giai đoạn này trả `query.unavailable`, tránh chạy lookup rồi bỏ qua bộ lọc. Bộ chạy danh sách và đo hiệu năng theo ADR-009 §8 được bàn giao cho C05-S02. Đây là phần bổ sung minor API của SDK private, ghi trong `packages/sdk/CHANGELOG.md`; chưa có bản SDK phát hành. Quy tắc semver của từng module vẫn theo ADR-016 §5.

### 9.2 Thay đổi của từng module

Đổi manifest hoặc schema sự kiện thì ghi vào `CHANGELOG.md` của module (`CLAUDE.md`, "Định nghĩa xong"):

```markdown
## 1.1.0 · 2026-11-20 · E07-S05
- Thêm lệnh `orders.update_order_details` (minor).
- Sự kiện `orders.order_status_changed` thêm trường `reason` (không bắt buộc, giữ version 1).
```
