# ADR-023 · Nâng phiên bản, sao lưu và khôi phục bản tự host (C14)

Trạng thái: **đề xuất**, chờ product owner duyệt
Ngày: 23/12/2026
Issue: #167 · Nguồn: PDR-005, `docs/product/roadmap.md` §2 M2, §3 (`origin/main` tại `8ef6d1b`)
Giả định: ADR-022 (đóng gói và cài đặt, **đề xuất**, PR #172). Chỗ nào dựa vào ADR-022 ghi rõ ở mục "Giả định từ ADR-022".
Bổ sung: ADR-003 §3 (thêm role `kitbase_backup`), ADR-016 §5–§6 (trả lời phần giao cho C14), ADR-017 §5 (báo động ra ngoài), ADR-022 §2, §4 (biến mới, xoay bí mật). Thay phần "sao lưu" của ADR-008 (giữ chỗ, chưa viết) cho bản tự host.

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

### Giả định từ ADR-022

ADR này không phụ thuộc cứng vào ADR-022 nhưng dùng các điểm sau. ADR-022 đổi điểm nào thì mục ghi bên cạnh phải xem lại.

| # | Giả định | Mục bị ảnh hưởng nếu đổi |
|---|---|---|
| G1 | Bản phát hành là file: image `docker save` + gói cài + `SHA256SUMS`, không có registry | §2 bước 2 (nạp image). Có registry thì thay bằng `docker pull` theo digest, phần còn lại giữ |
| G2 | Docker Compose với `postgres` (đi kèm gói, `postgres:18` ghim digest), `migrate`, `api`, `workers`, `caddy`. Không hỗ trợ Postgres có sẵn của khách | §6, §7. Hỗ trợ Postgres ngoài thì cần ADR bổ sung cho sao lưu (nhà cung cấp lo hay mình lo) |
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
| **G2. `status` trên máy, gói chẩn đoán `report` đã lọc để người cài tự gửi, email cảnh báo qua SMTP của chính khách** | Không gửi gì ra ngoài nếu người cài không chủ động; dùng lại `ops_alert` và SMTP đã có | Mình chỉ biết lỗi khi người cài báo |
| G3. Chỉ `docker logs` | Không làm gì | Log Postgres và Caddy có thể chứa dữ liệu cá nhân; người cài không biết đọc gì |

## Quyết định

**Nói gọn:**

- **Nâng phiên bản:** người cài chép gói bản mới lên máy chủ và chạy **`./kitbase upgrade`** từ gói đó. Lệnh tự kiểm trước (cấu hình, dung lượng ổ, phiên bản, module), rồi **dừng Kitbase, sao lưu, chép database, chạy migration, bật lại và kiểm**. Hỏng ở bất kỳ bước nào trước khi mở cửa cho người dùng thì **tự quay về bản cũ, dữ liệu đúng như trước khi nâng**. Kitbase không vào được trong vài phút, nên nâng ngoài giờ bán hàng. Có `./kitbase upgrade --check` để xem trước mà không đổi gì.
- **Bỏ qua nhiều bản:** được, nếu bản đang chạy không thấp hơn mức `minUpgradeFrom` ghi trong gói mới. Không hạ phiên bản.
- **Sao lưu:** mỗi đêm 02:00 giờ Việt Nam tự sao lưu toàn bộ database ra một file trên máy chủ; giữ 7 bản hằng ngày, 4 bản hằng tuần và bản trước mỗi lần nâng. **Bản sao trên chính máy chủ không cứu được khi máy hỏng**: người cài phải chép thư mục sao lưu ra nơi khác (hướng dẫn có cách làm). `kitbase.env` không nằm trong bản sao lưu.
- **Khôi phục:** `./kitbase restore <file>` khôi phục vào một database mới, kiểm xong mới thay database đang dùng, nên khôi phục hỏng giữa chừng không làm mất gì thêm. `./kitbase restore --drill <file>` diễn tập mà không đụng tới bản đang chạy. **Diễn tập khôi phục trên một máy chủ trống là tiêu chí nghiệm thu của C14.**
- **Khi có lỗi:** `./kitbase status` cho biết Kitbase có khoẻ không, lần sao lưu gần nhất, việc nền lỗi. `./kitbase report` tạo một file chẩn đoán **đã loại dữ liệu cá nhân** để người cài gửi cho mình. Sao lưu hỏng, ổ gần đầy hay việc nền kẹt thì Kitbase gửi email cảnh báo cho người quản trị qua máy chủ email của khách (cần product owner chốt, câu hỏi P3).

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

Chỉ một thao tác vận hành chạy tại một thời điểm: `upgrade`, `restore`, `rollback`, `rotate` giữ khoá file `/opt/kitbase/.ops.lock`; thao tác thứ hai báo `ops.busy` và thoát.

| Bước | Làm gì | Lỗi thì |
|---|---|---|
| 1. Kiểm trước | Kiểm `SHA256SUMS`. Chạy `check-config` của image mới trên `kitbase.env` hiện tại (sau khi tự sinh bí mật mới trong bộ nhớ). Chạy `migrate --plan` của image mới **chỉ đọc** trên database đang dùng: danh sách migration đã chạy phải là phần đầu của `release.json.migrations` (không thì dữ liệu mới hơn bản này → `upgrade.data_newer`); bản đang chạy ≥ `minUpgradeFrom` (§4); kiểm module (§5). Dung lượng trống ≥ 2 × kích thước database + kích thước image + 1 GB. Docker, Compose đủ phiên bản | Dừng, in mã lỗi. **Chưa đổi gì**, Kitbase vẫn chạy |
| 2. Chuẩn bị | `docker load` image mới nếu chưa có. Ghi bí mật mới vào `kitbase.env` (bản cũ chép thành `kitbase.env.bak-<thời điểm>`, `600`) | Như trên |
| 3. Dừng | Dừng `caddy`, `api`, `workers` (workers dừng êm tối đa 25 giây như ADR-017 §6), `backup`. Ngắt kết nối còn lại tới database `kitbase` | Bật lại bản cũ |
| 4. Sao lưu | Sao lưu loại `pre-upgrade` (§6) bằng image Postgres đang chạy, kiểm file | Bật lại bản cũ, `upgrade.backup_failed` |
| 5. Chép database | `CREATE DATABASE kitbase_pre_upgrade TEMPLATE kitbase` | Bật lại bản cũ |
| 6. Thay file | Chuyển file bản cũ vào `previous/<bản cũ>/`, chép file bản mới vào `/opt/kitbase/` | Chép ngược lại, bật bản cũ |
| 7. Migrate | Digest Postgres trong `release.json` đổi (bản vá 18.x) thì khởi động lại `postgres` bằng image mới trên cùng volume. Chạy `migrate` của image mới (thứ tự ADR-022 §2 bước 3) | **Quay về** (dưới) |
| 8. Bật và kiểm | Bật `api`, `workers`, `backup`; chờ `/healthz` của `api` và `workers` (kiểm snapshot ADR-016 §5) trong mạng nội bộ, tối đa 5 phút | **Quay về** |
| 9. Mở cửa | Bật `caddy`; gọi trang đăng nhập qua `https://<tên miền>` | Không quay về (người dùng có thể đã ghi). In `upgrade.proxy_failed`, giữ bản mới |
| 10. Dọn | Xoá `kitbase_pre_upgrade`. Giữ `previous/`, image cũ và bản sao lưu `pre-upgrade`. Ghi `ops_run` (§8) | |

**Quay về tự động** (lỗi ở bước 7 hoặc 8, khi chưa ai vào được bản mới): dừng dịch vụ bản mới; `ALTER DATABASE kitbase RENAME TO kitbase_failed_<thời điểm>`, `ALTER DATABASE kitbase_pre_upgrade RENAME TO kitbase`; trả file từ `previous/`; bật bản cũ và chờ khoẻ; ghi `ops_run` kết quả `rolled_back` kèm mã lỗi bước hỏng. Database `kitbase_failed_*` giữ một bản (để chẩn đoán nếu cần), xoá ở lần nâng thành công sau hoặc bằng `./kitbase cleanup`. Bản chép hỏng hay thiếu thì quay về bằng khôi phục bản sao lưu `pre-upgrade` (§7).

- **Không có migration ngược.** Quay về luôn là quay lại dữ liệu trước khi nâng.
- **Quay về sau khi đã mở cửa:** `./kitbase rollback` đưa về bản trong `previous/` bằng cách khôi phục bản sao lưu `pre-upgrade` của lần nâng đó (§7). **Mọi thứ nhập sau khi nâng bị mất**; lệnh in thời điểm, bắt gõ xác nhận. Hướng dẫn khuyên chờ bản vá thay vì `rollback`, trừ khi bản mới không dùng được.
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
7. **Thời gian:** migration có tạo index hoặc viết lại bảng chạy trên fixture lớn (§10) phải xong trong 2 phút trên máy CI. Quá thì story phải nêu cách khác.

### 4. Nhảy nhiều phiên bản (câu 2)

- Được nhảy thẳng từ **mọi bản ≥ `minUpgradeFrom`** của bản mới. Migration là một chuỗi thẳng nên nhảy v0.5 → v0.9 là chạy toàn bộ migration còn thiếu trong một transaction (§3.2).
- `minUpgradeFrom` mặc định là **bản tự host đầu tiên** (dự kiến `v0.5.0`, mốc M1). Chỉ nâng mức này khi một bản cần bước chuyển đổi đòi bản trung gian; khi đó ghi chú nâng cấp ghi "nâng lên vX trước" và `upgrade` từ chối với mã `upgrade.too_old`, in bản trung gian cần dùng.
- **Không hạ phiên bản** (`upgrade.downgrade`). Muốn quay về bản cũ dùng `rollback` (§2) hoặc khôi phục bản sao lưu (§7).
- Nhận diện bản đang chạy: `release.json` trong thư mục cài; đối chiếu với danh sách migration đã chạy trong database. Lệch nhau (ví dụ ai đó chép đè file) thì tin database và báo `upgrade.version_mismatch`.
- Bản trước `v0.5.0` (dùng thử trên máy dev) không nâng bằng `upgrade`; theo PDR-005 chưa có dữ liệu thật trên các bản đó.

### 5. Snapshot module, kit và đổi major (câu 3, trả lời ADR-016 §5–§6)

- **Đăng ký snapshot khi nâng:** giữ nguyên ADR-016 §6. Bước `migrate` của bản mới đăng ký snapshot các phiên bản module/kit mới sau migration, bằng kết nối migration, trong transaction riêng; snapshot cũ giữ nguyên. `module_install`, `kit_install` của workspace **không tự đổi phiên bản** (ADR-016 §5). Không thu hồi snapshot.
- **Không tạo role `kitbase_registry`** (ADR-016 §6, "Khi nào xem lại"): bản tự host không có pipeline deploy hay staging; `migrate` chạy trên máy khách bằng quyền migration đã có (G3).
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
- Lịch mặc định **02:00 giờ Việt Nam** mỗi ngày (19:00 UTC). `KITBASE_BACKUP_HOURS` (danh sách giờ Việt Nam, ví dụ `2,14`) cho người cài thêm lần. Tên file theo UTC; `status` hiển thị giờ Việt Nam (luật 7).
- Khởi động mà bản thành công gần nhất cũ hơn 24 giờ (máy tắt qua đêm) thì sao lưu ngay.
- `./kitbase backup` sao lưu ngay (loại `manual`), dùng cùng script.
- `pg_dump` đọc một snapshot nhất quán, không khoá ghi; người dùng vẫn làm việc bình thường trong lúc sao lưu.

**Mỗi lần sao lưu**

1. Kiểm dung lượng: trống ≥ 2 × kích thước bản thành công gần nhất + 1 GB. Thiếu → `backup.disk_low`, không xoá bản cũ nào để lấy chỗ.
2. `pg_dump -Fc` ra file `.partial`, rồi `pg_restore --list` đọc lại được, tính SHA-256.
3. Đổi tên thành `kitbase-<YYYYMMDDTHHMMZ>-v<phiên bản>-<loại>.dump`, kèm file `.json` cùng tên: phiên bản dữ liệu (theo lần `migrate` thành công gần nhất), migration cuối, kích thước, SHA-256, phiên bản Postgres, loại (`scheduled`, `manual`, `pre-upgrade`, `pre-restore`), thời điểm.
4. Ghi một dòng `platform.ops_run` (§8).
5. Dọn theo chính sách giữ.

**Giữ bao lâu** (mặc định, đổi được bằng biến):

| Loại | Giữ |
|---|---|
| Hằng ngày | 7 bản gần nhất (`KITBASE_BACKUP_KEEP_DAILY=7`) |
| Hằng tuần | Bản đầu tiên của mỗi tuần, 4 tuần (`KITBASE_BACKUP_KEEP_WEEKLY=4`) |
| `pre-upgrade`, `pre-restore` | 2 bản gần nhất mỗi loại |
| `manual` | Không tự xoá |

Chỉ xoá sau khi bản mới đã kiểm xong; không bao giờ xoá bản thành công mới nhất. Với database cỡ doanh nghiệp nhỏ (dưới 1 GB, file nén nhỏ hơn nhiều) chính sách này tốn vài GB.

**Lưu ở đâu**

- Mặc định trên chính máy chủ. Bản này cứu được lỗi phần mềm, nâng hỏng, xoá nhầm; **không cứu được khi máy chủ hoặc ổ đĩa hỏng**.
- **Bản sao ngoài máy chủ là bắt buộc trong hướng dẫn vận hành**, nhưng C14 bản đầu **không tự đẩy** đi đâu (câu hỏi P2). Hai cách hướng dẫn: đặt `KITBASE_BACKUP_DIR` vào ổ gắn thêm của nhà cung cấp, hoặc chép hằng ngày bằng `rsync` sang máy khác. `status` nhắc khi chưa đánh dấu đã thiết lập bản sao ngoài (`KITBASE_OFFSITE_CONFIGURED=yes`, người cài tự khai).
- Bản sao lưu **không mã hoá** ở bản đầu; chứa toàn bộ dữ liệu khách nên bảo vệ như chính máy chủ (quyền `600`, nơi chép ra chỉ người có trách nhiệm vào được).

**Role `kitbase_backup`** (bổ sung ADR-003 §3):

| Thuộc tính | Giá trị |
|---|---|
| Đăng nhập | Có, mật khẩu `KITBASE_BACKUP_DB_PASSWORD` (`init` / `upgrade` tự sinh) |
| Quyền | Thành viên `pg_read_all_data` (đọc mọi bảng, sequence, schema); **`BYPASSRLS`** để `pg_dump` đọc đủ dòng của mọi workspace; `INSERT` trên `platform.ops_run`. Không quyền ghi nào khác, không sở hữu bảng, không DDL, không superuser |
| Ai dùng | Chỉ dịch vụ `backup`. `api`, `workers`, lệnh vận hành khác không nhận mật khẩu này |

Đây là **ngoại lệ duy nhất** của "không role nào `BYPASSRLS`" (ADR-003). Test T2 đổi thành: `kitbase_app`, `kitbase_sys` không `BYPASSRLS`; `kitbase_backup` có `BYPASSRLS` nhưng không ghi được bảng nào ngoài `platform.ops_run`, không là owner, không superuser.

### 7. Khôi phục và diễn tập (câu 5)

**`./kitbase restore <file.dump>`** (trên bản cài đang có, hoặc trên máy mới sau `init`):

1. Kiểm file: có `.json` đi kèm, SHA-256 khớp, `pg_restore --list` đọc được.
2. Kiểm phiên bản: phiên bản dữ liệu của bản sao lưu ≤ bản đang cài (`restore.backup_newer`: nâng bản cài lên trước) và ≥ `minUpgradeFrom` của bản đang cài (`restore.backup_too_old`).
3. In thời điểm sao lưu (giờ Việt Nam), phiên bản, và cảnh báo: mọi thay đổi sau thời điểm đó **của mọi workspace** bị mất, kể cả thay đổi thành viên và quyền. Bắt gõ tên miền của bản cài để xác nhận.
4. Sao lưu database đang dùng (loại `pre-restore`). Database hỏng không sao lưu được thì phải chạy lại với `--skip-current-backup` (in cảnh báo lần nữa).
5. Dừng `caddy`, `api`, `workers`, `backup`.
6. Tạo database `kitbase_restore`; chạy `migrate bootstrap` của image đang cài trên database đó (tạo role nếu thiếu, với mật khẩu từ `kitbase.env` hiện tại; cấp quyền cấp database); `pg_restore --single-transaction --exit-on-error`.
7. Chạy `migrate` trên `kitbase_restore`: bản sao lưu cũ hơn thì migration còn thiếu chạy luôn (cùng đường với `upgrade`); đăng ký snapshot; kiểm workspace (§5); kiểm khởi động.
8. **Thu hồi mọi phiên đăng nhập** trong `kitbase_restore` (xoá `auth.session`): phiên bị thu hồi sau thời điểm sao lưu không được sống lại. Mọi người đăng nhập lại bằng email.
9. Đổi tên: `kitbase` → `kitbase_before_restore_<thời điểm>`, `kitbase_restore` → `kitbase`.
10. Bật dịch vụ, chờ khoẻ, ghi `ops_run`, rồi sao lưu ngay một bản `manual` (điểm mốc mới).

Lỗi ở bước 6–8: xoá `kitbase_restore`, bật lại dịch vụ trên database cũ chưa bị đụng tới. **Database đang dùng không bị sửa cho tới bước 9**, nên chạy lại `restore` luôn an toàn. `kitbase_before_restore_*` giữ một bản, xoá bằng `./kitbase cleanup` hoặc ở lần khôi phục thành công sau.

- **Khôi phục cả bản cài, không khôi phục riêng một workspace** ở bản đầu. Bản cài nhiều workspace (Q2) khôi phục thì mọi workspace cùng quay về một thời điểm.
- **Việc gọi ra ngoài sau thời điểm sao lưu có thể chạy lại** (hàng đợi và dấu chống trùng cũng quay về thời điểm đó). Hôm nay chỉ có email mời: có thể nhận trùng thư. Connector C10 (GHN, thanh toán) phải dựa vào khoá chống trùng phía nhà cung cấp (ADR-004 §6) và xem lại mục này.

**`./kitbase restore --drill <file.dump>`**: làm bước 1–2 và 6–7 vào database `kitbase_drill_<thời điểm>` **trong lúc Kitbase vẫn chạy**, in kết quả (thời gian khôi phục, số workspace, số bảng, kết quả `migrate` và kiểm khởi động), rồi xoá database đó. Không dừng gì, không đụng `kitbase`. Ghi `ops_run` loại `drill`. `status` nhắc khi lần diễn tập gần nhất quá 35 ngày.

**Tiêu chí nghiệm thu C14 (đề xuất cho PM ghi vào story):**

- Diễn tập đủ đường trên **một máy chủ trống**: chép bản sao lưu từ nơi lưu ngoài máy (không phải từ máy đang chạy), `init`, `restore`, Chủ đăng nhập và thấy đúng dữ liệu ở thời điểm sao lưu. Ghi thời gian từ lúc bắt đầu tới lúc đăng nhập được.
- Mục tiêu mặc định: mất tối đa **24 giờ** dữ liệu khi máy hỏng hẳn (lịch một lần/ngày, câu hỏi P1); khôi phục xong **dưới 60 phút** cho database dưới 1 GB trên máy tối thiểu.

### 8. Dấu vết lỗi cho người cài (câu 6)

**Bảng `platform.ops_run`** (mới, **toàn cục**, thêm vào `global-tables.ts`; review của Tech Lead là ADR này):

| Cột | Nội dung |
|---|---|
| `id`, `kind` | `migrate`, `backup`, `upgrade`, `rollback`, `restore`, `drill`, `rotate` |
| `started_at`, `finished_at` | UTC |
| `outcome`, `code` | `ok` / `failed` / `rolled_back`; mã lỗi cố định |
| `kitbase_version`, `build` | Bản đang chạy lúc ghi |
| `details` jsonb | **Chỉ số và mã**: kích thước, thời lượng, dung lượng trống, `from_version`, `to_version`, thời điểm bản sao lưu, tên file sao lưu, tên biến đã xoay |

Không có dữ liệu cá nhân. `kitbase_app` không có quyền; `kitbase_sys` `SELECT`; `kitbase_backup` `INSERT`; script vận hành ghi bằng quyền migration. Việc dọn `platform.cleanup` (ADR-017 §6) xoá dòng quá 400 ngày. Khôi phục làm bảng này quay về thời điểm sao lưu; dòng của chính lần khôi phục được ghi sau khi đổi database.

**`./kitbase status`** (mở rộng lệnh của ADR-022), giờ Việt Nam:

- Phiên bản, build; trạng thái và số lần khởi động lại của từng dịch vụ.
- Lần `migrate`, nâng cấp gần nhất và kết quả.
- Lần sao lưu thành công gần nhất (cảnh báo khi quá 26 giờ), lần lỗi gần nhất, dung lượng trống ở thư mục sao lưu, đã khai bản sao ngoài máy chưa, lần diễn tập gần nhất.
- Số `ops_alert` đang mở theo mã, số `job_failure` chưa xử lý (ADR-017).
- Database `kitbase_failed_*`, `kitbase_before_restore_*` còn giữ và dung lượng.

**`./kitbase report`** tạo `reports/kitbase-report-<thời điểm>.tar.gz` (`600`) để người cài **tự** gửi cho mình (email, Zalo). Không có gì tự gửi ra ngoài.

| Có trong gói | Không có |
|---|---|
| Kết quả `status` dạng JSON; `release.json`; digest image đang chạy | `kitbase.env`, biến môi trường, `docker inspect` (in giá trị biến) |
| Danh sách migration đã chạy, snapshot đã đăng ký, đếm `module_install` theo phiên bản | Dữ liệu bảng nghiệp vụ, tên workspace, email |
| `ops_run`, `ops_alert`, `job_failure` 90 ngày gần nhất (chỉ mã, ADR-017 §5) | |
| 2.000 dòng log gần nhất của `api`, `workers`, `migrate`, `backup`, **lọc theo danh sách khoá JSON cho phép** (thời điểm, mức, `event`, `alert`, `code`, `module`, `queue`, `subscriber`, `purpose`, thời lượng, mã HTTP, mã yêu cầu). Lỗi chỉ giữ loại, mã và các dòng `at …` của stack; bỏ `message`. Dòng không phải JSON bị bỏ | Log Postgres (thông báo lỗi có thể chứa giá trị dữ liệu) |
| Log Caddy chỉ phần chứng chỉ (`tls`, `acme`), cùng cách lọc | Log truy cập Caddy (IP, đường dẫn có thể chứa token mời) |
| Hệ điều hành, CPU, RAM, dung lượng ổ, phiên bản Docker, kích thước database, phiên bản Postgres | |

Lọc theo **danh sách cho phép**, không theo danh sách cấm: khoá mới chưa có trong danh sách thì bị bỏ. Test bắt buộc: fixture có tên, email, SĐT, địa chỉ, gây lỗi trùng email; gói chẩn đoán không chứa giá trị nào của fixture.

**Email cảnh báo** (cần product owner chốt, P3):

- Việc theo lịch `platform.ops_check` trong `workers`, mỗi giờ: mở/đóng `ops_alert` (dùng lại cơ chế ADR-017 §5) cho `backup.stale` (không có bản thành công quá 26 giờ), `backup.failed` (lần gần nhất lỗi), `disk.low` (thư mục sao lưu còn < 10% hoặc < 2 GB), cùng các cảnh báo đã có `outbox.lag`, `job.failed`, `ordered.blocked`.
- Việc `platform.ops_digest` mỗi ngày 08:00 giờ Việt Nam: có cảnh báo đang mở thì gửi **một** email tới `KITBASE_ALERT_EMAILS` (mặc định `KITBASE_ADMIN_EMAIL`; người cài hộ có thể thêm email của mình). Gửi qua SMTP của khách, ngoài transaction, khoá chống trùng `ops_digest:<ngày>`, thử lại theo bộ `external` (ADR-017 §7). Nội dung: mã cảnh báo, câu giải thích cố định lấy từ `copy/vi.md` (UX-lite thêm khoá), số đếm, thời điểm. Không có dữ liệu khách.
- `./kitbase alert-test` gửi thử một email cảnh báo.
- SMTP hỏng thì email không đi; `status` vẫn hiện cảnh báo.

**Mã lỗi** của lệnh vận hành là chuỗi cố định (`upgrade.precheck_config`, `upgrade.data_newer`, `upgrade.too_old`, `upgrade.downgrade`, `upgrade.disk_low`, `upgrade.backup_failed`, `upgrade.migrate_failed`, `upgrade.unhealthy`, `upgrade.rolled_back`, `upgrade.proxy_failed`, `module.major_change_unsupported`, `backup.disk_low`, `backup.dump_failed`, `backup.verify_failed`, `restore.checksum`, `restore.backup_newer`, `restore.backup_too_old`, `restore.failed`, `ops.busy`…). Như ADR-022 §4: thông báo CLI là mã kèm câu ngắn, giải nghĩa tiếng Việt nằm trong hướng dẫn vận hành mục "Khi gặp lỗi"; không cần khoá copy cho CLI.

### 9. Xoay bí mật (ADR-022 §2, §4 chuyển sang đây)

`./kitbase rotate <TÊN_BIẾN>` cho các biến do `init` sinh:

| Biến | Làm gì | Hệ quả, in trước khi xác nhận |
|---|---|---|
| `KITBASE_APP_DB_PASSWORD`, `KITBASE_SYS_DB_PASSWORD`, `KITBASE_BACKUP_DB_PASSWORD`, `POSTGRES_PASSWORD` | Sinh mới; `ALTER ROLE … PASSWORD` bằng quyền migration; ghi `kitbase.env`; khởi động lại dịch vụ dùng biến đó | Gián đoạn vài giây |
| `AUTH_SECRET` | Sinh mới; khởi động lại `api` | Mọi người phải đăng nhập lại |
| `INVITATION_TOKEN_SECRET` | Sinh mới; khởi động lại `api`, `workers` | Lời mời đang chờ hết dùng được, Chủ bấm "Gửi lại" (ADR-014 §3). Chưa có khoá cũ song song |

`kitbase.env` ghi kiểu thay nguyên file, bản trước chép thành `kitbase.env.bak-<thời điểm>` (`600`). Ghi `ops_run` loại `rotate` với tên biến, không có giá trị. Biến do người điền (`SMTP_PASSWORD`…) thì sửa file rồi `./kitbase up`.

### 10. Kiểm tra cần có

- **Nâng từ mọi bản được hỗ trợ (CI):** mỗi bản phát hành sinh một fixture database bằng dữ liệu giả (`tests/upgrade/fixtures/<phiên bản>.dump`, vài workspace, đủ module, có việc nền đang chờ). CI khôi phục từng fixture ≥ `minUpgradeFrom`, chạy `migrate` của code hiện tại, chạy kiểm khởi động, bộ test cách ly workspace (ADR-003 T1–T3) và một luồng đọc/ghi qua lệnh.
- **Fixture lớn:** khoảng 200.000 dòng trên các bảng chính; đo thời gian `migrate` theo §3.7.
- **Quay về:** migration cố ý lỗi giữa chuỗi → không có gì commit; lỗi ở bước đăng ký snapshot và ở bước khoẻ → quay về, database đúng như trước (so số dòng và danh sách migration).
- **Sao lưu – khôi phục:** sao lưu fixture → khôi phục vào cụm Postgres mới chỉ có `kitbase.env` mới → số dòng mọi bảng khớp, RLS và quyền role giống bản gốc (T1, T2), phiên bị thu hồi.
- **Role:** T2 mới cho `kitbase_backup` (§6).
- **Gói chẩn đoán:** test không có dữ liệu cá nhân (§8).
- **Kiểm major:** build có module đổi major so với fixture → `upgrade --check` từ chối trước khi dừng.
- **Trên máy thật** (story cuối): nâng thật từ bản trước lên bản C14 trên máy Ubuntu 24.04 tối thiểu; diễn tập khôi phục trên máy trống (§7).
- Thêm job CI mới là sửa `.github/workflows`: cần người dùng giao rõ trong story; chưa có thì chạy tay và lưu bằng chứng trong PR (như ADR-022 §8).

### Gợi ý chia story (PM chốt)

| Gợi ý | Mục | Ghi chú |
|---|---|---|
| S01 Bản phát hành có `release.json`, ghi chú nâng cấp, kiểm migration lõi, fixture nâng cấp trong CI | §1, §3, §4, §10 | Nền cho mọi story sau |
| S02 Sao lưu theo lịch và `./kitbase backup`; role `kitbase_backup`; bảng `ops_run` | §6, §8 (bảng) | Song song được với S01 |
| S03 Khôi phục và diễn tập | §7 | Sau S02 |
| S04 `./kitbase upgrade` (`--check`, tự quay về), `rollback`, `cleanup` | §2, §5 | Sau S01–S03 |
| S05 `status` mở rộng và `report` | §8 | Sau S02 |
| S06 Email cảnh báo (nếu P3 = có) | §8 | Cần khoá copy từ UX-lite |
| S07 Xoay bí mật | §9 | Bất kỳ lúc nào sau S02 |
| S08 Hướng dẫn vận hành tiếng Việt; nâng thật và diễn tập khôi phục trên máy thật | §7 nghiệm thu, mã lỗi §8 | Nghiệm thu M2 |

## Hệ quả

**Dễ hơn**

- Người cài có một lệnh nâng, một lệnh khôi phục; nâng hỏng thì tự về như cũ, không cần biết SQL.
- Kiểm trước khi nâng phát hiện thiếu cấu hình, thiếu ổ, đổi major, dữ liệu mới hơn bản cài **trước khi dừng gì**.
- Sao lưu chạy tự động và tự kiểm; khôi phục được diễn tập mà không phải dừng bản đang chạy.
- Khi có lỗi, người cài gửi một file chẩn đoán sạch dữ liệu cá nhân; không cần cho mình vào máy chủ ngay.
- Không thêm dịch vụ hạ tầng mới: dịch vụ `backup` dùng chính image Postgres; cảnh báo dùng lại `ops_alert`, pg-boss và SMTP của khách.

**Khó hơn / đánh đổi**

- **Mỗi lần nâng Kitbase dừng vài phút**; không có trang bảo trì ở bản đầu.
- Lúc nâng cần dung lượng trống khoảng 2 lần database.
- Mất tối đa phần dữ liệu từ lần sao lưu trước (mặc định 24 giờ) nếu máy hỏng hẳn; và chỉ khi người cài đã chép bản sao ra ngoài máy.
- **Từ bản tự host đầu tiên, Dev không được đổi major module** cho tới khi có ADR chuyển đổi. Thay đổi phá hợp đồng phải viết lại thành tương thích.
- Khôi phục áp cho cả bản cài; không khôi phục riêng một workspace.
- Thêm một role `BYPASSRLS` chỉ đọc; phải giữ chặt mật khẩu của nó như bản sao lưu.
- Mỗi bản phát hành thêm việc: sinh fixture database, viết ghi chú nâng cấp.
- Mình chỉ biết lỗi khi người cài báo hoặc chuyển tiếp email cảnh báo.

**Việc phải làm thêm**

- `packages/platform`: `migrate --plan`, `migrate bootstrap`, kiểm workspace §5, bảng `ops_run`, role `kitbase_backup`, kiểm migration lõi §3.2, việc `platform.ops_check`, `platform.ops_digest`, log lỗi migration có cấu trúc §2.
- `infra/selfhost/`: dịch vụ `backup` và script của nó; lệnh `upgrade`, `rollback`, `restore`, `backup`, `cleanup`, `report`, `rotate`, `alert-test` trong script `kitbase`; sinh `release.json`.
- `tests/upgrade/`: fixture theo bản phát hành, test nâng, quay về, khôi phục.
- PM: spec C14 theo gợi ý trên khi ADR này và ADR-022 được duyệt; ghi tiêu chí diễn tập §7.
- UX-lite: khoá copy cho email cảnh báo (nếu P3 = có).
- C15-S02 (nếu còn kịp): gói cài có `release.json`, giữ tên volume `postgres-data` (mục "Giả định từ ADR-022").
- Khi ADR này được duyệt: ghi chú bổ sung vào ADR-003 §3 (role `kitbase_backup`) và ADR-016 §5–§6 (phần C14 đã trả lời).

## Câu hỏi cho product owner

| # | Câu hỏi | Phương án | Đề xuất |
|---|---|---|---|
| P1 | **Chấp nhận mất tối đa bao nhiêu dữ liệu** khi máy chủ hỏng hẳn? | (a) Sao lưu mỗi ngày 02:00, mất tối đa khoảng 24 giờ; người cài thêm giờ được. (b) Mặc định mỗi 6 giờ. (c) Sao lưu liên tục, mất tối đa vài phút (thêm công cụ, khó diễn tập) | **(a).** Doanh nghiệp nhỏ, dữ liệu ít; thêm giờ chỉ là sửa một biến. (c) xét khi có khách cần |
| P2 | **Bản sao ngoài máy chủ** ai lo? | (a) C14 không tự đẩy; hướng dẫn bắt buộc người cài thiết lập (ổ gắn thêm hoặc chép sang máy khác), `status` nhắc. (b) C14 có lệnh tự đẩy lên kho lưu trữ đám mây (S3) | **(a) ở bản đầu.** Q1(a) mình cài hộ nên mình thiết lập lúc cài. (b) thêm khoá truy cập kho ngoài, xét khi có ≥ 3 bản cài |
| P3 | **Có gửi email cảnh báo** cho người quản trị khi sao lưu lỗi, ổ gần đầy, việc nền kẹt? | (a) Có, một email mỗi ngày khi có cảnh báo, qua SMTP của khách (thêm một story, cần khoá copy). (b) Không, chỉ `status` | **(a).** Sao lưu hỏng âm thầm là kiểu mất dữ liệu hay gặp nhất khi không ai trực |
| P4 | **Đổi major module** sau bản tự host đầu tiên | (a) Chặn cho tới khi có ADR chuyển đổi; Dev viết thay đổi tương thích. (b) Làm bộ chuyển đổi major ngay trong C14 (+2–3 story core) | **(a).** Chưa có trường hợp cần; giữ C14 gọn. Có thể làm chậm một số thay đổi module sau này |
| P5 | **Dừng vài phút khi nâng** (không trang bảo trì) có chấp nhận được? | (a) Có, nâng ngoài giờ. (b) Thêm trang "đang bảo trì" do Caddy hiện (cần khoá copy) | **(a).** Một bản cài phục vụ một doanh nghiệp, chọn được giờ nâng |

## Khi nào xem lại

- Có module cần đổi major, hoặc cần biến đổi dữ liệu nghiệp vụ trong lúc nâng → ADR chuyển đổi major (§5).
- Database của một bản cài > 10 GB, hoặc `pg_dump` > 15 phút, hoặc khách cần mất dữ liệu < 1 giờ → xem B2 (sao lưu liên tục).
- Có ≥ 3 bản cài, hoặc một bản cài mất dữ liệu vì không có bản sao ngoài máy → tự đẩy bản sao ra ngoài (P2 b), cân nhắc mã hoá bản sao lưu.
- Nâng cấp làm gián đoạn > 10 phút, hoặc khách phàn nàn về thời gian dừng → trang bảo trì, xem lại cách dừng.
- Có kho tệp (ảnh, tệp đính kèm) → ADR kho tệp phải thêm sao lưu, khôi phục tệp.
- Lên Postgres major mới → ADR nâng Postgres qua sao lưu – khôi phục.
- ADR-022 đổi G1–G5 (registry, Postgres ngoài, bố cục thư mục) → sửa các mục ghi trong bảng giả định.
- Một bản cài phục vụ nhiều doanh nghiệp (Q2 b) → xem khôi phục riêng một workspace.
- C10 có connector gọi ngoài có tiền (GHN, thanh toán) → xem lại việc chạy lại sau khôi phục (§7).
