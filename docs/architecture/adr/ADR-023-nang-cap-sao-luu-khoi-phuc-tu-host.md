# ADR-023 · Nâng phiên bản, sao lưu và khôi phục bản tự host (C14)

Trạng thái: **đã duyệt** 23/12/2026 (chat chính duyệt theo uỷ quyền của product owner, sau lượt soát độc lập của Tech Lead ở PR #212). P1–P5 đã chốt, xem mục "Quyết định của product owner".
Ngày: 23/12/2026 · soát lại 23/12/2026 theo `main` tại `f29b1b8` và spec C14 (PR #209) · làm rõ 24/12/2026 theo PR #228 (§6 ai nhận mật khẩu `kitbase_backup`, §8 ai dọn `ops_run`; không đổi hướng) · làm rõ 25/12/2026 theo PR #279 (§7 thứ tự bước 4–5: dừng dịch vụ rồi mới sao lưu `pre-restore`; không đổi hướng) · **sửa 29/12/2026 theo issue #347** (§2 bước 1 cách nhận biết dữ liệu mới hơn, §3 thêm quy tắc 8–11 về thứ tự migration, §4, §10; quyết định A2, E2 giữ nguyên)
Issue: #167 · Nguồn: PDR-005, `docs/product/roadmap.md` §2 M2, §3; spec C14 `docs/product/epics/C14-van-hanh-tu-host/` (PR #209: mục "Quyết định" C14-Q1–Q5, N56–N62)
Dựa trên: ADR-022 (đóng gói và cài đặt, **đã duyệt** 23/12/2026, PR #172). Điểm dùng tới ghi ở mục "Điểm dùng từ ADR-022".
Bổ sung: ADR-003 §3 (role `kitbase_backup`, ngoại lệ `BYPASSRLS` có giới hạn), ADR-016 §5–§6 (trả lời phần giao cho C14, bỏ `kitbase_registry`), ADR-017 §5 (báo động chỉ đọc trên máy, không gửi ra ngoài ở C14), ADR-022 §1 (dịch vụ thứ sáu `backup`), §4 (biến mới). Thay phần "sao lưu" của ADR-008 (giữ chỗ, chưa viết) cho bản tự host.

## Bối cảnh

Từ 22/12/2026 Kitbase là phần mềm khách tự cài (PDR-005). Mỗi bản cài là một máy chủ của khách mà mình không trực tiếp vận hành: không có staging, không có giám sát tập trung, không có đội trực. Người quản trị bản cài (thường là mình cài hộ, Q1a) **tự nâng phiên bản và tự sao lưu**. Mốc M2 phải xong trước khi bất kỳ khách nào nhập dữ liệu thật: lỗi migration hay mất dữ liệu trên máy khách khó sửa từ xa hơn nhiều so với SaaS.

Issue #167 hỏi sáu câu: (1) nâng bằng gì, sao lưu trước, migration an toàn, lỗi thì quay về thế nào; (2) nhảy từ v0.5 thẳng lên v0.9 được không; (3) snapshot module/kit và đổi major (ADR-016 §5–§6); (4) sao lưu cái gì, theo lịch, ở đâu, giữ bao lâu; (5) lệnh khôi phục, diễn tập là tiêu chí nghiệm thu; (6) người cài xem lỗi ở đâu để báo cho mình mà không lộ dữ liệu cá nhân.

Hiện trạng mã (`8ef6d1b`):

- `pnpm db:migrate` (`packages/platform/tenancy/migrations/runner.ts`): tạo role → Kysely `Migrator.migrateToLatest()` → kiểm hợp đồng module → đăng ký snapshot và tạo hàng đợi pg-boss (`registry/deployment.ts`). Kysely 0.29 chạy **mọi migration đang chờ trong một transaction**, có khoá advisory chống hai lần migrate song song. Đăng ký snapshot và tạo hàng đợi là **transaction riêng sau đó**: lỗi ở bước này thì SQL migration đã commit (ADR-016 §6 đã chấp nhận, app không khởi động, chạy lại an toàn).
- Có 21 migration lõi và migration của từng module. Migration module qua bộ kiểm SQL đóng (`module-migration.ts`): không DML, không xoá dây chuyền, chỉ trong schema của module.
- Kiểm khởi động (`assertDeploymentReady`): mọi snapshot module **đã từng đăng ký** phải có code cùng major trong build. Ví dụ `tasks` đã đi 1.0 → 4.1 trong C06; một database từng đăng ký `tasks@3.x` sẽ không khởi động được với code 4.x. Trên máy dev điều này được che bằng `db:reset`; trên máy khách thì không.
- Chưa có kho tệp (ảnh, tệp đính kèm). Toàn bộ dữ liệu nằm trong Postgres.
- Đã có `platform.job_failure`, `platform.ops_alert`, log pino mã cố định và `pnpm ops:jobs` (ADR-017 §3, §5). Chưa có công cụ sao lưu, khôi phục hay nâng cấp nào.

Ràng buộc: không thêm hạ tầng nếu Postgres đủ (ADR-001); máy tối thiểu 2 vCPU / 2 GB RAM / 20 GB (ADR-022 §1); người cài không viết code Kitbase; luật 6 (không ghi dữ liệu cá nhân ra log); luật "chỉ thêm migration mới".

### Điểm dùng từ ADR-022

ADR-022 đã duyệt (23/12/2026). ADR này dùng các điểm sau; ADR-022 đổi điểm nào thì mục ghi bên cạnh phải xem lại.

| # | Điểm dùng | Mục bị ảnh hưởng nếu đổi |
|---|---|---|
| G1 | Bản phát hành là file: image Kitbase `docker save` + gói cài + `SHA256SUMS`, không có registry; Postgres, Caddy kéo từ Docker Hub theo digest | §2 bước 2 (nạp image). Có registry thì thay bằng `docker pull` theo digest, phần còn lại giữ |
| G2 | Docker Compose với `postgres` (đi kèm gói, `postgres:18` ghim digest), `migrate`, `api`, `workers`, `caddy`. Không hỗ trợ Postgres có sẵn của khách. ADR này thêm dịch vụ thứ sáu `backup` (§6): kiểm tự động của C15-S02 "chỉ năm dịch vụ" thành sáu, vẫn chỉ `caddy` khai `ports` | §6, §7. Hỗ trợ Postgres ngoài thì cần ADR bổ sung cho sao lưu (nhà cung cấp lo hay mình lo) |
| G3 | `migrate` dùng siêu người dùng của container; `api`, `workers` không giữ quyền đó | §2, §7 (nâng, khôi phục chạy bằng quyền này) |
| G4 | Một file `kitbase.env`, `init` tự sinh bí mật; script `kitbase` có `init`, `check`, `up`, `down`, `status`, `logs`, `jobs`; `check-config` báo `TÊN_BIẾN: mã_lỗi` | §1, §2, §8, §9 |
| G5 | Thư mục cài `/opt/kitbase`, các file của gói nằm phẳng trong đó | §1 (bố cục thư mục) |

Hai việc nhỏ nên làm ngay ở C15-S02 để bản đầu (`v0.5.0`) nâng được lên bản C14: gói cài có file `release.json` (§1) và tên volume `postgres-data` giữ cố định. Nếu `v0.5.0` thiếu `release.json`, bản C14 nhận diện `v0.5.0` qua danh sách migration đã chạy (§4), chỉ tốn thêm một nhánh xử lý.

## Các phương án

### A. Quay về khi nâng lỗi

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| A1. Migration ngược (`down`) cho từng migration | Quen thuộc | Viết tay, hiếm khi được test trên dữ liệu thật; `down` của bước xoá cột không lấy lại được dữ liệu; mọi migration hiện có chưa có `down` | Cao |
| **A2. Trước khi migrate: sao lưu ra file và chép database trong cùng Postgres (`CREATE DATABASE … TEMPLATE`). Lỗi thì đổi tên để dùng lại bản chép** | Quay về chính xác trạng thái trước nâng, vài giây; không cần viết `down`; file sao lưu vẫn còn nếu bản chép hỏng | Cần thêm khoảng 2 lần dung lượng database trong lúc nâng; phải dừng ứng dụng | Thấp |
| A3. Chỉ khôi phục từ file sao lưu | Một cơ chế | Chậm hơn, mỗi lần nâng lỗi phải chạy `pg_restore` lúc đang căng thẳng | Thấp |
| A4. Chép thư mục dữ liệu Postgres khi đã dừng | Chính xác | Phải dừng cả Postgres; gắn chặt với cách Docker lưu volume | Trung bình |

### B. Cách sao lưu

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **B1. `pg_dump` định dạng custom theo lịch** | Công cụ chuẩn của Postgres; một file; khôi phục được sang máy khác và sang Postgres major mới hơn; không dừng ứng dụng | Mất tối đa phần dữ liệu từ lần sao lưu trước | Thấp |
| B2. Sao lưu liên tục (WAL archive + pgBackRest/WAL-G, khôi phục tới từng thời điểm) | Mất tối đa vài phút dữ liệu | Thêm công cụ, cấu hình archive, nơi lưu WAL; khó diễn tập cho người không chuyên | Trung bình |
| B3. Snapshot ổ đĩa của nhà cung cấp máy chủ | Không viết gì | Mỗi nhà cung cấp một kiểu; Kitbase không kiểm được; snapshot lúc Postgres đang ghi có thể hỏng | — |

### C. Ai chạy lịch sao lưu

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| C1. cron/systemd trên máy chủ | Quen thuộc | Cấu hình nằm ngoài gói; mỗi máy một kiểu; dễ quên khi chuyển máy | Thấp |
| C2. Việc theo lịch trong `workers` (pg-boss) | Có sẵn lịch | `workers` phải có `pg_dump` và quyền đọc mọi dữ liệu bỏ qua RLS, trái ADR-003 / ADR-016 §6 (runtime không giữ quyền rộng) | Trung bình |
| **C3. Dịch vụ `backup` trong compose, dùng đúng image `postgres:18` cùng digest với database** | `pg_dump` luôn cùng phiên bản với máy chủ; Docker tự bật lại; không cấu hình gì trên máy chủ | Thêm một dịch vụ (image chính thức, script shell ngắn) | Thấp |

### D. Role Postgres cho sao lưu

| Phương án | Ưu | Nhược |
|---|---|---|
| D1. Siêu người dùng `postgres` | Không thêm role | Dịch vụ chạy lâu giữ mật khẩu có toàn quyền |
| **D2. Role `kitbase_backup`: đăng nhập được, chỉ đọc, `BYPASSRLS`** | Đọc được mọi dòng (cần để sao lưu đủ), không ghi được dữ liệu | Là role `BYPASSRLS` đầu tiên, phải ghi ngoại lệ cho ADR-003 và sửa test T2 |

### E. Nhảy nhiều phiên bản

| Phương án | Ưu | Nhược |
|---|---|---|
| E1. Bắt nâng lần lượt từng bản | Mỗi bước nhỏ | Khách bỏ 4 bản phải nâng 4 lần, mỗi lần dừng hệ thống |
| **E2. Nhảy thẳng từ mọi bản ≥ `minUpgradeFrom` của bản mới; CI kiểm từng điểm xuất phát** | Một lần nâng; mức hỗ trợ ghi rõ trong gói | Phải giữ fixture database của từng bản được hỗ trợ |
| E3. Nhảy thẳng từ bất kỳ bản nào | Đơn giản cho người cài | Không giữ được lời hứa khi có bước chuyển đổi cần bản trung gian |

### F. Đổi major module sau khi có khách

| Phương án | Ưu | Nhược |
|---|---|---|
| **F1. Bản đầu chưa hỗ trợ: CI chặn phát hành và kiểm trước khi nâng chặn; khi có nhu cầu đầu tiên thì viết ADR chuyển đổi** | Không làm cơ chế chưa có trường hợp dùng; an toàn mặc định | Thay đổi phá hợp đồng phải viết thành minor (giữ hình dạng cũ) hoặc chờ ADR |
| F2. Thiết kế bộ chuyển đổi major ngay trong C14 (lệnh hệ thống đổi `module_install`, hàm đổi cấu hình khai trong manifest) | Linh hoạt ngay | Đổi chuẩn manifest và Lớp lệnh; thêm 2–3 story core cho trường hợp chưa xảy ra |

### G. Dấu vết lỗi khi không có giám sát tập trung

| Phương án | Ưu | Nhược |
|---|---|---|
| G1. Dịch vụ theo dõi lỗi tập trung (kiểu Sentry) | Mình thấy lỗi ngay | Trái PDR-005 (không dựa vào dịch vụ tập trung); thêm một bên xử lý dữ liệu; máy khách phải gửi dữ liệu ra ngoài |
| **G2. `status` trên máy và gói chẩn đoán `report` đã lọc để người cài tự gửi** | Không gửi gì ra ngoài nếu người cài không chủ động; dùng lại `ops_alert`, `job_failure` đã có | Mình chỉ biết lỗi khi người cài báo; sao lưu hỏng chỉ thấy khi có người chạy `status` |
| G3. Chỉ `docker logs` | Không làm gì | Log Postgres và Caddy có thể chứa dữ liệu cá nhân; người cài không biết đọc gì |
| G4. G2 cộng email cảnh báo qua SMTP của khách | Biết sớm khi sao lưu hỏng, ổ gần đầy | Thêm luồng email, chữ mới, chống gửi lặp; làm chậm M2. Spec C14 để sau (N62, P3) |

## Quyết định

**Nói gọn:**

- **Nâng phiên bản:** người cài chép gói bản mới lên máy chủ và chạy **`./kitbase upgrade`** từ gói đó. Lệnh tự kiểm trước (cấu hình, dung lượng ổ, phiên bản, module), hỏi xác nhận, rồi **dừng Kitbase, sao lưu, chép database, chạy migration, bật lại và kiểm**. Hỏng ở bất kỳ bước nào trước khi mở cửa cho người dùng thì **tự quay về bản cũ, dữ liệu đúng như trước khi nâng**. Kitbase không vào được trong vài phút (tối đa 10 phút, C14-Q4), không có trang bảo trì; nâng ban đêm và báo Chủ trước. Có `./kitbase upgrade --check` để xem trước mà không đổi gì.
- **Bỏ qua nhiều bản:** được, nếu bản đang chạy không thấp hơn mức `minUpgradeFrom` ghi trong gói mới. Không hạ phiên bản.
- **Sao lưu:** mỗi đêm 03:00 giờ Việt Nam tự sao lưu toàn bộ database ra một file trên máy chủ; giữ 14 bản theo lịch gần nhất, bản tạo tay và bản trước mỗi lần nâng không bị lịch xoá (C14-Q2). Máy còn chạy thì mất tối đa 24 giờ dữ liệu. **Bản sao trên chính máy chủ không cứu được khi máy hỏng**: người cài tự chép thư mục sao lưu ra nơi khác, tối thiểu mỗi tuần một lần (hướng dẫn có cách làm); máy hỏng hẳn thì mất tới lần chép gần nhất. `kitbase.env` không nằm trong bản sao lưu.
- **Khôi phục:** `./kitbase restore <file>` khôi phục vào một database mới, kiểm xong mới thay database đang dùng, nên khôi phục hỏng giữa chừng không làm mất gì thêm. `./kitbase restore --drill <file>` diễn tập mà không đụng tới bản đang chạy. **Diễn tập khôi phục trên một máy chủ trống là tiêu chí nghiệm thu của C14.**
- **Khi có lỗi:** `./kitbase status` cho biết Kitbase có khoẻ không, lần sao lưu gần nhất, việc nền lỗi. `./kitbase report` tạo một file chẩn đoán **đã loại dữ liệu cá nhân** để người cài gửi cho mình. Bản đầu **không tự gửi cảnh báo ra ngoài** (không email, N62): người cài chạy `status` tối thiểu mỗi tuần theo hướng dẫn; email cảnh báo là việc sau.
- **Đổi bí mật sau khi chạy** (mật khẩu database, khoá phiên, khoá lời mời): không làm ở C14 (N59); hệ quả từng bí mật ghi ở ADR-022 §4.

Chọn A2, B1, C3, D2, E2, F1, G2.

### 1. Bản phát hành, phiên bản và thư mục cài

- Phiên bản Kitbase là semver của bản phát hành (`v0.<n>.0` theo quy trình hiện tại, bản vá `v0.<n>.<m>`). Mỗi gói cài có **`release.json`** (sinh lúc build, không viết tay):

  | Trường | Nội dung |
  |---|---|
  | `version`, `build` | Phiên bản, `BUILD_SHA` |
  | `image` | Tên và digest của image Kitbase, Postgres, Caddy |
  | `minUpgradeFrom` | Bản thấp nhất nâng thẳng lên bản này được (§4) |
  | `migrations` | Danh sách đầy đủ tên migration theo thứ tự (lõi và module) |
  | `modules`, `kits` | `(id, version)` trong composition sản phẩm |
  | `config` | Biến cấu hình mới so với bản trước: tên, có tự sinh được không |

- **Quy tắc cấu hình giữa các bản:** bản mới không được thêm biến **bắt buộc do người điền** mà không có giá trị mặc định. Biến bí mật mới thì `upgrade` tự sinh và ghi vào `kitbase.env` (như `init`). Biến người cài buộc phải điền chỉ được thêm khi `release.json` ghi rõ và ghi chú nâng cấp nói trước; kiểm trước khi nâng báo thiếu trước khi dừng gì.
- **Ghi chú nâng cấp** nằm trong changelog của bản phát hành, mục "Nâng cấp": thời gian dừng ước tính, migration nặng (nếu có), biến mới, `minUpgradeFrom`.
- **Thư mục cài** (giữ bố cục phẳng của ADR-022, thêm ba thư mục):

  | Đường dẫn | Nội dung |
  |---|---|
  | `/opt/kitbase/` | File của bản đang chạy (`compose.yaml`, `Caddyfile`, `kitbase`, `release.json`, file image) và `kitbase.env` |
  | `/opt/kitbase/previous/<phiên bản>/` | File của bản ngay trước (chỉ giữ một bản), để quay về |
  | `/opt/kitbase/backups/` | Bản sao lưu (§6). Đổi được bằng `KITBASE_BACKUP_DIR`, ví dụ trỏ vào ổ gắn thêm |
  | `/opt/kitbase/reports/` | Gói chẩn đoán (§8) |

  Thư mục `backups/`, `reports/` quyền `700`, file trong đó `600`.

### 2. Nâng phiên bản (câu 1)

Người cài tải ba file của bản mới (image, gói cài, `SHA256SUMS`), giải nén gói cài vào một thư mục tạm, rồi chạy **script của bản mới**: `sudo ./kitbase upgrade` (mặc định thư mục cài `/opt/kitbase`). Dùng script của bản mới vì chỉ bản mới biết mình cần gì; nhờ vậy bản cũ không cần có sẵn lệnh `upgrade` (bản `v0.5.0` chưa có).

Chỉ một thao tác vận hành chạy tại một thời điểm: `upgrade`, `restore`, `rollback`, `cleanup` giữ khoá file `/opt/kitbase/.ops.lock`; thao tác thứ hai báo `ops.busy` và thoát.

| Bước | Làm gì | Lỗi thì |
|---|---|---|
| 1. Kiểm trước | Kiểm `SHA256SUMS`. Chạy `check-config` của image mới trên `kitbase.env` hiện tại (sau khi tự sinh bí mật mới trong bộ nhớ). Chạy `migrate --plan` của image mới **chỉ đọc** trên database đang dùng: mọi migration đã chạy phải có trong danh sách migration của image mới; có tên lạ thì dữ liệu mới hơn bản này → `upgrade.data_newer`; migration mới chen giữa các migration đã chạy là bình thường (§3.8); bản đang chạy ≥ `minUpgradeFrom` (§4); kiểm module (§5). Dung lượng trống ≥ 2 × kích thước database + kích thước image + 1 GB. Docker, Compose đủ phiên bản. Bản mới trùng bản đang chạy thì in "đã ở phiên bản này", thoát mã 0, không sao lưu, không đổi gì (S04 ca 9). Đạt hết thì in kế hoạch (bản cũ → bản mới, thời gian dừng ước tính) và **đòi xác nhận**; không xác nhận thì thoát | Dừng, in mã lỗi. **Chưa đổi gì**, Kitbase vẫn chạy |
| 2. Chuẩn bị | `docker load` image Kitbase mới nếu chưa có; `docker pull` Postgres, Caddy theo digest trong `release.json` nếu đổi. Ghi bí mật mới vào `kitbase.env` (bản cũ chép thành `kitbase.env.bak-<thời điểm>`, `600`) | Như trên |
| 3. Dừng | Dừng `caddy`, `api`, `workers` (workers dừng êm tối đa 25 giây như ADR-017 §6), `backup`. Ngắt kết nối còn lại tới database `kitbase` | Bật lại bản cũ |
| 4. Sao lưu | Sao lưu loại `pre-upgrade` (§6) bằng image Postgres đang chạy, kiểm file | Bật lại bản cũ, `upgrade.backup_failed` |
| 5. Chép database | `CREATE DATABASE kitbase_pre_upgrade TEMPLATE kitbase` | Bật lại bản cũ |
| 6. Thay file | Chuyển file bản cũ vào `previous/<bản cũ>/`, chép file bản mới vào `/opt/kitbase/` | Chép ngược lại, bật bản cũ |
| 7. Migrate | Digest Postgres trong `release.json` đổi (bản vá 18.x) thì khởi động lại `postgres` bằng image mới trên cùng volume. Chạy `migrate` của image mới (thứ tự ADR-022 §2 bước 3) | **Quay về** (dưới) |
| 8. Bật và kiểm | Bật `api`, `workers`, `backup`; chờ `/healthz` của `api` và `workers` (kiểm snapshot ADR-016 §5) trong mạng nội bộ, tối đa 5 phút | **Quay về** |
| 9. Mở cửa | Bật `caddy`; gọi trang đăng nhập qua `https://<tên miền>` | Không quay về (người dùng có thể đã ghi). In `upgrade.proxy_failed`, giữ bản mới |
| 10. Dọn | Xoá `kitbase_pre_upgrade`. Giữ `previous/`, image cũ và bản sao lưu `pre-upgrade`. Ghi `ops_run` (§8) | |

Bước 3–9 nằm trong ngân sách dừng 10 phút (C14-Q4) với database dưới 1 GB trên máy tối thiểu. `--check` ước tính vượt 10 phút thì in cảnh báo; ghi chú nâng cấp của bản đó phải nói trước.

**Sao lưu sau khi dừng**, không trước: bản `pre-upgrade` khớp đúng dữ liệu lúc dừng, không sót thay đổi giữa lúc sao lưu và lúc dừng. Kết quả của S04 ca 2 và ca 4 giữ nguyên (sao lưu lỗi thì không nâng, bản cũ chạy lại); chỉ thứ tự chữ trong S04 ca 2 đổi thành "dừng nhận người dùng → sao lưu", PM sửa câu khi tạo issue.

**Quay về tự động** (lỗi ở bước 7 hoặc 8, khi chưa ai vào được bản mới): dừng dịch vụ bản mới; `ALTER DATABASE kitbase RENAME TO kitbase_failed_<thời điểm>`, `ALTER DATABASE kitbase_pre_upgrade RENAME TO kitbase`; trả file từ `previous/`; bật bản cũ bằng đường `up` thường (dịch vụ `migrate` của bản cũ chạy lại: migration đã chạy được bỏ qua, bước tạo role **cấp lại quyền cấp database**, vì `CREATE DATABASE … TEMPLATE` không chép `GRANT`/`REVOKE … ON DATABASE` của database gốc) và chờ khoẻ; ghi `ops_run` kết quả `rolled_back` kèm mã lỗi bước hỏng. Database `kitbase_failed_*` giữ một bản (để chẩn đoán nếu cần), xoá ở lần nâng thành công sau hoặc bằng `./kitbase cleanup`. Bản chép hỏng hay thiếu thì quay về bằng khôi phục bản sao lưu `pre-upgrade` (§7).

- **Không có migration ngược.** Quay về luôn là quay lại dữ liệu trước khi nâng.
- **Quay về sau khi đã mở cửa:** `./kitbase rollback` đưa về bản trong `previous/` bằng cách khôi phục bản sao lưu `pre-upgrade` của lần nâng đó (§7). **Mọi thứ nhập sau khi nâng bị mất**; lệnh in thời điểm sao lưu và số giờ đã trôi qua từ lúc nâng, bắt gõ xác nhận. Hướng dẫn khuyên chờ bản vá thay vì `rollback`, trừ khi bản mới không dùng được.
- **Giới hạn của `rollback`** (S05 ca 2, ca 3): chỉ về **bản ngay trước** (bản trong `previous/`) và chỉ khi chưa có lần nâng nào khác sau đó; không giới hạn thời gian. Thiếu file bản cũ trong `previous/` hoặc thiếu bản sao lưu `pre-upgrade` của đúng lần nâng đó (đối chiếu `from_version`, `to_version` trong `.json`) thì từ chối trước khi đổi gì (`rollback.missing_previous`, `rollback.missing_backup`).
- **`./kitbase upgrade --check`** chỉ chạy bước 1 và in kế hoạch: từ bản nào lên bản nào, số migration sẽ chạy, biến mới, dung lượng cần, thời gian dừng ước tính theo kích thước database. Không dừng, không ghi gì.
- Script in từng bước kèm mã, ghi cùng nội dung vào `/opt/kitbase/reports/upgrade-<thời điểm>.log`. Log chỉ có mã và tên bước; lỗi migration ghi tên migration, `SQLSTATE` và tên bảng/cột/ràng buộc từ các trường có cấu trúc của lỗi Postgres, **không ghi `message`, `detail`** (có thể chứa giá trị dữ liệu, ví dụ email bị trùng).
- Quay về khi digest Postgres đã đổi ở bước 7: `postgres` chạy lại bằng image cũ (cùng major nên đọc được cùng volume). **Đổi major Postgres (18 → 19) không làm trong `upgrade`**: cần ADR riêng (đi đường sao lưu → cụm mới → khôi phục).

### 3. Migration an toàn trên dữ liệu thật (câu 1)

Từ bản tự host đầu tiên có khách, migration phải chạy được trên dữ liệu thật mà mình không xem được. Quy tắc cho mọi migration (lõi và module):

1. **Chỉ thêm, không sửa, không gộp** migration đã phát hành (luật hiện có). Không gộp (squash) chừng nào còn bản ≥ `minUpgradeFrom` cần chúng.
2. **Mọi migration đang chờ của một lần nâng chạy trong một transaction** (mặc định của Kysely, không bật `disableTransactions`). Vì vậy migration lỗi ở giữa thì không có gì được commit. Cấm lệnh không chạy được trong transaction: `CREATE INDEX CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM`, `CREATE DATABASE`. Migration module đã bị bộ kiểm SQL chặn; thêm kiểm tương tự cho migration lõi (danh sách cấm, không cần bộ kiểm đóng).
3. **Không xoá dữ liệu khách.** `DROP TABLE`, `DROP COLUMN` trên bảng có dữ liệu nghiệp vụ, `TRUNCATE`, `DELETE` hàng loạt chỉ được làm khi story hoặc ADR ghi rõ và có bước giữ dữ liệu; Tech Lead review. Đổi kiểu cột phải không mất giá trị (cast có kiểm).
4. **Không biến đổi dữ liệu nghiệp vụ trong migration.** Migration module đã không có DML; migration lõi chỉ được ghi bảng hạ tầng của `platform`. Cần đổi dữ liệu nghiệp vụ hàng loạt (thường đi cùng đổi major, §5) thì phải có ADR. Cột mới `NOT NULL` phải có `DEFAULT`.
5. **Không phụ thuộc thứ tự dữ liệu hay tên do khách đặt**; không đọc, sửa khoá trong `custom` (ADR-021 §8).
6. **Việc nền và sự kiện đang chờ** được giữ qua lần nâng (pg-boss nằm trong database). Code mới phải đọc được payload việc và phiên bản sự kiện do mọi bản ≥ `minUpgradeFrom` tạo ra (ADR-004 §2 đã có phiên bản sự kiện; payload việc của nền tảng giữ tương thích theo cùng quy tắc).
7. **Thời gian:** story có migration tạo index hoặc viết lại bảng tự đo trên fixture lớn (§10) và phải xong trong 2 phút trên máy CI. Quá thì story phải nêu cách khác. Đây là việc của story đó, không thuộc kiểm trước phát hành của C14-S08.
8. **Migration đã chạy so theo tập tên, không theo vị trí** (sửa 29/12/2026, #347). Migration lõi đánh số `0xxx`, module từ `1xxx`, nên migration lõi mới luôn đứng trước migration module đã chạy. `Migrator` bật `allowUnorderedMigrations: true`; phần đang chờ = danh sách của bản code trừ các tên đã chạy, chạy theo thứ tự tên, vẫn trong một transaction (§3.2).

   | Database so với bản code | Kết quả ở `migrate plan` | Kết quả ở `migrate` (nâng, khôi phục, diễn tập, quay về) |
   |---|---|---|
   | Có ít nhất một migration đã chạy mà bản code không có (kể cả khi đồng thời còn thiếu migration khác) | `upgrade.data_newer` | Kysely từ chối `previously executed migration … is missing`, không ghi gì |
   | Mọi migration đã chạy đều có trong bản code, còn thiếu một số, ở bất kỳ vị trí nào | Cho qua, liệt kê phần còn thiếu | Chạy phần còn thiếu |
   | Hai tập bằng nhau | Cho qua, 0 migration | `Database is up to date` |

   **Không tắt lại lựa chọn này.** Database đã nâng theo cách trên có lịch sử không theo thứ tự tên; bản code kiểm thứ tự chặt sẽ không migrate được nó nữa (đã thử thật). Mọi bản phát hành có gói cài phải có bản sửa #347, nên #347 phải xong **trước `v0.5.0`**.
9. **Đánh số.** Lõi `0001`–`0999`, module `1001`–`9999`, đúng bốn chữ số. Trong **cùng một nguồn** (lõi, hoặc một module), migration mới có số lớn hơn mọi số đã có của nguồn đó và không trùng số. Giữa các module không bắt buộc tăng chung (`1001_catalog` ra sau `1009_task_relation_target` là hợp lệ). Không đổi tên, không sửa nội dung migration đã phát hành.
10. **Phụ thuộc.** Migration lõi không được nhắc tới bảng, schema hay module cụ thể. Migration module chỉ dựa vào lõi, vào migration trước của chính nó và của module trong `dependsOn`; thứ nó dựa vào phải có **tên đứng trước**. Nhờ vậy, cài mới chạy được thì nâng cấp cũng đủ thứ cần: khi tới lượt một migration, mọi tên đứng trước nó hoặc đã chạy từ bản cũ, hoặc vừa chạy xong.
11. **Kết quả nâng cấp phải giống hệt cài mới.** Điều quy tắc 10 không bảo đảm: migration lõi mới có thể chạy khi bảng module **đã tồn tại**, trong khi cài mới thì bảng chưa có. Migration lõi đổi hàm "đóng dấu" lên bảng (`register_business_table`, `register_tenant_table`, `register_relation_target`) hoặc quyền mặc định thì phải tự áp thay đổi cho mọi bảng đã đăng ký, bằng cách duyệt catalog Postgres (không ghi tên bảng). Đã thử thật: chỉ đổi thân `register_relation_target` thì nâng cấp báo thành công nhưng `contacts.contact`, `tasks.task` vẫn giữ trigger cũ, tức thiếu bảo vệ mà không ai biết. Kiểm tự động ở §10 bắt trường hợp này.

*Kết quả soát migration lõi `0022`–`0027` (29/12/2026, `main` tại `b046bdd`).* Với từng file, dựng database có đúng mọi migration đã có trên `main` ngay trước khi file đó vào, rồi migrate lên hiện tại bằng runner đã sửa thử; so `pg_dump --schema-only` và định nghĩa hàng đợi pg-boss với database cài mới.

| File | Đụng tới thứ có sẵn | Migration module đã chạy trước | Kết quả |
|---|---|---|---|
| `0022_ops_run` | Không; bảng mới | 6 | An toàn, schema giống hệt cài mới |
| `0023_document_sequence` | Không; bảng mới, gọi `register_tenant_table` | 6 | An toàn, giống hệt |
| `0024_custom_field` | Sửa thân `register_business_table`, chỉ thêm hai bảng `platform` vào danh sách ngoại lệ; dấu trên bảng module không đổi. Dựa vào chữ do `0010` ghi, `0010` luôn chạy trước | 8 | An toàn, giống hệt |
| `0025_relation_target` | Thay `referencing_entities` (lõi, cùng chữ ký), dò bảng lúc chạy chứ không lúc migrate; hàm mới chỉ được module gọi từ `1008`, `1009` | 12 | An toàn, giống hệt |
| `0026_custom_scale_queue` | Không; thêm một hàng đợi | 14 | An toàn, giống hệt |
| `0027_append_only` | Không; hàm mới, `1001_inventory` gọi sau | 14 | An toàn, giống hệt |

Không file nào cần sửa.

### 4. Nhảy nhiều phiên bản (câu 2)

- Được nhảy thẳng từ **mọi bản ≥ `minUpgradeFrom`** của bản mới. Bản mới chứa đủ migration của mọi bản trước (§3.1) nên nhảy v0.5 → v0.9 (khi `minUpgradeFrom` cho phép) là chạy toàn bộ migration còn thiếu trong một transaction (§3.2).
- **`minUpgradeFrom` không được thấp hơn bản thấp nhất mà CI đã kiểm nâng thẳng lên bản mới** (§10). C14-S08 bản đầu chỉ kiểm nâng từ **bản phát hành ngay trước** (spec C14 để kiểm nhiều điểm xuất phát ra ngoài S08), nên `minUpgradeFrom` = bản ngay trước. Muốn hạ xuống (cho nhảy nhiều bản) thì thêm điểm xuất phát vào kiểm CI trước (fixture của từng bản), rồi mới hạ. Mức này cũng nâng lên khi một bản cần bước chuyển đổi đòi bản trung gian.
- Bản đang chạy thấp hơn `minUpgradeFrom`: `upgrade` từ chối `upgrade.too_old` ở bước 1, **trước khi sao lưu hay đổi gì**, in bản trung gian cần nâng lên trước (S04 ca 6); ghi chú nâng cấp ghi "nâng lên vX trước". Gói cũ vẫn tải được nên người cài nâng lần lượt.
- **Không hạ phiên bản** (`upgrade.downgrade`). Muốn quay về bản cũ dùng `rollback` (§2) hoặc khôi phục bản sao lưu (§7).
- Nhận diện bản đang chạy: `release.json` trong thư mục cài; đối chiếu với danh sách migration đã chạy trong database (so theo tập tên, §3.8). Lệch nhau (ví dụ ai đó chép đè file) thì tin database và báo `upgrade.version_mismatch`.
- Bản trước `v0.5.0` (dùng thử trên máy dev) không nâng bằng `upgrade`; theo PDR-005 chưa có dữ liệu thật trên các bản đó.

### 5. Snapshot module, kit và đổi major (câu 3, trả lời ADR-016 §5–§6)

- **Đăng ký snapshot khi nâng:** giữ nguyên ADR-016 §6. Bước `migrate` của bản mới đăng ký snapshot các phiên bản module/kit mới sau migration, bằng kết nối migration, trong transaction riêng; snapshot cũ giữ nguyên. `module_install`, `kit_install` của workspace **không tự đổi phiên bản** (ADR-016 §5). Không thu hồi snapshot.
- **Không tạo role `kitbase_registry`**, bỏ hướng staging/pipeline deploy (ADR-016 §6, "Khi nào xem lại"; đổi quyết định này được duyệt 23/12/2026 cùng ADR): bản tự host không có pipeline deploy hay staging; `migrate` chạy trên máy khách bằng quyền migration đã có (G3).
- **Đổi major module: chưa hỗ trợ ở bản đầu (F1).**
  - CI phát hành: module có major khác bản đã phát hành gần nhất thì **chặn phát hành** cho tới khi có ADR chuyển đổi được duyệt.
  - Kiểm trước khi nâng (§2 bước 1) đọc mọi snapshot module đã đăng ký trong database; module nào không có code cùng major trong bản mới thì từ chối `module.major_change_unsupported:<id>`, **trước khi dừng gì**. Cùng quy tắc với kiểm khởi động hiện có, chỉ chạy sớm hơn.
  - Bỏ hẳn một module khỏi sản phẩm cũng bị chặn như vậy (thiếu code).
  - Hệ quả cho Dev: từ `v0.5.0`, thay đổi hợp đồng module phải viết sao cho tương thích (minor), ví dụ giữ hình dạng đầu vào cũ như `tasks` 4.0 đã làm với input lookup. Cần phá hợp đồng thật thì mở issue `role:tech-lead`. Hướng đã thấy cho ADR chuyển đổi sau này: lệnh hệ thống qua Lớp lệnh cho từng workspace, đổi `module_install.version` và cấu hình bằng hàm chuyển đổi khai trong manifest, chạy sau migration, có nhật ký.
- **Kiểm workspace đã cài trước khi mở lại** (ADR-016 §5 "kiểm chính xác tập workspace đang dùng trước traffic"): `migrate --plan` (bước 1) và `migrate` (bước 7) đếm `module_install` theo `(module_id, version, status)` trên toàn database bằng quyền migration. Mỗi phiên bản đã cài phải có code cùng major và phiên bản code ≥ phiên bản đã cài (gate ADR-016 §7). Kết quả là số đếm, không có tên workspace hay dữ liệu. Sai thì từ chối (bước 1) hoặc quay về (bước 7).
- Kit: workspace giữ snapshot kit đã cài; module mới thêm vào kit ở bản sau **không** tự cài cho workspace cũ (ADR-016 §3, chưa có nâng kit). Ghi vào ghi chú nâng cấp khi xảy ra.

### 6. Sao lưu theo lịch (câu 4)

**Cái gì được sao lưu**

| Thứ | Sao lưu? | Vì sao |
|---|---|---|
| Database `kitbase` (mọi schema: `auth`, `identity`, `platform`, `pgboss`, schema module) | **Có**, `pg_dump -Fc` | Toàn bộ dữ liệu nằm ở đây (ADR-001) |
| Role Postgres | Không | `pg_dump` không chứa role; khôi phục tạo lại role từ `kitbase.env` (§7) |
| `kitbase.env` | **Không** | Chứa mật khẩu SMTP và bí mật. Khôi phục không cần: trên máy mới `init` sinh bí mật mới; hệ quả chỉ là mọi người đăng nhập lại và lời mời đang chờ phải gửi lại. Hướng dẫn: lưu một bản `kitbase.env` ở trình quản lý mật khẩu của người cài |
| Chứng chỉ HTTPS (`caddy-data`) | Không | Caddy xin lại |
| Tệp, ảnh | Chưa có | ADR kho tệp (khi có) phải tự thêm phần sao lưu |

**Ai chạy, khi nào**

- Dịch vụ **`backup`** trong `compose.yaml`: image `postgres:18` **cùng digest** với `postgres`, chạy script shell ngắn có trong gói. Kết nối bằng role **`kitbase_backup`** (dưới). Gắn thư mục `KITBASE_BACKUP_DIR` (mặc định `/opt/kitbase/backups`).
- Lịch mặc định **03:00 giờ Việt Nam** mỗi ngày (20:00 UTC, C14-Q2). `KITBASE_BACKUP_HOURS` (danh sách giờ Việt Nam, ví dụ `3,14`) cho người cài đổi hoặc thêm lần; `KITBASE_BACKUP_KEEP` (mặc định `14`) đổi số bản giữ. Hai biến nằm trong schema cấu hình chung (ADR-022 §4): khai sai dạng thì `check-config` báo `TÊN_BIẾN: mã_lỗi` và không khởi động (S03 ca 3). Tên file theo UTC; `status` hiển thị giờ Việt Nam (luật 7).
- Máy tắt đúng giờ sao lưu: **không chạy bù** khi bật lại; lần kế tiếp chạy theo lịch, `status` báo đã lỡ một lần (S03 ca 6). Lần sao lưu thành công gần nhất cách quá 2 khoảng lịch (mặc định 48 giờ) thì `status` cảnh báo ở đầu kết quả.
- `./kitbase backup` sao lưu ngay (loại `manual`), dùng cùng script. `./kitbase backup verify <file>` kiểm một bản: có `.json` đi kèm, SHA-256 khớp, `pg_restore --list` đọc được; bản cắt cụt hay sửa một byte thì báo hỏng (S01 ca 3).
- Sao lưu chỉ chạy từ máy chủ (dịch vụ `backup`, script `kitbase`); API, agent và người dùng trên web không gọi được.
- `pg_dump` đọc một snapshot nhất quán, không khoá ghi; người dùng vẫn làm việc bình thường trong lúc sao lưu.

**Mỗi lần sao lưu**

1. **Mức an toàn** của ổ chứa thư mục sao lưu: trống ≥ 2 × kích thước bản thành công gần nhất + 1 GB. Dưới mức này vẫn **thử** sao lưu (S03 ca 5) và `status` cảnh báo. **Mức sàn**: trong lúc `pg_dump` chạy, script kiểm dung lượng trống mỗi 10 giây; còn dưới 1 GB thì dừng `pg_dump`, xoá file `.partial`, ghi `backup.disk_low`. Thư mục sao lưu nằm cùng ổ với database thì mức sàn giữ Postgres không bị đầy ổ. Không xoá bản cũ nào để lấy chỗ.
2. `pg_dump -Fc` ra file `.partial` (quyền `600`), rồi `pg_restore --list` đọc lại được, tính SHA-256. Lỗi ở bước này: xoá `.partial`, không có file nào trông như hợp lệ (S01 ca 4).
3. Đổi tên thành `kitbase-<YYYYMMDDTHHMMZ>-v<phiên bản>-<loại>.dump`, kèm file `.json` cùng tên: phiên bản dữ liệu (theo lần `migrate` thành công gần nhất), migration cuối, kích thước, SHA-256, phiên bản Postgres, loại (`scheduled`, `manual`, `pre-upgrade`, `pre-restore`), thời điểm.
4. Ghi một dòng `platform.ops_run` (§8).
5. Dọn theo chính sách giữ.

**Giữ bao lâu** (mặc định, đổi được bằng biến):

| Loại | Giữ |
|---|---|
| `scheduled` | 14 bản gần nhất (`KITBASE_BACKUP_KEEP=14`, C14-Q2) |
| `manual`, `pre-upgrade`, `pre-restore` | Lịch không xoá (S03 ca 2). `./kitbase cleanup` xoá theo yêu cầu, có xác nhận, luôn giữ 2 bản gần nhất mỗi loại `pre-*` |

Chỉ xoá sau khi bản mới đã kiểm xong; bản mới lỗi thì không xoá gì (S03 ca 4); không bao giờ xoá bản thành công mới nhất. **Dung lượng** (câu hỏi của spec C14): database doanh nghiệp nhỏ dưới 1 GB, file `-Fc` nén thường còn khoảng một phần ba đến một phần năm, nên 14 bản cỡ vài GB, vừa máy tối thiểu 20 GB của ADR-022 §1 cho khách đầu tiên. Không bắt thêm ổ; `status` cảnh báo khi dưới mức an toàn, hướng dẫn chỉ cách trỏ `KITBASE_BACKUP_DIR` sang ổ gắn thêm.

**Lưu ở đâu**

- Mặc định trên chính máy chủ. Bản này cứu được lỗi phần mềm, nâng hỏng, xoá nhầm; **không cứu được khi máy chủ hoặc ổ đĩa hỏng**.
- **Bản sao ngoài máy chủ do người cài tự thiết lập** (P2, C14-Q1, N57): C14 **không tự đẩy** đi đâu. Hướng dẫn S07 bắt buộc chép ra nơi khác **tối thiểu mỗi tuần một lần**, ghi trong biên bản bàn giao; hai cách: chép bằng `rsync`/`scp` sang máy khác, hoặc tải về máy của người cài. Ổ gắn thêm của cùng nhà cung cấp chỉ chống hỏng ổ, không chống mất máy chủ. `status` nhắc khi chưa đánh dấu đã thiết lập bản sao ngoài (`KITBASE_OFFSITE_CONFIGURED=yes`, người cài tự khai).
- **Mất dữ liệu tối đa** (P1): máy chủ còn chạy (xoá nhầm, nâng lỗi, database hỏng) mất tối đa **24 giờ** với lịch mặc định; máy chủ hoặc ổ hỏng hẳn mất tới **lần chép ra ngoài gần nhất** (tối đa khoảng 7 ngày theo nhịp tối thiểu). Đây là rủi ro đã chấp nhận.
- Bản sao lưu **không mã hoá** ở bản đầu; chứa toàn bộ dữ liệu khách nên bảo vệ như chính máy chủ (quyền `600`, nơi chép ra chỉ người có trách nhiệm vào được).

**Role `kitbase_backup`** (bổ sung ADR-003 §3):

| Thuộc tính | Giá trị |
|---|---|
| Đăng nhập | Có, mật khẩu `KITBASE_BACKUP_DB_PASSWORD` (`init` / `upgrade` tự sinh) |
| Quyền | Thành viên `pg_read_all_data` (đọc mọi bảng, sequence, schema); **`BYPASSRLS`** để `pg_dump` đọc đủ dòng của mọi workspace; `INSERT` trên `platform.ops_run`. Không quyền ghi nào khác, không sở hữu bảng, không DDL, không superuser |
| Ai đăng nhập bằng role | Chỉ dịch vụ `backup` (sao lưu theo lịch, `./kitbase backup`, `backup verify`) |
| Ai nhận mật khẩu | Dịch vụ `backup` để đăng nhập; `migrate` (cả `migrate bootstrap` ở §7) **chỉ để tạo role khi role chưa có** (§9), như cách `migrate` đã nhận mật khẩu `kitbase_app`, `kitbase_sys`. `migrate` không đăng nhập bằng role này và không đổi mật khẩu của role đã có. `api`, `workers`, `caddy` không nhận mật khẩu này |

Đây là **ngoại lệ duy nhất** của "không role nào `BYPASSRLS`" (ADR-003), được duyệt 23/12/2026 cùng ADR này với các **giới hạn**:

- Chỉ để `pg_dump` đọc đủ dòng của mọi workspace. **Khôi phục không dùng role này** mà chạy bằng quyền migration (G3); diễn tập cũng vậy.
- Mật khẩu chỉ truyền cho dịch vụ `backup` và `migrate` (chỉ để tạo role, bảng trên); `migrate` vốn giữ quyền siêu người dùng (G3) nên không có thêm quyền gì. Postgres không mở cổng ra ngoài (ADR-022 §1) nên role chỉ đăng nhập được từ mạng nội bộ của compose.
- Không quyền ghi nào ngoài `INSERT` trên `platform.ops_run`; không DDL, không owner, không superuser. Thêm nơi dùng hay thêm quyền cho role này cần ADR mới.

Test T2 đổi thành: `kitbase_app`, `kitbase_sys` không `BYPASSRLS`; `kitbase_backup` có `BYPASSRLS` nhưng không ghi được bảng nào ngoài `platform.ops_run`, không là owner, không superuser.

**Ngoại lệ vận hành của luật kiến trúc 1–3** (câu hỏi của spec C14): sao lưu đọc mọi workspace (role trên); `restore`, `rollback` và quay về tự động thay **cả database** ngoài Lớp lệnh, không có nhật ký lệnh hay sự kiện outbox theo workspace. Các thao tác này chỉ chạy từ script `kitbase` trên máy chủ bằng quyền migration (như đăng ký snapshot ở ADR-016 §6), không có lối vào từ API, agent hay web, và để dấu vết ở `platform.ops_run` (§8). Dữ liệu nghiệp vụ không bị sửa từng dòng: database được thay nguyên bằng một trạng thái đã từng tồn tại. Chính sách RLS và `FORCE ROW LEVEL SECURITY` đi theo `pg_dump`; sau khôi phục chạy lại T1–T3 (§10, S02 ca 6).

### 7. Khôi phục và diễn tập (câu 5)

**`./kitbase restore <file.dump>`** (trên bản cài đang có, hoặc trên máy mới sau `init`):

1. Kiểm file: có `.json` đi kèm, SHA-256 khớp, `pg_restore --list` đọc được.
2. Kiểm phiên bản: phiên bản dữ liệu của bản sao lưu ≤ bản đang cài (`restore.backup_newer`: nâng bản cài lên trước) và ≥ `minUpgradeFrom` của bản đang cài (`restore.backup_too_old`: in phiên bản cần cài để khôi phục, sau đó nâng lần lượt). File không phải bản sao lưu Kitbase (thiếu `.json` hoặc sai dạng) thì `restore.not_kitbase`. Mọi từ chối ở bước 1–2 xảy ra **trước khi đổi gì** (S02 ca 4).
3. In thời điểm sao lưu (giờ Việt Nam), phiên bản, và cảnh báo: mọi thay đổi sau thời điểm đó **của mọi workspace** bị mất, kể cả thay đổi thành viên và quyền. Bắt gõ tên miền của bản cài để xác nhận.
4. Dừng `caddy`, `api`, `workers`, `backup`.
5. Sao lưu database đang dùng (loại `pre-restore`). Sao lưu lỗi thì bật lại dịch vụ, báo `restore.current_backup_failed`, không đổi gì. Database hỏng không sao lưu được thì phải chạy lại với `--skip-current-backup` (in cảnh báo lần nữa).
6. Tạo database `kitbase_restore`; chạy `migrate bootstrap` của image đang cài trên database đó (tạo role nếu thiếu, với mật khẩu từ `kitbase.env` hiện tại; cấp quyền cấp database); `pg_restore --single-transaction --exit-on-error`.
7. Chạy `migrate` trên `kitbase_restore`: bản sao lưu cũ hơn thì migration còn thiếu chạy luôn (cùng đường với `upgrade`); đăng ký snapshot; kiểm workspace (§5); kiểm khởi động.
8. **Thu hồi mọi phiên đăng nhập và mã đăng nhập chưa dùng** trong `kitbase_restore` (xoá `auth.session`, `auth.verification`): phiên bị thu hồi sau thời điểm sao lưu không được sống lại, liên kết hay mã đăng nhập cấp trước lúc khôi phục không dùng được (S02 ca 7). Mọi người đăng nhập lại bằng email.
9. Đổi tên: `kitbase` → `kitbase_before_restore_<thời điểm>`, `kitbase_restore` → `kitbase`.
10. Bật dịch vụ, chờ khoẻ, ghi `ops_run`, rồi sao lưu ngay một bản `manual` (điểm mốc mới).

*Làm rõ 25/12/2026 (PR #279, hiện thực C14-S02):* bản đầu ghi sao lưu `pre-restore` trước rồi mới dừng dịch vụ; nay đổi thành dừng trước, sao lưu sau, giống §2 nâng phiên bản (bước 3 dừng, bước 4 sao lưu). Lý do: dừng rồi mới sao lưu thì bản `pre-restore` khớp đúng dữ liệu sắp bị thay, không sót thay đổi ghi vào giữa lúc sao lưu và lúc dừng. Ca lỗi giữ nguyên: sao lưu lỗi thì bật lại dịch vụ trên database cũ, chưa đổi gì.

Lỗi ở bước 6–8: xoá `kitbase_restore`, bật lại dịch vụ trên database cũ chưa bị đụng tới. **Database đang dùng không bị sửa cho tới bước 9**, nên chạy lại `restore` luôn an toàn. `kitbase_before_restore_*` giữ một bản, xoá bằng `./kitbase cleanup` hoặc ở lần khôi phục thành công sau.

- **Khôi phục cả bản cài, không khôi phục riêng một workspace** ở bản đầu. Bản cài nhiều workspace (Q2) khôi phục thì mọi workspace cùng quay về một thời điểm.
- **Việc gọi ra ngoài sau thời điểm sao lưu có thể chạy lại** (hàng đợi và dấu chống trùng cũng quay về thời điểm đó). Hôm nay chỉ có email mời: có thể nhận trùng thư. Connector C10 (GHN, thanh toán) phải dựa vào khoá chống trùng phía nhà cung cấp (ADR-004 §6) và xem lại mục này.

**`./kitbase restore --drill <file.dump>`**: làm bước 1–2 và 6–7 vào database `kitbase_drill_<thời điểm>` **trong lúc Kitbase vẫn chạy**, in kết quả (thời gian khôi phục, số workspace, số bảng, kết quả `migrate` và kiểm khởi động), rồi xoá database đó. Không dừng gì, không đụng `kitbase`. Ghi `ops_run` loại `drill`. `status` nhắc khi lần diễn tập gần nhất quá 35 ngày.

**Tiêu chí nghiệm thu C14 (PM ghi vào S02, S07):**

- Diễn tập đủ đường trên **một máy chủ trống**: chép bản sao lưu từ nơi lưu ngoài máy (không phải từ máy đang chạy), `init`, `restore`, Chủ đăng nhập và thấy đúng dữ liệu ở thời điểm sao lưu. Ghi thời gian từ lúc bắt đầu tới lúc đăng nhập được.
- Mục tiêu theo spec C14: khôi phục lên máy chủ trống xong **≤ 45 phút** tính cả dựng máy chủ theo hướng dẫn C15 (database dưới 1 GB, máy tối thiểu); mất dữ liệu tối đa theo P1 (§6 "Mất dữ liệu tối đa").

### 8. Dấu vết lỗi cho người cài (câu 6)

**Bảng `platform.ops_run`** (mới, **toàn cục**, thêm vào `global-tables.ts`; review của Tech Lead là ADR này):

| Cột | Nội dung |
|---|---|
| `id`, `kind` | `migrate`, `backup`, `upgrade`, `rollback`, `restore`, `drill`, `cleanup` |
| `started_at`, `finished_at` | UTC |
| `outcome`, `code` | `ok` / `failed` / `rolled_back`; mã lỗi cố định |
| `kitbase_version`, `build` | Bản đang chạy lúc ghi |
| `details` jsonb | **Chỉ số và mã**: kích thước, thời lượng, dung lượng trống, `from_version`, `to_version`, thời điểm bản sao lưu, tên file sao lưu |

Không có dữ liệu cá nhân. `kitbase_app` không có quyền; `kitbase_sys` `SELECT`; `kitbase_backup` `INSERT`; script vận hành ghi bằng quyền migration. **Dọn dòng quá 400 ngày do `migrate` làm** (theo `finished_at`), ngay sau khi ghi dòng `migrate/ok`, bằng quyền migration; `kitbase_sys` giữ đúng `SELECT`, không thêm `DELETE`, và `platform.cleanup` (ADR-017 §6) không chạm bảng này. `migrate` chạy khi bật bản cài bằng script `kitbase`, khi nâng cấp và khi khôi phục (khôi phục đưa dòng cũ trở lại, `migrate` ngay sau đó dọn lại); bản cài lâu không chạy `migrate` thì bảng chỉ dài thêm, không sao vì mỗi ngày chỉ vài dòng (vài nghìn dòng mỗi năm). Khôi phục làm bảng này quay về thời điểm sao lưu; dòng của chính lần khôi phục được ghi sau khi đổi database.

**`./kitbase status`** (mở rộng lệnh của ADR-022), giờ Việt Nam. **Cảnh báo đứng đầu kết quả** (S06 ca 3); phần nào hỏng kèm một câu gợi ý trỏ tới mục "Khi gặp lỗi" của hướng dẫn (S06 ca 2):

- Phiên bản, build; từng phần (giao diện và API, việc nền, database, HTTPS) chạy hay không, số lần khởi động lại.
- Hạn chứng chỉ HTTPS đang phục vụ (cảnh báo khi còn dưới 14 ngày).
- Lần `migrate`, nâng cấp gần nhất và kết quả.
- Lần sao lưu thành công gần nhất và lần thất bại gần nhất kèm mã lỗi; lần lỡ lịch; cảnh báo khi không có bản thành công trong 2 khoảng lịch (mặc định 48 giờ). Dung lượng trống ở thư mục sao lưu (cảnh báo dưới mức an toàn §6), đã khai bản sao ngoài máy chưa, lần diễn tập gần nhất.
- Số `ops_alert` đang mở theo mã, số `job_failure` chưa xử lý theo loại (ADR-017).
- Database `kitbase_failed_*`, `kitbase_before_restore_*` còn giữ và dung lượng.

`status` và `report` chỉ đọc, không đổi dữ liệu hay cấu hình. API hoặc database đã dừng thì phần không lấy được ghi "không đọc được" thay vì lỗi cả lệnh (S06 ca 7): trạng thái dịch vụ lấy từ Docker, thông tin sao lưu lấy từ các file `.json` trong thư mục sao lưu khi không đọc được `ops_run`.

**`./kitbase report [--since <số giờ>]`** (mặc định 24 giờ) tạo `reports/kitbase-report-<thời điểm>.tar.gz` (`600`) để người cài **tự** gửi cho mình (email, Zalo). Không có gì tự gửi ra ngoài. Phần log giới hạn **10 MB trước khi nén**; vượt thì cắt phần cũ nhất và ghi `truncated: true` kèm thời điểm dòng giữ lại sớm nhất trong file tóm tắt (S06 ca 6).

| Có trong gói | Không có |
|---|---|
| Kết quả `status` dạng JSON; `release.json`; digest image đang chạy | `kitbase.env`, biến môi trường, `docker inspect` (in giá trị biến) |
| Danh sách migration đã chạy, snapshot đã đăng ký, đếm `module_install` theo phiên bản | Dữ liệu bảng nghiệp vụ, tên workspace, email |
| `ops_run`, `ops_alert`, `job_failure` 90 ngày gần nhất (chỉ mã, ADR-017 §5) | |
| Log trong khoảng `--since` của `api`, `workers`, `migrate`, `backup`, **lọc theo danh sách khoá JSON cho phép** (thời điểm, mức, `event`, `alert`, `code`, `module`, `queue`, `subscriber`, `purpose`, thời lượng, mã HTTP, mã yêu cầu). Lỗi chỉ giữ loại, mã và các dòng `at …` của stack; bỏ `message`. Dòng không phải JSON bị bỏ | Log Postgres (thông báo lỗi có thể chứa giá trị dữ liệu) |
| Log Caddy chỉ phần chứng chỉ (`tls`, `acme`), cùng cách lọc | Log truy cập Caddy (IP, đường dẫn có thể chứa token mời) |
| Hệ điều hành, CPU, RAM, dung lượng ổ, phiên bản Docker, kích thước database, phiên bản Postgres | |

Lọc theo **danh sách cho phép**, không theo danh sách cấm: khoá mới chưa có trong danh sách thì bị bỏ. Test bắt buộc: fixture có tên, email, SĐT, địa chỉ, gây lỗi trùng email; gói chẩn đoán không chứa giá trị nào của fixture.

**Cảnh báo gửi ra ngoài: không làm ở C14** (P3, N62). Bản cài không gửi email hay tin nhắn khi sao lưu thất bại, ổ gần đầy hay việc nền kẹt; `status` là nơi duy nhất thấy các cảnh báo này, và hướng dẫn S07 đặt nhịp chạy `status` tối thiểu mỗi tuần. Đây là rủi ro đã chấp nhận: sao lưu theo lịch có thể hỏng tới vài ngày mà chưa ai biết. Khi mở lại N62 (điều kiện ở "Khi nào xem lại"), hướng đã thấy: việc theo lịch trong `workers` mở/đóng `ops_alert` (ADR-017 §5) cho `backup.stale`, `backup.failed`, `disk.low`, rồi gửi một email tổng hợp mỗi ngày qua SMTP của khách, ngoài transaction, có khoá chống trùng theo ngày, thử lại theo bộ `external` (ADR-017 §7), chữ lấy từ `copy/vi.md`. Cần ADR bổ sung hoặc ghi chú trên ADR này khi làm.

**Mã lỗi** của lệnh vận hành là chuỗi cố định (`upgrade.precheck_config`, `upgrade.data_newer`, `upgrade.too_old`, `upgrade.downgrade`, `upgrade.disk_low`, `upgrade.backup_failed`, `upgrade.migrate_failed`, `upgrade.unhealthy`, `upgrade.rolled_back`, `upgrade.proxy_failed`, `module.major_change_unsupported`, `backup.disk_low`, `backup.dump_failed`, `backup.verify_failed`, `restore.checksum`, `restore.not_kitbase`, `restore.backup_newer`, `restore.backup_too_old`, `restore.failed`, `rollback.missing_previous`, `rollback.missing_backup`, `ops.busy`…). Như ADR-022 §4: thông báo CLI là mã kèm câu ngắn, giải nghĩa tiếng Việt nằm trong hướng dẫn vận hành mục "Khi gặp lỗi"; không cần khoá copy cho CLI.

### 9. Đổi bí mật sau khi chạy: không làm ở C14

Spec C14 chốt C14-Q3 (a), N59: C14 **không có** lệnh đổi bí mật (`rotate`). Hệ quả đổi từng bí mật và lời dặn "không đổi mật khẩu database trong `kitbase.env` sau lần chạy đầu" giữ như ADR-022 §2, §4; hướng dẫn S07 ghi lại.

Không phải đổi bí mật: biến bí mật **mới** do một bản phát hành thêm (ví dụ `KITBASE_BACKUP_DB_PASSWORD` ở bản C14) thì `upgrade` tự sinh một lần và ghi vào `kitbase.env` (§1); `migrate` tạo role mới với mật khẩu đó vì role chưa tồn tại.

Khi mở lại N59, hướng đã thấy: `./kitbase rotate <TÊN_BIẾN>` sinh giá trị mới, `ALTER ROLE … PASSWORD` bằng quyền migration cho mật khẩu database, ghi `kitbase.env` kiểu thay nguyên file (bản cũ `kitbase.env.bak-<thời điểm>`, `600`), khởi động lại dịch vụ dùng biến đó, ghi `ops_run` không có giá trị; in hệ quả (đăng nhập lại, lời mời hết dùng được) trước khi xác nhận.

### 10. Kiểm tra cần có

- **Nâng từ bản trước (C14-S08, chặn phát hành):** cài bản phát hành ngay trước từ gói cài, dựng dữ liệu mẫu đủ loại (vài workspace, đủ module, có việc nền đang chờ), chạy `upgrade` lên bản mới, rồi kiểm khởi động, bộ test cách ly workspace (ADR-003 T1–T3) và một luồng đọc/ghi qua lệnh. Đây là điểm xuất phát duy nhất ở bản đầu, nên `minUpgradeFrom` = bản ngay trước (§4).
- **Nhiều điểm xuất phát (sau C14):** muốn hạ `minUpgradeFrom` thì mỗi bản phát hành lưu một fixture database bằng dữ liệu giả (`tests/upgrade/fixtures/<phiên bản>.dump`); CI khôi phục từng fixture ≥ `minUpgradeFrom` và kiểm như trên.
- **Thứ tự migration (mọi PR, `tests/contract`, #347):** danh sách migration của bản phát hành gần nhất (tên và SHA-256) nằm trong repo. Kiểm (a) file đã phát hành còn nguyên tên và nội dung; (b) file mới theo quy tắc đánh số §3.9; (c) dựng database bằng đúng bộ migration của bản đó, nạp dữ liệu giả, migrate lên hiện tại: dữ liệu giữ nguyên, chạy lần hai không đổi gì, `pg_dump --schema-only` **giống hệt** database cài mới (§3.11). Điểm đầu tiên là `v0.4.0`. Mỗi bản phát hành thêm danh sách của mình. Kiểm này không thay kiểm nâng bằng gói cài thật ở trên.
- **Fixture lớn:** khoảng 200.000 dòng trên các bảng chính; dùng cho story có migration nặng theo §3.7, không thuộc S08.
- **Quay về:** migration cố ý lỗi giữa chuỗi → không có gì commit; lỗi ở bước đăng ký snapshot và ở bước khoẻ → quay về, database đúng như trước (so số dòng và danh sách migration).
- **Sao lưu – khôi phục (C14-S08, chặn phát hành):** dữ liệu mẫu đủ loại → sao lưu → khôi phục vào cụm Postgres mới chỉ có `kitbase.env` mới → số dòng mọi bảng khớp, RLS và quyền role giống bản gốc (T1, T2), phiên và mã đăng nhập bị thu hồi. Khi lệch chỉ in tên bảng và số dòng, không in giá trị.
- **Quay về tự động giữ quyền cấp database:** sau quay về, `kitbase_owner` có `CREATE` trên database, `PUBLIC` không có `CREATE`, `TEMPORARY` (kiểm như `tenancy.test.ts`).
- **Role:** T2 mới cho `kitbase_backup` (§6).
- **Gói chẩn đoán:** test không có dữ liệu cá nhân (§8).
- **Kiểm major:** build có module đổi major so với fixture → `upgrade --check` từ chối trước khi dừng.
- **Trên máy thật** (story cuối): nâng thật từ bản trước lên bản C14 trên máy Ubuntu 24.04 tối thiểu; diễn tập khôi phục trên máy trống (§7).
- Thêm job CI mới là sửa `.github/workflows`: cần người dùng giao rõ trong story (S08); chưa có thì chạy tay và lưu bằng chứng trong PR (như ADR-022 §8).

### Mục ADR theo story của spec C14

| Story (spec C14) | Mục | Ghi chú |
|---|---|---|
| S01 Sao lưu bằng một lệnh | §6 (dịch vụ `backup` và script, `backup`, `backup verify`, role `kitbase_backup`), §8 (bảng `ops_run`) | Sửa kiểm "năm dịch vụ" của C15-S02 thành sáu |
| S02 Khôi phục | §7 (`restore`, `--drill`, thu hồi phiên) | Sau S01 |
| S03 Sao lưu theo lịch, giữ 14 bản | §6 (lịch, mức an toàn, mức sàn, giữ bản) | Sau S01 |
| S04 Cập nhật một lệnh | §1 (`release.json`), §2, §3 (kiểm migration lõi), §4, §5 | Sau S01; thứ tự "dừng → sao lưu" (§2) |
| S05 Quay về | §2 (quay về tự động, `rollback`, giới hạn), `cleanup` | Sau S02, S04 |
| S06 Tình trạng và gói dấu vết lỗi | §8 (`status`, `report`, mã lỗi) | Cần S03 cho thông tin sao lưu |
| S07 Hướng dẫn và diễn tập | §6 (chép ra ngoài mỗi tuần), §7 nghiệm thu, §8 nhịp `status`, §9 hệ quả bí mật | Nghiệm thu M2 |
| S08 Kiểm tự động trước phát hành | §4 (`minUpgradeFrom`), §10 | Sửa `.github/workflows` cần người dùng giao rõ |

## Hệ quả

**Dễ hơn**

- Người cài có một lệnh nâng, một lệnh khôi phục; nâng hỏng thì tự về như cũ, không cần biết SQL.
- Kiểm trước khi nâng phát hiện thiếu cấu hình, thiếu ổ, đổi major, dữ liệu mới hơn bản cài **trước khi dừng gì**.
- Sao lưu chạy tự động và tự kiểm; khôi phục được diễn tập mà không phải dừng bản đang chạy.
- Khi có lỗi, người cài gửi một file chẩn đoán sạch dữ liệu cá nhân; không cần cho mình vào máy chủ ngay.
- Không thêm dịch vụ hạ tầng mới: dịch vụ `backup` dùng chính image Postgres; `status` đọc lại `ops_alert`, `job_failure` đã có.

**Khó hơn / đánh đổi**

- **Mỗi lần nâng Kitbase dừng vài phút** (tối đa 10 phút); không có trang bảo trì ở bản đầu.
- Lúc nâng cần dung lượng trống khoảng 2 lần database.
- Mất tối đa 24 giờ dữ liệu khi máy còn chạy; máy hỏng hẳn thì mất tới lần người cài chép bản sao ra ngoài gần nhất (nhịp tối thiểu mỗi tuần).
- Nhảy nhiều bản bị giới hạn bởi kiểm CI: bản đầu chỉ nâng thẳng từ bản ngay trước; bỏ nhiều bản thì nâng lần lượt.
- **Migration lõi viết khó hơn một chút:** phải đúng cả khi bảng module chưa có (cài mới) lẫn đã có (nâng cấp), xem §3.10–§3.11.
- **Từ bản tự host đầu tiên, Dev không được đổi major module** cho tới khi có ADR chuyển đổi. Thay đổi phá hợp đồng phải viết lại thành tương thích.
- Khôi phục áp cho cả bản cài; không khôi phục riêng một workspace.
- Thêm một role `BYPASSRLS` chỉ đọc; phải giữ chặt mật khẩu của nó như bản sao lưu.
- Mỗi bản phát hành thêm việc: sinh fixture database, viết ghi chú nâng cấp.
- Mình chỉ biết lỗi khi người cài báo. Sao lưu hỏng chỉ thấy khi có người chạy `status` (không có email cảnh báo, N62).
- Không có lệnh đổi bí mật (N59): lộ bí mật thì xử lý tay theo hướng dẫn.

**Việc phải làm thêm**

- `packages/platform`: `migrate --plan`, `migrate bootstrap`, kiểm workspace §5, bảng `ops_run`, role `kitbase_backup`, kiểm migration lõi §3.2, biến `KITBASE_BACKUP_*` trong schema cấu hình chung, log lỗi migration có cấu trúc §2.
- `infra/selfhost/`: dịch vụ `backup` và script của nó; lệnh `upgrade`, `rollback`, `restore`, `backup`, `backup verify`, `cleanup`, `report` trong script `kitbase`; sinh `release.json`.
- `tests/upgrade/`: test nâng từ bản trước, quay về, sao lưu – khôi phục.
- PM (khi tạo issue C14): S04 ca 2 đổi thứ tự chữ thành "dừng nhận người dùng → sao lưu" (§2); S04 ca 6 ghi bản đầu chỉ nâng thẳng từ bản ngay trước (§4); trỏ từng story tới mục ở bảng trên.
- C15-S02 (nếu còn kịp): gói cài có `release.json`, giữ tên volume `postgres-data` (mục "Điểm dùng từ ADR-022").
- Ghi chú bổ sung vào ADR-003 §3 (role `kitbase_backup`), ADR-016 §5–§6, ADR-017 §5: làm cùng PR của ADR này.

## Quyết định của product owner

Chốt 23/12/2026 (chat chính duyệt theo uỷ quyền của product owner), khớp spec C14 mục "Quyết định":

| # | Câu hỏi | Chốt |
|---|---|---|
| P1 | Chấp nhận mất tối đa bao nhiêu dữ liệu | Máy còn chạy: tối đa **24 giờ** (sao lưu 03:00 mỗi ngày, giữ 14 bản, đổi được bằng cấu hình). Máy hỏng hẳn: tới lần chép ra ngoài gần nhất, nhịp tối thiểu **mỗi tuần** (C14-Q1, C14-Q2). Sao lưu liên tục (B2) xét khi có khách cần |
| P2 | Bản sao ngoài máy chủ ai lo | **Người cài tự thiết lập** theo hướng dẫn; C14 không tự đẩy lên kho ngoài (N57) |
| P3 | Có gửi email cảnh báo | **Không ở C14** (N62); chỉ `status`, `report`. Email cảnh báo là việc sau |
| P4 | Đổi major module sau bản tự host đầu tiên | **Chặn từ `v0.5.0`** cho tới khi có ADR chuyển đổi (N58) |
| P5 | Dừng khi nâng, không trang bảo trì | **Chấp nhận**, tối đa 10 phút, nâng ban đêm, báo Chủ trước (C14-Q4, N60) |

Cùng lượt duyệt: role `kitbase_backup` có `BYPASSRLS` (ngoại lệ ADR-003 với giới hạn ở §6) và bỏ `kitbase_registry`, staging (ADR-016 §6, §5 ở trên).

## Khi nào xem lại

- Có module cần đổi major, hoặc cần biến đổi dữ liệu nghiệp vụ trong lúc nâng → ADR chuyển đổi major (§5).
- Database của một bản cài > 10 GB, hoặc `pg_dump` > 15 phút, hoặc khách cần mất dữ liệu < 1 giờ → xem B2 (sao lưu liên tục).
- Có ≥ 3 bản cài, khách tự vận hành, hoặc một bản cài mất dữ liệu vì không có bản sao ngoài máy → tự đẩy bản sao ra ngoài (N57), cân nhắc mã hoá bản sao lưu.
- Một lần sao lưu thất bại quá 2 ngày mà không ai biết, có ≥ 3 bản cài, hoặc khách tự vận hành → email cảnh báo (N62, hướng ở §8).
- Một bản cài lộ bí mật, hoặc khách yêu cầu đổi định kỳ → lệnh đổi bí mật (N59, hướng ở §9).
- Cần nhảy thẳng qua nhiều bản → thêm điểm xuất phát vào kiểm CI rồi hạ `minUpgradeFrom` (§4, §10).
- Nâng cấp làm gián đoạn > 10 phút, hoặc khách phàn nàn về thời gian dừng → trang bảo trì, xem lại cách dừng.
- Có kho tệp (ảnh, tệp đính kèm) → ADR kho tệp phải thêm sao lưu, khôi phục tệp.
- Lên Postgres major mới → ADR nâng Postgres qua sao lưu – khôi phục.
- ADR-022 đổi G1–G5 (registry, Postgres ngoài, bố cục thư mục) → sửa các mục ghi trong bảng "Điểm dùng từ ADR-022".
- Một bản cài phục vụ nhiều doanh nghiệp (Q2 b) → xem khôi phục riêng một workspace.
- C10 có connector gọi ngoài có tiền (GHN, thanh toán) → xem lại việc chạy lại sau khôi phục (§7).
