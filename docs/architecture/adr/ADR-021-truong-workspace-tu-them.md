# ADR-021 · Trường do workspace tự thêm: hợp đồng trước C08

Trạng thái: **đã duyệt** · người dùng · 23/12/2026 (PR #186), đồng ý cả 5 đề xuất ở mục "Quyết định người dùng đã chốt". Chưa áp dụng vào sản phẩm; hiện thực khi có story được PM và người dùng duyệt (§10). Việc áp dụng ngay chỉ có §9.
Bổ sung: [ADR-025](ADR-025-kieu-truong-tu-them-mo-rong-relation.md) (**đã duyệt** 24/12/2026, #232) thêm kiểu, Relation và sắp xếp theo trường tự thêm; thay bảng §2, phần "chưa sắp" của §5 và trình tự §10.

> **Làm rõ (25/12/2026, #267, PR #312): index GIN `custom` không được dùng dưới RLS.** Câu "dùng index GIN" ở §3 (A5) và §5 sai với cấu hình thật. Khi bảng có chính sách RLS, Postgres chỉ đưa một điều kiện lọc vào index nếu hàm của nó được đánh dấu `LEAKPROOF` (không làm lộ dữ liệu của dòng mà chính sách sẽ loại). `jsonb_contains` (`@>`) và `jsonb_exists` (`?`) không được đánh dấu như vậy, nên dưới vai `kitbase_app` lọc `custom.<key>` luôn là: lấy các dòng của workspace qua index btree có `workspace_id`, rồi kiểm `custom` từng dòng. Chỉ vai bỏ qua RLS (superuser) mới thấy kế hoạch dùng GIN. Cùng nguyên nhân với tìm `q` của ADR-009 (`LIKE` cũng không `LEAKPROOF`).
>
> - **Quyết định: giữ A5, chấp nhận lọc không dùng GIN.** Chi phí lọc tăng theo số dòng của workspace trong bảng, không theo số dòng khớp. Đo trên Postgres 18 local, vai `kitbase_app`, RLS bật, 20 trường có dữ liệu, 25 dòng, dữ liệu đã nằm trong bộ nhớ, chỉ thời gian SQL (trung vị / lớn nhất trong 10 lần): 50.000 dòng/workspace 14–16 / ≤ 20 ms (ca khó nhất là lọc khớp ít hoặc không khớp dòng nào, phải kiểm hết); 100.000 dòng 29–30 / ≤ 62 ms; 300.000 dòng 86–92 / ≤ 168 ms, lọc + sắp theo trường tự thêm 122 / 201 ms. Khi dữ liệu chưa nằm trong bộ nhớ (máy chủ ít RAM), 200.000–300.000 dòng đã lên hàng trăm ms tới vài giây. Mục tiêu p95 < 300 ms ở §5 đạt trên fixture ADR-009 (CI PR #312: 44/46 ms qua bộ chạy).
> - **Ngưỡng quy mô:** an toàn tới **200.000 dòng một workspace trên một bảng có `custom`**. Quá ngưỡng đó, hoặc p95 thật vượt 300 ms, là điều kiện xem lại (mục "Khi nào xem lại").
> - **Index GIN vẫn giữ** như §3 (không đổi chuẩn manifest, không migration mới). Nó không giúp câu lọc của `kitbase_app`; giữ để không đổi chuẩn manifest và migration đã phát hành trong lúc chưa chọn hướng xem lại. Bỏ hay thay index là quyết định của lần xem lại đó.
> - **Không chọn lúc này** (đã thử, ghi lại cho lần xem lại): (1) index GIN tổ hợp `(workspace_id, custom)` qua `btree_gin` **không** giúp, điều kiện `custom` vẫn không được đưa vào index; (2) hàm bọc `LEAKPROOF` + toán tử + operator class GIN riêng của lõi **có** dùng được index dưới RLS (lọc khớp 1 dòng: 81 ms → 1,2 ms ở 50.000 dòng), nhưng cần superuser khi migrate, khẳng định bảo mật mà Postgres không khẳng định cho hai hàm này, và câu SQL phải dùng toán tử riêng: là quyết định kiến trúc mới, cần ADR và người dùng duyệt; (3) hàm `SECURITY DEFINER` bỏ qua RLS: trái luật kiến trúc 2, loại. Hướng mặc định khi chạm ngưỡng vẫn là A4 (bảng giá trị có kiểu, so bằng `=` trên btree; phép so bằng của `text`, `uuid` là `LEAKPROOF` nên index dùng được dưới RLS).
> - **Bằng chứng hiệu năng từ nay:** `EXPLAIN` hay số đo cho lọc dưới RLS phải chạy câu SQL thật của bộ chạy bằng vai `kitbase_app` trong transaction đã đặt workspace. Kế hoạch chạy bằng vai chủ bảng hay superuser không chứng minh gì cho runtime.

> **Làm rõ (27/12/2026, #327 ý 5): người cài biết khi một bảng có `custom` vượt ngưỡng 200.000 dòng.** Ngưỡng ở mục trên là điều kiện xem lại, nhưng bản cài tự host không gửi gì về cho mình (ADR-023 §8), nên phải có tín hiệu trên chính máy chủ của khách, đi qua đường cảnh báo vận hành đã có (`ops_alert` → `./kitbase status`, gói `report`). Không thêm dịch vụ, bảng hay quyền mới.
>
> - **Việc theo lịch mới `platform.custom_scale`** (bổ sung bảng việc theo lịch ở ADR-017 §6): hằng ngày 20:30 UTC (03:30 giờ Việt Nam, sau `platform.cleanup`), không chạy bù. Với mỗi bảng khai `custom` trong registry của bản build:
>   1. Đọc `pg_class.reltuples` của bảng (ước lượng tổng dòng mọi workspace, không đọc dữ liệu). Ước lượng ≥ 0 và < 200.000 thì không workspace nào vượt được: bỏ qua bảng. Chưa có ước lượng (`-1`, bảng chưa được `ANALYZE`) thì đếm như bước 2.
>   2. Lấy các workspace đã cài module của bảng từ `platform.module_install` bằng `kitbase_sys` (đã có quyền `SELECT (workspace_id, module_id, status)` từ migration `0014`). Với từng workspace, trong `withWorkspace` (vai `kitbase_app`, RLS bật, luật 2) đếm có chặn trên: `SELECT count(*) FROM (SELECT 1 FROM <bảng> LIMIT 200001) s`. Chi phí tối đa một lượt quét index có `workspace_id` tới 200.001 dòng mỗi workspace, mỗi ngày một lần.
>   3. Có workspace đạt 200.001 dòng → mở (hoặc giữ) `ops_alert` key `custom.scale:<module>.<bảng>`, kind `custom.scale`, `details` chỉ số: `{ workspaces, threshold: 200000 }` (số workspace vượt ngưỡng). Log một dòng mức `warn` (không phải sự cố, khác các mã mức `error` của ADR-017 §5) với `alert: 'custom.scale'` và `module`, không có tên workspace, tên trường hay giá trị (luật 6). Không còn workspace nào vượt → đóng cảnh báo, log một lần. Không nhắc lại theo giờ: cảnh báo này không phải sự cố, `status` hiện nó cho tới khi đóng.
> - **`./kitbase status`** đã liệt kê `ops_alert` đang mở theo mã (ADR-023 §8); thêm câu gợi ý cho mã `custom.scale` trỏ tới mục "Khi gặp lỗi" của hướng dẫn: dữ liệu không hỏng, lọc và sắp theo trường tự thêm trên bảng đó có thể chậm dần; gửi gói `report` cho nhà cung cấp. Gói `report` đã mang `ops_alert` 90 ngày, nên khi người cài gửi, mình biết bảng nào chạm ngưỡng mà không thấy dữ liệu.
> - **Khi nhận được báo:** đó là điều kiện xem lại ở mục "Khi nào xem lại" (chuyển A4). Cảnh báo không tự đổi gì trên bản cài.
> - **Không chọn:** (1) đếm trong `./kitbase status` lúc người cài chạy: `status` là lệnh shell chỉ đọc, chạy khi API có thể đang dừng, và phải đếm qua RLS từng workspace bằng một đường đọc mới; (2) `count(*) … GROUP BY workspace_id` bằng một vai bỏ qua RLS: trái luật kiến trúc 2; (3) chỉ dùng `reltuples` mà không đếm theo workspace: bản cài nhiều workspace báo nhầm; (4) gửi email cảnh báo: chưa có ở C14 (N62).

> **Làm rõ (25/12/2026, #269): admin và agent lấy `id` của trường ở đâu.** §6 cho bốn lệnh quản lý nhận `fieldId`, nhưng metadata §5 không liệt kê `id`, và §1 ẩn trường `archived` khỏi metadata mà không nói Chủ tìm trường đã lưu trữ ở đâu để khôi phục. Hai chỗ này là đường đọc còn thiếu của quyết định đã duyệt, không phải quyết định mới.
>
> - **`id` vào metadata.** Mỗi phần tử `customFields` của `platform.get_workspace_schema` thêm `id` (uuid của `platform.custom_field`), cùng điều kiện hiện như các trường khác (ai đọc được danh sách thực thể). `id` không phải dữ liệu cá nhân, không phải bí mật: sự kiện §7 đã mang `fieldId`, và lệnh vẫn tự chặn bằng quyền `owner_only` và kiểm lại thành viên. Không ẩn `id` theo quyền, vì như vậy metadata phân nhánh theo vai mà không thêm an toàn. Agent đề xuất sửa hoặc lưu trữ trường (agent `propose`) cũng cần `id` này. Thay đổi là cộng thêm, `schemaHash` đổi một lần khi nâng cấp (admin và agent tải lại một lần); ghi vào CHANGELOG của platform và SDK.
> - **Truy vấn mới `platform.list_custom_fields`.** Input `{ entity }`; quyền `platform.manage_custom_fields` (chỉ Chủ). Output `{ fields: Array<customFields item + { status: 'active' | 'archived' }> }`, gồm trường active (theo `position`, `key`) rồi trường `archived` (theo `key`). Một câu SQL, vai `kitbase_app`, RLS bật. `entity` không khai `custom` hoặc thuộc module đang tắt → `query.invalid_input`, như lệnh §6. `kind` lạ bị bỏ qua (§8.4). Không vào `schemaHash`, không ghi nhãn ra log. Metadata §5 vẫn chỉ có trường active: người đọc và agent không thấy trường đã lưu trữ trừ khi là Chủ đang quản lý trường.
> - **Nhân viên** không gọi được truy vấn này, nên trang Trường dữ liệu của Nhân viên không có khối "Đã lưu trữ" (thao tác duy nhất ở đó là Khôi phục, chỉ Chủ làm được). Muốn Nhân viên thấy danh sách đã lưu trữ thì đổi quyền của truy vấn sang quyền đọc danh sách thực thể; đó là quyết định sản phẩm, không đổi kiến trúc.
> - **Không chọn:** cho lệnh nhận `entity` + `key` thay `fieldId`. `key` bất biến và duy nhất nên làm được, nhưng phải đổi input, nhật ký và lệnh đảo ngược của năm lệnh đã phát hành (C16-S01), có hai cách gọi tên cùng một trường, và vẫn không giải quyết việc tìm trường đã lưu trữ.

> **Làm rõ (29/12/2026, #273): đổi thứ tự trường là một lệnh trên cả danh sách.** `platform.update_custom_field` chỉ đặt `position` của một trường. Chuyển một trường lên hoặc xuống là đổi chỗ hai trường, nên phải gọi hai lần: hai dòng nhật ký, và Hoàn tác chỉ đảo được lần sau. Thêm lệnh `platform.reorder_custom_fields`, hợp đồng ở §6 "Đổi thứ tự trường". Chỉ thêm, không đổi lệnh, sự kiện hay cách lưu đã có, **không cần migration**.

Ngày: 2026-12-23
Nguồn: [issue #144](https://github.com/ducleo0/kitbase/issues/144) (PM xác nhận 22/12/2026: không đổi N07, đặt trước C08 ở M3), [`roadmap.md`](../../product/roadmap.md) M3, [PDR-005](../../product/decisions/PDR-005-tu-host-thay-saas.md).
Liên quan: [ADR-002](ADR-002-lop-lenh.md) §4/§7/§11, [ADR-003](ADR-003-phan-tach-workspace.md), [ADR-005](ADR-005-manifest-module-kit.md) C2/C3 và "Khi nào xem lại", [ADR-009](ADR-009-truy-van-api-doc.md) §3/§6/§7/§8/§10, [ADR-015](ADR-015-khoa-quyen-loi.md), [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §1/§5, [ADR-018](ADR-018-tham-chieu-module-kieu-ngay.md) §1, [ADR-019](ADR-019-hop-dong-admin-tu-sinh.md) §3/§5/§8.2.

## Trả lời câu hỏi của issue #144

**Có, viết ngay, trước C08.** ADR này chỉ chốt hợp đồng. Không đổi phạm vi M1/M2, không mở bảng tự tạo (N07 giữ nguyên), không có code cho tới khi có story được PM và người dùng duyệt. Việc duy nhất áp dụng ngay là §9: C08 dựng công cụ đọc của agent từ metadata, không giả định tập cột cố định.

## Bối cảnh

- Chủ doanh nghiệp hay hỏi "thêm cột X được không" (ngày sinh của liên hệ, nguồn khách, mã nội bộ). C12 (onboarding qua chat) sẽ gặp câu này; C08 sẽ đọc dữ liệu có thể chứa các trường đó.
- ADR-005 chọn C3 (bảng phụ do module sở hữu) cho trường **của module**, và để dành "cột JSONB `ext`" cho trường **do workspace tự thêm**, ngoài MVP. ADR-009 §10 cũng ghi ngoài phạm vi. Chưa có hợp đồng nào nói trường tự thêm được khai ở đâu, có kiểu gì, ghi bằng lệnh nào, đọc và lọc ra sao, đánh dấu dữ liệu cá nhân thế nào.
- **Tự host (PDR-005):** mỗi khách một máy chủ, người quản trị bản cài tự nâng cấp. Mọi bản cài phải có **cùng một schema** để migration của một bản phát hành chạy được ở mọi nơi và test được trước khi phát hành. Lỗi migration ở máy khách khó sửa từ xa.
- Ràng buộc từ code hiện có (main `04134d1`):
  - Trigger `platform.capture_change` chỉ ghi nhật ký các cột khai rõ; `register_business_table` **từ chối** cột `json`/`jsonb` và cột có tên giống dữ liệu cá nhân. Module Liên hệ, Công việc vì thế chỉ ghi `revision` vào nhật ký và hoàn tác bằng bảng `*_snapshot` của chính module.
  - `register_business_table` từ chối schema `platform`, trừ danh sách ngoại lệ do `0010_registry.sql` thay (`module_install`, `kit_install`, `workspace_overlay`).
  - Role ứng dụng `kitbase_app` không có quyền DDL. Migration chỉ chạy lúc deploy bằng `kitbase_owner` (ADR-016 §1), mỗi lần trong transaction của Kysely Migrator.
- Hai nền tảng cùng nhóm làm khác: Twenty sinh DDL cho schema từng workspace lúc chạy; Teable tạo bảng Postgres thật cho mỗi bảng người dùng. Issue #144 đã nêu và không đề xuất theo hướng đó.

## Các phương án

### A. Lưu giá trị ở đâu

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Sinh DDL theo workspace (cột/bảng thật, kiểu Twenty) | Kiểu Postgres thật, index btree, lọc/sắp như cột thường | Cần quyền DDL lúc chạy (trái ADR-016 B1); mỗi bản cài một schema khác nhau, migration của bản phát hành sau không test được trên mọi biến thể; mỗi cột mới phải đăng ký RLS/trigger; sao lưu/khôi phục phụ thuộc schema riêng | Rất cao: gỡ ra phải viết migration riêng cho từng bản cài |
| A2. Cột cố định dự phòng (`custom_text_1..10`) | Có index, không DDL | Giới hạn cứng, nghĩa cột lẫn lộn, mỗi kiểu một nhóm cột | Trung bình |
| A3. Bảng giá trị chung trong lõi (EAV: `platform.custom_value(record_id, field_id, value_text, value_num, value_date…)`) | Index btree chung cho lọc khoảng và sắp | Lõi giữ dữ liệu về bản ghi của module; không có khoá ngoại tới bảng module bất kỳ → xoá bản ghi để lại giá trị mồ côi (có thể là dữ liệu cá nhân, khó xoá theo C13); hoàn tác nhiều dòng; lọc cần subquery mỗi điều kiện | Cao |
| A4. Bảng giá trị EAV **theo từng module** (`<module>.<bảng>_custom_value`, khoá ngoại `ON DELETE CASCADE`) | Có khoá ngoại, có index btree, đúng sở hữu | Mỗi module thêm hai bảng (giá trị + snapshot), bộ chạy phải xoay dòng thành cột, ghi nhiều dòng mỗi lần sửa; phức tạp hơn hẳn nhu cầu hiện có | Trung bình |
| **A5. Một cột JSONB `custom` trên chính bảng của module sở hữu thực thể**, định nghĩa trường là dữ liệu trong lõi | Không DDL lúc chạy, mọi bản cài cùng schema; giá trị nằm cùng dòng nên RLS, xoá, khoá dòng, `revision` và snapshot hoàn tác của module áp dụng nguyên vẹn; một index GIN do migration tạo; bộ chạy đọc không thêm câu SQL | Không có kiểu Postgres (lõi kiểm kiểu lúc ghi); không index btree theo từng trường nên chưa lọc khoảng, chưa sắp; trigger nhật ký không ghi được cột JSONB (dùng snapshot như cột cá nhân hiện nay) | Thấp: hợp đồng API không lộ cách lưu, đổi sang A4 là một migration SQL dựng từ `jsonb_each` |

### B. Định nghĩa trường lưu ở đâu

| Phương án | Ưu | Nhược |
|---|---|---|
| B1. Trong `platform.workspace_overlay.config` (JSON) | Không thêm bảng | JSON tự do, không ràng buộc duy nhất, khó kiểm và khó hoàn tác từng trường; overlay theo module còn trường thuộc thực thể |
| **B2. Bảng riêng `platform.custom_field`**, ghi qua lệnh lõi | Có kiểu, unique, RLS, nhật ký; hoàn tác từng thao tác | Thêm một bảng và nới danh sách ngoại lệ của `register_business_table` |

### C. Ai ghi giá trị

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Lệnh lõi `platform.set_custom_values` ghi thẳng vào bảng module | Một lệnh cho mọi thực thể | Lõi ghi bảng của module, bỏ qua `revision`, snapshot, khoá và bất biến của module; trái "module sở hữu bảng" |
| **C2. Lệnh tạo/sửa của chính module nhận thêm input `custom`, kiểm bằng helper SDK** | Đi qua Lớp lệnh, đúng sở hữu, hoàn tác theo cơ chế sẵn có của module, một lần lưu form là một lệnh | Mỗi module bật trường tự thêm phải nối helper vào lệnh tạo/sửa |

## Quyết định

**Nói gọn:**

- Chủ doanh nghiệp (sau này cả agent, dưới dạng bản nháp) thêm được trường riêng cho một số loại dữ liệu, ví dụ "Ngày sinh" cho Liên hệ. Trường có kiểu (chữ, số điện thoại, email, lựa chọn, ngày…), có đánh dấu dữ liệu cá nhân, đổi tên được, ẩn đi được, **không xoá dữ liệu**.
- Mỗi lần thêm, sửa, ẩn trường là một thao tác có bản nháp, nhật ký và hoàn tác như mọi thao tác khác. Nhập giá trị cho trường là một phần của lần lưu bản ghi đó.
- Trường tự thêm **không đổi cấu trúc cơ sở dữ liệu**. Mọi bản cài Kitbase có cùng cấu trúc, nên cập nhật phiên bản không bao giờ phải động tới trường khách tự thêm.
- Bản đầu chỉ lọc được theo trường tự thêm kiểu "bằng / thuộc danh sách / trống"; chưa sắp xếp, chưa tìm kiếm theo nó.

Chọn **A5 + B2 + C2**. Hợp đồng (định nghĩa, metadata, đầu vào/đầu ra) không phụ thuộc cách lưu, nên khi cần lọc khoảng hoặc sắp có thể chuyển sang A4 mà admin, agent và module gọi không đổi.

### 1. Định nghĩa trường (`platform.custom_field`)

```sql
CREATE TABLE platform.custom_field (
  workspace_id uuid NOT NULL REFERENCES identity.workspace(id),
  id uuid NOT NULL,
  entity text NOT NULL,            -- '<module>.<bảng>', bảng có khai custom (mục 3)
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  kind text NOT NULL,              -- mục 2
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  pii boolean NOT NULL,
  enum_values jsonb,               -- chỉ kind 'enum': [{ value, label, archived }]
  position integer NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'archived')),
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, entity, key)
);
```

- Bảng nghiệp vụ có `workspace_id` và RLS (ADR-003). Migration thay danh sách ngoại lệ schema `platform` của `register_business_table` để thêm `platform.custom_field`, theo cùng cách `0010_registry.sql` đã làm; cột nhật ký là `entity`, `key`, `kind`, `status`, `revision`. `label` và `enum_values` không vào nhật ký (JSONB bị chặn; nhãn do người dùng gõ), hoàn tác dùng bảng `platform.custom_field_snapshot` theo mẫu `contacts.contact_snapshot`.
- `key` sinh một lần khi tạo, **bất biến**, là khoá lưu giá trị. Lõi sinh từ nhãn (bỏ dấu, chữ thường, gạch dưới, thêm hậu tố khi trùng); người gọi không tự đặt. Đổi nhãn không động tới dữ liệu.
- `label` là **dữ liệu của workspace**, không phải chữ giao diện: không đi qua `docs/design/copy/vi.md`, không phải khoá i18n. Admin hiển thị nguyên văn; mọi chữ còn lại trên màn quản lý trường vẫn lấy từ copy.
- `kind` **không đổi được** sau khi tạo; muốn đổi kiểu thì tạo trường mới. Giá trị lựa chọn của `enum` chỉ thêm, đổi nhãn hoặc đánh dấu `archived`; `value` bất biến. `pii` đổi được hai chiều bằng lệnh có nhật ký.
- Không có xoá hẳn trường. `archived` = ẩn khỏi admin, agent, metadata và không ghi được; giá trị cũ vẫn nằm trong bản ghi, khôi phục là thấy lại. Xoá hẳn trường và dữ liệu là việc riêng cùng C13, như xoá dữ liệu module (ADR-005 §5).
- Giới hạn: tối đa **30 trường active mỗi thực thể** mỗi workspace (bản ghi admin còn dùng được trên điện thoại). Đổi giới hạn là quyết định sản phẩm, không cần ADR.

### 2. Kiểu được phép

Kiểu dùng đúng tên và nghĩa `ColumnMeta.kind` (ADR-018 §1, `module-manifest.md` §3.1), lưu trong JSON như sau:

| `kind` | Giá trị JSON | Kiểm khi ghi | Lọc |
|---|---|---|---|
| `text` | chuỗi ≤ 500 ký tự, không xuống dòng | độ dài, cắt khoảng trắng hai đầu | `eq`, `in`, `isNull` |
| `longtext` | chuỗi ≤ 5.000 ký tự | độ dài | `isNull` |
| `phone` | chuỗi đã chuẩn hoá theo quy tắc SĐT của ADR-009 §5 | định dạng | `eq`, `in`, `isNull` |
| `email` | chuỗi chữ thường | định dạng | `eq`, `in`, `isNull` |
| `enum` | `value` của một lựa chọn chưa `archived` | thuộc danh sách | `eq`, `in`, `isNull` |
| `date` | `YYYY-MM-DD`, ngày lịch giờ Việt Nam (ADR-018 §7) | ngày hợp lệ | `isNull` (khoảng: §5) |

- Bản đầu đúng bằng allowlist admin C05 (ADR-019 §5) trừ `ref`, `member`, `datetime`. `int`, `money` (số nguyên đồng, luật 7), `bool` thêm khi renderer admin hỗ trợ; đó là thêm kiểu, tương thích.
- `ref`, `member` **không** dùng cho trường tự thêm: JSONB không có khoá ngoại, chặn xoá đích của ADR-018 §4 không thấy được. Cần thì viết lại khi có nhu cầu thật (khi đó A4 có khoá ngoại).
- Giá trị trống là **không có khoá** trong JSON; không lưu `null`, không lưu chuỗi rỗng.

### 3. Khai báo trong manifest (chuẩn 1.3, chờ hiện thực)

```ts
interface TableMeta {
  …;
  custom?: true;   // MỚI: bảng nhận trường do workspace tự thêm
}
```

- Module chọn bật cho từng bảng. Lõi không biết tên ngành; bảng nào mở là quyết định của module và PM. Chỉ bảng chính có truy vấn danh sách (ADR-009 §6) mới được khai; validator kiểm.
- Bảng khai `custom` phải có cột `custom jsonb NOT NULL DEFAULT '{}'` với ràng buộc `jsonb_typeof(custom) = 'object'` và kích thước tối đa 16 KB, cộng index `GIN (custom)` (toán tử mặc định `jsonb_ops`). Test manifest kiểm hai chiều như các cột khác (ADR-005 §6.6) và kiểm có index (ADR-009 §8).
- Cột `custom` **không** khai trong `columns`, không vào `search_text`, không phải cột nhật ký. Nếu module hoàn tác bằng snapshot thì bảng snapshot cũng có cột `custom`; test hoàn tác bắt buộc phủ trường tự thêm.
- Tên cột là `custom`, không dùng `ext` như `overview.md` §5 và ADR-005 viết, để không lẫn với `ext.<namespace>` của trường mở rộng do module khai (ADR-009 §6). Hai chỗ đó đã được cập nhật trỏ về ADR này khi duyệt (23/12/2026); ADR-009 §10 cũng vậy.
- `contract_hash` gồm cờ `custom` của bảng. Định nghĩa trường là dữ liệu, không vào hash; `schemaHash` của `platform.get_workspace_schema` gồm định nghĩa active (mục 5) để admin và agent tải lại khi đổi.

### 4. Ghi giá trị qua lệnh của module (Lớp lệnh)

```ts
// @kitbase/sdk: phần input tĩnh, giống nhau cho mọi lệnh tạo/sửa có custom
custom?: Record<string, string | null>;   // khoá = custom_field.key; null = xoá giá trị
                                          // bản đầu mọi kiểu là chuỗi; thêm int/money/bool thì nới kiểu (minor)

interface CommandContext {
  // …giữ nguyên ADR-002 §12, ADR-018 ctx.query, ADR-019 §8.2 ctx.config
  customFields(entity: EntityName): Promise<CustomFieldsHelper>;
}
interface CustomFieldsHelper {
  validatePatch(patch: unknown): Result<CustomPatch, RejectionDetails>;
  apply(current: Record<string, unknown>, patch: CustomPatch): Record<string, unknown>;
}
```

- Lệnh tạo/sửa của module sở hữu bảng nhận `custom`, gọi `ctx.customFields(entity)` **một lần**, kiểm rồi ghi cột `custom` cùng câu `UPDATE`/`INSERT` với cột thường, tăng `revision`, ghi snapshot như hiện nay. Không có lệnh lõi ghi vào bảng module.
- `ctx.customFields` đọc định nghĩa active của workspace trong transaction của lệnh, vai `kitbase_app`, RLS bật, chỉ cho bảng của chính module (theo tiền tố tên lệnh). Tối đa một câu SQL.
- Kiểm: khoá không tồn tại hoặc `archived` → `command.invalid_input` với `details.paths: ['custom.<key>']`; sai kiểu/độ dài → cùng mã, kèm `fieldCodes` khoá copy chung của lõi (`platform.custom_field.invalid_<kind>`), theo ADR-019 §8.1. Không lặp lại giá trị trong lỗi.
- Gửi patch: chỉ khoá đổi; khoá không gửi giữ nguyên (ADR-019 §3). Giá trị của trường `archived` trong bản ghi được giữ nguyên khi ghi patch khác.
- Bản nháp và áp dụng: định nghĩa trường không vào dấu vân tay. Đổi định nghĩa giữa lúc chạy thử và áp dụng thì lệnh chạy lại theo định nghĩa mới; khác kết quả hoặc bị từ chối thì theo luồng duyệt lại của ADR-002 §4 (như `ctx.config()`).
- Hoàn tác: `revision` vào nhật ký, giá trị cũ lấy từ snapshot của module, xung đột theo `revision` như hiện nay. Hai người sửa hai trường tự thêm khác nhau trên cùng bản ghi vẫn tính là xung đột khi hoàn tác; chấp nhận, giống cột thường.
- Quyền: ai có quyền lệnh sửa bản ghi thì sửa được trường tự thêm của bản ghi đó. Không có quyền theo trường (ADR-009 §7, G5).

### 5. Đọc, lọc và metadata (bổ sung ADR-009 §3, §6, §8)

- `platform.get_workspace_schema` thêm vào mỗi thực thể có `custom`: `customFields: Array<{ id, key, kind, label, pii, enumValues?, position }>` (`id` thêm theo "Làm rõ" 25/12/2026, #269; ADR-025 thêm các trường khác), chỉ trường active, chỉ khi actor đọc được thực thể. Mảng rỗng khi chưa có trường. Danh sách gồm cả trường đã lưu trữ chỉ có ở `platform.list_custom_fields`, cho người có `platform.manage_custom_fields`.
- Truy vấn danh sách trên bảng có `custom` nhận `include.custom?: true`; mỗi item thêm `custom: { [key]: value }`, chỉ khoá của trường active. Đọc cùng câu SQL lấy dòng, không thêm câu. Đường dẫn trường cho admin và agent: `<entity>.custom.<key>` (ví dụ `contact.custom.ngay_sinh`).
- Lọc: input `filter` nhận khoá `custom.<key>` với toán tử ở bảng mục 2. `eq`/`in` dịch sang `custom @> …` (dưới RLS không dùng index GIN, xem "Làm rõ" 25/12/2026 ở đầu), `isNull` dịch sang `NOT (custom ? key)`. Khoá không tồn tại hoặc `archived` → `query.invalid_input`. Bộ lọc có tên khai trong manifest (ADR-019 §1) **không** được tham chiếu trường tự thêm vì manifest không biết khoá của workspace.
- **Chưa sắp, chưa lọc khoảng, chưa tìm `q`** theo trường tự thêm. Cần thì làm theo mục "Khi nào xem lại".
- Giới hạn ADR-009 §8 giữ nguyên; lọc theo trường tự thêm tính vào số điều kiện. Mục tiêu đo: p95 < 300 ms trên fixture ADR-009 (50.000 dòng/workspace) với 20 trường tự thêm có dữ liệu và một điều kiện `eq` trên trường tự thêm.
- Dữ liệu cá nhân: metadata, JSON Schema output và cổng LLM dùng `pii` của định nghĩa như `pii` của cột. Log không ghi giá trị, khoá lọc hay nhãn trường (luật 6, ADR-009 §7).

### 6. Lệnh quản lý trường, quyền, agent

| Lệnh | Việc | Đảo ngược |
|---|---|---|
| `platform.define_custom_field` | Tạo trường: `entity`, `label`, `kind`, `pii`, `enumValues?` | `platform.archive_custom_field` |
| `platform.update_custom_field` | Đổi nhãn, vị trí, `pii`, thêm/đổi nhãn/ẩn lựa chọn enum | Chính nó với giá trị từ snapshot |
| `platform.archive_custom_field` | Ẩn trường, giữ dữ liệu | `platform.restore_custom_field` |
| `platform.restore_custom_field` | Hiện lại (kiểm giới hạn 30) | `platform.archive_custom_field` |
| `platform.reorder_custom_fields` (làm rõ 29/12/2026, #273) | Đặt thứ tự mọi trường active của một thực thể trong một lần | `platform.revert_custom_field_order` (nội bộ, chỉ khi hoàn tác) |

- Quyền mới `platform.manage_custom_fields`, `grant: 'owner_only'` (ADR-015): đổi cấu trúc dữ liệu chung của cả workspace. Kit không cấp được cho Nhân viên (quyết định 1).
- `fieldId` lấy từ `customFields[].id` của metadata (trường active) hoặc từ truy vấn `platform.list_custom_fields` (gồm trường đã lưu trữ, cùng quyền trên), theo "Làm rõ" 25/12/2026, #269.
- Cả năm lệnh công khai `agent: 'propose'`: agent (C12, C08 sau này) chỉ tạo bản nháp, Chủ duyệt. Kit có thể khai trường mẫu bằng `seed` là danh sách lệnh `define_custom_field` (ADR-005 §2), không cần cơ chế riêng.
- Lệnh kiểm `entity` thuộc module **đang active** và bảng có `custom`. Module bị tắt: định nghĩa giữ nguyên, ẩn theo module (ADR-005 §5); bật lại là thấy lại.
- Nhãn trường là dữ liệu người dùng: agent và cổng LLM coi nhãn là dữ liệu, không phải chỉ dẫn (chống chèn lệnh qua nhãn).

#### Đổi thứ tự trường (làm rõ 29/12/2026, #273)

**Hợp đồng.** `platform.reorder_custom_fields`, công khai, `risk: 'write'`, `sources: ['admin', 'agent']`, `agent: 'propose'`, quyền `platform.manage_custom_fields` và kiểm lại thành viên là Chủ như các lệnh trên.

```ts
input:  { entity: string; expectedFieldIds: UUID[]; fieldIds: UUID[] } // mỗi mảng 2–30 phần tử
output: { entity: string }
```

- `expectedFieldIds` là thứ tự người gọi đang thấy, `fieldIds` là thứ tự muốn có. Cả hai là **toàn bộ** trường active của `entity`, lấy từ `customFields[entity]` của metadata hoặc phần active của `platform.list_custom_fields`.
- Trường có `kind` bản này chưa biết (§8.4) không có trong hai nguồn đó, nên không tính vào danh sách và giữ nguyên `position`.

**Khi danh sách đã đổi so với lúc mở trang.** Lệnh so `expectedFieldIds` với thứ tự hiện tại (`ORDER BY position, key`), cả tập trường lẫn thứ tự. Khác thì từ chối, không ghi gì. Một luật này phủ mọi trường hợp: Chủ khác vừa đổi thứ tự; có trường vừa thêm, lưu trữ hoặc khôi phục; bản nháp của agent đã cũ lúc Chủ duyệt. Hai Chủ cùng bấm thì người tới trước được áp dụng, người tới sau bị từ chối. Sửa nhãn hay lựa chọn của một trường không làm danh sách cũ đi.

| Tình huống | Mã |
|---|---|
| `fieldIds` có phần tử trùng, hoặc không cùng tập với `expectedFieldIds` | `command.invalid_input`, `fieldCodes.fieldIds` = `platform.custom_field.invalid_order` (mới) |
| `fieldIds` giống hệt `expectedFieldIds` | `command.invalid_input`, `fieldCodes.fieldIds` = `platform.custom_field.nothing_to_update` (có sẵn) |
| Danh sách hiện tại khác `expectedFieldIds` (gồm cả `id` không tồn tại hoặc của workspace khác) | `platform.custom_field.order_changed` (mới), `paths: ['expectedFieldIds']` |
| `entity` không khai `custom` hoặc module đang tắt | `platform.custom_field.entity_unavailable`, `paths: ['entity']` |
| Không phải Chủ | `workspace.forbidden` |

**Ghi vị trí: hoán đổi chỗ, không đánh số lại từ 0.** Lấy các `position` hiện có của danh sách theo thứ tự hiện tại `p₀ ≤ p₁ ≤ …`, đặt `q₀ = p₀`, `qᵢ = max(pᵢ, qᵢ₋₁ + 1)`, rồi `fieldIds[i]` nhận `qᵢ`. Chỉ ghi dòng có `position` thật sự đổi: `revision + 1`, `updated_at`.

- Dữ liệu bình thường (không trùng) thì `q = p`: chuyển lên hoặc xuống một bậc ghi đúng hai dòng. Khoảng trống của trường đã lưu trữ được giữ, nên khôi phục là về đúng chỗ.
- Dữ liệu cũ có `position` trùng (do `update_custom_field.position` cho đặt tự do) được tách ra ngay trong lần đổi thứ tự đầu tiên, có thể ghi nhiều hơn hai dòng. Không backfill: trước lần đó thứ tự vẫn xác định nhờ `key`.

**Vị trí khi tạo, lưu trữ, khôi phục** (giữ như code hiện tại, không sửa ba lệnh này):

- Tạo: `max(position) + 1` tính cả trường đã lưu trữ, nên luôn đứng cuối.
- Lưu trữ: giữ `position`.
- Khôi phục: dùng lại `position` cũ, tức về chỗ cũ giữa các trường còn lại, kể cả khi thứ tự đã đổi trong lúc lưu trữ. Nhờ vậy Hoàn tác của "Lưu trữ" không làm trường nhảy xuống cuối. Nếu trùng `position` với trường khác (chỉ khi dữ liệu có trùng, hoặc `position` được đặt tay) thì xếp theo `key`; Chủ chuyển lại nếu cần.

**Khoá.** Thứ tự, đúng chiều của `restore_custom_field` và của bước kiểm xung đột khi hoàn tác (ADR-002 §8):

1. Khoá dòng: mọi trường active của `entity`, `ORDER BY id FOR UPDATE`.
2. `assertEntity` (khoá vòng đời module của workspace), rồi `lockEntity` (khoá theo thực thể, chung với tạo và khôi phục).
3. **Đọc lại** danh sách active sau khi có đủ khoá, rồi mới so `expectedFieldIds` và tính `q`. Không dùng kết quả của bước 1: trường vừa tạo hoặc khôi phục xen giữa chỉ thấy ở lần đọc này.

Không lấy khoá thực thể trước khoá dòng: `update`, `archive`, `restore` và lô hoàn tác đều giữ dòng trước. Lô nhiều lệnh vẫn có thể khoá chéo; bộ chạy lệnh đã tự thử lại `40P01`/`55P03`.

**Hoàn tác.** Nhật ký chỉ giữ giá trị đơn (`journalFields` bỏ mảng), nên lệnh ngược **không** dựng được từ `input.fieldIds`. Dùng lại bảng snapshot:

- Với mỗi dòng sắp ghi, lưu một `platform.custom_field_snapshot` trước khi ghi. `inverse.build` lấy `id` các snapshot từ `changes` (dòng `insert` của `platform.custom_field_snapshot`, cột `rowId`) và trả một lệnh `platform.revert_custom_field_order({ snapshotIds })`.
- Lệnh ngược: `visibility: 'internal'`, `sources: ['undo']`, `agent: 'forbidden'`, cùng quyền và kiểm Chủ, output `{ entity }`. Các snapshot phải thuộc cùng một `entity`; thiếu thì `platform.custom_field.snapshot_not_found`. Lệnh khoá dòng theo `id` tăng dần rồi khoá như bước 2, **chỉ** đặt lại `position`, và lưu snapshot mới. Lệnh ngược của nó là chính nó, nên làm lại được.
- Xung đột: lõi so `revision` của các dòng đã ghi (ADR-002 §8). Trường đã chuyển mà bị sửa, chuyển hoặc lưu trữ sau đó → `command.undo_conflict`, không ghi gì. Thay đổi ở trường khác (thêm trường mới, đổi chỗ hai trường khác) không chặn: các trường của lần chạy về chỗ cũ, phần còn lại giữ nguyên. Không có gì xen giữa thì cả danh sách về đúng thứ tự trước đó.
- Hệ quả của `revision + 1`: Hoàn tác của lần sửa nhãn **trước** khi trường bị chuyển cũng bị `undo_conflict` (như khi đặt `position` bằng lệnh sửa hiện nay), và con trỏ trang đang sắp theo trường đó hết hạn (ADR-025 §7).

**Nhật ký và sự kiện.** Một lần gọi là một lần chạy, một dòng nhật ký; `audit.input` và `audit.output` là `['entity']`. Mỗi trường có `position` đổi phát một `platform.custom_field_updated` v1 (payload §7 không đổi). Không thêm loại sự kiện: sự kiện gắn với từng trường, và chưa có consumer nào cần cả danh sách.

**Test bắt buộc** (Postgres thật, vai `kitbase_app`, RLS bật):

1. Đổi chỗ hai trường: đúng hai dòng được ghi, một lần chạy, hai `custom_field_updated`; metadata và `list_custom_fields` ra thứ tự mới. Hoàn tác về đúng thứ tự và `position` cũ; hoàn tác của hoàn tác ra lại thứ tự mới.
2. `expectedFieldIds` cũ sau khi: Chủ khác đổi thứ tự, thêm, lưu trữ, khôi phục trường → `order_changed`, không ghi dòng, sự kiện hay snapshot nào. Sửa nhãn xen giữa → vẫn áp dụng.
3. Chạy đồng thời thật (hai kết nối): hai lệnh đổi thứ tự → một áp dụng, một `order_changed`; đổi thứ tự cùng lúc tạo, và cùng lúc khôi phục trường → không mất trường, không trùng `position`, không treo; đổi thứ tự cùng lúc hoàn tác một lần đổi khác → không treo, kết quả là của một trong hai thứ tự chạy.
4. `position` trùng sẵn (đặt bằng `update_custom_field`): thứ tự ra đúng `fieldIds`, hết trùng; hoàn tác về đúng thứ tự cũ.
5. Lưu trữ trường ở giữa, đổi thứ tự các trường còn lại, khôi phục → về chỗ cũ, không trùng. Tạo trường mới sau khi đổi thứ tự → đứng cuối.
6. Hoàn tác khi trường đã chuyển bị sửa tiếp → `command.undo_conflict`; khi chỉ có trường khác được thêm → áp dụng.
7. Input sai: trùng, thiếu, thừa, giống hệt, một phần tử. `entity` không có `custom`; module tắt. Nhân viên bị `workspace.forbidden`. `id` của workspace khác → `order_changed`, dữ liệu workspace kia không đổi.
8. Agent chỉ tạo được bản nháp; danh sách đổi trước khi duyệt → `order_changed` lúc áp dụng.
9. Trường có `kind` lạ: không có trong danh sách, không chặn lệnh, giữ nguyên `position`.

**Không chọn:** (1) đánh số lại 0…n−1: trường đã lưu trữ mất chỗ cũ, và một lần chuyển có thể ghi mọi trường nên chặn hoàn tác của những lần sửa không liên quan; (2) chỉ gửi `fieldIds`, không gửi thứ tự đang thấy: người tới sau ghi đè lần chuyển của người trước mà không ai biết; (3) khôi phục luôn xuống cuối: hoàn tác "Lưu trữ" không về như cũ; (4) hai lệnh sửa trong một lô: vẫn thiếu kiểm danh sách cũ, và để lại hai mục lệnh cho một thao tác.

### 7. Sự kiện

- Lệnh quản lý phát `platform.custom_field_defined`, `platform.custom_field_updated`, `platform.custom_field_archived`, `platform.custom_field_restored` (version 1, outbox cùng transaction): `{ fieldId, entity, key, kind, pii }`. **Không có nhãn** (có thể chứa thông tin kinh doanh, không cần cho consumer).
- Sự kiện cập nhật của module sở hữu bản ghi có thể thêm `customChanged?: string[]` (danh sách `key` đổi, không có giá trị). Trường optional nên giữ version của sự kiện (ADR-004 §2). Luật tự động theo trường tự thêm (C09) quyết khi có ADR-011.

### 8. Ảnh hưởng khi khách tự nâng cấp (tự host)

Đây là lý do chính chọn A5 thay vì A1.

1. **Mọi bản cài cùng một schema.** Trường tự thêm là dòng dữ liệu, không là cột. Migration của bản phát hành chạy giống nhau ở mọi máy khách và được test một lần trong CI; không có migration nào phụ thuộc trường mà khách đã thêm.
2. **Migration của Kitbase không bao giờ đọc hay sửa khoá trong `custom`** của khách, không đổi nghĩa `kind` đã phát hành, không đổi định dạng giá trị đã lưu. Đổi định dạng (nếu buộc phải) là migration dữ liệu có ADR riêng, chạy sau bước sao lưu của #167.
3. **Bật `custom` cho một bảng đã có dữ liệu** (ví dụ `contacts.contact` khi có story):
   - `ALTER TABLE … ADD COLUMN custom jsonb NOT NULL DEFAULT '{}'::jsonb`: Postgres 11 trở lên chỉ ghi metadata, không viết lại bảng.
   - Ràng buộc thêm bằng `ADD CONSTRAINT … NOT VALID` rồi `VALIDATE CONSTRAINT` để không giữ khoá độc quyền trong lúc quét.
   - `CREATE INDEX … USING gin (custom)` thường (migration chạy trong transaction nên không dùng `CONCURRENTLY`). Với cột toàn `{}`, index dựng trong vài giây ở quy mô doanh nghiệp nhỏ; nâng cấp chạy lúc ứng dụng dừng theo quy trình #167.
   - Bảng snapshot thêm cột tương ứng; snapshot cũ nhận `{}`.
   - Không backfill, không chạy lệnh nghiệp vụ trong migration.
4. **Quay về bản cũ sau khi khôi phục:** bản cũ phải bỏ qua định nghĩa có `kind` lạ (coi như `archived` khi đọc, từ chối khi ghi), để bản cài nâng lên rồi khôi phục về không gãy. Vì vậy từ bản đầu tiên hiện thực, bộ đọc phải chịu được `kind` chưa biết; thêm `kind` mới luôn là thay đổi cộng thêm.
5. **Kit nâng lên thêm cột sẵn có trùng nghĩa** với trường khách đã tự thêm (ví dụ kit thêm "Ngày sinh" chính thức): không tự gộp, không đổi tên. Hai thứ nằm ở hai không gian tên khác nhau (`contact.birth_date` và `contact.custom.ngay_sinh`). Gộp là lệnh riêng có bản nháp, làm khi có nhu cầu.
6. **Sao lưu, khôi phục, chuyển workspace:** định nghĩa và giá trị nằm trong bảng thường, đi cùng `pg_dump` như mọi dữ liệu khác; không có đối tượng schema riêng theo workspace cần dựng lại.

### 9. Việc áp dụng ngay, trước khi hiện thực

Chỉ để C05/C08 "chừa chỗ", không phải code trường tự thêm:

- **C08:** công cụ đọc và mô tả dữ liệu cho agent sinh từ `platform.get_workspace_schema` và output của truy vấn, không liệt kê cột cố định trong prompt hay code agent. Khi `customFields` xuất hiện, agent dùng được mà không sửa C08. Che dữ liệu cá nhân theo cờ `pii` trong metadata/schema, không theo tên cột.
- **Admin (C05):** renderer giữ hướng metadata hiện có; không thêm gì bây giờ. Hiển thị và nhập trường tự thêm trên form/chi tiết, màn quản lý trường cần spec PM và thiết kế UX trước khi Dev làm.

### 10. Trình tự hiện thực (khi có story được duyệt)

| Bước | Nội dung | Phụ thuộc |
|---|---|---|
| 1 | Bảng `platform.custom_field` + snapshot, nới ngoại lệ `register_business_table`, bốn lệnh, quyền, sự kiện; test RLS A↔B, hoàn tác, giới hạn | không |
| 2 | SDK `TableMeta.custom`, input `custom`, `ctx.customFields`, validator và test manifest (cột, index, snapshot) | 1 |
| 3 | Bộ chạy truy vấn: `include.custom`, lọc `custom.<key>`, metadata `customFields`, `schemaHash`; đo p95 | 1, 2 |
| 4 | Module đầu tiên bật `custom` (migration theo §8.3), lệnh tạo/sửa nhận `custom`, test chạy thử/áp dụng/hoàn tác | 2 |
| 5 | Admin: màn quản lý trường, form và chi tiết hiện trường tự thêm | 3, 4, spec + UX |
| 6 | Agent: kỹ năng đề xuất thêm trường (C12) | 1, C08 |

Bước 1–3 song song được với bước 5 phần thiết kế. Mỗi bước ghi chú thay đổi chuẩn manifest 1.3 vào `module-manifest.md` §9.

## Hệ quả

**Với product owner:**

- Câu "thêm cột X được không" có câu trả lời thống nhất cho admin và agent, và không phải đổi cấu trúc cơ sở dữ liệu ở máy khách.
- Cập nhật phiên bản ở máy khách không bị ảnh hưởng bởi trường khách đã tự thêm.
- Bản đầu chưa sắp xếp, chưa tìm kiếm, chưa lọc "từ ngày… đến ngày…" theo trường tự thêm. Không có trường kiểu liên kết tới bản ghi khác hay tới thành viên.
- Không xoá được trường, chỉ ẩn; dữ liệu còn giữ.

**Với đội:**

- Dễ: không DDL lúc chạy, không quyền mới cho DB; RLS, xoá, hoàn tác đi theo dòng của module; hợp đồng tách khỏi cách lưu.
- Khó hơn: lõi tự kiểm kiểu giá trị JSON (Postgres không kiểm); mỗi module bật `custom` phải nối helper vào lệnh tạo/sửa và snapshot; bộ chạy truy vấn có thêm một nhánh lọc.
- Việc phải làm thêm: copy cho lỗi chung `platform.custom_field.*` và màn quản lý (UX/PM khi có story); PM xếp lịch hiện thực (quyết định 5). Đã xong khi duyệt: `overview.md` §5, ADR-005 (dòng "Cột JSONB `ext`"), ADR-009 §10 trỏ về ADR này.

## Quyết định người dùng đã chốt (23/12/2026)

Người dùng duyệt ADR và đồng ý cả 5 đề xuất (PR #186, issue #144):

1. **Ai được thêm/sửa/ẩn trường:** chỉ Chủ (`owner_only`, §6). Kit không cấp được cho Nhân viên; mở rộng sau khi có khách cần thì cần ADR bổ sung (đổi `grant` theo ADR-015).
2. **Kiểu trường bản đầu:** chữ, đoạn văn, SĐT, email, lựa chọn, ngày (§2, đúng allowlist admin C05). Số, tiền, có/không thêm khi renderer admin hỗ trợ (thay đổi cộng thêm). Không `ref`, `member`, `datetime`.
3. **Lọc bản đầu:** chỉ "bằng / thuộc danh sách / trống" (`eq`, `in`, `isNull`, §5). Chưa sắp, chưa tìm `q`, chưa lọc khoảng; xem lại theo mục dưới.
4. **Giới hạn:** 30 trường active mỗi loại dữ liệu mỗi workspace (§1). PM đổi được mà không cần ADR.
5. **Lịch hiện thực:** ADR không xếp lịch; PM đưa vào roadmap (gợi ý cùng hoặc sau C12, nơi agent gặp câu hỏi này nhiều nhất). Trước đó chỉ áp dụng §9.

## Khi nào xem lại

- Cần sắp xếp hoặc lọc khoảng theo trường tự thêm, hoặc p95 lọc trường tự thêm vượt 300 ms trên fixture ADR-009, hoặc (làm rõ 25/12/2026) biết một bản cài có bảng `custom` vượt 200.000 dòng một workspace (tự host nên biết qua khách báo, cảnh báo `custom.scale` trong gói `report` theo làm rõ 27/12/2026, hoặc kit ngành dự kiến bảng lớn như đơn hàng): chuyển sang A4 (bảng giá trị có kiểu theo module) bằng migration dữ liệu, giữ nguyên hợp đồng §3–§6.
- Cần kiểu `ref`/`member`, nhiều lựa chọn, công thức hay trường tính: ADR mới.
- Có yêu cầu bảng tự tạo (N07 đạt điều kiện ≥ 3 khách cùng xin): ADR "bảng động" riêng như ADR-005 đã hẹn; không mở rộng ADR này thành bảng tự tạo.
- Có module của bên thứ ba (N26): xem lại việc lõi cấp `ctx.customFields` cho module ngoài.
