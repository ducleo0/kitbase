# Kiến trúc · vùng của `tech-lead`

| File | Nội dung |
|---|---|
| `overview.md` | Kiến trúc hệ thống (bản brainstorm; bản có sơ đồ: `docs/research/kien-truc-he-thong.html`). Chỗ nào ADR đã chốt khác thì ADR thắng |
| `adr/ADR-NNN-*.md` | Quyết định kiến trúc |
| `module-manifest.md` | Chuẩn manifest module và kit, kèm ví dụ module `orders` và kit `retail` |
| `epics/<mã>.md` | Task kỹ thuật của từng epic (bước 3): story → ADR, hợp đồng, migration, thứ tự, câu hỏi mở |

## Danh mục ADR

| Số | Tên | Trạng thái | Quyết định một dòng |
|---|---|---|---|
| [ADR-001](adr/ADR-001-stack-va-monorepo.md) | Stack kỹ thuật và cấu trúc monorepo | đã duyệt | TypeScript 6 trên Node 24; pnpm 11 workspaces; Hono 4; Kysely 0.29 + SQL migration; zod 4; Postgres 18 là hạ tầng duy nhất (không Redis); admin Vite + React; website Astro 7 SSR; Vitest 4 + testcontainers + Playwright; ESLint + dependency-cruiser; 3 tiến trình (`api`, `workers`, `storefront`); nơi đặt máy chủ chờ luật sư |
| [ADR-002](adr/ADR-002-lop-lenh.md) | Lớp lệnh: chạy thử, bản nháp, áp dụng, nhật ký, hoàn tác | đã duyệt | Mọi ghi đi qua lô lệnh trong một transaction. Trigger Postgres ghi nhật ký và chặn ghi ngoài lệnh. Chạy thử → ChangeSet (ROLLBACK). Áp dụng = chạy lại với ID cũ; lệch dấu vân tay thì bắt duyệt lại. Agent chỉ có `dryRun`. Hoàn tác = lệnh đảo ngược có kiểm xung đột. Lệnh `external` không hoàn tác. Chống trùng bằng khoá trong cùng transaction |
| [ADR-003](adr/ADR-003-phan-tach-workspace.md) | Phân tách workspace: `workspace_id`, RLS, vai trò | đã duyệt | Bảng chung + `workspace_id` + RLS ép buộc. Đặt workspace bằng `set_config(…, true)` trong `withWorkspace`; không đặt thì trả rỗng. Khoá ngoại và unique luôn có `workspace_id`. Role `kitbase_app` / `kitbase_sys`, không role nào `BYPASSRLS`. Vai trò Chủ shop / Nhân viên kiểm ở ứng dụng. CI quét mọi bảng và test rò rỉ A↔B |
| [ADR-004](adr/ADR-004-outbox-su-kien-hang-doi.md) | Outbox, sự kiện và hàng đợi việc nền trên Postgres | đã duyệt | Bảng `outbox_event` ghi cùng transaction; một bộ chuyển phát tạo việc pg-boss 12 cho từng subscriber. Sự kiện có phiên bản và `aggregate_seq`. Consumer chống trùng theo `event_id` và giữ thứ tự theo bản ghi gốc. Gọi ngoài theo 3 bước có khoá chống trùng. Webhook vào `webhook_inbox`. Xem lại khi > 200 sự kiện/giây hoặc độ trễ p95 > 5 giây |
| [ADR-005](adr/ADR-005-manifest-module-kit.md) | Chuẩn manifest module và kit | đã duyệt | Manifest viết bằng TypeScript (`defineModule`, `defineKit`); kit chỉ là dữ liệu tuần tự hoá được. Migration chạy lúc deploy; cài/gỡ module là lệnh ghi dữ liệu; gỡ = ẩn, giữ dữ liệu. Trường mở rộng ở bảng phụ. Không sandbox ở MVP. Ranh giới giữ bằng `exports`, pnpm, dependency-cruiser, kiểu DB theo module, test manifest |
| [ADR-006](adr/ADR-006-xac-thuc-phien-dang-nhap.md) | Xác thực, phiên đăng nhập và mời nhân viên | đã duyệt | Better Auth 1.x tự host trong `api` (schema `auth`): email liên kết + mã 6 số, và Google; không mật khẩu. Phiên lưu Postgres, cookie host-only 30 ngày. Pilot chỉ cho đăng ký theo danh sách. Mời Nhân viên qua lệnh `identity.*` (chỉ Chủ shop, agent không được), hạn 7 ngày, email phải khớp |
| [ADR-009](adr/ADR-009-truy-van-api-doc.md) | Truy vấn công khai và API đọc dữ liệu | đã duyệt 03/11/2026 | Truy vấn danh sách khai báo (`defineCollectionQuery`) + bộ chạy chung trong lõi; `defineQuery` giữ cho truy vấn tự viết. `POST /api/w/:id/queries` lô 1–20 trong transaction chỉ đọc. Lọc AND theo kiểu cột, sắp một trường, keyset con trỏ chỉ chứa id, đếm tối đa 10.000. Tìm không dấu bằng `unaccent` + `pg_trgm`. Trường mở rộng và tiêu đề tham chiếu đọc theo lô, kiểm quyền riêng. `platform.get_workspace_schema` trả metadata lọc theo quyền. Đánh dấu `pii` trên kết quả, không log input. Giới hạn cứng và CI kiểm index |
| [ADR-014](adr/ADR-014-thao-tac-ngoai-workspace.md) | Thao tác ngoài một workspace: tạo và chọn workspace, lời mời | đã duyệt | Actor và quyền `account` cho hai lệnh nền tảng (tạo workspace, nhận lời mời). Token lời mời ký HMAC + `send_seq`, không lưu token. `kitbase_sys` đọc thêm tên workspace và lời mời; bảng toàn cục `identity.account_state` lưu workspace dùng gần nhất. Email thành viên chép vào `identity.member`. Email gửi thẳng tới khi có C04. Bổ sung ADR-002, 003; thay một phần ADR-006 §3, §4 |
| [ADR-015](adr/ADR-015-khoa-quyen-loi.md) | Khoá quyền lõi, khoá chỉ dành cho Chủ, cách tính quyền | đã duyệt | Khoá khai thêm `grant`: `owner_only` (kit không cấp được), `all_members` (chỉ nền tảng), `kit` (mặc định). Bốn khoá lõi `identity.*`. Tập khoá tính mỗi request, gắn vào actor; admin nhận danh sách khoá để ẩn chức năng. CI chặn kit cấp khoá `owner_only` |
| [ADR-016](adr/ADR-016-registry-vong-doi-module-kit.md) | Registry lõi và vòng đời module, kit trong C02 | đã duyệt | Giải quyết gộp Q1/Q3–Q7: lõi active ngầm định, một kit/workspace, gate theo hợp đồng/semver, snapshot bất biến ghi sau migration; preset chưa chạy, không tự đổi version/config đã cài; hạ tầng deploy chuyển C14. Thay một phần ADR-005 §3–5 |
| [ADR-017](adr/ADR-017-chuyen-phat-su-kien-viec-nen-c04.md) | Chuyển phát sự kiện, việc nền và vòng đời module trong C04 | đã duyệt | Subscriber chỉ nghe sự kiện của chính module, `dependsOn` trực tiếp và lõi; `external` chỉ cho lõi tới C10. Lọc module active lúc chuyển phát và lúc chạy, không nhận bù khi bật lại. Thứ tự theo con trỏ chuyển phát/xử lý (`prevSeq`), sửa ADR-004 §5. Gỡ kẹt bằng `pnpm ops:jobs retry/skip` có nhật ký. `job_failure` + `ops_alert` + log mã cố định. Schema pg-boss qua migration, hàng đợi tạo lúc deploy. Email mời qua subscriber, bỏ `emailFailed`; email đăng nhập, thu hồi phiên giữ trong `api`. Bổ sung ADR-003 §3, ADR-016 §7; thay một phần ADR-004 §5, ADR-014 §6 |

## ADR cần viết tiếp

Số 007–013 dưới đây đã được giữ chỗ, và ADR đã duyệt nhắc tới chúng theo số (ví dụ ADR-006 nhắc ADR-008). ADR mới phát sinh trong lúc làm epic lấy số tiếp từ 014 (ADR-014, ADR-015 từ C01; ADR-016 từ C02; ADR-017 từ C04).

Không tách hay gộp ADR nào trong 6 ADR lõi. ADR-002 dài, nhưng nháp, áp dụng, hoàn tác và chống trùng phụ thuộc chặt vào nhau nên giữ chung.

| Số dự kiến | Tên | Cần trước | Vì sao cần |
|---|---|---|---|
| ADR-007 | Cổng LLM và nhà cung cấp LLM | E05 (GĐ1) | M10 chỉ cho khoảng 150đ tiền LLM mỗi tin nhắn (ADR-001), nên phải chọn model theo việc, cache prompt và hạn mức cứng. Một nhà cung cấp (N23) nhưng định dạng công cụ trung lập. Che dữ liệu cá nhân, **nhưng** tạo đơn từ đoạn chat dán vào (PDR-003) buộc phải gửi tên, SĐT, địa chỉ khách cho LLM (`needsPii`). Đây là chuyển dữ liệu ra nước ngoài, cần luật sư. Còn: đếm token theo workspace, eval làm cổng khi đổi model |
| ADR-008 | Nơi đặt máy chủ, vùng dữ liệu, sao lưu, email, kho tệp, CDN | Sau buổi luật sư (GĐ0); staging trước cuối GĐ1; production trước GĐ3 | Chọn H1 (PaaS Singapore) hay H2 (cloud trong nước) theo kết luận về lưu dữ liệu trong nước. Sao lưu và diễn tập khôi phục (E15). Dịch vụ gửi email (ADR-006). Kho tệp S3. CDN cho website. Quy trình truy cập khẩn cấp vào dữ liệu production |
| ADR-009 | Lớp truy vấn và tìm kiếm (**đã duyệt 03/11/2026**, xem danh mục) | C05 | Hình dạng truy vấn REST, lọc và phân trang dùng chung cho admin tự sinh và công cụ đọc của agent. Ghép trường mở rộng (ADR-005 C3). Read model. Tìm kiếm tiếng Việt không dấu bằng Postgres (`unaccent`, `pg_trgm`), không Elasticsearch. Tìm kiếm vector hoãn |
| ADR-010 | Dựng website, publish có phiên bản, xem trước | E09 (GĐ2) | SSR + cache CDN hay dựng tĩnh. Publish = trỏ tới bản chụp cấu hình có phiên bản; quay lại bản cũ = đổi con trỏ + xoá cache. Xem trước ChangeSet trên website (ADR-002 §4). Design linter; kiểm tra lúc render (Playwright + axe + Lighthouse) trong worker |
| ADR-011 | Bộ máy luật và tự động hoá mẫu | E13 (GĐ3); phần luật đồng bộ nếu E03 cần sớm hơn | Luật đồng bộ (trong transaction) và bất đồng bộ (qua `platform.rules`). Kiểm vòng lặp tĩnh, giới hạn độ sâu và số lần chạy, `rule_run`. Xem trước hệ quả trên bản nháp |
| ADR-012 | Quan sát hệ thống và log | Log cơ bản từ GĐ1; đủ trước GĐ3 (E15) | Danh sách trường che trong pino. Dịch vụ theo dõi lỗi (là một bên xử lý dữ liệu, cần làm sạch dữ liệu cá nhân). Báo động độ trễ outbox, hàng việc lỗi, chi phí LLM |
| ADR-013 | Lưu bí mật của connector | E10 (GĐ3) | Mã hoá token GHN, ZNS, PayOS (KMS của nhà cung cấp hay mã hoá ở ứng dụng với khoá trong biến môi trường), xoay vòng khoá. Không bao giờ đưa vào ngữ cảnh agent |

Ngoài ra: **thư viện component không kiểu dáng** cho `packages/ui` (Radix hay React Aria) chốt cùng UX khi dựng `packages/ui`, ghi bổ sung vào ADR-001.

## Ghi chú

ADR-001–006 có trích `prd-mvp.md` và PDR-001–003. Các file này đã xoá ngày 24/10/2026 theo PDR-004 (lõi trước, kit Bán lẻ hoãn); xem trong lịch sử git nếu cần. Ví dụ module `orders` và kit `retail` trong `module-manifest.md` chỉ để minh hoạ cú pháp manifest.
