# ADR-015 · Khoá quyền lõi, khoá chỉ dành cho Chủ, và cách tính quyền mỗi request

Trạng thái: đã duyệt (24/10/2026)
Ngày: 2026-10-24
Liên quan: ADR-002 §1, §3, §6, §7 (quyền của lệnh, nhật ký từ chối), ADR-003 §6 (vai trò), ADR-005 §1, §2, §6 (manifest, kit `roles.staff`, test manifest), ADR-006 §2 (kiểm thành viên mỗi request), ADR-014 (quyền `account`) · C01-S07, S03-5, S04-6, S06-1, S06-5 · màn C5, C7 · task kỹ thuật: `docs/architecture/epics/C01.md`

**Quan hệ với ADR đã duyệt** (không sửa ADR cũ):

- Bổ sung ADR-003 §6: Nhân viên có thêm các khoá lõi, không chỉ khoá do kit cấp.
- Bổ sung ADR-005 §1 (hình dạng khai báo `permissions`) và §6 (test manifest).
- Bổ sung ADR-002 §6: actor mang sẵn tập khoá đã tính cho request đó.

Không thay mục nào.

## Bối cảnh

- **ADR-003 §6:** quyền là khoá do module khai báo. Chủ có mọi khoá của module đã cài; Nhân viên có tập khoá **kit** cấp (`roles.staff`, ADR-005). Module khai `permissions: { <khoá>: { labelKey } }`.
- **C01 làm trước C02** (manifest, kit). Lúc đó chưa có module, chưa có kit, nhưng đã có lệnh và truy vấn của chính phần thành viên. S07-3: "Trong C01 đó là các khoá cố định của lõi; từ C02 trở đi kit cấp thêm."
- **Có hai loại việc mà kit không được quyết:**
  - Việc mọi thành viên đều cần, kit nào cũng vậy: xem tên workspace, xem danh sách thành viên (màn C5: Nhân viên thấy danh sách).
  - Việc chỉ Chủ được làm, không kit nào được cấp cho Nhân viên: mời, gỡ, đổi vai trò, đổi tên workspace (brief C01; ADR-002 §1 liệt kê "mời thành viên, đổi vai trò" là việc agent không được làm). Sau này thêm: cài/gỡ module, đổi tài khoản nhận tiền.

  ADR-005 chưa có cách nói hai điều này. Một kit viết nhầm `roles.staff: ['identity.manage_members']` sẽ cho Nhân viên mời người, và hiện không gì chặn.
- **S07-1:** mỗi lệnh và mỗi truy vấn khai khoá; thiếu thì CI đỏ.
- **S07-6, S06-1:** quyền tính theo vai trò tại thời điểm request, không lưu tạm. Đổi vai trò có hiệu lực ở request kế tiếp.
- **S07-5:** màn hình ẩn chức năng không có quyền, nên admin phải biết người dùng có khoá nào.
- **S04-6, S07-4:** gọi thẳng API mà thiếu quyền thì bị từ chối, không đổi gì, và có dòng nhật ký.
- Quy mô: 2 vai trò cố định (N27). Vài chục khoá khi có kit đầu tiên.

## Các phương án

### A. Khoá lõi và khoá "chỉ Chủ"

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Chỉ kit cấp khoá cho Nhân viên (đúng chữ ADR-003) | Không đổi gì | Workspace chưa cài kit (toàn bộ C01) thì Nhân viên không xem được cả danh sách thành viên. Kit cấp nhầm khoá quản lý thành viên mà không gì chặn | Thấp |
| A2. Phần thành viên kiểm vai trò thẳng trong code (`role === 'owner'`) | Nhanh | Hai cơ chế quyền song song. CI không bắt được lệnh quên kiểm. Trái S07-1 | Trung bình |
| **A3. Mỗi khoá khai thêm cách cấp: `owner_only` (chỉ Chủ, kit không cấp được), `all_members` (mọi thành viên, chỉ nền tảng dùng), `kit` (mặc định: Chủ luôn có, Nhân viên có khi kit cấp)** | Một cơ chế cho mọi thứ. Test bắt được kit cấp sai. Workspace chưa có kit vẫn chạy đúng | Thêm một trường vào khai báo quyền, tức đổi chuẩn manifest | Thấp |

### B. Tính quyền khi nào

| Phương án | Ưu | Nhược |
|---|---|---|
| **B1. Mỗi request: lấy vai trò (đã lấy sẵn khi kiểm thành viên, ADR-006 §2), tính tập khoá, gắn vào actor. Lớp lệnh và Lớp truy vấn chỉ hỏi "có khoá này không"** | Đổi vai trò có hiệu lực ngay. Lớp lệnh không cần biết vai trò, kit hay module | Tính lại mỗi request (vài chục chuỗi, không đáng kể) |
| B2. Tính một lần khi đăng nhập, lưu vào phiên | Nhanh hơn một chút | Đổi vai trò chỉ có hiệu lực sau khi đăng nhập lại. Trái S07-6 |
| B3. Lưu tập khoá trên dòng thành viên | Chuẩn bị cho vai trò tuỳ chỉnh | Ngoài MVP (N27). Phải đồng bộ lại mỗi khi kit đổi |

### C. Admin biết quyền thế nào

| Phương án | Ưu | Nhược |
|---|---|---|
| **C1. API trả danh sách khoá của người dùng trong workspace; admin ẩn hiện theo khoá** | Một nguồn sự thật. Kit đổi quyền thì giao diện tự đúng | Payload thêm vài chục chuỗi |
| C2. Chỉ trả vai trò; admin tự suy | Gọn | Logic quyền nằm hai nơi. Mỗi kit cấp khác nhau thì admin suy sai |

## Quyết định

**Nói gọn:**

- Mỗi việc trong hệ thống (mỗi lệnh, mỗi truy vấn) gắn một **khoá quyền**. Thiếu khoá thì CI báo lỗi, không merge được.
- Có ba loại khoá:
  - **Chỉ Chủ:** mời, gỡ, đổi vai trò, đổi tên doanh nghiệp. Không kit nào cấp được cho Nhân viên; kit thử cấp thì CI báo lỗi.
  - **Mọi thành viên:** việc cơ bản như xem tên doanh nghiệp, xem danh sách thành viên. Chỉ phần lõi có loại này.
  - **Do kit cấp:** phần lớn việc của các module (từ C02). Chủ luôn có; Nhân viên có khi kit cho phép.
- **Quyền được tính lại ở mỗi lần thao tác**, theo vai trò hiện tại. Bạn đổi vai trò của ai thì lần bấm kế tiếp của họ đã theo quyền mới.
- **Máy chủ là nơi quyết định.** Giao diện chỉ ẩn nút cho đỡ rối. Gọi thẳng API mà thiếu quyền vẫn bị từ chối, và với thao tác ghi thì có dòng nhật ký "bị từ chối vì thiếu quyền".

Chọn **A3 + B1 + C1**.

### 1. Khai báo khoá (bổ sung ADR-005 §1)

```ts
type PermissionGrant = 'kit' | 'owner_only' | 'all_members';

permissions: Record<PermissionKey, {
  labelKey: I18nKey;
  grant?: PermissionGrant;           // mặc định 'kit'
}>;
```

- Module chỉ được dùng `kit` hoặc `owner_only`.
- `all_members` chỉ dành cho khoá của nền tảng. Nhờ vậy mọi quyền của Nhân viên **bên trong module** vẫn do kit quyết, đúng tinh thần ADR-003 §6.
- Trường `permission` trên lệnh và truy vấn nhận một khoá đã khai, hoặc một trong hai giá trị đặc biệt (không phải khoá):
  - `public`: lệnh của website (ADR-002 §6);
  - `account`: danh sách cố định ở ADR-014 §2.

### 2. Khoá lõi của C01

| Khoá | Cách cấp | Dùng cho |
|---|---|---|
| `identity.view_workspace` | `all_members` | Đọc tên workspace, vai trò và tập khoá của chính mình (`identity.get_workspace_context`) |
| `identity.view_members` | `all_members` | Danh sách thành viên và lời mời đang chờ (`identity.list_members`; màn C1, C5) |
| `identity.manage_workspace` | `owner_only` | `identity.rename_workspace` |
| `identity.manage_members` | `owner_only` | `identity.invite_member`, `identity.resend_invitation`, `identity.revoke_invitation`, `identity.change_member_role`, `identity.remove_member` |

- Khoá lõi khai trong `packages/platform/identity` bằng **cùng kiểu** với khoá của module, nên test manifest áp dụng như nhau.
- Epic sau thêm khoá lõi vào bảng này theo cùng cách. Ví dụ: cài/gỡ module (C02), xem nhật ký (C03). Epic đó tự quyết loại cấp.

### 3. Tính tập khoá

```ts
// packages/platform/identity — phác thảo
function resolvePermissions(input: {
  role: 'owner' | 'staff';
  declared: PermissionDecl[];            // khoá lõi + khoá của các module đã cài trong workspace
  kitStaffGrants: PermissionKey[];       // hợp các roles.staff của các kit đã cài; trong C01 là []
}): ReadonlySet<PermissionKey>;
// owner: mọi khoá trong declared
// staff: (khoá all_members) ∪ (kitStaffGrants ∩ khoá có grant 'kit')
//        → khoá owner_only không bao giờ vào tập của Nhân viên
```

- Hàm thuần, có test đơn vị.
- Middleware của `/api/w/:id/*` gọi hàm này **ngay sau khi kiểm thành viên** và gắn kết quả vào actor: `UserActor.permissions` (bổ sung kiểu ở ADR-002 §12). Không cache theo người dùng, không cache theo phiên.
- Danh sách khoá khai báo và `roles.staff` là dữ liệu tĩnh của manifest. Danh sách module/kit đã cài của workspace (C02) có thể cache trong tiến trình theo `workspace_id`, xoá khi có sự kiện cài/gỡ. Đó là cache cấu hình của workspace, không phải cache quyền của người.
- Agent dùng đúng actor của người đang chat (ADR-002 §6), nên có đúng tập khoá đó.

### 4. Kiểm ở đâu

| Chỗ | Làm gì |
|---|---|
| Lớp lệnh (ADR-002 §3, bước 5.2) | Lệnh cấp trên cùng cần `actor.permissions.has(cmd.permission)`. Thiếu → từ chối mã `workspace.forbidden`, không đổi gì, ghi `command_run` trạng thái `rejected` trong transaction riêng (ADR-002 §7). Đáp ứng S04-6, S07-4 |
| Lớp truy vấn | Mỗi truy vấn khai `permission`. Thiếu → từ chối mã `workspace.forbidden`. **Không** ghi nhật ký cho truy vấn bị từ chối: S07-5 không yêu cầu, và nhật ký sẽ phình |
| HTTP | Thiếu quyền → 403 kèm mã. Không phải thành viên → 404 (ADR-003 §4, ADR-014 §1). Admin hiện màn C7 khi gặp 403 |
| Admin | Truy vấn `identity.get_workspace_context` (`GET /api/w/:id/me`) trả tên workspace, vai trò, tập khoá. Admin dùng một hàm `can(key)` để ẩn hiện. Tải lại khi đổi workspace và khi API trả 403 |

- C01 dựng một `defineQuery` tối thiểu có trường `permission` bắt buộc. C05 (ADR-009, chưa viết) mở rộng lớp truy vấn và phải giữ trường này.

### 5. CI (bổ sung ADR-005 §6)

- Kiểu của `defineCommand` và `defineQuery` bắt buộc có `permission`, nên thiếu là typecheck đỏ.
- Test manifest kiểm thêm:
  - `permission` là khoá do chính module (hoặc nền tảng) khai, hoặc `public`, hoặc `account`;
  - `account` chỉ xuất hiện trên danh sách ở ADR-014 §2;
  - `all_members` chỉ xuất hiện ở khoá của nền tảng;
  - **kit không cấp khoá `owner_only`** trong `roles.staff`;
  - mọi lệnh `identity.*` có `agent: 'forbidden'`.
- Test tích hợp (Postgres thật):
  - Nhân viên gọi từng lệnh có khoá `owner_only` → bị từ chối, không đổi dữ liệu, có dòng `command_run` bị từ chối;
  - Nhân viên gọi truy vấn thiếu khoá → bị từ chối;
  - đổi vai trò → request kế tiếp có tập khoá mới.

## Hệ quả

**Với bạn (product owner):**

- Những việc nhạy cảm (mời, gỡ, đổi vai trò, đổi tên doanh nghiệp, sau này là cài ứng dụng hay đổi tài khoản nhận tiền) luôn chỉ Chủ làm được, dù bộ ứng dụng cấu hình thế nào.
- Nhân viên luôn xem được thông tin cơ bản của doanh nghiệp và danh sách đồng nghiệp, kể cả khi doanh nghiệp chưa cài bộ ứng dụng nào.
- Đổi vai trò có hiệu lực ngay ở lần bấm kế tiếp, không cần người đó đăng nhập lại.
- Giao diện và máy chủ dùng chung một danh sách quyền, nên nút hiện ra là nút bấm được.

**Với đội:**

- Dễ:
  - Một cơ chế quyền cho lõi và module.
  - Lớp lệnh, Lớp truy vấn chỉ hỏi "có khoá không", không biết vai trò hay kit.
  - Thêm khoá mới chỉ là khai báo.
- Khó hơn:
  - Chuẩn manifest có thêm trường `grant`. Ghi vào `module-manifest.md` khi dựng `packages/sdk` (C02).
  - Middleware phải tính quyền mỗi request; có test chứng minh không cache.
- Việc phải làm: xem `docs/architecture/epics/C01.md`, mục S07 (và phần quyền trong S03, S04, S06).

## Khi nào xem lại

- Mở vai trò tuỳ chỉnh (N27): chuyển "vai trò → tập khoá" từ kit sang dữ liệu của workspace (phương án B3). `owner_only` vẫn giữ nghĩa "không cấp cho vai trò nào ngoài Chủ".
- Số khoá khai báo > 500, hoặc tính quyền > 5 ms mỗi request: cache tập khoá theo (workspace, vai trò, phiên bản cấu hình cài đặt).
- Có module của bên thứ ba (N26): xem lại ai được khai `owner_only`, và có cần duyệt riêng không.
