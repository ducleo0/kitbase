# ADR-005 · Chuẩn manifest module và kit

Trạng thái: đã duyệt (23/10/2026); bổ sung bởi ADR-015; trường do workspace tự thêm thay bởi ADR-021
Ngày: 2026-10-23
Liên quan: ADR-001 (stack), ADR-002 (lệnh), ADR-003 (quyền), ADR-004 (sự kiện, subscriber) · Spec chi tiết và ví dụ: [`../module-manifest.md`](../module-manifest.md) · `overview.md` §2.4, §4.4 · `docs/research/kien-truc-nen-tang.md` §4.4, §5 · PDR-001 · `CLAUDE.md` luật 4

> [ADR-016](ADR-016-registry-vong-doi-module-kit.md) **đã duyệt 28/10/2026**, thay phần liên quan ở §3–5 và bổ sung §1/§2/§6 cho C02 theo PDR-004. Chỗ nào mâu thuẫn, ADR-016 thắng. Các ví dụ Bán lẻ ở đây không xác định phạm vi C02; nguồn phạm vi là PDR-004 và spec được duyệt.

## Bối cảnh

**Nguyên tắc:** "Nền tảng chỉ chạy những gì module khai báo" (`overview.md` §1). Thêm module thì không phải sửa dịch vụ nào:

- admin tự sinh màn hình (E04);
- agent tự có kỹ năng (E05);
- bộ máy luật biết sự kiện mới (E13);
- website biết section mới (E09).

**Luật 4:** module chỉ nói chuyện qua hợp đồng công khai (lệnh, sự kiện, truy vấn); không import code nội bộ của nhau.

**Phần chung không được biết gì về "đơn hàng" hay "GHN"** (`vision.md` §7.4, PDR-001).

**Kit không chứa logic:** chỉ chọn module, cấu hình, luật mẫu, section, dữ liệu mẫu, câu hỏi onboarding.

**MVP có một kit (Bán lẻ)** với khoảng 8 module. Không có module của bên thứ ba (N26), không có bảng tự tạo (N07), không có vai trò tuỳ chỉnh (N27).

**Người viết module và kit là Dev agent.** Lỗi đánh máy tên sự kiện trong một luật mẫu phải bị bắt lúc typecheck, không phải lúc shop dùng thật.

## Các phương án

### A. Định dạng manifest

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A1. TypeScript cho cả module và kit** (`defineModule`, `defineKit`). Kit bị giới hạn chỉ chứa dữ liệu (test kiểm kit tuần tự hoá được ra JSON) | Module tham chiếu thẳng schema zod, handler, component: một nguồn sự thật. Kit được kiểm kiểu: tên sự kiện, lệnh, section, quyền sai thì typecheck đỏ. IDE gợi ý. Không cần bước đọc và kiểm YAML lúc chạy | Người không biết code khó sửa kit (chưa cần ở MVP; N26) | Thấp: kit là dữ liệu nên xuất ra JSON/YAML được bất cứ lúc nào |
| A2. YAML cho cả hai | Ai cũng đọc được; độc lập ngôn ngữ | Module vẫn phải trỏ sang code bằng chuỗi: hai nguồn sự thật, lỗi lộ ra lúc chạy. Cần thêm JSON Schema và bộ kiểm | Trung bình |
| A3. YAML cho kit, TS cho module | Kit thân thiện người không code | Mất kiểm kiểu giữa kit và module; thêm bộ nạp YAML | Thấp |

### B. Bảng của module được tạo khi nào

| Phương án | Ưu | Nhược |
|---|---|---|
| **B1. Migration của mọi module chạy lúc deploy, cho mọi workspace** (bảng chung, ADR-003). "Cài module" chỉ là ghi dữ liệu | Đơn giản: không DDL lúc chạy. Cài/gỡ đi qua Lớp lệnh như mọi thay đổi khác, nên có bản nháp và nhật ký | Bảng của module chưa cài vẫn tồn tại (rỗng) |
| B2. Chạy DDL khi workspace cài module (`overview.md` §4.4 gợi ý) | Chỉ có bảng khi cần | Với bảng chung thì vô nghĩa (bảng đã có cho shop khác). Với bảng riêng thì quay về mô hình schema theo shop (ADR-003 đã loại) |

### C. Module gắn trường vào thực thể dùng chung (ví dụ khách hàng)

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Module thêm cột vào bảng `customers` | Truy vấn đơn giản | Module sửa bảng của module khác, trái "một module sở hữu bảng của nó" |
| C2. Cột JSONB `ext` có namespace (`ext.orders.total_spent`) | Không đổi schema | Không có kiểu, khó index và ràng buộc |
| **C3. Bảng phụ 1-1 do module sở hữu** (`orders.customer_stats` khoá theo `(workspace_id, customer_id)`), hiển thị dưới namespace `customer.orders.*` | Đúng sở hữu, có kiểu, có index. Gỡ module là bỏ dữ liệu của nó | Truy vấn cần join; registry ghép trường mở rộng khi đọc |

Cột JSONB `ext` vẫn giữ cho **trường do workspace tự thêm** (`overview.md` §5), nhưng ngoài MVP. MVP chỉ cho đổi nhãn hiển thị.

> Cập nhật 23/12/2026: hợp đồng trường do workspace tự thêm chốt ở [ADR-021](ADR-021-truong-workspace-tu-them.md). Cột tên là `custom` (không phải `ext`, để không lẫn với `ext.<namespace>` của C3), chỉ có trên bảng khai `TableMeta.custom`, định nghĩa trường nằm trong `platform.custom_field`. Câu trên giữ làm lịch sử.

### D. Giữ ranh giới module

| Phương án | Ưu | Nhược |
|---|---|---|
| D1. Chỉ dựa vào review | Không tốn gì | Agent viết nhiều PR, review sẽ sót |
| **D2. Nhiều lớp tự động:** `exports` của package; phụ thuộc nghiêm ngặt của pnpm; dependency-cruiser; mỗi module chỉ có kiểu Kysely của bảng mình; lint migration theo schema; test kiểm manifest | Hầu hết vi phạm không biên dịch được hoặc CI đỏ | Một ít cấu hình lúc dựng |

### E. Code của module chạy ở đâu

| Phương án | Ưu | Nhược |
|---|---|---|
| **E1. Chạy trong tiến trình, như code thường** (MVP chỉ có code do đội viết; hàm tính giá là hàm TS thuần) | Đơn giản, dễ gỡ lỗi, nhanh | Không cô lập. Chưa cần vì chưa có code bên thứ ba |
| E2. Sandbox (isolated-vm, QuickJS/WASM) như `overview.md` §2.6 | Cô lập code không tin cậy | Thêm hạ tầng, khó gỡ lỗi; chưa có code không tin cậy nào để cô lập |

## Quyết định

**Nói gọn:**

- **Mỗi module** (Danh mục, Đơn hàng, Giao hàng…) là một gói tự đủ, có một file **manifest** khai báo mọi thứ module có:
  - bảng và trường (trường nào là dữ liệu cá nhân);
  - thao tác được làm và ai được làm;
  - sự kiện phát ra;
  - câu hỏi đọc dữ liệu;
  - màn hình admin;
  - việc agent được làm và mức rủi ro;
  - luật kiểm tra.
- Nền tảng đọc manifest để tự dựng admin, kỹ năng agent, tự động hoá, mà không cần sửa nền tảng.
- **Kit** (Bán lẻ) chỉ là **cấu hình**:
  - chọn module;
  - đặt tên gọi theo ngành;
  - quyền mặc định của Nhân viên;
  - tự động hoá mẫu;
  - mẫu website;
  - dữ liệu mẫu;
  - câu hỏi onboarding.

  Kit không có logic riêng.
- **Cài kit hay cài module là một thao tác như mọi thao tác khác:** agent đề xuất thành bản nháp, bạn duyệt, có nhật ký. Bảng dữ liệu đã có sẵn từ lúc deploy; cài chỉ là "bật" cho shop.
- **Gỡ module trong MVP = ẩn đi và giữ dữ liệu.** Cài lại là thấy lại. Xoá hẳn dữ liệu là việc riêng, không có trong MVP.
- Module không được đọc hay sửa thẳng dữ liệu của module khác. Máy tự kiểm mỗi lần sửa code.

Chọn **A1 + B1 + C3 + D2 + E1**. Spec đầy đủ và ví dụ cho module `orders` và kit `retail`: [`module-manifest.md`](../module-manifest.md).

### 1. Module khai báo gì

| Phần | Nội dung | Ai dùng |
|---|---|---|
| `id`, `version`, `dependsOn` | `orders`, semver, module phụ thuộc kèm khoảng phiên bản | Registry |
| `permissions` | Khoá quyền + nhãn (khoá chữ i18n) | Lớp lệnh, Lớp truy vấn, kit (vai trò Nhân viên) |
| `tables` | Bảng của module (schema Postgres = id module). Mỗi cột có: nhãn, kiểu nghĩa (`money`, `enum`, `phone`…), `pii`, có tìm kiếm được không. **Cấu trúc thật nằm ở migration SQL**; manifest chỉ thêm nghĩa | Admin tự sinh, agent (mô tả dữ liệu), cổng LLM (che dữ liệu cá nhân), E16 (xoá dữ liệu) |
| `extends` | Bảng phụ gắn vào thực thể dùng chung (C3) | Truy vấn ghép, admin, agent |
| `stateMachines` | Trạng thái, chuyển trạng thái, lệnh thực hiện, chuyển nào `undoable`, chuyển nào kit được bật/tắt | Bộ chạy logic, admin (kanban), agent |
| `commands` | Định nghĩa lệnh (ADR-002 §1) | Lớp lệnh, agent, luật |
| `events` | Tên, phiên bản, schema payload (không có dữ liệu cá nhân), bản ghi gốc, hàm nâng cấp phiên bản cũ | Outbox, consumer, luật, contract test |
| `queries` | Tên, schema vào/ra, khoá quyền | Admin, website, agent (công cụ đọc), module khác |
| `subscriptions` | Subscriber (ADR-004 §3) | Bộ chuyển phát |
| `rules` | Từ vựng cho tự động hoá: sự kiện làm điều kiện kích hoạt, trường dùng trong điều kiện, lệnh dùng làm hành động | Bộ máy luật, kiểm vòng lặp |
| `admin` | `views` tự sinh (danh sách, chi tiết, form, kanban) và `screens` làm tay (component xuất ở `./admin`) | Admin |
| `storefront` | Section (component, schema cài đặt, dữ liệu cần), vùng khoá (chỉ module `storefront`) | Website, design linter |
| `agent` | Mô tả dữ liệu, playbook, `tools` (trỏ tới truy vấn hoặc lệnh; mức rủi ro suy từ đó), bộ cung cấp ngữ cảnh, `needsPii` | Agent service, cổng LLM |
| `checks` | Luật kiểm tra dữ liệu và trước khi publish: `block` hoặc `warn`, khoá chữ | Admin, publish website |
| `slots` | "Khe" cần connector (ví dụ `carrier`), không gắn hãng | Connector |
| `migrations` | Thư mục file SQL | Bộ chạy migration |

**Mức rủi ro của công cụ agent suy ra, không khai lại:**

- truy vấn → `read` (agent tự chạy);
- lệnh `risk: 'write'` → `write` (bản nháp);
- lệnh `risk: 'external'` → `external` (bản nháp + cảnh báo không hoàn tác).

Lệnh `agent: 'forbidden'` không bao giờ thành công cụ.

### 2. Kit khai báo gì

| Phần | Nội dung |
|---|---|
| `id`, `version`, `modules` | Module + khoảng phiên bản |
| `config` | Theo từng module: nhãn theo ngành, mặc định (làm tròn giá 1.000đ), bật/tắt chuyển trạng thái tuỳ chọn |
| `roles.staff` | Danh sách khoá quyền của Nhân viên |
| `automations` | Tự động hoá mẫu: `when` sự kiện, `if` điều kiện khai báo, `then` lệnh kèm tham số. Có tham số chủ shop sửa được, có cờ mặc định bật/tắt. Không xoá được, chỉ bật/tắt (E13) |
| `storefront` | Mood, cặp font, dải màu nhấn cho chọn; trang và preset section; vùng khoá |
| `seed` | Dữ liệu mẫu = danh sách **lệnh** (không chèn thẳng bảng); chỉ chạy khi chủ shop đồng ý |
| `onboarding` | Câu hỏi và cách đổi câu trả lời thành cấu hình |
| `agent` | Từ vựng và playbook theo ngành ("xả hàng" là gì) |

Kit chỉ chứa dữ liệu. Test `JSON.parse(JSON.stringify(kit))` phải bằng `kit`. Không có hàm, không có import code chạy được, chỉ import hợp đồng (tên, kiểu).

### 3. Đặt tên và namespace

- **id module:** `[a-z][a-z0-9_]*`. Dùng chung cho:
  - tên schema Postgres;
  - tiền tố của lệnh, sự kiện, truy vấn, quyền;
  - tên package `@kitbase/mod-<id>`.
- **Lệnh** `orders.confirm_order` · **sự kiện** `orders.order_confirmed` · **truy vấn** `orders.list_orders` · **quyền** `orders.manage`.
- **Đường dẫn trường** cho agent và admin: `order.status`. Trường mở rộng trên thực thể dùng chung mang namespace của module mở rộng: `customer.orders.total_spent`.
- **Nhãn hiển thị là khoá i18n** trỏ vào `docs/design/copy/vi.md`, không phải chữ viết thẳng (`CLAUDE.md` §Ngôn ngữ). Playbook cho agent là văn bản tiếng Việt trong file `.md` của module.
- Thực thể dùng chung (khách hàng) nằm trong module lõi `customers` (`core: true`): luôn được cài, không gỡ được.

### 4. Phiên bản

- **Module và kit dùng semver.** Repo deploy mọi module cùng lúc. Phiên bản dùng để: ghi lại bản đã cài cho từng workspace; phát hiện thay đổi phá hợp đồng; chuẩn bị cho N26.
- **Hash hợp đồng** của module gồm JSON Schema của lệnh, truy vấn, sự kiện công khai và khoá quyền. CI so với nhánh gốc:
  - bỏ hoặc đổi kiểu → bắt buộc tăng major và ghi `CHANGELOG.md` của module;
  - thêm → minor.
- Phiên bản sự kiện theo ADR-004 §2.
- **Nâng kit:**
  - Mặc định mới chỉ áp vào chỗ workspace chưa tự chỉnh.
  - Cấu hình hiệu lực = mặc định module ⊕ cấu hình kit ⊕ **lớp tuỳ chỉnh của workspace** (`platform.workspace_overlay`, lớp này thắng).
  - Tự động hoá mới thêm vào ở trạng thái tắt.

  MVP có thể chưa cần công cụ nâng kit; khi cần thì làm dạng "bước nâng cấp" khai trong kit, chạy bằng lệnh.
- Registry lưu bản chụp JSON của từng manifest đã deploy (`platform.module_version`, `platform.kit_version`) để tra cứu và để agent và nhật ký biết shop đang chạy bản nào.

### 5. Cài và gỡ

| Thao tác | Lệnh | Làm gì |
|---|---|---|
| Cài kit | `platform.install_kit` (`agent: propose`) | Chạy thử ra bản nháp liệt kê: module sẽ cài, cấu hình, tự động hoá (bật/tắt), mẫu website, dữ liệu mẫu (nếu chọn). Áp dụng: gọi `install_module` theo thứ tự phụ thuộc, ghi `platform.kit_install`, tạo dòng luật từ mẫu, tạo cấu hình site, chạy lệnh seed. Phát `platform.kit_installed` |
| Cài module | `platform.install_module` | Kiểm phụ thuộc; ghi `platform.module_install(workspace_id, module_id, version, status = active)`; phát `platform.module_installed`. Agent service xoá cache kỹ năng, admin tải lại menu, website nạp section. **Không chạy DDL** |
| Gỡ module | `platform.uninstall_module` (chỉ Chủ shop) | Bị chặn nếu module khác đang cài phụ thuộc vào nó. Đặt `status = disabled`: lệnh, truy vấn, công cụ agent, màn hình biến mất; luật dùng tới module tạm dừng. **Dữ liệu giữ nguyên**; cài lại là thấy lại |
| Xoá dữ liệu module | — | Ngoài MVP. Sau này: lệnh riêng, chỉ Chủ shop, `agent: forbidden`, không hoàn tác |

Lớp lệnh và Lớp truy vấn từ chối lệnh hoặc truy vấn của module chưa cài hoặc đã tắt trong workspace.

### 6. Giữ ranh giới trong CI

1. **`exports` của package module** chỉ có:
   - `./manifest`: chỉ `apps/*` import để đăng ký;
   - `./contract`: tên và schema zod của lệnh, truy vấn, sự kiện công khai, cộng kiểu;
   - `./admin`: chỉ `apps/admin` import;
   - `./storefront`: chỉ `apps/storefront` import.

   File nội bộ không resolve được từ ngoài.
2. **pnpm nghiêm ngặt:** không khai báo phụ thuộc trong `package.json` thì không import được.
3. **dependency-cruiser** (`pnpm lint:deps`, chạy trong CI):
   - `packages/platform` không phụ thuộc module, kit, connector nào;
   - module chỉ phụ thuộc `platform`, `sdk` và `/contract` của module khác, **không vòng**;
   - kit chỉ phụ thuộc `sdk` và `/contract`;
   - connector chỉ phụ thuộc `sdk` và `/contract` của module có khe nó thực hiện;
   - thư mục `commands/` không import client HTTP hay connector (ADR-002 §3).
4. **Kiểu DB theo module:** kiểu Kysely của module sinh từ database, **lọc theo schema của module** (`pnpm db:types`), nằm trong package của module. Module khác không có kiểu này, nên không gõ được truy vấn vào bảng của module khác.
5. **Lint migration:** file SQL của module chỉ được tạo hoặc sửa đối tượng trong schema của module; mọi tên phải ghi kèm schema. Khoá ngoại sang schema khác chỉ được trỏ tới bảng của module có trong `dependsOn`, hoặc `identity.workspace`.
6. **Test manifest** (`pnpm test` của platform) nạp mọi manifest và kiểm:
   - tên có tiền tố đúng;
   - mỗi lệnh có quyền đã khai, có `inverse` hoặc lý do, `emits` là tập con sự kiện của module;
   - sự kiện có phiên bản và schema;
   - truy vấn có quyền;
   - công cụ agent trỏ tới lệnh hoặc truy vấn có thật;
   - `dependsOn` khớp `package.json`;
   - cột trong manifest khớp cột thật trong database (hai chiều), và kiểu sinh ra đã cập nhật;
   - kit chỉ tham chiếu thứ có thật, tự động hoá mẫu qua kiểm vòng lặp tĩnh, và kit tuần tự hoá được.
7. **ADR-003 T1** (RLS, khoá ngoại có `workspace_id`) và **contract test** của QA.

Nền tảng nạp module bằng cách đảo phụ thuộc: `apps/api` và `apps/workers` import `./manifest` của mọi module rồi truyền vào `createPlatform({ modules, kits })`. `packages/platform` không import module nào.

## Hệ quả

**Với bạn (product owner):**

- Thêm một module sau này (CRM-lite, Công việc) không phải sửa phần chung. Admin, agent, tự động hoá tự biết module mới qua manifest.
- Onboarding "Bạn kinh doanh gì?" → cài kit là một bản nháp bình thường. Bạn thấy trước sẽ có những gì rồi mới duyệt.
- Gỡ module trong MVP không làm mất dữ liệu.
- Kit Bán lẻ là một file cấu hình có kiểm tra tự động. Sửa nhầm tên một tự động hoá là CI báo ngay.

**Với đội:**

- Dễ:
  - Ranh giới module được máy giữ.
  - Story thêm tính năng chủ yếu là thêm khai báo + handler + migration.
  - Admin và agent không cần code riêng cho từng bảng.
- Khó hơn:
  - Mỗi bảng có ba thứ phải khớp: migration SQL (gốc), kiểu sinh ra (tự động), nghĩa của cột trong manifest (viết tay). Test bắt chỗ lệch.
  - Gọi chéo module phải qua hợp đồng (lệnh lồng, truy vấn, sự kiện), không gọi hàm.
- Việc phải làm (E02):
  - `packages/sdk` (`defineModule`, `defineKit`, `defineCommand`, `defineQuery`, `defineEvent`, `defineSubscriber`).
  - Registry trong `packages/platform`.
  - Bảng `module_install`, `kit_install`, `module_version`, `kit_version`, `workspace_overlay`.
  - Lệnh cài và gỡ.
  - Cấu hình dependency-cruiser, lint migration, test manifest, script `db:types`.
  - Một module mẫu để chứng minh (mốc GĐ1).
- **Khác `overview.md`:**
  - cài module không chạy migration;
  - sandbox cho code module hoãn tới khi có code của bên thứ ba;
  - trường mở rộng của module nằm ở bảng phụ, không ở bảng chung.

## Cần kiểm khi dựng

- `kysely-codegen` 0.20 lọc theo một schema Postgres và xuất ra nhiều file (mỗi module một file).
- TypeScript resolve đúng `exports` của package nội bộ xuất mã nguồn TS (`moduleResolution: bundler`) ở cả typecheck, Vite, Astro, tsx.
- dependency-cruiser 18 diễn đạt được luật "chỉ được import `/contract` của module khác".

## Câu hỏi cho PM

1. **Gỡ module trong MVP chỉ là ẩn và giữ dữ liệu** (roadmap E02 ghi "cài, gỡ").
   - *Đề xuất:* đồng ý. MVP chỉ có một kit nên gỡ hiếm khi dùng. Xoá hẳn dữ liệu module để sau pilot.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
2. **Danh sách module MVP** đề xuất trong `module-manifest.md` §5 (`customers`, `catalog`, `pricing`, `orders`, `shipping`, `payments`, `notifications`, `storefront`) khớp PDR-001.
   - PM xác nhận tên gọi hiển thị cho chủ shop trong `copy/vi.md` cùng UX.

## Khi nào xem lại

- **Có module hoặc kit của bên thứ ba** (N26):
  - thêm sandbox cho code module (E2);
  - cân nhắc xuất kit ra JSON/YAML cho người không code;
  - kiểm quyền ở lệnh lồng.
- **Cài module cần dữ liệu riêng theo workspace** mà bảng chung không đáp ứng (ví dụ bảng tự tạo N07): viết ADR riêng về "bảng động" (JSONB có schema, hoặc bảng sinh theo workspace).
- **> 20 module, hoặc thời gian nạp manifest lúc khởi động > 2 giây:** nạp manifest theo nhu cầu, cache bản chụp JSON.
