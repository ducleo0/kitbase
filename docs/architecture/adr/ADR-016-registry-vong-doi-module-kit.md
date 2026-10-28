# ADR-016 · Registry lõi và vòng đời module, kit trong C02

Trạng thái: **đề xuất — chờ người dùng duyệt, chưa áp dụng vào sản phẩm**
Ngày: 2026-10-28
Liên quan: [ADR-005](ADR-005-manifest-module-kit.md) §1–6, [ADR-015](ADR-015-khoa-quyen-loi.md) §1–5, [ADR-014](ADR-014-thao-tac-ngoai-workspace.md) §1–4, [PDR-004](../../product/decisions/PDR-004-xay-loi-truoc.md), luật kiến trúc 1–4 trong `CLAUDE.md`.

## Bối cảnh

Spec C02 tại [PR #57](https://github.com/ducleo0/kitbase/pull/57), SHA `d8db486e8d26ac2fa188e9ddd544777087ddfd5f`, còn **8 story: S01–S07 và S10**. [Review](https://github.com/ducleo0/kitbase/pull/57#issuecomment-6471561917) yêu cầu giải quyết gộp Q1/Q3–Q7 trước khi tạo issue. Spec và ADR này đều đang chờ duyệt; việc lập ADR không phải duyệt phạm vi thay người dùng.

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
| Lõi hiện có | **Manifest lõi được đăng ký tin cậy, luôn khả dụng; trạng thái được ghi qua C03** | Kiểm chung hợp đồng, giữ C01 | Cần phân biệt nguồn đăng ký lõi và trạng thái cài; chi phí thấp |
| Snapshot deploy | API tự đồng bộ bằng quyền hệ thống | Ít bước deploy | Mọi instance có quyền ghi toàn nền tảng; khó kiểm soát ngoại lệ |
| Snapshot deploy | **Bước đăng ký riêng trong deploy với role chỉ thêm snapshot** | Quyền hẹp, không sửa dữ liệu workspace | Thêm bước deploy; chi phí thấp |
| Kit | Nhiều kit và hợp nhất tự động ngay | Linh hoạt | Cần chính sách xung đột chưa có nhu cầu; chi phí cao |
| Kit | **Một kit/workspace, phiên bản ghim, preset chưa chạy được công bố rõ** | Đủ kiểm C02, không kéo epic sau vào | Chưa chuyển/nâng kit; muốn mở rộng phải có ADR |

## Quyết định đề xuất

Phần này chỉ có hiệu lực **sau khi người dùng duyệt ADR**. Khi đó thay phần liên quan của ADR-005 §3–5 và bổ sung §1/§2/§6; làm rõ ADR-015 §3 về tập module/kit đã cài và việc đọc trạng thái hiện tại. Các quyết định A1/B1/C3/D2/E1, ngoại lệ account của ADR-014 và quy tắc cấp quyền của ADR-015 được giữ.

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
- Bản ghi `module_install` của core dùng để truy vết, không là điều kiện mở khoá lõi. Thiếu dòng core không được chặn đăng nhập, xem workspace, nhận lời mời hay quyền lõi C01. Gỡ core luôn bị từ chối; không cho yêu cầu cài tự chọn phiên bản core.
- Workspace mới: lệnh tạo workspace gọi hợp đồng nội bộ provisioning core qua `ctx.execute` trong **cùng transaction C03** sau khi tạo workspace/thành viên. Không thêm quyền `account`; quyền kế thừa từ lệnh cha theo C03, không mở provisioning thành API công khai. Chạy thử rollback cả dòng core; retry không nhân bản dòng/sự kiện.
- Workspace đã có: bước chuyển đổi C02 chạy provisioning core theo từng workspace bằng lô C03, actor hệ thống định danh `registry.core-bootstrap`, kết nối `kitbase_app`/`withWorkspace`, khoá chống trùng và nhật ký/outbox. Lệnh nội bộ chỉ cho actor bootstrap do mã vận hành tin cậy tạo, không nhận actor từ client, không được cài module thường hoặc sửa quyền staff. Không ghi bằng migration/`kitbase_sys`, không chờ C04, không cần người dùng thao tác cài lõi. Lỗi một workspace có thể retry; không khai báo backfill hoàn tất khi còn thiếu dòng.
- Core dùng bản đi cùng release nền tảng; provisioning C02 chỉ thêm dòng còn thiếu, không âm thầm nâng dòng đã có. Nếu đổi phiên bản core cần kế hoạch chuyển đổi qua C03 được duyệt riêng trước phát hành; không biến thành chức năng nâng phiên bản C02.

### 3. Một kit, cạnh tranh và cấu hình (Q1, Q7)

- `platform.kit_install` có duy nhất một dòng trên mỗi `workspace_id`; `platform.module_install` duy nhất `(workspace_id, module_id)`. Mỗi dòng ghim phiên bản cụ thể và tham chiếu snapshot tương ứng; dependency range chỉ dùng khi lập kế hoạch, không lưu thay cho phiên bản đã giải.
- Cài kit cùng ID/phiên bản là no-op, không ghi lại cấu hình, quyền hay phát sự kiện; kit khác hoặc phiên bản khác bị từ chối. Gỡ một module không xoá slot kit. Cài lại kit không tự bật lại module đã chủ động tắt; kích hoạt lại dùng lệnh cài module riêng. Chuyển/nâng/hạ/gỡ cả kit ngoài C02.
- Các lệnh vòng đời và bootstrap khoá cùng dòng workspace trước khi đọc/đổi trạng thái cài; xử lý theo thứ tự khoá ổn định, cùng transaction C03. Unique constraint là lớp bảo vệ cuối. Hai yêu cầu cài kit khác nhau không thể cùng thành công; bên chạy sau đọc trạng thái đã commit và bị từ chối, không ghi đè. Áp dụng cơ chế retry transaction hiện có, không phát sinh hạ tầng khoá mới.
- Hiệu lực cấu hình: mặc định module → cấu hình kit → overlay workspace. Ghép object theo khoá đệ quy; scalar, array và `null` thay nguyên giá trị, không nối array; không có khoá thì kế thừa. Schema quyết định nơi cho phép `null`. Đọc không ghi ngược; C02 không tạo màn sửa overlay và cài kit không ghi đè overlay đã có.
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
| `manifest_hash` | Toàn bộ snapshot JSON, gồm phiên bản, phụ thuộc, cấu hình mặc định và metadata/preset | Chống ghi đè cùng ID/phiên bản, đối chiếu registry deploy và bản nháp |

- Chuyển schema thực thi thành JSON Schema có biểu diễn xác định; sắp khoá object, giữ thứ tự array có ý nghĩa, chuẩn hoá tập không có thứ tự trước khi SHA-256. Không hash mã nguồn hàm, đường dẫn tuyệt đối, timestamp hay thứ tự nạp module; không dùng `JSON.stringify` trực tiếp lên manifest chứa hàm. Không biểu diễn được schema thì từ chối đăng ký, không âm thầm bỏ schema khỏi hash.
- CI áp dụng semver/changelog trên phần thay đổi: bỏ/đổi kiểu hợp đồng hoặc đổi chính sách quyền/nguồn/visibility/agent theo cách không tương thích cần major; thêm hợp đồng tương thích cần ít nhất minor. Thay metadata snapshot không đổi hợp đồng vẫn phải tăng phiên bản khi snapshot đổi, nhưng không tự bị kết luận là phá hợp đồng.
- Snapshot giữ metadata công khai, schema dữ liệu, dependency, khai báo quyền/thao tác/sự kiện, config, preset và định danh tham chiếu code ổn định. Không chứa hàm, closure, component thực thi, secret, dữ liệu/overlay hay quyền riêng của workspace. Kit giữ nguyên dữ liệu JSON đã kiểm. JSON dùng để tra cứu, không tải/thực thi code từ DB.
- Code chạy được cung cấp bởi artifact deploy: danh sách `(id, version, manifest_hash, contract_hash)` đi kèm build SHA/digest. Bước đăng ký ghi nguồn build đầu tiên tạo snapshot; các lần deploy lại ghi build hiện tại và danh sách hash trong bằng chứng deploy, không sửa snapshot để đổi nguồn build. Handler nội bộ thay mà snapshot không đổi không gây thay đổi hợp đồng giả.
- `module_version` và `kit_version` có unique/PK `(id, version)`; cùng ID/phiên bản cùng snapshot là no-op, khác snapshot làm thất bại toàn bộ lần đăng ký, buộc tăng phiên bản phù hợp. Snapshot cũ giữ lại; trạng thái cài và nhật ký truy được phiên bản/hash, không dùng nhãn “latest”.
- Mọi lần xem trước ghim phiên bản/hash/kế hoạch, dấu vân tay trạng thái cài, config và quyền liên quan. Duyệt dùng C03 kiểm lại; thay đổi kế hoạch hoặc quyền yêu cầu bản nháp mới. Deploy mới không tự nâng workspace hoặc chạy bản nháp cũ bằng handler phiên bản khác.
- Trước mở traffic, deploy đối chiếu mọi phiên bản đang được workspace dùng với code trong artifact. Thiếu phiên bản/hash phù hợp thì **chặn phát hành**, giữ artifact cũ hoặc bổ sung code tương thích. Nếu phát hiện lệch khi đang chạy, cổng thực thi trả lỗi phiên bản không khả dụng trước handler; API trạng thái vẫn trả phiên bản đã ghi và lý do. Không chọn bản gần nhất, không xoá dữ liệu, không tự disabled/nâng phiên bản. C02 không cung cấp công cụ nâng cấp; muốn bỏ code còn được dùng cần quyết định chuyển đổi riêng.
- Bước kiểm tương thích tách khỏi chương trình ghi snapshot: dùng các kết nối app/sys hiện có; `kitbase_sys` chỉ liệt kê ID workspace qua quyền đọc identity đã duyệt, purpose vận hành cố định `registry.release-check`, rồi `kitbase_app` đọc trạng thái cài từng workspace bằng `withWorkspace` với actor hệ thống tin cậy. Không cấp role registry quyền đọc dữ liệu workspace, không đọc bỏ RLS hoặc cấp sys quyền trên bảng trạng thái cài. Kết quả deploy chỉ cần danh sách phiên bản/hash và tổng số workspace không tương thích, không log tên/dữ liệu workspace.
- Khi hai artifact cùng phục vụ trong lúc chuyển traffic, bản mới phải chứa cả các phiên bản có thể được bản cũ cài trong khoảng đó và các phiên bản đã ghim. Chưa công bố phiên bản chỉ bản mới có để cài cho tới khi bản cũ đã rút hết traffic. C02 không hỗ trợ cutover không tương thích bằng cách dựa vào một lần quét trước deploy; muốn bỏ phiên bản hoặc thay core đang phục vụ cần kế hoạch chuyển đổi riêng như trên.

### 6. Ngoại lệ Lớp lệnh cho metadata deploy toàn nền tảng (Q5)

**Ngoại lệ đề xuất của luật kiến trúc 1–3 chỉ gồm đăng ký snapshot vào `platform.module_version` và `platform.kit_version`.** Đây là metadata code phát hành dùng chung, không là dữ liệu nghiệp vụ của workspace: không thêm `workspace_id`, không giả actor/workspace để gọi lệnh. Không đăng ký hai bảng này là bảng nghiệp vụ C03; không tạo audit/outbox theo workspace cho thao tác deploy. Bằng chứng là snapshot bất biến và log/bằng chứng deploy gồm người khởi chạy, build, hash, thời điểm và kết quả, không có dữ liệu cá nhân.

| Chủ thể / role | Quyền và thời điểm |
|---|---|
| Migration / `kitbase_owner` | Tạo bảng, constraint, role/grant trong deploy; sở hữu bảng. Không dùng kết nối owner trong API hoặc chương trình đăng ký snapshot |
| Chương trình đăng ký release / **`kitbase_registry` mới** | Chạy một lần trước mở traffic, sau migration và kiểm toàn tập manifest; transaction chung thêm snapshot của cả tập. Chỉ `USAGE` schema `platform`, `SELECT`, `INSERT` trên đúng hai bảng; PK dùng ID/semver, không cần sequence |
| API/worker nghiệp vụ / `kitbase_app` | Chỉ `SELECT` hai bảng snapshot; các bảng trạng thái/config theo workspace vẫn DML qua C03, RLS và guard |
| `kitbase_sys`, `PUBLIC` và client/agent | Không có quyền ghi snapshot, không được nhận role đăng ký; `kitbase_sys` không được cấp thêm quyền vì C02 |

- `kitbase_registry` là role đăng nhập chỉ dùng cho bước deploy, `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`, không sở hữu bảng, không DDL, không `UPDATE/DELETE/TRUNCATE`, không quyền schema/bảng nghiệp vụ hoặc membership runtime/owner. Credential chỉ cấp cho bước đăng ký release, không truyền vào API/worker/agent. Local dùng cùng phân quyền qua cấu hình mẫu không secret.
- Không mở rộng `withSystem` hay `system-tables.ts` để phục vụ việc ghi này. Bước đăng ký dùng kết nối riêng, đóng khi xong; chạy lại an toàn và kiểm xung đột nội dung kể cả khi hai deploy cạnh tranh, không chỉ `ON CONFLICT DO NOTHING` rồi bỏ qua.
- Không tự đồng bộ snapshot từ mỗi instance lúc startup. Startup chỉ so code/artifact với snapshot; thiếu/lệch thì chưa sẵn sàng phục vụ, không tự ghi bằng role runtime. Snapshot đã commit của deploy không mở traffic có thể giữ để truy vết, không có nghĩa workspace đã cài.
- Ngoại lệ không bao gồm `module_install`, `kit_install`, overlay, quyền staff, preset riêng của workspace hoặc bootstrap core. Những ghi đó vẫn phải dùng C03; không bỏ RLS/guard, không chuyển sang bảng toàn cục để né Lớp lệnh. Thêm bảng toàn nền tảng hoặc mở rộng quyền cần ADR mới.

### 7. Gate active, vòng đời và inverse (Q4, Q6)

- Module thường chỉ chạy khi active **ở đúng workspace và đúng phiên bản/hash có code**. Gate ở cổng thực thi lệnh/truy vấn trước handler, cả chạy thử, apply, duyệt lại bản nháp, undo và lệnh lồng; không chỉ ẩn danh mục khả năng. Lệnh `public` của module thường vẫn chịu gate; quyền `account` chỉ ở identity lõi theo danh sách đã duyệt.
- Danh mục khả năng có thể loại module disabled ngay, nhưng registry hợp đồng vẫn giữ metadata để tra lịch sử và cài lại. Lệnh lifecycle của `platform` luôn có thể cài lại module disabled. Không lọc mất chính hợp đồng cần cho việc lập kế hoạch cài.
- Cài kit/module được phép lập kế hoạch cho tập đích chưa active; installer chỉ đổi metadata vòng đời, không có quyền gọi handler nghiệp vụ của module chưa active. Các lệnh nghiệp vụ trong cùng lô chỉ được chạy khi trạng thái transactional đã active; lỗi bất kỳ rollback cả lô. Không cấp cờ bypass gate cho client/agent.
- Apply và disable phải tuần tự theo workspace: giữ khoá workspace nói ở §3 tới commit, rồi kiểm quyền/trạng thái trong transaction đó. Truy vấn kiểm gate và đọc dữ liệu trong cùng transaction/snapshot; truy vấn đã bắt đầu trước khi disable commit có thể hoàn tất, truy vấn bắt đầu sau commit bị chặn. Không có khe giữa kiểm active và handler để bản nháp cũ ghi sau khi disable.
- Gỡ module còn active phụ thuộc trực tiếp/gián tiếp bị chặn, trả danh sách; không gỡ dây chuyền. Không gỡ core. Gỡ giữ nguyên bảng, ID, dữ liệu, config và overlay; cài lại cùng phiên bản khôi phục dữ liệu, quyền staff tính lại theo chính sách hiện tại.
- Lệnh cài/gỡ/kit kiểm `platform.manage_modules` hiện tại khi preview và approve; dùng idempotency của C03. No-op không phát lại sự kiện hay seed; lỗi giữa chừng rollback trạng thái, config, quyền, nhật ký thay đổi và outbox trong transaction nghiệp vụ.

| Lệnh / thay đổi | Inverse hoặc lý do |
|---|---|
| `platform.install_module` từ chưa cài/disabled | Inverse là disable qua hợp đồng gỡ; chỉ khi còn đúng phiên bản/trạng thái đã ghi, không core và không có dependent active. Không xoá dữ liệu; kiểm xung đột C03, không tự gỡ module khác |
| `platform.uninstall_module` | Inverse là kích hoạt lại đúng phiên bản qua hợp đồng cài, khi code và phụ thuộc còn hợp lệ; không khôi phục quyền staff đã bị thay đổi sau đó |
| Cài module có nhiều phụ thuộc | Nhật ký ghi chính xác dòng nào được bật; inverse xử lý ngược thứ tự phụ thuộc trong một lô, chỉ đảo những dòng do lần cài đó đổi. Nếu xung đột/dependent mới thì từ chối toàn bộ inverse, không đảo module vốn active trước đó |
| `platform.install_kit` | `inverse: none` kèm lý do C02 chưa hỗ trợ gỡ/chuyển kit hoặc hoàn tác config/quyền trọn gói; ghi rõ ngay trong bản nháp. Rollback khi apply lỗi vẫn bắt buộc, khác hoàn tác một lần cài đã commit |
| Provisioning core | `inverse: none`, lý do lõi luôn sẵn có và không gỡ được; rollback transaction vẫn áp dụng |

## Hệ quả và bằng chứng cần khi triển khai

Người dùng duyệt một cổng kiến trúc chung thay vì sáu quyết định rải rác; C02 vẫn chỉ 8 story. Lõi sẵn có được kiểm chung với module mà không cần kit ngành; đổi lại phải có adapter metadata lõi, bước provisioning C03 và bước đăng ký deploy riêng. Không có màn mới để duyệt trong C02.

Các kiểm chứng sau thuộc PR triển khai, **chưa được thực hiện bởi PR tài liệu này**:

- S01/S02/S10: validator chung nhận khai báo lõi/fixture hợp lệ; chặn giả nguồn nền tảng, namespace/account/agent/quyền sai; snapshot/hash xác định, schema không hỗ trợ bị từ chối; semver/changelog và import qua contract được kiểm.
- S03/S04: kiểm role DB thật; chỉ registry được insert snapshot, không sửa/xoá hoặc ghi workspace; app/sys không ghi được hai bảng; snapshot trùng khác nội dung bị chặn kể cả cạnh tranh. RLS/guard/audit cho mọi bảng nghiệp vụ, metadata/DB/kiểu khớp hai chiều.
- S05–S07: hai yêu cầu kit cạnh tranh chỉ một thành công; stale preview bị từ chối; rollback lỗi giữa lô; disable cạnh tranh với apply/lệnh lồng/undo; query sau disable bị chặn, workspace khác vẫn dùng được; no-op không lặp sự kiện; inverse đúng phần thay đổi và chặn xung đột.
- C01: toàn bộ test hiện có đạt **nguyên trạng**, gồm account, workspace mới/đã có, thành viên/quyền/lời mời; không sửa/nới kỳ vọng. Bootstrap core qua C03 retry an toàn, không cần consumer, không chặn các luồng C01 khi chưa có dòng core.
- Deploy thiếu code phiên bản đang dùng bị chặn; startup thiếu snapshot chưa ready; không âm thầm nâng phiên bản. Preset tra đúng snapshot, preview nói rõ chưa chạy; yêu cầu seed bị từ chối không để lại ghi nghiệp vụ.
- Fixture nghiệm thu trọn vòng đăng ký → cài → dùng trong quyền → gỡ → bị chặn → cài lại giữ dữ liệu; không cần C04/C05/C06 và không đăng ký fixture ở production.

## Nội dung người dùng cần duyệt

1. Giới hạn một kit/workspace, không nâng/chuyển/gỡ kit; cùng phiên bản là no-op kể cả khi đã tắt một module.
2. Ba manifest lõi và phạm vi gate/provisioning nêu ở §2/§7; bảo toàn mọi hành vi C01, không mặc định module Liên hệ là core.
3. Ngoại lệ hai bảng snapshot ngoài Lớp lệnh, role deploy riêng và quyền DB ở §6; không áp ngoại lệ cho dữ liệu workspace.
4. Lưu preset chưa chạy, seed/màn quản lý chuyển C06; cài kit không có inverse trọn gói; chặn deploy thiếu phiên bản và chưa làm nâng cấp/overlay editor trong C02.

Giả định: artifact phát hành có thể giữ code đúng các phiên bản workspace đang dùng; nếu không, chặn release tới khi có kế hoạch chuyển đổi được duyệt. Không còn câu hỏi kỹ thuật giao Dev tự chốt trong Q1/Q3–Q7; các lựa chọn trên là **đề xuất chờ duyệt**, không phải quyết định đã được tự thông qua. Sau duyệt spec và ADR mới tạo issue; không tạo issue hoặc áp dụng sản phẩm trong PR này.

## Khi nào xem lại

- Cần nhiều kit, đổi/nâng/hạ/gỡ kit hoặc bỏ code phiên bản vẫn đang được dùng.
- C06 bắt đầu thực thi seed/màn quản lý; C04/C05/C08/C09/C11/C12 thêm bộ chạy tiêu thụ metadata/preset.
- Muốn mở rộng core/account, thêm bảng toàn cục/quyền deploy hoặc có module bên thứ ba.
- Khoá tuần tự theo workspace gây chờ vượt mục tiêu hiệu năng đo được; khi đó thiết kế khoá nhỏ hơn bằng ADR, không tự bỏ gate trong lệnh lồng.
