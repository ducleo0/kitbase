# ADR-009 · Truy vấn công khai và API đọc dữ liệu

Trạng thái: **đã duyệt** · người dùng · 03/11/2026 (PR #95), Q1–Q5 chọn phương án (a) theo đề xuất. Chưa áp dụng vào sản phẩm; giả định G1–G9 xem lại khi có spec C05. §3, §6, §8, §10 bổ sung bởi ADR-021 (trường do workspace tự thêm).
Ngày: 2026-11-03
Liên quan: [ADR-001](ADR-001-stack-va-monorepo.md) (REST/JSON, Kysely, ngưỡng thêm cache), [ADR-002](ADR-002-lop-lenh.md) §1, §4, §6, [ADR-003](ADR-003-phan-tach-workspace.md) §1–§7, [ADR-004](ADR-004-outbox-su-kien-hang-doi.md) §1 (payload không dữ liệu cá nhân), [ADR-005](ADR-005-manifest-module-kit.md) §1, §3, §4, §6 (C3: bảng phụ), [ADR-015](ADR-015-khoa-quyen-loi.md) §1, §4, [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §5, §7 · [`module-manifest.md`](../module-manifest.md) §3 · roadmap C05 ("cần 009"), C06, C08 · luật kiến trúc 2, 4, 6, 7 trong `CLAUDE.md`

**Quan hệ với ADR đã duyệt** (không sửa ADR cũ):

- Thực hiện chỗ ADR-015 §4 hẹn: "C05 (ADR-009) mở rộng lớp truy vấn và phải giữ trường `permission`". Giữ nguyên `defineQuery`, chỉ thêm một loại truy vấn khai báo.
- **Đổi chuẩn manifest** (ADR-005 §1, `module-manifest.md` §3) theo cách tương thích: thêm trường, không bỏ trường nào (mục 9). Sau khi duyệt, Tech Lead cập nhật `module-manifest.md` và ghi chú thay đổi.
- Thêm hai extension Postgres có sẵn trong bản chính thức (`unaccent`, `pg_trgm`). Không thêm dịch vụ hạ tầng.

## Giả định khi chưa có spec C05

Spec C05 chưa viết. ADR dựa trên dòng roadmap C05 ("danh sách, chi tiết, form, kanban sinh từ manifest, dùng được trên điện thoại"), C06 (Liên hệ, Công việc) và C08 (agent đọc dữ liệu). Bảng dưới ghi giả định và mục ADR phải chỉnh nếu spec chốt khác.

| # | Giả định | Nếu spec C05 chốt khác thì sửa |
|---|---|---|
| G1 | Danh sách dùng "xem thêm"/cuộn tiếp, **không nhảy tới trang số N** | Mục 4: thêm phân trang theo offset có giới hạn (tối đa trang 50) cho màn máy tính |
| G2 | Tổng số bản ghi hiện tối đa "10.000+" | Mục 4, 8: đổi ngưỡng đếm |
| G3 | Tìm kiếm: một ô tìm, gõ không dấu ra có dấu, khớp một phần từ 2 ký tự, kết quả theo thứ tự sắp đang chọn (không xếp theo độ liên quan) | Mục 5: thêm sắp theo `similarity` khi có `q`, bỏ keyset cho lượt tìm |
| G4 | Lọc: các điều kiện **cùng đúng** (AND); không có "hoặc" giữa các trường; không lưu bộ lọc | Mục 3: thêm nhóm OR một tầng; bộ lọc đã lưu là dữ liệu của workspace, cần lệnh và bảng riêng |
| G5 | Ai có quyền xem một loại bản ghi thì thấy **mọi** bản ghi loại đó trong workspace (không có "Nhân viên chỉ thấy việc của mình" ở mức bảo mật) | Câu hỏi Q4. Nếu cần: ADR mới cho quyền theo dòng |
| G6 | Ai có quyền xem thì thấy dữ liệu cá nhân (SĐT khách) đầy đủ trong admin; không che theo vai trò | Câu hỏi Q5. Nếu cần che: mục 7 thêm quyền `*.view_pii` theo module |
| G7 | Không cập nhật trực tiếp theo thời gian thực: admin tải lại khi chính mình chạy lệnh, khi quay lại tab, và khi kéo để làm mới | Mục 10: thêm SSE theo ADR-004 (không thêm hạ tầng) |
| G8 | Không xuất file (CSV/Excel), không thao tác hàng loạt từ danh sách trong C05 | Xuất file là việc nền riêng; thao tác hàng loạt là lô lệnh (ADR-002), không đổi lớp truy vấn |
| G9 | Nhãn theo ngành do kit đặt (ADR-005 §2 `config`) hiển thị thay nhãn mặc định | Mục 6: cách metadata trả nhãn ghi đè chốt cùng UX khi có spec |

## Bối cảnh

Đối chiếu `origin/main` tại `5984372` (C01–C04 đã xong):

- `packages/sdk/src/query.ts` có `defineQuery({ name, permission, input, output, handler })`: kiểm quyền theo actor, kiểm vào/ra bằng zod. Handler tự viết SQL trong `tenancy.withWorkspace`. Chưa có lọc, sắp xếp, phân trang dùng chung; chưa có HTTP chung cho truy vấn. Các màn hiện có gọi route riêng (`/api/w/:id/me`, `/members`, `/history`).
- `packages/platform/registry/access.ts` đã có `queryGate` (ADR-016 §7): truy vấn chỉ chạy khi module của nó active trong workspace, đọc trạng thái cài một lần mỗi transaction.
- `platform.get_workspace_registry` trả module đã cài, phiên bản, cấu hình hiệu lực; không có metadata để dựng màn hình.
- `packages/sdk/src/module.ts`: `tables.*.columns` có `kind`, `labelKey`, `pii`, `enumValues`, `ref`, `searchable`, `readOnly`. `admin.views` có `entity`, `kind` (`list | detail | form | kanban`), `columns`, `filters`, `related`, `groupBy`, `moveWith`, `defaultSort` **nhưng không nói gọi truy vấn hay lệnh nào**. `extends` có `entity`, `table`, `namespace`, `fields`, **chưa có khoá quyền**.
- Lịch sử lệnh (C03) đã dùng phân trang con trỏ `base64url` với `limit` 1–100: mẫu đã chạy được.
- `tenancy.withWorkspace` nhận `readOnly` và `isolationLevel`. Middleware `/api/*` chặn POST khác origin và khác `application/json`.
- Postgres 18 (`postgres:18`, testcontainers và Docker local). `unaccent` và `pg_trgm` là extension "trusted" từ Postgres 13, chủ database tạo được, không cần superuser.
- Quy mô pilot (ADR-001, roadmap): 5–10 workspace, giả định mỗi workspace dưới 50.000 dòng trên một bảng. ADR-001 đặt ngưỡng xem lại cache khi p95 truy vấn admin > 300 ms.

Bài toán: một hợp đồng đọc **dùng chung** cho admin tự sinh (C05), agent (C08), website (C11) và lệnh (`ctx.query`), sao cho module mới có màn danh sách, chi tiết, form, kanban mà không sửa lõi hay admin, vẫn giữ RLS, quyền, dữ liệu cá nhân và hiệu năng.

## Các phương án

### A. Truy vấn danh sách được định nghĩa thế nào

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Mỗi module tự viết handler cho mọi danh sách (`defineQuery`) | Không cần gì mới | Mỗi module tự chế lọc, sắp, phân trang, tìm kiếm; admin và agent không biết trường nào lọc được; dễ quên index, dễ N+1; đọc trường mở rộng mỗi nơi một kiểu | Cao: hợp đồng lệch nhau khắp module |
| A2. Lõi tự mở mọi bảng trong `tables` thành endpoint đọc | Không phải khai gì | Lộ bảng nội bộ và cột cá nhân không ai chọn; quyền chỉ theo bảng; module mất quyền quyết định hợp đồng đọc | Cao: rút lại một trường đã lộ là phá hợp đồng |
| **A3. Truy vấn danh sách khai báo** (`defineCollectionQuery`): module chọn bảng, trường đọc được, trường lọc, trường sắp, tìm kiếm, quyền. Lõi có một bộ chạy chung. Truy vấn đặc thù (tổng hợp, báo cáo) vẫn dùng `defineQuery` | Một ngôn ngữ lọc cho admin, agent, website; kiểm được index và dữ liệu cá nhân bằng máy; module vẫn sở hữu hợp đồng | Bộ chạy chung phải dựng SQL an toàn từ metadata | Thấp: thêm trường là minor |

### B. Giao thức HTTP

| Phương án | Ưu | Nhược |
|---|---|---|
| B1. `GET /api/w/:id/queries/:name?…` mỗi truy vấn một request | Dễ xem trên trình duyệt | Bộ lọc lồng nhau khó mã hoá trong URL; **từ khoá tìm (SĐT khách) nằm trong URL** nên vào log proxy, lịch sử trình duyệt; màn chi tiết hay kanban cần 5–10 request trên mạng điện thoại |
| **B2. `POST /api/w/:id/queries` nhận lô 1–20 truy vấn, chạy trong một transaction chỉ đọc** | Một lượt mạng cho cả màn; một ảnh chụp dữ liệu nhất quán; một lần đọc trạng thái cài (ADR-016 §7); không có dữ liệu cá nhân trong URL; cùng dạng với API lệnh | POST cho việc đọc; không dùng được cache HTTP (vốn đã `no-store`) |
| B3. GraphQL | Linh hoạt | ADR-001 đã loại; thêm thư viện và một mô hình quyền thứ hai |
| B4. Kiểu OData/PostgREST (lọc tuỳ ý qua URL) | Chuẩn có sẵn | Lọc tuỳ ý trên mọi cột, khó giữ index và quyền; mở quá rộng cho agent |

### C. Phân trang

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. `offset`/số trang | Nhảy được tới trang N | Chậm dần khi trang sâu; trùng hoặc sót dòng khi dữ liệu đổi giữa hai trang |
| C2. Keyset, con trỏ chứa giá trị cột sắp | Nhanh, ổn định | Con trỏ chứa giá trị cột, có thể là tên khách (dữ liệu cá nhân) |
| **C3. Keyset, con trỏ chỉ chứa `id` dòng cuối**; máy chủ đọc lại giá trị sắp của dòng đó trong cùng câu SQL | Nhanh, ổn định; con trỏ không chứa dữ liệu cá nhân; không sửa được con trỏ để đọc dòng ngoài quyền (RLS vẫn lọc) | Dòng cuối bị xoá giữa hai lần tải thì con trỏ hết hạn, admin tải lại từ đầu |

### D. Tìm kiếm tiếng Việt

| Phương án | Ưu | Nhược |
|---|---|---|
| D1. `ILIKE` trên cột gốc | Không cần gì | Gõ "nguyen" không ra "Nguyễn"; quét cả bảng |
| **D2. `unaccent` + `pg_trgm`**: cột sinh `search_text` (bỏ dấu, chữ thường) và index GIN trigram | Không dấu ra có dấu; khớp một phần (cả số điện thoại); chạy trong Postgres | Mỗi bảng tìm được thêm một cột sinh và một index; khớp dưới 3 ký tự không dùng được index |
| D3. Full-text Postgres (`tsvector`) | Có xếp hạng | Tách từ tiếng Việt kém (từ ghép nhiều âm tiết); không khớp một phần SĐT |
| D4. Elasticsearch, Meilisearch | Mạnh | Thêm dịch vụ, đồng bộ dữ liệu, thêm nơi chứa dữ liệu cá nhân. Không có số liệu nào cho thấy Postgres không đủ ở quy mô pilot |

### E. Trường mở rộng (bảng phụ, ADR-005 C3) và tên của bản ghi được tham chiếu

| Phương án | Ưu | Nhược |
|---|---|---|
| E1. `LEFT JOIN` bảng phụ và bảng được tham chiếu vào cùng câu SQL | Một câu | Câu SQL thay đổi theo module nào đang cài; khó kiểm quyền từng phần; lọc và sắp trên cột của module khác làm vỡ index |
| **E2. Sau khi có trang kết quả (≤ 100 id), chạy thêm một câu cho mỗi bảng phụ và mỗi loại tham chiếu, theo danh sách id** | Số câu cố định (1 + số bảng phụ + số loại tham chiếu), không N+1; mỗi câu chỉ chạm một bảng, kiểm quyền riêng | Không lọc, không sắp theo trường mở rộng |
| E3. Subscriber chép trường mở rộng vào bảng đọc (read model) | Lọc, sắp được | Dữ liệu trễ; thêm bảng và subscriber cho mỗi cặp module |

### F. Đánh dấu dữ liệu cá nhân trong kết quả

| Phương án | Ưu | Nhược |
|---|---|---|
| F1. Chỉ cột trong `tables` có `pii` | Đã có | Truy vấn tự viết trả dữ liệu ghép, không truy ra cột |
| **F2. Truy vấn danh sách lấy `pii` từ cột; truy vấn tự viết đánh dấu trên schema ra bằng `.meta({ pii: true })` của zod 4** | Mọi kết quả đều có đánh dấu, xuất được ra JSON Schema cho cổng LLM | Người viết truy vấn tự viết phải nhớ đánh dấu; test bắt phần lớn trường hợp (mục 7) |
| F3. Tách truy vấn có dữ liệu cá nhân thành endpoint riêng | Ranh giới rõ | Gấp đôi số truy vấn; admin luôn cần cả hai |

### G. Admin lấy metadata để dựng màn hình

| Phương án | Ưu | Nhược |
|---|---|---|
| G1. Admin import manifest lúc build | Không cần API | Không biết module nào đang cài ở workspace, quyền của người dùng, nhãn của kit; vi phạm ADR-005 §6 (`./manifest` chỉ `apps/api`, `apps/workers` import) |
| **G2. Truy vấn lõi `platform.get_workspace_schema` trả metadata đã lọc theo module active và quyền của người hỏi** | Đúng workspace, đúng quyền; module mới tự hiện | Một lượt gọi khi mở admin (cache phía client theo `schemaHash`) |
| G3. Đọc bản chụp JSON trong `platform.module_version` | Có sẵn | Bản chụp là bản đã cài, không phải code đang chạy (ADR-016 §5); vẫn phải lọc quyền |

## Quyết định

**Nói gọn:**

- Mỗi module **tự chọn** dữ liệu nào cho người khác đọc, bằng **truy vấn danh sách khai báo**: đọc bảng nào, những trường nào, lọc theo trường nào, sắp theo trường nào, có tìm kiếm không, cần quyền gì. Lõi có **một bộ chạy chung** cho mọi truy vấn kiểu này, nên lọc, sắp xếp, tìm kiếm, phân trang giống nhau ở mọi module.
- Admin, agent và website dùng **cùng một hợp đồng**. Admin tự dựng danh sách, chi tiết, form, kanban; agent dùng chính các truy vấn đó làm công cụ đọc. Không có ngôn ngữ truy vấn riêng cho agent.
- **Mỗi lần đọc** đi qua đúng các bước như lệnh: kiểm thành viên, kiểm quyền, kiểm module đang bật, rồi đọc trong transaction **chỉ đọc** có RLS theo workspace. Không có đường đọc nào bỏ qua workspace.
- **Tìm kiếm không dấu** bằng chính Postgres: gõ "nguyen van a" ra "Nguyễn Văn A", gõ "0912" ra số có "0912". Không thêm Elasticsearch.
- **Danh sách tải theo từng đợt** (mặc định 25 dòng, tối đa 100) bằng "xem thêm", nhanh như nhau ở đầu hay cuối danh sách.
- **Trường dữ liệu cá nhân được đánh dấu trong kết quả**, để cổng LLM che trước khi gửi ra ngoài, và không bao giờ ghi ra log. Từ khoá tìm kiếm (thường là SĐT) không nằm trên URL.
- **Có giới hạn cứng** cho mỗi lần đọc (số dòng, thời gian chạy, số truy vấn mỗi lô), và CI kiểm mỗi trường được lọc, sắp có index.

Chọn **A3 + B2 + C3 + D2 + E2 + F2 + G2**.

### 1. Hai loại truy vấn công khai

| Loại | Khai bằng | Dùng cho |
|---|---|---|
| **Truy vấn danh sách** | `defineCollectionQuery` (mới, `packages/sdk`) | Danh sách, chi tiết, kanban, bản ghi liên quan, công cụ đọc của agent, `checks` |
| **Truy vấn tự viết** | `defineQuery` (giữ nguyên) | Tổng hợp, báo cáo, read model, truy vấn lõi (`identity.*`, `platform.*`) |

Cả hai là "truy vấn" theo ADR-005: tên `<module>.<tên>`, có `permission` bắt buộc (ADR-015), nằm trong `queries` của manifest, vào `contract_hash` (ADR-016 §5), qua `queryGate` (ADR-016 §7), gọi được bằng `ctx.query` trong lệnh và subscriber.

```ts
// packages/modules/contacts/src/queries.ts (ví dụ minh hoạ; module C06 tự đặt tên)
export const listContacts = defineCollectionQuery({
  name: 'contacts.list_contacts',
  entity: 'contacts.contact',           // bảng của chính module
  permission: 'contacts.view',
  fields: ['name', 'phone', 'email', 'owner_member_id', 'stage', 'created_at', 'updated_at'],
  filters: ['owner_member_id', 'stage', 'created_at'],
  sorts: ['created_at', 'name', 'updated_at'],
  defaultSort: { field: 'created_at', dir: 'desc' },
  search: true,                          // tìm trên các cột `searchable` qua `search_text`
  countsBy: ['stage'],                   // đếm theo nhóm (kanban)
});
```

- `entity` chỉ được là bảng **của chính module** (validator kiểm tiền tố). Module không có truy vấn danh sách trên bảng module khác; muốn hiện thêm trường lên bản ghi của module khác thì dùng `extends` (mục 6).
- `fields` là danh sách trường **đọc được**. Cột không có trong `fields` không bao giờ ra khỏi máy chủ, kể cả khi người gọi `select` nó. `id` luôn có.
- `filters`, `sorts`, `countsBy` phải là tập con của `fields`. Kiểu cột (`kind`) quyết định toán tử (mục 3).
- Không có `handler`: bộ chạy chung dựng SQL từ khai báo. Tên bảng, tên cột lấy từ manifest đã kiểm, **không bao giờ từ input**; giá trị lọc luôn là tham số bind.
- Bảng thường có **một** truy vấn danh sách chính dùng cho admin. Module có thể khai thêm truy vấn danh sách khác trên cùng bảng với quyền khác (ví dụ một truy vấn lộ ít trường hơn cho website, quyền `public`).

### 2. HTTP: một endpoint đọc theo lô

```
POST /api/w/:workspaceId/queries
{ "queries": [ { "name": "contacts.list_contacts", "input": { … } }, … ] }   // 1–20 truy vấn
→ 200 { "results": [ { "ok": true, "data": { … } } | { "ok": false, "code": "workspace.forbidden" }, … ] }
```

- Middleware hiện có của `/api/w/*` (ADR-003 §4, ADR-015 §3): không đăng nhập 401; không phải thành viên 404; actor mang tập khoá tính theo request.
- Cả lô chạy trong **một** `withWorkspace(workspaceId, actor, …, { readOnly: true, isolationLevel: 'repeatable read' })`, đặt `statement_timeout` cục bộ 3 giây (mục 8). Một lần đọc trạng thái cài cho cả lô (ADR-016 §7).
- Mỗi truy vấn trong lô có kết quả riêng. Lỗi một truy vấn (thiếu quyền, input sai) không làm hỏng các truy vấn khác, để màn chi tiết vẫn hiện phần người dùng được xem. Lỗi của cả transaction (hết thời gian, mất kết nối) trả lỗi cho cả lô.
- Mã lỗi từng truy vấn: `query.not_found` (không có tên này), `query.unavailable` (module chưa cài hoặc đã tắt; không phân biệt hai trường hợp), `workspace.forbidden` (thiếu quyền, ADR-015 §4), `query.invalid_input`, `query.cursor_expired`, `query.timeout` (cả lô).
- Route riêng đã có (`/me`, `/members`, `/history`) **giữ nguyên**, không chuyển ép sang endpoint mới. Truy vấn mới của C05 trở đi đi qua endpoint này.
- Truy vấn quyền `account` (ADR-014 §2) không đi qua endpoint này. Truy vấn `public` (website) đi qua lối vào của website (ADR-003 §4), không qua `/api/w`.

### 3. Input chung của truy vấn danh sách

Lõi sinh schema zod cho từng truy vấn từ khai báo (nên ra được JSON Schema cho agent):

```ts
{
  ids?: string[];                // 1–100 uuid; màn chi tiết = ids: [id]. Id không thấy (sai workspace, không có) → đơn giản là không có trong items
  filter?: { [field in filters]?: Operator };   // các điều kiện cùng đúng (AND)
  q?: string;                    // 2–100 ký tự, chỉ khi search: true
  sort?: { field: Sorts; dir: 'asc' | 'desc' }; // một trường; luôn thêm id làm thứ tự phụ
  select?: Fields[];             // trả ít trường hơn cho màn danh sách trên điện thoại; mặc định toàn bộ fields
  limit?: number;                // 1–100, mặc định 25
  cursor?: string;
  include?: { total?: true; countsBy?: CountsBy; ext?: true; refs?: true };
}
```

| `kind` của cột | Toán tử lọc | Sắp được |
|---|---|---|
| `id`, `ref` | `eq`, `in`, `isNull` | không |
| `text`, `phone`, `email` | `eq`, `in` (khớp đúng; khớp một phần dùng `q`) | `text` được |
| `int`, `money`, `datetime` | `eq`, `gt`, `gte`, `lt`, `lte`, `isNull` | được |
| `enum` | `eq`, `in` (giá trị phải thuộc `enumValues`) | được (theo thứ tự khai) |
| `bool` | `eq` | không |
| `longtext`, `address`, `json` | không lọc | không |

- `in` tối đa 50 giá trị. Thời gian nhận và trả ISO 8601 UTC; "hôm nay", "tuần này" do client tính theo giờ Việt Nam rồi đổi sang khoảng UTC (luật 7). Tiền là số nguyên đồng.
- Validator manifest từ chối khai `filters`/`sorts` trái bảng trên.

### 4. Kết quả, phân trang và đếm

```ts
{
  items: Array<{ id: string; [field]: unknown;
                 ext?: { [namespace]: { [field]: unknown } };          // mục 6
                 refs?: { [field]: { id: string; title: string | null; hidden: boolean } } }>;
  nextCursor: string | null;
  total?: { value: number; capped: boolean };                          // capped khi > 10.000
  counts?: Array<{ value: string | null; count: number; capped: boolean }>;
}
```

- **Con trỏ** = `base64url(JSON { v: 1, after: <id dòng cuối>, h: <băm của filter, q, sort> })`. Trang sau so `(cột sắp, id)` với giá trị đọc lại của dòng `after` trong cùng câu SQL. Con trỏ không chứa giá trị cột nên không chứa dữ liệu cá nhân. Băm không khớp (đổi bộ lọc mà dùng con trỏ cũ) hoặc dòng `after` không còn thấy → `query.cursor_expired`.
- Cột sắp cho phép `NULL` thì xếp `NULL` cuối cả hai chiều; bộ chạy xử lý so sánh có `NULL` và có test riêng.
- **Đếm** chỉ chạy khi xin (`include.total`, `include.countsBy`), đếm tối đa 10.001 dòng rồi dừng (`count(*)` trên `LIMIT 10001`). `countsBy` tối đa 50 nhóm.
- Kanban: một lô gồm một truy vấn `countsBy` cột nhóm và một truy vấn danh sách (`filter: { <cột nhóm>: { eq } }`, `limit` 20) cho mỗi cột kanban. Mỗi cột "xem thêm" bằng con trỏ riêng. Kéo thả gọi lệnh theo `moveWith` (ADR-005), không qua lớp truy vấn.

### 5. Tìm kiếm không dấu

- Migration lõi tạo `unaccent`, `pg_trgm` và một hàm thuần:

  ```sql
  CREATE FUNCTION platform.vn_fold(text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, normalize($1, NFC))) $$;
  ```

  Không phải `SECURITY DEFINER` (ADR-003 §5.5).
- Bảng có cột `searchable: true` mà có truy vấn khai `search: true` thì migration của module thêm:

  ```sql
  search_text text GENERATED ALWAYS AS (platform.vn_fold(concat_ws(' ', name, phone, email))) STORED
  CREATE INDEX … USING gin (search_text gin_trgm_ops);
  ```

  Các cột ghép đúng bằng tập `searchable` trong manifest; test manifest so hai bên (mục 9). `search_text` là cột kỹ thuật: không có trong `fields`, không bao giờ trả ra.
- `q` được chuẩn hoá cùng cách (`vn_fold`) rồi so `search_text LIKE '%' || q || '%'` (ký tự `%`, `_` trong `q` được escape). Từ 3 ký tự index trigram được dùng; 2 ký tự quét trong phạm vi workspace, chấp nhận ở quy mô pilot. **Làm rõ 25/12/2026 (#267):** dưới vai `kitbase_app` có RLS, index trigram **không** được dùng ở mọi độ dài vì `LIKE` không `LEAKPROOF`; tìm `q` luôn quét các dòng của workspace qua index có `workspace_id` (kiểm trên Postgres 18 với index trigram trên một cột chữ, 50.000 dòng một workspace: ~32 ms). Mục tiêu §8 vẫn đạt; ngưỡng và lý do như làm rõ ở đầu [ADR-021](ADR-021-truong-workspace-tu-them.md).
- Khi `q` có nhiều từ, tách theo một hay nhiều khoảng trắng sau khi chuẩn hoá Unicode; bỏ từ rỗng. Mỗi từ phải khớp một phần ở ít nhất một cột `searchable` (`AND` giữa các từ, `OR` giữa các cột), không yêu cầu đúng thứ tự và không xếp hạng độ liên quan. Ví dụ `nguyen lan` khớp `Nguyễn Thị Lân`; `lan nguyen` cũng khớp. Mỗi từ chữ áp dụng ngưỡng 2 ký tự hiện có; từ 3 ký tự trở lên có thể dùng trigram.
- **Làm rõ 25/12/2026 (#241, K01-S02 AC6 "den m"): từ 1 ký tự.** Thay câu "mỗi từ chữ áp dụng ngưỡng 2 ký tự" ở gạch trên bằng luật sau. Chỉ nới luật đầu vào, tương thích ngược (câu tìm trước đây hợp lệ vẫn cho đúng kết quả cũ); không đổi hợp đồng, manifest, cột `search_text` hay index.
  - Cả `q` vẫn 2–100 ký tự (mục 8). Sau khi tách từ, phải có **ít nhất một từ từ 2 ký tự trở lên**; ngược lại (`m`, `a b`) → 400 `query.invalid_input` như cũ. Từ 1 ký tự chỉ được nhận khi đi kèm từ dài hơn: `den m`, `ao 1`.
  - Từ 2 ký tự trở lên giữ cách khớp một phần ở trên. **Từ 1 ký tự khớp ở đầu một từ**: ký tự đó (sau `vn_fold`) đứng đầu chuỗi hoặc ngay sau một ký tự không phải chữ, không phải số. `den m` khớp `Áo thun basic (Đen / M)` và `Áo mùa hè (Đen / L)`, không khớp `Áo thun nam (Đen / L)` chỉ vì chữ "m" trong "nam". Lý do: tiếng Việt nhiều âm tiết ngắn, khớp một phần với một ký tự gần như khớp mọi dòng nên câu tìm mất tác dụng. Ký tự không phải chữ, không phải số (ví dụ `/` khi gõ nguyên `Đen / M`) cũng theo luật này nên vẫn khớp tên đã hiển thị.
  - Cách viết: một điều kiện regex Postgres trên cùng biểu thức đã gập dấu, dạng `~ ('(^|[^[:alnum:]])' || <ký tự, escape nếu không phải chữ/số>)`, cho `search_text` và cho từng cột `searchable` như từ dài (mục 5, `AND` giữa các từ, `OR` giữa các cột). Không ghép chuỗi người dùng vào SQL; tham số bind như hiện có. Nhánh SĐT không đổi: khi cả `q` là ứng viên SĐT thì không tách từ.
  - Hiệu năng: không cần xử lý thứ tự riêng ("lọc từ dài trước, từ 1 ký tự sau"). Dưới RLS, `LIKE` và `~` đều không `LEAKPROOF` nên tìm `q` đã quét các dòng của workspace qua index có `workspace_id` (làm rõ ở PR #319 / #267); thêm một từ 1 ký tự chỉ thêm một phép so trên từng dòng đã quét, không đổi số dòng quét. Kết quả vẫn theo `sort`/keyset và `limit`, nên từ ngắn khớp nhiều dòng không làm trang trả về lớn hơn. Ngưỡng xem lại giữ như mục 8 và "Khi nào xem lại".
  - Test bắt buộc (Postgres thật, vai `kitbase_app`): `den m` ra biến thể `Đen / M`; không ra dòng chỉ có "m" giữa từ; `m` và `a b` bị từ chối `query.invalid_input`; `Đen / M` gõ nguyên vẫn khớp; ký tự đặc biệt regex 1 ký tự (`.`, `(`, `\`, `[`) được coi là chữ thường, không lỗi; `den thun`, `at-01` và ca SĐT ở dưới giữ kết quả cũ.
- Nếu toàn bộ `q` là một ứng viên SĐT (chỉ có chữ số và các dấu phân cách được chấp nhận, tuỳ chọn một dấu `+` ở đầu), tạo thêm khoá so SĐT: bỏ khoảng trắng, `.`, `-`, `(`, `)`; không chấp nhận chữ, dấu `+` ở vị trí khác hoặc số máy lẻ trong phép so SĐT. Chuẩn hoá dạng di động Việt Nam tương đương về cùng dạng nội địa `0` + 9 chữ số: `+84` + 9 chữ số và `84` + 9 chữ số đổi tiền tố thành `0`; dạng nội địa giữ nguyên. Chỉ áp dụng quy tắc này khi số có đúng cấu trúc trên; không tự thêm mã quốc gia cho số thiếu mã ngoài mẫu Việt Nam. Số nước khác giữ nguyên mã quốc gia và chỉ bỏ dấu phân cách. Không dò SĐT nếu khoá sau chuẩn hoá có dưới 4 chữ số. So khớp SĐT là một phép khớp một phần trên trường SĐT được khai `searchable`; các từ khác tiếp tục theo quy tắc tìm chữ.
- Phép chuẩn hoá SĐT phải dùng cùng một quy tắc cho truy vấn và giá trị SĐT được lập chỉ mục; khoá chuẩn hoá được ghép vào dữ liệu tìm kiếm có chỉ mục. Không ghi `q` hay khoá chuẩn hoá vào log, URL hoặc phản hồi, và không trả `search_text` hay khoá nội bộ.
- Ca kiểm tra bắt buộc (Postgres thật): `0912 345 678`, `+84 912 345 678` và `84912345678` cùng tìm ra bản ghi lưu `0912345678`; số có mã nước khác chỉ khớp khi truy vấn giữ mã đó và không bị diễn giải thành số Việt Nam; truy vấn có máy lẻ/chữ vanity không khớp theo SĐT; chuỗi Unicode NFD và truy vấn không dấu cho cùng kết quả; `nguyen lan` và `lan nguyen` cùng khớp `Nguyễn Thị Lân`; truy vấn chỉ gồm 1–3 chữ số không khớp theo SĐT, còn truy vấn từ 4 chữ số mới được xét theo SĐT. Kiểm thêm rằng kết quả vẫn theo `sort`/keyset hiện có, không có xếp hạng, và log/đầu ra không làm lộ truy vấn hoặc khoá tìm kiếm.
- Kết quả tìm vẫn theo `sort` (G3), nên con trỏ keyset dùng được như danh sách thường.
- `search_text` chứa bản sao của cột cá nhân, nhưng là cột sinh: xoá hoặc làm sạch cột gốc (C13) thì cột sinh tự cập nhật.
- **Tìm theo nghĩa (vector) hoãn.** Khi cần (C08 trở đi) thử `pgvector` trước khi nghĩ tới dịch vụ ngoài, kèm ADR.

### 6. Metadata cho admin tự sinh, trường mở rộng và tham chiếu

**Bổ sung manifest (tương thích):**

```ts
interface TableMeta { …; titleField?: string }      // cột làm tiêu đề khi bản ghi được tham chiếu hoặc hiện ở kanban

interface ExtensionDef {                              // ADR-005 C3
  entity: `${ModuleId}.${TableName}`; table: TableName; namespace: ModuleId; fields: string[];
  key: string;                                        // MỚI: cột của bảng phụ trỏ tới id của entity
  permission: PermissionKey;                          // MỚI: khoá của module mở rộng để đọc các trường này
}

interface AdminViewDef {
  …;                                                  // giữ entity, kind, permission, columns, filters, related, groupBy, moveWith, defaultSort
  query?: QueryName;      // MỚI, bắt buộc với list | detail | kanban: truy vấn danh sách trên đúng entity
  command?: CommandName;  // MỚI, bắt buộc với form: lệnh tạo hoặc sửa
  fields?: string[];      // MỚI, cho form: thứ tự trường của input lệnh
}
```

Validator kiểm: `columns`/`filters`/`defaultSort` của view là tập con của `fields`/`filters`/`sorts` của truy vấn; `groupBy` thuộc `countsBy` và là cột `enum`; `related` là bảng có truy vấn danh sách lọc được theo cột `ref` trỏ về entity; `fields` của form có trong input của lệnh.

**Trường mở rộng** (`include.ext`): sau khi có trang kết quả, với mỗi `extends` trỏ vào entity này, của module **đang active** và actor **có** `permission` của nó, bộ chạy đọc `fields` từ bảng phụ theo `key = any(<id của trang>)` và gắn dưới `ext.<namespace>`. Thiếu quyền hoặc module tắt thì không có namespace đó (không báo lỗi). Không lọc, không sắp theo trường mở rộng; module mở rộng cần thì tự khai truy vấn danh sách trên bảng phụ của mình.

**Tham chiếu** (`include.refs`): với mỗi cột `ref` có trong `select`, bộ chạy đọc `titleField` của bảng đích theo danh sách id. Bảng đích phải có truy vấn danh sách chính; actor không có quyền của truy vấn đó, hoặc module đích tắt → `{ id, title: null, hidden: true }`. Admin hiện "Không có quyền xem" thay vì tên.

Đọc bảng của module khác ở hai chỗ này là việc của **bộ chạy lõi**, dựa trên khai báo công khai của chính module sở hữu bảng (`extends`, `titleField`, truy vấn danh sách). Module không import code hay kiểu bảng của nhau (luật 4 giữ nguyên).

**Truy vấn lõi `platform.get_workspace_schema`** (quyền `identity.view_workspace`, `all_members`):

- Trả, cho các module **active** trong workspace: thực thể (bảng có truy vấn danh sách), trường (`kind`, `labelKey`, `pii`, `enumValues`, `ref`, `readOnly`, `titleField`), mô tả truy vấn danh sách (`fields`, `filters`, `sorts`, `search`, `countsBy`), `admin.views`, `admin.screens`, trường mở rộng, và JSON Schema input của lệnh dùng trong form.
- **Lọc theo quyền của người hỏi:** bỏ view mà actor thiếu quyền của view hoặc của truy vấn/lệnh nó dùng; bỏ trường mở rộng thiếu quyền. Đây chỉ để ẩn cho gọn (ADR-015 §4): máy chủ vẫn kiểm lại ở mỗi lần đọc, ghi.
- Kèm `schemaHash` (băm nội dung trả về). Admin giữ metadata theo `schemaHash` và tải lại khi đổi workspace, sau lệnh cài/gỡ module, khi gặp 403, hoặc khi `query.not_found`/`query.unavailable`.
- Nhãn theo kit (G9): metadata trả `labelKey` của manifest. Cách áp nhãn ghi đè trong `config` của kit chốt cùng UX khi có spec C05; không đổi hình dạng các mục khác.
- `platform.get_workspace_registry` giữ nguyên, phục vụ việc khác (phiên bản, trạng thái cài).

### 7. Quyền, RLS và dữ liệu cá nhân

- **Quyền theo truy vấn** (ADR-015): truy vấn danh sách có một khoá; trường mở rộng và tiêu đề tham chiếu theo khoá của module sở hữu. **Không có quyền theo cột hay theo dòng** trong ADR này (G5, G6). Trường nhạy cảm theo vai trò (giá vốn, doanh thu) đặt ở truy vấn riêng với khoá riêng, như `orders.sales_summary` ở `module-manifest.md`.
- **RLS** (ADR-003): mọi truy vấn, kể cả truy vấn trường mở rộng và tham chiếu, chạy trong `withWorkspace` bằng `kitbase_app`. Bộ chạy và handler truy vấn **không được** dùng `withSystem`; ESLint chặn import `withSystem` trong `packages/platform/query` và mọi `queries/` của module. Transaction chỉ đọc: kể cả có lỗi trong bộ chạy cũng không ghi được.
- **Agent** (C08): công cụ đọc = truy vấn trong `agent.tools`. Input là đúng schema ở mục 3, không có `workspaceId` (ADR-003 §4). Agent chạy bằng actor của người đang chat, nên thấy đúng những gì người đó thấy. Mặc định `limit` cho agent và cách tóm tắt kết quả do ADR-007/C08 quyết vì liên quan chi phí token.
- **Dữ liệu cá nhân trong kết quả:**
  - Truy vấn danh sách: trường lấy `pii` từ cột. Metadata và JSON Schema của output mang `pii: true` ở các trường đó, kể cả trong `ext` và `refs.title` (tiêu đề thường là tên người).
  - Truy vấn tự viết: đánh dấu trên schema ra bằng `.meta({ pii: true })`. Test manifest báo lỗi nếu output có trường trùng tên với một cột `pii` của chính module mà thiếu đánh dấu.
  - Cổng LLM (C07, ADR-007) che mọi trường `pii` trừ các trường công cụ khai trong `needsPii` (ADR-005).
- **Log** (luật 6): chỉ ghi tên truy vấn, `workspace_id`, loại actor, thời gian chạy, số dòng, mã lỗi. **Không** ghi `input` (bộ lọc, `q`, `ids`), không ghi kết quả, không ghi con trỏ. Lỗi zod trả cho client chỉ có đường dẫn trường, không lặp lại giá trị.
- **Nhật ký xem dữ liệu cá nhân** (C13): bộ chạy biết truy vấn nào trả trường `pii` nào, nên C13 thêm được nhật ký ở đúng một chỗ. ADR này không ghi nhật ký đọc (ADR-015 §4 cũng không).

### 8. Giới hạn hiệu năng

| Giới hạn | Giá trị | Vượt thì |
|---|---|---|
| Truy vấn mỗi lô | 20 | 400 `query.invalid_input` |
| `limit` | 1–100, mặc định 25 | 400 |
| `ids` | 100 | 400 |
| `in` | 50 giá trị | 400 |
| `q` | 2–100 ký tự cả chuỗi; ít nhất một từ từ 2 ký tự (mục 5, làm rõ #241) | 400 |
| Đếm | dừng ở 10.000 (`capped: true`); `countsBy` tối đa 50 nhóm | trả `capped` |
| `statement_timeout` của transaction đọc | 3 giây (`set_config(…, true)`) | `query.timeout` cho cả lô |
| Số câu SQL mỗi truy vấn danh sách | 1 (dòng) + 1 (đếm, nếu xin) + 1 mỗi bảng phụ + 1 mỗi loại tham chiếu | không có N+1 theo dòng |

- **Index bắt buộc, CI kiểm bằng Postgres thật** (cùng kiểu test T1 của ADR-003): mỗi trường trong `sorts` có index btree bắt đầu bằng `(workspace_id, <trường>)`; mỗi trường `ref` trong `filters` cũng vậy; bảng có `search: true` có cột `search_text` và index GIN trigram; mỗi `extends.key` có index `(workspace_id, key)`. Lọc `enum`, `bool`, `datetime` không bắt buộc index riêng ở pilot.
- **Mục tiêu:** p95 dưới 300 ms cho một truy vấn danh sách 25 dòng có lọc + sắp, trên fixture 50.000 dòng một workspace và 5 workspace, Postgres local. Story C05 đầu tiên dựng fixture đo và ghi số vào PR.
- **Không cache phía máy chủ** ở C05 (ADR-001: chỉ xem lại khi p95 > 300 ms sau khi đã có index). Client dùng TanStack Query.

### 9. Thay đổi manifest, SDK và hợp đồng

| Chỗ | Thay đổi | Mức semver |
|---|---|---|
| `packages/sdk` | `defineCollectionQuery`; `ModuleQuery` nhận cả hai loại; schema input/output sinh từ khai báo | minor SDK |
| `TableMeta` | `titleField?` | thêm, tương thích |
| `extends[]` | `key`, `permission` bắt buộc | bắt buộc mới, nhưng hiện **chưa module production nào khai `extends`** (chỉ fixture test); không cần chuyển đổi dữ liệu |
| `admin.views[]` | `query`, `command`, `fields` | thêm; bắt buộc theo `kind` khi validator chạy với module có `admin` |
| `ColumnMeta.searchable` | nghĩa chính xác: cột được ghép vào `search_text` | làm rõ, không đổi kiểu |
| `contract_hash` | gồm input/output JSON Schema của truy vấn danh sách (kể cả đánh dấu `pii`) | theo ADR-016 §5: thêm trường/lọc/sắp = minor của module; bỏ = major |

Ghi chú thay đổi vào `module-manifest.md` §9 khi story C05 đầu tiên làm xong phần SDK.

### 10. Ngoài phạm vi ADR này

- Cập nhật theo thời gian thực (SSE) (G7); admin làm mới theo mục 6 và sau mỗi lệnh của chính mình (`invalidate` theo entity của module lệnh).
- Read model, bảng tổng hợp cho dashboard: là bảng của module, cập nhật bằng subscriber (ADR-003 §5.6, ADR-004), đọc bằng truy vấn danh sách hoặc tự viết. Không cần cơ chế mới.
- Trường do workspace tự thêm: chốt ở [ADR-021](ADR-021-truong-workspace-tu-them.md) (23/12/2026), cột `custom jsonb`, không dùng `ext` (`ext.<namespace>` ở mục 6 vẫn là trường mở rộng do module khai). ADR-021 §5 bổ sung mục 3, 6, 8 cho `include.custom`, lọc `custom.<key>` và metadata `customFields`; chưa hiện thực.
- Xem trước bản nháp trên dữ liệu (ADR-002 §4): bộ chạy nhận transaction từ ngoài, nên ChangeSet replay gọi được truy vấn trong transaction rồi ROLLBACK. Màn xem trước cụ thể thuộc C08/C11.

## Hệ quả

**Với bạn (product owner):**

- Thêm module (Liên hệ, Công việc ở C06, kit ngành sau này) thì có ngay danh sách, chi tiết, form, kanban trên admin và agent đọc được, **không sửa lõi hay admin**. Module chỉ khai thêm vài dòng.
- Tìm kiếm gõ không dấu vẫn ra, tìm được theo một phần SĐT.
- Danh sách dùng "xem thêm" thay vì đánh số trang; tổng số hiện tối đa "10.000+". (Câu hỏi Q1, Q2.)
- Nhân viên chỉ thấy loại dữ liệu kit cho phép; trong một loại thì thấy hết, chưa có "chỉ thấy của mình". (Câu hỏi Q4.)
- SĐT, tên khách được đánh dấu để không lọt ra log và được che trước khi gửi cho LLM.

**Với đội:**

- Dễ:
  - Admin có một bộ dựng chung cho mọi module; agent có công cụ đọc an toàn mà không viết thêm gì.
  - Một chỗ duy nhất dựng SQL đọc: kiểm RLS, index, dữ liệu cá nhân, log tập trung ở đó.
  - Màn chi tiết hoặc kanban tải bằng một request.
- Khó hơn:
  - Bộ chạy chung phải dựng SQL động an toàn (tên từ manifest, giá trị bind) và xử lý keyset với `NULL`, enum theo thứ tự khai. Cần test kỹ hơn handler thường.
  - Không lọc, sắp theo trường mở rộng hay theo "hoặc"; danh sách cần thế thì module viết truy vấn tự viết hoặc read model.
  - Mỗi bảng tìm được phải giữ cột `search_text` khớp manifest; test bắt chỗ lệch.
- Việc phải làm (C05, thứ tự gợi ý):
  1. Migration lõi: `unaccent`, `pg_trgm`, `platform.vn_fold`. Test: "Nguyễn", "Đặng", "nguyen", chuỗi NFD đều về cùng một dạng.
  2. SDK `defineCollectionQuery` + validator (mục 1, 3, 6, 9) + test manifest có Postgres (index, `search_text`, `pii` trên output).
  3. Bộ chạy trong `packages/platform/query`: lọc, sắp, keyset, đếm, tìm kiếm, `ext`, `refs`, giới hạn mục 8. Test tích hợp Postgres thật: RLS A↔B cho từng phần (`ids` của B → rỗng; `ext`, `refs` của B → không có), thiếu quyền, module tắt, con trỏ hết hạn, `NULL` khi sắp, log không chứa input.
  4. `POST /api/w/:id/queries` + `platform.get_workspace_schema`. Bước 3 và 4 song song được sau bước 2.
  5. Fixture 50.000 dòng đo p95 (mục 8).
  6. Admin dựng danh sách, chi tiết, form, kanban từ metadata (cần UX theo spec C05).

## Cần kiểm khi dựng

- `public.unaccent('public.unaccent'::regdictionary, …)` trong hàm `IMMUTABLE` dùng được cho cột sinh trên Postgres 18; luật `unaccent.rules` mặc định đổi `đ/Đ` → `d/D` và mọi nguyên âm có dấu tiếng Việt (kể cả dấu chồng như "ể", "ặ").
- `normalize(…, NFC)` dùng được trong biểu thức cột sinh (bàn phím điện thoại có thể gửi chuỗi NFD).
- Nhà cung cấp Postgres có quản lý chọn ở ADR-008 có sẵn `unaccent`, `pg_trgm` (hầu hết có; ghi vào tiêu chí chọn).
- zod 4 `.meta({ pii: true })` giữ được qua `z.toJSONSchema` để vào `contract_hash` và metadata.
- Kế hoạch truy vấn cho keyset `(col, id) > (…)` dùng index `(workspace_id, col, id)` khi có policy RLS (`EXPLAIN` trong test hiệu năng).

## Câu hỏi cho người dùng

> Người dùng chốt 03/11/2026: Q1–Q5 đều chọn **(a)** theo đề xuất.

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| Q1 | Danh sách dài trên admin: "xem thêm"/cuộn tiếp, hay có số trang để nhảy tới trang 7? | (a) Chỉ "xem thêm"; (b) thêm số trang trên máy tính | **(a)**: chủ yếu dùng điện thoại, tìm và lọc thay cho nhảy trang; nhanh như nhau ở cuối danh sách |
| Q2 | Tổng số bản ghi: hiện chính xác hay tối đa "10.000+"? | (a) Tối đa 10.000+; (b) luôn chính xác | **(a)**: shop nhỏ hiếm khi vượt; đếm chính xác bảng lớn làm chậm mọi lần mở danh sách |
| Q3 | Tìm kiếm có cần xếp kết quả "giống nhất lên đầu" không? | (a) Không, theo thứ tự đang chọn (mới nhất trước); (b) có | **(a)** cho C05; xem lại khi agent (C08) cần |
| Q4 | Nhân viên có cần **chỉ thấy** bản ghi được giao cho mình (ví dụ việc của mình ở C06) như một quy tắc bảo mật không? | (a) Không: thấy hết trong loại được cấp, "việc của tôi" chỉ là bộ lọc; (b) có, cần quyền theo dòng | **(a)**: shop nhỏ, ít nhân viên; (b) cần ADR riêng và làm mọi truy vấn phức tạp hơn. PM xác nhận khi viết spec C06 |
| Q5 | Nhân viên có quyền xem danh sách khách thì có thấy SĐT đầy đủ không? | (a) Có; (b) che một phần, chỉ Chủ thấy đủ | **(a)** cho pilot: nhân viên cần gọi khách. Nếu chọn (b): thêm khoá `*.view_pii` theo module (mục 7) |

## Khi nào xem lại

- p95 truy vấn danh sách > 300 ms sau khi đã có index (ADR-001), hoặc một workspace có > 200.000 dòng trên một bảng: xem read model, `btree_gin` ghép `workspace_id` vào index trigram, rồi mới tới cache.
- Spec cần quyền theo dòng (Q4 = b), che dữ liệu cá nhân theo vai trò (Q5 = b), lọc "hoặc", lọc theo trường mở rộng, hoặc bộ lọc đã lưu.
- Agent cần tìm theo nghĩa hoặc xếp theo độ liên quan: ADR bổ sung (`pgvector`, `similarity`).
- Cần cập nhật thời gian thực trên admin: dùng SSE theo ADR-004, ADR bổ sung nếu đổi hợp đồng.
- Có module của bên thứ ba (N26): xem lại việc bộ chạy lõi đọc bảng module khác cho `ext`/`refs`.
