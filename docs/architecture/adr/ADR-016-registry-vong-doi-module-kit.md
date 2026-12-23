# ADR-016 · Registry lõi và vòng đời module, kit trong C02

Trạng thái: **đã duyệt** · người dùng · 28/10/2026 (PR #58). Chưa áp dụng vào sản phẩm; triển khai qua các story C02.
Ngày: 2026-10-28
Liên quan: [ADR-005](ADR-005-manifest-module-kit.md) §1–6, [ADR-015](ADR-015-khoa-quyen-loi.md) §1–5, [ADR-014](ADR-014-thao-tac-ngoai-workspace.md) §1–4, [PDR-004](../../product/decisions/PDR-004-xay-loi-truoc.md), luật kiến trúc 1–4 trong `CLAUDE.md`.

> **Ghi chú tự host (23/12/2026, #168).** Các phần giao cho C14 (§5 chuyển đổi major và kiểm workspace trước traffic, §6 role `kitbase_registry`, "Khi nào xem lại" về staging/pipeline/rolling deploy) được trả lời ở ADR-023 §5 (đã duyệt 23/12/2026): không có staging hay pipeline ở bản tự host, **không tạo `kitbase_registry`**, chặn đổi major module từ `v0.5.0` cho tới khi có ADR chuyển đổi, kiểm workspace chạy trước khi nâng và trước khi mở lại. Các quyết định khác của ADR này giữ nguyên.

## Bối cảnh

Spec C02 đã duyệt và merge tại [PR #57](https://github.com/ducleo0/kitbase/pull/57): [brief](../../product/epics/C02-module-kit/brief.md), [stories](../../product/epics/C02-module-kit/stories.md), **8 story: S01–S07 và S10**. [Review](https://github.com/ducleo0/kitbase/pull/57#issuecomment-6471561917) yêu cầu giải quyết gộp Q1/Q3–Q7 trước khi tạo issue; người dùng duyệt phạm vi spec tại [comment duyệt](https://github.com/ducleo0/kitbase/pull/57#issuecomment-6473646770).

ADR-005 còn ví dụ Bán lẻ, `customers` luôn được cài và cài kit tạo luật/site ngay. PDR-004 đã chọn lõi trước, module Liên hệ/Công việc và kit “Khởi đầu” ở C06. C02 cần chứng minh cơ chế bằng fixture trung lập, không phụ thuộc C04/C05/C06.

Đối chiếu code tại `origin/main` SHA `d3f8ef04c02441addf80504dae57ce9a157ed836`:

- `packages/platform/identity/permissions.ts` chứa cả `identity.*` và `commands.view_history`; quyền sau có `grant: kit`, không được đổi thành quyền mọi thành viên khi đưa vào registry.
- `packages/sdk/src/permission.ts` đã kiểm namespace, `all_members`, danh sách `account` cố định và mọi lệnh identity cấm agent. `packages/platform/query/index.ts` đã có `defineQuery`; C02 dùng lại hai hợp đồng này.
- `apps/api/src/index.ts` ghép `workspaceCommands` vào `CommandBus`. `packages/platform/command/index.ts` kiểm nguồn, quyền, agent, lệnh lồng và nhật ký; chưa có gate active theo module. Không thể coi mọi namespace lệnh là module phải cài trước khi tạo workspace.
- Database đang tách `kitbase_owner` (migration), `kitbase_app` (nghiệp vụ workspace), `kitbase_sys` (danh sách tác vụ hệ thống hẹp). Cấp quyền ghi registry toàn nền tảng cho API hoặc dùng `withSystem` tuỳ ý sẽ mở rộng ranh giới này.

## Các phương án

| Vấn đề | Phương án | Lợi ích | Chi phí / đổi sau này |
|---|---|---|---|
| Lõi hiện có | Đổi identity và bộ máy command thành module cài/gỡ thông thường | Một đường cài | Tạo vòng phụ thuộc để có thể cài chính bộ máy cài; có thể chặn tạo workspace. Chi phí cao |
| Lõi hiện có | **Manifest lõi tin cậy, active ngầm định từ registry, không ghi dòng theo workspace** | Kiểm chung hợp đồng, giữ nguyên C01 | Truy phiên bản qua snapshot/build thay vì bảng cài; chi phí thấp |
| Snapshot deploy | API tự đồng bộ bằng quyền hệ thống | Ít bước deploy | Mọi instance có quyền ghi toàn nền tảng; khó kiểm soát ngoại lệ |
| Snapshot deploy | **Ghi sau migration trong `pnpm db:migrate`, dùng kết nối migration hiện có** | Không thêm role/credential hay pipeline mới ở C02 | Kết nối owner có quyền rộng; chỉ dùng trong migration, C14 xem lại việc tách role |
| Kit | Nhiều kit và hợp nhất tự động ngay | Linh hoạt | Cần chính sách xung đột chưa có nhu cầu; chi phí cao |
| Kit | **Một kit/workspace, snapshot cài bất biến, code tương thích theo semver, preset chưa chạy** | Đủ kiểm C02, nâng minor/patch không kẹt deploy | Chưa chuyển/nâng kit hoặc major module; muốn mở rộng phải có ADR |

## Quyết định

Có hiệu lực từ ngày duyệt 28/10/2026: thay phần liên quan của ADR-005 §3–5 và bổ sung §1/§2/§6; làm rõ ADR-015 §3 về tập module/kit đã cài và việc đọc trạng thái hiện tại. Các quyết định A1/B1/C3/D2/E1, ngoại lệ account của ADR-014 và quy tắc cấp quyền của ADR-015 được giữ.

### 1. Phạm vi và ranh giới hợp đồng

- Lõi không chứa tên hay nhánh xử lý cho ngành. Các ví dụ `orders`, `retail`, `customers` trong ADR-005/module-manifest chỉ minh hoạ, không phải danh sách module phải xây hoặc đánh dấu core. Liên hệ/Công việc là C06, không mặc nhiên `core: true` vì là module dùng chung.
- C02 chỉ thực hiện S01–S07 và S10. Thực thi seed và màn quản lý chuyển sang phạm vi C06 được người dùng duyệt; C02 nghiệm thu bằng API/test, không thêm story hoặc thiết kế UX.
- Điểm ghép ứng dụng truyền tập manifest vào registry; platform không import module/kit cụ thể. Registry kiểm toàn bộ tập trước khi phục vụ, từ chối thiếu/vòng phụ thuộc, tên trùng, phiên bản không khớp; không đăng ký dở dang.
- Hợp đồng module gồm lệnh, sự kiện, truy vấn công khai. Lệnh lồng gọi bằng tên qua `ctx.execute`, không import handler nội bộ. Ghi outbox trong cùng transaction C03; không cần consumer C04 để hoàn tất cài/gỡ, tính quyền hay gate. Truy vấn chỉ cần cổng kiểm tối thiểu trên `defineQuery`, không dựng bộ truy vấn/admin C05.
- Migration mọi module chạy lúc deploy; cài/gỡ không chạy DDL. Bảng nghiệp vụ vẫn có `workspace_id`, RLS, guard ghi qua lệnh và audit theo C03-S02. Fixture chỉ nằm trong test và không xuất hiện trong danh mục sản phẩm.

### 2. Identity, command và nguồn quyền lõi (Q4, chính sách Q2)

Registry biểu diễn ba manifest nền tảng tin cậy, `core: true`, có phiên bản:

| ID registry | Sở hữu khai báo | Gate trạng thái cài |
|---|---|---|
| `identity` | Các quyền/lệnh/truy vấn/sự kiện identity hiện có, gồm đúng ngoại lệ `account` của ADR-014 | Luôn khả dụng, vẫn kiểm xác thực, thành viên và quyền hiện hành |
| `commands` | Các hợp đồng công khai lịch sử/hoàn tác của `packages/platform/command`, quyền `commands.view_history` | Luôn khả dụng, vẫn giữ quyền và điều kiện C03 |
| `platform` | Registry và hợp đồng cài/gỡ, sự kiện vòng đời; quyền mới `platform.manage_modules` có `grant: owner_only` | Luôn khả dụng; lệnh kiểm `actor.permissions` |

`command` vẫn là bộ máy thực thi trong `packages/platform/command`, không trở thành module ngành hay module phải được cài mới gọi được `CommandBus`. ID `commands` khớp namespace hợp đồng đang có. Không đổi URL, tên thao tác, dữ liệu vào/ra hoặc di chuyển bảng chỉ để khớp tên registry. Các endpoint lịch sử hiện có được mô tả bằng adapter hợp đồng, không tạo đường thực thi hoặc bộ kiểm quyền thứ hai. Bảng hạ tầng command vẫn thuộc schema `platform`; đây là ánh xạ lõi có danh sách tường minh, không phải ngoại lệ namespace cho module thường.

- Chỉ điểm ghép nền tảng sở hữu các manifest này được quyền đánh dấu nguồn `platform: true` cho validator. Module/kit đầu vào không được tự nhận nguồn tin cậy; `core: true` đơn thuần không cấp `all_members` hoặc `account`. Module core trung lập trong fixture dùng nguồn test riêng, không đưa vào đăng ký production.
- `corePermissions` là facade tương thích tổng hợp các khai báo chuẩn của `identity` và `commands` (thêm `platform` khi C02 triển khai), không phải bản sao quyền thứ hai. Chia khai báo theo namespace trước khi gọi `validatePermissionManifest`; không đưa nguyên mảng chứa `commands.*` vào manifest `identity`. Dùng cùng object/schema lệnh/truy vấn đang chạy để tránh drift.
- Giữ nguyên `identity.*`, `commands.view_history`, `grant`, nguồn, visibility và chính sách agent. Giữ đúng hai lệnh `identity.create_workspace`, `identity.accept_invitation` và một truy vấn `identity.get_account_overview` có quyền `account`; không mở rộng danh sách. Lối vào riêng của C01 vẫn hoạt động trước khi workspace có trạng thái cài.
- Mọi lệnh identity vẫn `agent: forbidden`. Các lệnh C02 có `agent: propose`: agent chỉ tạo bản nháp trong quyền người dùng, không duyệt/apply. Khoá `platform.manage_modules` không cấp được cho staff qua kit và không dùng kiểm `role === owner` trong lệnh.
- Lõi active ngầm định từ manifest `core: true` có nguồn nền tảng tin cậy, cho mọi workspace mới/đã có. **Không tạo dòng `module_install` cho core**, không thêm provisioning, actor bootstrap hay backfill; không sửa `identity.create_workspace` để ghi metadata lõi. Gỡ core bị từ chối; yêu cầu cài core chỉ trả trạng thái luôn khả dụng, không chọn phiên bản hoặc ghi dòng/sự kiện.
- Core chạy bản đi cùng release nền tảng. Phiên bản/hash lõi truy qua snapshot và build SHA/digest ở §5, không suy từ workspace. Luồng account vẫn hoạt động khi chưa có workspace; đổi minor/patch lõi theo kiểm tương thích chung, đổi major cần kế hoạch chuyển đổi được duyệt riêng. Không biến việc truy vết lõi thành đường ghi nghiệp vụ mới.

### 3. Một kit, cạnh tranh và cấu hình (Q1, Q7)

- `platform.kit_install` có duy nhất một dòng trên mỗi `workspace_id`; `platform.module_install` duy nhất `(workspace_id, module_id)` cho module thường. Mỗi dòng ghi phiên bản đã cài và tham chiếu snapshot bất biến để truy vết/cấu hình; **không ghim code chạy theo đúng version/hash**. Dependency range được giải thành phiên bản cụ thể khi lập kế hoạch và kiểm lại với code tương thích hiện tại; không lưu range thay phiên bản đã giải.
- Cài kit cùng ID/phiên bản là no-op, không ghi lại cấu hình, quyền hay phát sự kiện; kit khác hoặc phiên bản khác bị từ chối. Gỡ một module không xoá slot kit. Cài lại kit không tự bật lại module đã chủ động tắt; kích hoạt lại dùng lệnh cài module riêng. Chuyển/nâng/hạ/gỡ cả kit ngoài C02.
- Các lệnh vòng đời khoá cùng dòng workspace trước khi đọc/đổi trạng thái cài; xử lý theo thứ tự khoá ổn định, cùng transaction C03. Unique constraint là lớp bảo vệ cuối. Hai yêu cầu cài kit khác nhau không thể cùng thành công; bên chạy sau đọc trạng thái đã commit và bị từ chối, không ghi đè. Áp dụng cơ chế retry transaction hiện có, không phát sinh hạ tầng khoá mới.
- Hiệu lực cấu hình: mặc định module trong snapshot đã cài → cấu hình kit trong snapshot đã cài → overlay workspace. Ghép object theo khoá đệ quy; scalar, array và `null` thay nguyên giá trị, không nối array; không có khoá thì kế thừa. Schema quyết định nơi cho phép `null`. Deploy minor/patch không tự thay mặc định/config/quyền kit của workspace; code mới phải đọc được config cũ. Đọc không ghi ngược; C02 không tạo màn sửa overlay và cài kit không ghi đè overlay đã có.
- Quyền không được tính bằng phép ghép config. Mỗi request tính theo ADR-015 từ quyền lõi + quyền module đang active và `roles.staff` của kit đã cài, lọc theo module active. Chính sách `owner_only`/`all_members` giữ nguyên. C02 đọc trạng thái DB hiện tại, không dùng cache cần sự kiện C04 để hết hạn.

### 4. Preset và seed chưa có bộ chạy (Q3)

Kit vẫn phải thuần dữ liệu, qua kiểm JSON, schema và tham chiếu công khai, kể cả seed và đồ thị tự động hoá. Có khai báo hợp lệ không có nghĩa bộ chạy đã tồn tại.

- Cài kit lưu tham chiếu snapshot kit, cấu hình theo module và `roles.staff` trong transaction C03. Các preset automations/storefront/onboarding/agent/seed đọc từ snapshot đúng phiên bản qua API có quyền; không sao chép thành dòng luật, site hoặc phiên onboarding, không tạo việc nền.
- Bản nháp và kết quả đọc phân biệt phần đã áp dụng (module, config, quyền) và preset **chưa thực thi/chưa có bộ chạy**. Không quảng bá preset là tính năng đã kích hoạt. Metadata component/handler không được biến thành code trong DB.
- Kit có khai báo seed vẫn cài được nếu không yêu cầu chạy seed. Request yêu cầu thực thi seed bị từ chối ở cả dry-run/apply **trước mọi thay đổi**; không gọi lệnh seed, không ghi trạng thái cài. C06 phải có spec/ADR bổ sung khi cần để thực thi seed qua lệnh nội bộ, có lựa chọn và duyệt, không gọi dịch vụ ngoài.
- C09/C11/C12/C08 nhận preset qua hợp đồng công khai khi được triển khai; tự chịu trách nhiệm lệnh áp dụng và quyền của chúng. Không thêm đường ghi tạm từ installer, không chờ subscriber hoàn tất cài.

### 5. Snapshot, hash và liên kết bản deploy (Q5, Q7)

Hai loại hash phục vụ hai việc khác nhau:

| Giá trị | Nội dung chuẩn hoá | Dùng cho |
|---|---|---|
| `contract_hash` | Tên và JSON Schema vào/ra của lệnh/truy vấn, sự kiện kèm phiên bản, khai báo quyền kể cả `grant`, quyền/nguồn/visibility/agent/risk của thao tác | CI phát hiện thay đổi hợp đồng, semver/changelog theo ADR-005 §4 |
| `manifest_hash` | Toàn bộ snapshot JSON, gồm phiên bản, phụ thuộc, cấu hình mặc định và metadata/preset | Chống ghi đè cùng ID/phiên bản, đối chiếu snapshot với artifact; không là điều kiện tương thích runtime/độ mới bản nháp |

- Chuyển schema thực thi thành JSON Schema có biểu diễn xác định; sắp khoá object, giữ thứ tự array có ý nghĩa, chuẩn hoá tập không có thứ tự trước khi SHA-256. Không hash mã nguồn hàm, đường dẫn tuyệt đối, timestamp hay thứ tự nạp module; không dùng `JSON.stringify` trực tiếp lên manifest chứa hàm. Không biểu diễn được schema thì từ chối đăng ký, không âm thầm bỏ schema khỏi hash.
- CI áp dụng semver/changelog trên phần thay đổi: bỏ/đổi kiểu hợp đồng hoặc đổi chính sách quyền/nguồn/visibility/agent theo cách không tương thích cần major; thêm hợp đồng tương thích cần ít nhất minor. Minor/patch phải giữ hợp đồng và config cũ dùng được, kể cả schema cấu hình, dependency và hành vi đã cam kết; kiểm hồi quy với các snapshot đã đăng ký cùng major, không chỉ hash hoặc diff so nhánh gốc. Thay metadata snapshot không đổi hợp đồng vẫn phải tăng phiên bản khi snapshot đổi, nhưng không tự bị kết luận là phá hợp đồng.
- Snapshot giữ metadata công khai, schema dữ liệu, dependency, khai báo quyền/thao tác/sự kiện, config, preset và định danh tham chiếu code ổn định. Không chứa hàm, closure, component thực thi, secret, dữ liệu/overlay hay quyền riêng của workspace. Kit giữ nguyên dữ liệu JSON đã kiểm. JSON dùng để tra cứu, không tải/thực thi code từ DB.
- Code chạy được cung cấp bởi artifact deploy: danh sách `(id, version, manifest_hash, contract_hash)` đi kèm build SHA/digest. Bước đăng ký ghi nguồn build đầu tiên tạo snapshot; các lần deploy lại ghi build hiện tại và danh sách hash trong bằng chứng deploy, không sửa snapshot để đổi nguồn build. Handler nội bộ thay mà snapshot không đổi không gây thay đổi hợp đồng giả.
- `module_version` và `kit_version` có unique/PK `(id, version)`; cùng ID/phiên bản cùng snapshot là no-op, khác snapshot làm thất bại toàn bộ lần đăng ký, buộc tăng phiên bản phù hợp. Snapshot cũ giữ lại; trạng thái cài và nhật ký truy được phiên bản/hash, không dùng nhãn “latest”.
- Mỗi build chỉ có **một bản code cho mỗi module** theo E1 của ADR-005. Code phục vụ một bản đã cài khi cùng ID, cùng major, phiên bản code ≥ phiên bản đã cài và CI đã chứng minh tương thích như trên; dependency range cũng phải chấp nhận code hiện tại. `contract_hash` có thể đổi khi thêm hợp đồng minor tương thích, không bắt buộc bằng hash cũ để module active. Ví dụ workspace cài `x@1.0.0`, deploy `x@1.0.1` sửa lỗi hoặc đổi mặc định vẫn chạy; không giữ code 1.0.0 song song. Đổi `manifest_hash` đơn thuần không chặn phục vụ.
- C02 **không cập nhật số phiên bản đã cài** khi deploy: dòng `module_install`, snapshot config và kit giữ nguyên để truy vết. API/nhật ký phân biệt bản đã cài với bản code/build đang thực thi. Cài lại dòng đã có dùng cùng phiên bản đã ghi để bật lại, không ngầm ghi phiên bản code mới. Khi cần thay phiên bản/config đã ghi, kể cả cùng major, phải có chức năng chuyển đổi qua C03 được duyệt riêng; C02 chưa cung cấp chức năng này. Kit là dữ liệu, luôn đọc snapshot đã cài, không tự lấy kit mới trong build.
- Bản nháp giữ major/`contract_hash` của hợp đồng thực thi, kế hoạch với các snapshot đích cụ thể, dấu vân tay trạng thái cài/config/quyền liên quan. Apply tính lại qua C03: major hoặc `contract_hash` đổi, kế hoạch/config/quyền đổi thì cần bản nháp mới. Handler minor/patch tương thích có thể thực thi bản nháp cũ nếu các giá trị này giữ nguyên; không so `manifest_hash` toàn manifest làm điều kiện freshness. Snapshot đích vẫn phải tồn tại và hợp lệ, không tự đổi đích sang bản mới khi duyệt.
- C02 kiểm lúc khởi động, chỉ đọc hai bảng snapshot toàn nền tảng: snapshot của tập manifest trong build phải có và khớp hash; code cho mỗi module đã đăng ký phải có và cùng major. Kiểm này bảo thủ trên lịch sử snapshot về major, không quét workspace, không thêm purpose hệ thống. Thiếu code hoặc đổi major chưa có kế hoạch chuyển đổi thì startup không ready; minor/patch tương thích không bị chặn. Kiểm này chưa chứng minh mọi workspace dùng được một bản rollback: gate vẫn phải kiểm code ≥ phiên bản đã cài. Nếu lỗi tương thích được phát hiện lúc chạy, gate từ chối trước handler, API vẫn trả bản đã cài và lý do, không xoá dữ liệu hay tự disable. C14 sẽ thiết kế chuyển đổi major/thu hồi snapshot và kiểm chính xác tập workspace đang dùng trước traffic; C02 chưa hỗ trợ rolling deploy.

### 6. Ngoại lệ Lớp lệnh cho metadata deploy toàn nền tảng (Q5)

**Ngoại lệ đã duyệt của luật kiến trúc 1–3 chỉ gồm đăng ký snapshot vào `platform.module_version` và `platform.kit_version`.** Đây là metadata code phát hành dùng chung, không là dữ liệu nghiệp vụ của workspace: không thêm `workspace_id`, không giả actor/workspace để gọi lệnh. Không đăng ký hai bảng này là bảng nghiệp vụ C03; không tạo audit/outbox theo workspace cho thao tác deploy. Bằng chứng là snapshot bất biến và log/bằng chứng deploy gồm người khởi chạy, build, hash, thời điểm và kết quả, không có dữ liệu cá nhân.

| Chủ thể / role | Quyền và thời điểm |
|---|---|
| `pnpm db:migrate` / kết nối migration `kitbase_owner` hiện có | Chạy migration xong, kiểm toàn tập manifest rồi dùng **transaction riêng** thêm snapshot của cả tập. Thực hiện cả khi không có SQL migration mới; PK dùng ID/semver. Không dùng kết nối này trong API/worker/agent |
| API/worker nghiệp vụ / `kitbase_app` | Chỉ `SELECT` hai bảng snapshot; các bảng trạng thái/config theo workspace vẫn DML qua C03, RLS và guard |
| `kitbase_sys`, `PUBLIC` và client/agent | Không có quyền ghi snapshot; `kitbase_sys` không được cấp thêm quyền vì C02 |

- C02 dùng quyền quản trị đã cần cho migration, không thêm role đăng nhập `kitbase_registry`, credential hay chương trình đăng ký release riêng. Đường ghi chỉ nằm trong bước `pnpm db:migrate` chạy trước khởi động ứng dụng; đóng kết nối khi xong. Runtime không giữ credential migration. C14 đánh giá tách role chỉ `SELECT/INSERT` cho hai bảng khi có pipeline deploy/staging.
- Không mở rộng `withSystem` hay `system-tables.ts`. Snapshot là bất biến theo `(id, version)`: chỉ thêm, cùng nội dung là no-op; khác nội dung làm thất bại/rollback toàn transaction đăng ký và trả mã thoát lỗi, kể cả hai lần migrate cạnh tranh. Ràng buộc DB chặn `UPDATE/DELETE/TRUNCATE` ở đường vận hành thông thường, cả kết nối migration; quyền owner làm DDL không biến thành API sửa snapshot. Không chỉ `ON CONFLICT DO NOTHING` rồi bỏ qua. SQL migration đã commit không bị giả vờ rollback khi transaction snapshot lỗi; không khởi động app và chạy lại bước migrate an toàn.
- Không tự đồng bộ snapshot từ mỗi instance lúc startup. Startup chỉ so code/artifact với snapshot; thiếu/lệch thì chưa sẵn sàng phục vụ, không tự ghi bằng role runtime. Snapshot đã commit của deploy không mở traffic có thể giữ để truy vết, không có nghĩa workspace đã cài.
- Ngoại lệ không bao gồm `module_install`, `kit_install`, overlay, quyền staff hoặc preset riêng của workspace. Những ghi đó vẫn phải dùng C03; không bỏ RLS/guard, không chuyển sang bảng toàn cục để né Lớp lệnh. Không có ghi bootstrap core ở C02. Thêm bảng toàn nền tảng hoặc mở rộng quyền cần ADR mới.

### 7. Gate active, vòng đời và inverse (Q4, Q6)

- Module thường chỉ chạy khi active **ở đúng workspace, có code cùng major và phiên bản không thấp hơn bản đã cài, hợp đồng tương thích theo §5**. Gate không đòi `manifest_hash` code bằng snapshot đã cài; major/`contract_hash` phục vụ kiểm hợp đồng và độ mới bản nháp như §5. Gate ở cổng thực thi lệnh/truy vấn trước handler, cả chạy thử, apply, duyệt lại bản nháp, undo và lệnh lồng; không chỉ ẩn danh mục khả năng. Lệnh `public` của module thường vẫn chịu gate; quyền `account` chỉ ở identity lõi theo danh sách đã duyệt.
- Danh mục khả năng có thể loại module disabled ngay, nhưng registry hợp đồng vẫn giữ metadata để tra lịch sử và cài lại. Lệnh lifecycle của `platform` luôn có thể cài lại module disabled. Không lọc mất chính hợp đồng cần cho việc lập kế hoạch cài.
- Cài kit/module được phép lập kế hoạch cho tập đích chưa active; installer chỉ đổi metadata vòng đời, không có quyền gọi handler nghiệp vụ của module chưa active. Các lệnh nghiệp vụ trong cùng lô chỉ được chạy khi trạng thái transactional đã active; lỗi bất kỳ rollback cả lô. Không cấp cờ bypass gate cho client/agent.
- Apply và disable phải tuần tự theo workspace: giữ khoá workspace nói ở §3 tới commit, rồi kiểm quyền/trạng thái trong transaction đó. Truy vấn kiểm gate và đọc dữ liệu trong cùng transaction/snapshot; truy vấn đã bắt đầu trước khi disable commit có thể hoàn tất, truy vấn bắt đầu sau commit bị chặn. Không có khe giữa kiểm active và handler để bản nháp cũ ghi sau khi disable.
- Có thể đọc trạng thái cài một lần mỗi transaction, dùng chung cho tính quyền và gate của nhiều lệnh/truy vấn; không thêm truy vấn cho từng handler/lệnh lồng. Sau lifecycle write trong cùng transaction phải cập nhật hoặc xoá bản đọc này trước gate tiếp theo. Không cache xuyên transaction. S06 đo mục tiêu tối đa một truy vấn trạng thái cài/transaction khi không có lifecycle write, ghi số truy vấn và chênh lệch p95 thời gian có/không gate trên cùng fixture, đồng thời kiểm disable có hiệu lực với transaction mới.
- Gỡ module còn active phụ thuộc trực tiếp/gián tiếp bị chặn, trả danh sách; không gỡ dây chuyền. Không gỡ core. Gỡ giữ nguyên bảng, ID, dữ liệu, config và overlay; cài lại cùng phiên bản khôi phục dữ liệu, quyền staff tính lại theo chính sách hiện tại.
- Lệnh cài/gỡ/kit kiểm `platform.manage_modules` hiện tại khi preview và approve; dùng idempotency của C03. No-op không phát lại sự kiện hay seed; lỗi giữa chừng rollback trạng thái, config, quyền, nhật ký thay đổi và outbox trong transaction nghiệp vụ.

| Lệnh / thay đổi | Inverse hoặc lý do |
|---|---|
| `platform.install_module` từ chưa cài/disabled | Inverse là disable qua hợp đồng gỡ; chỉ khi còn đúng phiên bản/trạng thái đã ghi, không core và không có dependent active. Không xoá dữ liệu; kiểm xung đột C03, không tự gỡ module khác |
| `platform.uninstall_module` | Inverse là kích hoạt lại đúng phiên bản qua hợp đồng cài, khi code và phụ thuộc còn hợp lệ; không khôi phục quyền staff đã bị thay đổi sau đó |
| Cài module có nhiều phụ thuộc | Nhật ký ghi chính xác dòng nào được bật; inverse xử lý ngược thứ tự phụ thuộc trong một lô, chỉ đảo những dòng do lần cài đó đổi. Nếu xung đột/dependent mới thì từ chối toàn bộ inverse, không đảo module vốn active trước đó |
| `platform.install_kit` | `inverse: none` kèm lý do C02 chưa hỗ trợ gỡ/chuyển kit hoặc hoàn tác config/quyền trọn gói; ghi rõ ngay trong bản nháp. Rollback khi apply lỗi vẫn bắt buộc, khác hoàn tác một lần cài đã commit |

## Hệ quả và bằng chứng cần khi triển khai

Người dùng duyệt một cổng kiến trúc chung thay vì sáu quyết định rải rác; C02 vẫn chỉ 8 story. Lõi sẵn có được kiểm chung với module mà không cần kit ngành; cần adapter metadata lõi và bổ sung đăng ký snapshot sau migration hiện có, không có provisioning theo workspace hay hạ tầng deploy mới. Minor/patch tương thích không buộc giữ nhiều bản code hoặc nâng từng workspace; đổi major vẫn cần kế hoạch chuyển đổi. Không có màn mới để duyệt trong C02.

Các kiểm chứng sau thuộc PR triển khai, **chưa được thực hiện bởi PR tài liệu này**:

- S01/S02/S10: validator chung nhận khai báo lõi/fixture hợp lệ; chặn giả nguồn nền tảng, namespace/account/agent/quyền sai; snapshot/hash xác định, schema không hỗ trợ bị từ chối; semver/changelog và import qua contract được kiểm.
- S03/S04: kiểm role DB thật; migrate đăng ký snapshot ngay cả khi không có SQL mới, lặp cùng nội dung an toàn; snapshot trùng khác nội dung bị chặn kể cả cạnh tranh và rollback toàn tập đăng ký; chặn sửa/xoá/truncate snapshot; app/sys không ghi được hai bảng. RLS/guard/audit cho mọi bảng nghiệp vụ, metadata/DB/kiểu khớp hai chiều.
- S05–S07: hai yêu cầu kit cạnh tranh chỉ một thành công; stale preview theo hợp đồng/kế hoạch/quyền bị từ chối; rollback lỗi giữa lô; disable cạnh tranh với apply/lệnh lồng/undo; query sau disable bị chặn, workspace khác vẫn dùng được; no-op không lặp sự kiện; inverse đúng phần thay đổi và chặn xung đột. S06 có bằng chứng số truy vấn/p95 của gate và vô hiệu bản đọc khi lifecycle write.
- C01: toàn bộ test hiện có đạt **nguyên trạng**, gồm account, workspace mới/đã có, thành viên/quyền/lời mời; không sửa/nới kỳ vọng. Không có dòng core vẫn chạy, không tạo dòng sau tạo workspace hoặc startup; cài/gỡ core không phát sinh provisioning.
- Nâng code 1.0.0 → 1.0.1 hoặc 1.1.0 tương thích: workspace đang cài 1.0.0 tiếp tục chạy, version/config đã ghi không đổi; bản nháp còn mới qua patch cùng `contract_hash`, cần làm mới khi hợp đồng đổi. Startup từ chối thiếu code/snapshot hoặc major chưa có chuyển đổi; gate từ chối code thấp hơn bản đã cài. Preset tra đúng snapshot, preview nói rõ chưa chạy; yêu cầu seed bị từ chối không để lại ghi nghiệp vụ.
- Fixture nghiệm thu trọn vòng đăng ký → cài → dùng trong quyền → gỡ → bị chặn → cài lại giữ dữ liệu; không cần C04/C05/C06 và không đăng ký fixture ở production.

## Nội dung người dùng đã duyệt (28/10/2026)

1. Giới hạn một kit/workspace, không nâng/chuyển/gỡ kit; cùng phiên bản là no-op kể cả khi đã tắt một module.
2. Ba manifest lõi active ngầm định, không ghi `module_install` theo workspace, và phạm vi gate §2/§7; bảo toàn mọi hành vi C01, không mặc định module Liên hệ là core.
3. Ngoại lệ hai bảng snapshot ngoài Lớp lệnh, ghi bằng kết nối migration sau migration và quyền DB ở §6; không áp ngoại lệ cho dữ liệu workspace, chưa thêm role deploy.
4. Lưu preset chưa chạy, seed/màn quản lý chuyển C06; cài kit không có inverse trọn gói; code tương thích cùng major theo §5, không tự đổi version/config đã cài, chưa làm nâng cấp/overlay editor trong C02.

Giả định: CI kiểm tương thích cùng major với các snapshot đã đăng ký; một build chỉ có một bản code cho mỗi module. C02 dùng quy trình local migrate → khởi động, chưa giả định có staging hoặc pipeline deploy. Không còn câu hỏi kỹ thuật giao Dev tự chốt trong Q1/Q3–Q7; người dùng đã duyệt cả bốn mục trên. Issue story C02 tạo sau khi PR này merge; PR này không áp dụng sản phẩm.

## Khi nào xem lại

- Cần nhiều kit, đổi/nâng/hạ/gỡ kit, thay số phiên bản/config đã cài hoặc chuyển major module.
- C14 dựng staging/pipeline deploy: thiết kế role `kitbase_registry` chỉ thêm snapshot và credential riêng, kiểm tương thích toàn workspace trước traffic dưới RLS, thu hồi lịch sử snapshot và chuyển đổi major, phối hợp hai artifact trong rolling deploy. Chưa coi các cơ chế này là hạ tầng sẵn có của C02.
- C06 bắt đầu thực thi seed/màn quản lý; C04/C05/C08/C09/C11/C12 thêm bộ chạy tiêu thụ metadata/preset.
- Muốn mở rộng core/account, thêm bảng toàn cục/quyền deploy hoặc có module bên thứ ba.
- Khoá tuần tự theo workspace gây chờ vượt mục tiêu hiệu năng đo được; khi đó thiết kế khoá nhỏ hơn bằng ADR, không tự bỏ gate trong lệnh lồng.
