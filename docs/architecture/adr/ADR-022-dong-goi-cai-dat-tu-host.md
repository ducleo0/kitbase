# ADR-022 · Đóng gói và cài đặt bản tự host (C15)

Trạng thái: **đã duyệt** 23/12/2026 (chat chính duyệt theo uỷ quyền của product owner, sau lượt soát độc lập của Tech Lead ở PR #172)
Ngày: 22/12/2026 · soát lại 23/12/2026 theo `main` tại `f29b1b8` (sau C15-S01, `pnpm dev:lan`, ADR-019 §6.1)
Issue: #166 · Nguồn: PDR-005, `docs/product/epics/C15-cai-dat-tu-host/`
Bổ sung: ADR-001 (khối chạy, phục vụ file admin), ADR-003 §3 (role trong bản cài của khách), ADR-006 / ADR-014 §4 (đăng ký đóng, người quản trị đầu tiên), ADR-016 §6 (bước đăng ký snapshot chạy ở đâu). Thay phần "email, nơi đặt máy chủ" của ADR-008 (giữ chỗ, chưa viết) cho bản tự host. Cập nhật phiên bản, sao lưu, khôi phục **không** ở đây: #167 (C14, M2). Rà toàn bộ ADR cũ: #168.

## Bối cảnh

Từ 22/12/2026 Kitbase là phần mềm khách tự cài (PDR-005). Một bản cài vẫn chia nhiều workspace; luật kiến trúc 1–7 giữ nguyên. Mục tiêu C15: người biết dùng máy chủ Linux cơ bản đi từ máy trống tới lúc Chủ đăng nhập trên điện thoại qua HTTPS trong ≤ 60 phút; bản cài mặc định đóng; thiếu cấu hình thì nói rõ thiếu gì.

Hiện trạng mã (`f29b1b8`):

- Ba tiến trình chạy bằng `tsx` từ mã nguồn: `apps/api`, `apps/workers`, và `pnpm db:migrate` (`apps/api/src/migrate.ts`). Admin là Vite SPA, khi dev được Vite proxy `/api` sang API. Chưa có Dockerfile, chưa có cấu hình production. `infra/docker-compose.yml` chỉ có Postgres 18 và Mailpit cho máy dev.
- `db:migrate` cần `MIGRATION_DATABASE_URL` (role có `CREATEROLE` và được `SET ROLE kitbase_owner`), tự tạo `kitbase_owner` (NOLOGIN), `kitbase_app`, `kitbase_sys` với mật khẩu lấy từ `DATABASE_APP_URL` / `DATABASE_SYS_URL`, chạy migration, kiểm hợp đồng module, đăng ký snapshot (ADR-016 §6) và tạo hàng đợi pg-boss (ADR-017 §6). Role đã có thì **không** đổi mật khẩu.
- C15-S01 (PR #173) đã có `packages/platform/env.ts`: `parseEnvironment` + `EnvironmentError` báo `TÊN_BIẾN: lý do` (lý do là câu tiếng Anh như `missing`, `must be at least 32 characters`), không in giá trị, không gắn `ZodError`. Nhưng mỗi tiến trình vẫn có schema zod riêng (`apps/api/src/env.ts`, `packages/platform/worker-runtime.ts`, `packages/platform/tenancy/migrations/cli.ts`), biến lẻ tẻ: SMTP mặc định `127.0.0.1:1025` (Mailpit), SMTP chưa có đăng nhập/TLS, địa chỉ người gửi cố định `no-reply@kitbase.local`. `INVITATION_TOKEN_SECRET` khai riêng cho API và worker, lệch thì lời mời hỏng.
- `pnpm dev:lan` (PR #200) chạy bản dev qua HTTPS tự ký trên IP mạng nhà: một origin HTTPS chung cho API và worker (cookie `Secure`, đường dẫn trong email mở được trên điện thoại), API chỉ nghe `127.0.0.1`, không tin IP chuyển tiếp, danh sách cho phép vẫn bật, chỉ đưa cấu hình hợp lệ vào các chốt kiểm có sẵn chứ không nới chốt nào. Đây là công cụ dev, không phải đường cài cho khách.
- Better Auth 1.7 (giới hạn số lần xin mã theo IP) đọc IP từ `X-Forwarded-For` khi header chỉ có một địa chỉ; không có header thì ở production mọi người dùng chung một hạn mức.
- Danh sách cho phép đăng ký (C01-S08) đã có: bảng `identity.signup_allowlist`, CLI `pnpm admin:allowlist`, chính sách cho qua khi đã có tài khoản / có trong danh sách / có lời mời còn hạn. Cờ `SIGNUP_ALLOWLIST_ENABLED=false` vẫn mở được đăng ký ở production.
- Module/kit fixture chỉ nằm trong `tests/` và file test; composition sản phẩm chỉ có `contacts`, `tasks`, kit `starter`.

Ràng buộc: không thêm hạ tầng nếu Postgres đủ (ADR-001); máy khách thường là một máy ảo nhỏ ở nhà cung cấp trong nước; người cài không viết code Kitbase; mình chưa có registry image công khai và repo là private; mô hình thu tiền (Q7) chưa chốt.

## Các phương án

### A. Đóng gói

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **A1. Một image Kitbase + Docker Compose + script `kitbase`** (Postgres, Caddy là image chính thức, ghim digest) | Một cách chạy trên mọi bản Linux có Docker; giống cách test trong CI; tiến trình tách như ADR-001 | Khách phải cài Docker | Thấp |
| A2. Cài thẳng lên máy (Node, Postgres từ apt, systemd) | Không cần Docker | Mỗi bản Linux một kiểu; khó test, khó hỗ trợ từ xa | Cao |
| A3. Kubernetes / Helm | Chuẩn cho cụm lớn | Quá nặng cho một máy ảo, người cài không quen | Trung bình |
| A4. Một container chứa tất cả (supervisord) | Một lệnh `docker run` | Gộp tiến trình trái ADR-001, khó xem lỗi riêng từng phần, khó cập nhật Postgres | Trung bình |

### B. Phát hành gói cho khách

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **B1. File trong bản phát hành:** image xuất bằng `docker save` + gói cài (compose, Caddyfile, mẫu cấu hình, script) + `SHA256SUMS` | Không cần registry, không cấp token cho máy khách; hợp Q1(a) mình cài hộ | Người cài phải chép file lên máy chủ | Thấp |
| B2. Registry riêng tư (GHCR private) | `docker pull` quen thuộc | Mỗi máy khách giữ token đọc gắn tài khoản GitHub | Thấp |
| B3. Registry công khai | Đơn giản nhất cho người cài | Lộ mã (image chứa mã nguồn TS); phụ thuộc Q7 | Thấp |

### C. HTTPS

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **C1. Caddy 2 đứng trước, tự xin và gia hạn chứng chỉ Let's Encrypt** | Một dòng cấu hình theo tên miền; tự gia hạn; tự chuyển HTTP → HTTPS | Thêm một dịch vụ (image chính thức, không viết code) | Thấp |
| C2. nginx + certbot | Phổ biến | Thêm cron gia hạn, nhiều bước cho người cài | Thấp |
| C3. Traefik | Tự xin chứng chỉ | Cấu hình rườm hơn cho một tên miền | Thấp |
| C4. Node tự làm TLS + ACME | Không thêm dịch vụ | Mã nhạy cảm bảo mật tự viết, phải tự lo gia hạn | Trung bình |

Postgres không làm được việc này, nên thêm Caddy không trái nguyên tắc "Postgres trước".

### D. Cấu hình và bí mật

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **D1. Một file `kitbase.env` (dạng `TÊN=giá trị`), script sinh sẵn bí mật; compose chuyển đúng biến cho từng dịch vụ** | Khớp cách mã đang đọc biến môi trường; một chỗ sửa; API và worker không thể lệch bí mật | Bí mật nằm trong biến môi trường container (root xem được) | Thấp |
| D2. File YAML do ứng dụng tự đọc | Có cấu trúc lồng | Thêm bộ đọc, lệch với cách chạy dev và CI | Trung bình |
| D3. Docker secrets / biến `*_FILE` | Bí mật không nằm trong biến môi trường | Mọi chỗ đọc bí mật phải đọc thêm file; compose không swarm chỉ là file gắn vào, lợi ích nhỏ trên máy một khách | Thấp |

### E. Postgres

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **E1. Chỉ Postgres 18 đi kèm gói** | Đúng đường đã test trong CI (siêu người dùng tạo role, RLS); diễn tập gọn | Khách có Postgres riêng không dùng được | Thấp: thêm sau bằng ADR |
| E2. Hỗ trợ thêm Postgres có sẵn / có quản lý | Tận dụng hạ tầng khách, sao lưu của nhà cung cấp | Mỗi nhà cung cấp khác quyền (`CREATEROLE`, cấp `SET ROLE` từ Postgres 16, extension `unaccent`/`pg_trgm`, giới hạn kết nối); phải test từng loại | — |

### F. Người quản trị đầu tiên

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **F1. Email quản trị khai trong `kitbase.env`; bước khởi động thêm vào danh sách cho phép** | Không thêm bước tay; dùng lại C01-S08; bản cài đóng ngay từ đầu | Đổi email quản trị = sửa file rồi khởi động lại | Thấp |
| F2. Lệnh `kitbase admin add <email>` sau khi cài | Không để email trong file | Thêm một bước dễ quên; cài xong chưa ai đăng nhập được | Thấp |
| F3. Người đăng ký đầu tiên thành quản trị | Không cần cấu hình | Người lạ có thể chiếm trước khi chủ kịp đăng ký | — |

## Quyết định

**Nói gọn:** khách nhận **một image Kitbase và một gói cài** (Docker Compose, Caddy, mẫu cấu hình, script `kitbase`). Người cài điền **một file `kitbase.env`** (tên miền, email quản trị, máy chủ email), chạy `./kitbase up`. Script kiểm cấu hình, chạy migration và đăng ký module **trước**, rồi mới bật API, việc nền và HTTPS. Bí mật do script tự sinh, API và worker đọc chung một chỗ. HTTPS do Caddy tự xin từ Let's Encrypt, nên **bắt buộc có tên miền công khai trỏ về máy chủ**. Postgres đi kèm gói, không mở ra Internet. Đăng ký đóng: chỉ email quản trị và người được mời vào được. Gói không có module/kit fixture, không có Mailpit.

Chọn A1, B1, C1, D1, E1, F1.

### 1. Đóng gói và máy chủ tối thiểu (câu 1)

**Khách nhận** (mỗi bản phát hành `v0.<n>.0`):

| File | Nội dung |
|---|---|
| `kitbase-<phiên bản>-image-amd64.tar.gz` | Image `kitbase:<phiên bản>` (xuất bằng `docker save`) |
| `kitbase-<phiên bản>-install.tar.gz` | `compose.yaml`, `Caddyfile`, `kitbase.env.example`, script `kitbase`, `HUONG-DAN-CAI.md` (S05) |
| `SHA256SUMS` | Mã kiểm hai file trên; hướng dẫn có lệnh kiểm |

- **Image Kitbase** (một image, ba lệnh chạy): `migrate`, `api`, `workers`, cộng các lệnh vận hành `check-config`, `mail-test`, `jobs`. Chứa mã `apps/`, `packages/` và `node_modules` chỉ gồm phụ thuộc chạy; admin đã build thành file tĩnh. Bản đầu **chạy mã TS bằng `tsx` đã ghim**, không bundle: đường dẫn migration SQL của từng module dựa vào `import.meta.url`, bundle sẽ làm vỡ. `tsx` hiện chỉ là phụ thuộc dev ở gốc repo, nên S02 phải đưa nó vào phụ thuộc chạy của image (ghim đúng phiên bản trong lockfile); đây là ngoại lệ duy nhất của quy tắc "chỉ phụ thuộc chạy". Chạy bằng user không phải root. `BUILD_SHA` gắn vào image lúc build, người cài không khai.
- **API phục vụ file admin** cùng origin (đúng ADR-001): mọi đường không thuộc `/api/*` và khác `/healthz` trả file tĩnh, không có thì trả `index.html`. File có hash trong tên được cache lâu; `index.html` không cache. Chỉ bật khi `NODE_ENV=production`; khi dev vẫn dùng Vite.
- **Dịch vụ trong `compose.yaml`:**

  | Dịch vụ | Image | Ghi chú |
  |---|---|---|
  | `postgres` | `postgres:18` chính thức, ghim digest | Volume `postgres-data` gắn vào `/var/lib/postgresql` như `infra/docker-compose.yml` (image 18 đặt dữ liệu ở thư mục con theo bản chính, để sau này nâng bản không phải đổi điểm gắn). **Không** khai `ports`: chỉ các container khác thấy |
  | `migrate` | `kitbase` | Chạy một lần mỗi lần `up` (§2) |
  | `api` | `kitbase` | Chờ `migrate` xong thành công. Không khai `ports` |
  | `workers` | `kitbase` | Chờ `migrate` xong thành công. `/healthz` như ADR-017 §6 |
  | `caddy` | `caddy:2` chính thức, ghim digest | Chỉ dịch vụ này mở cổng 80 và 443. Volume `caddy-data` giữ chứng chỉ |

  Dịch vụ chạy lâu dùng `restart: unless-stopped`; `migrate` dùng `restart: "no"`. Kiểm khoẻ chạy **bên trong** container bằng `node` (image không có `curl`), nên `/healthz` của worker vẫn chỉ nghe `127.0.0.1` như hiện tại. Log Docker giới hạn (`max-size` 10 MB × 5 file mỗi dịch vụ) để không đầy ổ.
- **Chỉ build gói phát hành từ tag** `v0.<n>.0` đã qua CI đủ, gồm kiểm phiên bản hợp đồng (ADR-016 §5, ADR-019 §6.1): ở bản tự host, bản minor chạy thẳng trên máy khách khi nâng cấp, nên không build gói từ nhánh chưa kiểm.
- **Không có registry ở bản đầu.** Script `./kitbase up` tự `docker load` file image nằm cùng thư mục nếu máy chưa có đúng tag. Postgres và Caddy kéo từ Docker Hub theo digest.
- **Máy chủ:**

  | Mục | Yêu cầu |
  |---|---|
  | Hệ điều hành | **Ubuntu 24.04 LTS 64-bit** là bản duy nhất được diễn tập và hỗ trợ. Linux khác có Docker như dưới có thể chạy, không hỗ trợ |
  | Kiến trúc CPU | x86_64 (amd64). ARM chưa hỗ trợ |
  | Phần mềm | Docker Engine ≥ 27 kèm Compose v2 (cài theo trang chính thức của Docker), `openssl`, `curl`; quyền `sudo` |
  | Tối thiểu | 2 vCPU, **2 GB RAM**, 20 GB SSD |
  | Khuyến nghị | 2 vCPU, 4 GB RAM, 40 GB SSD |
  | Mạng | Địa chỉ IP công khai; cổng **80 và 443** mở chiều vào; chiều ra mở 443 (Let's Encrypt, Docker Hub) và cổng SMTP của khách (587 hoặc 465) |

  Con số RAM là ước lượng (Postgres nhỏ, hai tiến trình Node, Caddy), **phải đo** trong S02 và diễn tập S05: ghi đỉnh RAM vào issue. Đỉnh > 1,4 GB trên máy 2 GB thì nâng mức tối thiểu lên 4 GB.
- **Postgres có sẵn của khách: không hỗ trợ ở bản đầu** (E1). Người cài không khai URL database; compose tự dựng.
- Không hỗ trợ: Windows, máy không có Docker (brief C15 "Ngoài phạm vi").

### 2. Khởi động, migration, snapshot và role (câu 2)

`./kitbase up` làm tuần tự, dừng ở bước đầu tiên lỗi:

1. **Kiểm cấu hình** bằng lệnh `check-config` của image (§4). Lỗi → in danh sách mục sai, thoát, không khởi động gì.
2. Nạp image nếu thiếu; `docker compose up -d`.
3. Dịch vụ `migrate` chạy `db:migrate` hiện có, không đổi thứ tự bên trong: tạo role → migration → kiểm hợp đồng module → **đăng ký snapshot** (ADR-016 §6) → tạo hàng đợi pg-boss (ADR-017 §6) → **thêm email quản trị vào danh sách cho phép** (§6). Chạy lại nhiều lần không đổi gì (migration đã chạy bỏ qua, snapshot cùng nội dung là no-op, thêm email đã có là no-op).
4. `api` và `workers` chỉ khởi động khi `migrate` thoát mã 0 (`depends_on: condition: service_completed_successfully`). Khi khởi động, cả hai giữ kiểm snapshot hiện có (ADR-016 §5): snapshot của tập module trong image phải có và khớp hash, code của module đã đăng ký phải cùng major; thiếu hoặc lệch major thì không sẵn sàng. Vì `migrate` của cùng image vừa đăng ký snapshot nên lần `up` bình thường luôn khớp.
5. `caddy` chỉ khởi động khi `api` báo khoẻ (`/healthz`). Vì vậy **chưa migrate xong thì không có gì nghe cổng 443**: người dùng không vào được bản cài nửa vời.
6. Script chờ `api`, `workers` khoẻ rồi in địa chỉ `https://<tên miền>`. Bước nào lỗi thì in log của đúng dịch vụ đó (không in biến môi trường).

**Role Postgres trong bản cài của khách** (giữ nguyên bảng ADR-003 §3):

| Role | Ai dùng | Mật khẩu |
|---|---|---|
| `postgres` (siêu người dùng của container) | Chỉ dịch vụ `postgres` và `migrate`. `MIGRATION_DATABASE_URL` dựng trong compose từ `POSTGRES_PASSWORD` | Script sinh |
| `kitbase_owner` | `migrate` `SET ROLE` sang để sở hữu schema/bảng. NOLOGIN | Không có |
| `kitbase_app`, `kitbase_sys` | `api`, `workers`, lệnh vận hành | Script sinh; `migrate` tạo role với mật khẩu này ở lần chạy đầu |

- Dùng siêu người dùng cho `migrate` là **đúng đường đã chạy trong dev, CI và e2e**; không thêm role đăng nhập riêng cho migration ở bản đầu. `api`, `workers` **không** nhận `POSTGRES_PASSWORD` hay `MIGRATION_DATABASE_URL`.
- `DEPLOY_ACTOR` cố định `self-host` trong compose (không chứa tên người); `BUILD_SHA` lấy từ image.
- Máy chủ khởi động lại: Docker tự bật (systemd) và tự chạy lại các dịch vụ `restart: unless-stopped`; `migrate` không chạy lại (dữ liệu đã đúng phiên bản). `api`/`workers` lên trước Postgres thì thoát lỗi và được Docker chạy lại tới khi Postgres sẵn sàng; S02 kiểm điều này bằng một lần khởi động lại máy thật.
- **Không đổi mật khẩu database trong `kitbase.env` sau lần chạy đầu** (`POSTGRES_PASSWORD`, `KITBASE_APP_DB_PASSWORD`, `KITBASE_SYS_DB_PASSWORD`): image Postgres chỉ đọc `POSTGRES_PASSWORD` khi khởi tạo volume trống, và `migrate` không cập nhật mật khẩu role đã có. `check-config` chưa phát hiện được việc này; hướng dẫn S05 ghi rõ. Đổi bí mật thuộc C14 (#167).

### 3. HTTPS và tên miền (câu 3)

- **Bắt buộc một tên miền công khai** (ví dụ `kitbase.tiemlan.vn`) có bản ghi A trỏ về IP công khai của máy chủ, cổng 80 và 443 mở từ Internet. Caddy tự xin chứng chỉ Let's Encrypt, tự gia hạn, tự chuyển `http://` sang `https://`. Chứng chỉ lưu ở volume `caddy-data`; mất volume thì xin lại (Let's Encrypt giới hạn số lần xin mỗi tuần, hướng dẫn S05 cảnh báo không xoá volume).
- `Caddyfile` trong gói: một khối theo `{$KITBASE_DOMAIN}`, `reverse_proxy api:3000`, header `Strict-Transport-Security: max-age=31536000` (không `includeSubDomains`, vì tên miền thường là tên miền con của doanh nghiệp). Không bật HTTP/3 riêng; dùng mặc định của Caddy.
- **API dùng địa chỉ IP do Caddy gửi** (`X-Forwarded-For`) để giới hạn số lần xin mã đăng nhập đúng theo người dùng thật. Better Auth đã đọc header này mặc định (một địa chỉ); không thêm `trustedProxies`. An toàn vì hai điều kiện, cả hai phải giữ: (1) API không mở cổng ra ngoài, chỉ Caddy gọi được qua mạng nội bộ của compose; (2) `Caddyfile` **không** khai `trusted_proxies`, nên Caddy bỏ `X-Forwarded-For` do trình duyệt tự gửi và thay bằng IP thật của kết nối. `pnpm dev:lan` không cần điều này vì là bản dev cho một người trên mạng nhà; trên máy chủ thật, nếu Caddy không ghi đè header thì kẻ lạ tự đặt IP giả để né hạn mức. S02 có test: hai IP khác nhau không dùng chung hạn mức; một `X-Forwarded-For` giả gửi từ ngoài không đổi được hạn mức.
- `APP_ORIGIN` = `https://<KITBASE_DOMAIN>`, dựng trong compose. Cookie phiên tự có cờ `Secure`.
- **Chỉ có IP nội bộ / máy không nhận kết nối từ Internet: không hỗ trợ ở bản đầu.** Không có chứng chỉ được trình duyệt tin cho IP nội bộ, mà điện thoại cần HTTPS không cảnh báo (S02-3). Ba hướng để sau, chọn khi có khách thật cần: (a) Caddy `tls internal` và cài chứng chỉ gốc lên từng máy (gần với cách `pnpm dev:lan` làm cho dev, ở đó mỗi thiết bị chấp nhận cảnh báo một lần, không đạt S02-3); (b) xác thực tên miền qua DNS (cần bản Caddy có plugin nhà cung cấp DNS); (c) đường hầm như Cloudflare Tunnel. Doanh nghiệp chưa có tên miền thì mua một tên miền (khoảng vài trăm nghìn đồng/năm) hoặc dùng tên miền con có sẵn.
- CI không xin được chứng chỉ thật: test khói (§8) dùng một file compose phụ chỉ có trong repo, bật `tls internal`. File này **không** nằm trong gói cài.

### 4. Cấu hình và bí mật (câu 4)

**Một file** `kitbase.env` trong thư mục cài (đề xuất `/opt/kitbase`), quyền `600`. `./kitbase init` tạo file từ `kitbase.env.example`, **tự sinh mọi bí mật** bằng `openssl rand -hex 32` (chỉ chữ số hex, không cần mã hoá khi ghép vào URL database). Chạy `init` khi file đã có thì không ghi đè.

| Biến | Ai điền | Bắt buộc | Dạng / kiểm | Dịch vụ nhận |
|---|---|---|---|---|
| `KITBASE_DOMAIN` | Người cài | Có | Tên miền, không có `http(s)://`, không phải IP hay `localhost` | `caddy`, `api`, `workers` (qua `APP_ORIGIN`) |
| `KITBASE_ADMIN_EMAIL` | Người cài | Có | Email hợp lệ | `migrate` |
| `SMTP_HOST` | Người cài | Có | Tên máy chủ | `api`, `workers`, `mail-test` |
| `SMTP_PORT` | Người cài | Có | 1–65535 | như trên |
| `SMTP_SECURITY` | Người cài | Có, mặc định trong mẫu `starttls` | `starttls` (thường cổng 587) hoặc `tls` (thường 465). Không có chế độ không mã hoá ở production | như trên |
| `SMTP_USER` | Người cài | Có | Không rỗng | như trên |
| `SMTP_PASSWORD` | Người cài | Có, **bí mật** | Không rỗng | như trên |
| `MAIL_FROM_ADDRESS` | Người cài | Có | Email hợp lệ | như trên |
| `MAIL_FROM_NAME` | Người cài | Không, mặc định `Kitbase` | ≤ 100 ký tự | như trên |
| `POSTGRES_PASSWORD` | `init` sinh | Có, **bí mật** | ≥ 32 ký tự | `postgres`, `migrate` |
| `KITBASE_APP_DB_PASSWORD` | `init` sinh | Có, **bí mật** | ≥ 32 ký tự, chỉ hex | `migrate`, `api`, `workers` (dựng `DATABASE_APP_URL`) |
| `KITBASE_SYS_DB_PASSWORD` | `init` sinh | Có, **bí mật** | ≥ 32 ký tự, chỉ hex | `migrate`, `api`, `workers` (dựng `DATABASE_SYS_URL`) |
| `AUTH_SECRET` | `init` sinh | Có, **bí mật** | ≥ 32 ký tự | `api` |
| `INVITATION_TOKEN_SECRET` | `init` sinh | Có, **bí mật** | ≥ 32 ký tự, khác `AUTH_SECRET` | `api`, `workers` |

- **Compose dựng các biến nội bộ**, người cài không khai: `NODE_ENV=production`, `APP_ORIGIN`, `DATABASE_APP_URL`, `DATABASE_SYS_URL`, `MIGRATION_DATABASE_URL`, `API_HOST=0.0.0.0`, `API_PORT`, `WORKERS_HEALTH_PORT`, `DEPLOY_ACTOR`. Mỗi dịch vụ chỉ nhận biến trong cột cuối; không dùng `env_file` chung cho mọi dịch vụ.
- **Bí mật dùng chung API và worker** (`INVITATION_TOKEN_SECRET`, SMTP, URL database) đọc từ **cùng một dòng** trong `kitbase.env`, nên không thể lệch.
- **Một schema cấu hình dùng chung** trong `packages/platform` (zod, mở rộng `packages/platform/env.ts` của C15-S01) định nghĩa mọi biến trên, hai chế độ: *dev* (`NODE_ENV` khác `production`: giữ mặc định localhost, Mailpit, đăng ký mở như C01-S08 ca 4) và *production* (mọi mục bảng trên bắt buộc, không mặc định Mailpit, không mặc định database local). `api`, `workers`, `migrate`, `check-config` cùng dùng schema này thay cho các khối `z.object(...).parse(process.env)` rời rạc hiện có.
- **Báo lỗi cấu hình:** vẫn qua `EnvironmentError` hiện có (một chỗ in duy nhất); gom **mọi** lỗi một lần, mỗi dòng `TÊN_BIẾN: mã_lỗi`, đổi lý do dạng câu hiện nay sang mã cố định (`missing`, `invalid_format`, `too_short`, `not_allowed_in_production`, `must_differ`…) để hướng dẫn S05 tra được. Dòng cuối trỏ README khi dev, trỏ `HUONG-DAN-CAI.md` khi production. **Không bao giờ in giá trị**, kể cả biến không bí mật (tránh lộ email). Không in nguyên `ZodError`. Mã lỗi giải nghĩa bằng tiếng Việt trong hướng dẫn S05 mục "Khi gặp lỗi"; thông báo CLI không cần khoá copy mới. Lỗi ở `api`/`workers` lúc chạy (phòng khi ai đó chạy compose không qua script) dùng cùng định dạng rồi thoát mã khác 0.
- **Không in bí mật ra log:** không log biến môi trường hay đối tượng cấu hình; lỗi kết nối database/SMTP chỉ log mã lỗi, không log URL có mật khẩu. Hướng dẫn S05 không dùng `docker compose config` (lệnh này in giá trị).
- Đổi bí mật sau khi chạy: `AUTH_SECRET` đổi → mọi người phải đăng nhập lại; `INVITATION_TOKEN_SECRET` đổi → liên kết mời đang chờ hết dùng được (Chủ bấm "Gửi lại"); mật khẩu database: xem §2. Quy trình xoay bí mật thuộc C14.

### 5. Email (câu 5)

- **SMTP của khách** là đường gửi duy nhất ở production. `smtpMailer` nhận thêm đăng nhập (`SMTP_USER`/`SMTP_PASSWORD`), `SMTP_SECURITY` (`tls` = TLS ngay từ đầu; `starttls` = bắt buộc nâng TLS, không có thì từ chối gửi), **luôn kiểm chứng chỉ** máy chủ email. Người gửi `MAIL_FROM_NAME <MAIL_FROM_ADDRESS>`. Dev giữ Mailpit không mã hoá, không đăng nhập.
- **Lệnh gửi thử:** `./kitbase mail-test <địa chỉ>` chạy `mail-test` trong một container tạm cùng cấu hình SMTP của `api`. Gửi thẳng một lần, không qua hàng đợi, không ghi database. Kết quả là một trong:

  | Mã | Khi nào (lỗi nodemailer) |
  |---|---|
  | `sent` | Máy chủ email nhận thư |
  | `auth_failed` | Sai tên đăng nhập/mật khẩu (`EAUTH`) |
  | `unreachable` | Không phân giải tên, không kết nối được, hết giờ, lỗi TLS (`EDNS`, `ECONNECTION`, `ETIMEDOUT`, `ESOCKET`, lỗi chứng chỉ) |
  | `rejected` | Máy chủ từ chối người gửi/người nhận/nội dung (`EENVELOPE`, mã phản hồi 5xx) |

  In mã kèm mã phản hồi SMTP nếu có; không in mật khẩu, không in lại địa chỉ người nhận. Thoát mã 0 chỉ khi `sent`.
- **Địa chỉ công khai trong email** là `APP_ORIGIN` = `https://<KITBASE_DOMAIN>`, chung cho email đăng nhập (API) và email mời (worker). Ở production schema cấu hình từ chối `APP_ORIGIN` không phải `https` hoặc trỏ `localhost`/IP.
- **Email đăng nhập vẫn gửi thẳng trong yêu cầu** như ADR-017 §7 (Q2 của C04), **không** qua việc nền: mã đăng nhập hết hạn sau 15 phút, thử lại trong 2–3 giờ không có ích. SMTP lỗi → API trả `EMAIL_SEND_FAILED` (503) để màn đăng nhập báo chưa gửi được (như hiện tại), log `login_email_failed` chỉ kèm dấu băm `subject`, không có địa chỉ; người dùng bấm gửi lại. **Email mời** giữ subscriber `identity.send_invitation_email` với thử lại `external` và `job_failure` (ADR-017 §7). Dấu vết cho người cài: `./kitbase jobs` (bọc `pnpm ops:jobs`) và `./kitbase logs`.
  - **Lệch với S03-5:** tiêu chí đó viết "gửi email đăng nhập … việc nền thử lại theo C04". Đề xuất PM sửa S03-5 thành: email **mời** thử lại theo C04; email đăng nhập lỗi thì người dùng thấy báo và gửi lại được, log có mã lỗi.
- Log gửi thư (cả hai đường): không có địa chỉ người nhận, nội dung, mã hay đường dẫn đăng nhập (S03-6, luật 6).

### 6. Người quản trị đầu tiên và đăng ký đóng (câu 6)

- **Người quản trị bản cài** = email ở `KITBASE_ADMIN_EMAIL`. Không phải vai trò mới trong ứng dụng: người này chỉ được **đăng ký không cần lời mời**, sau đó tạo workspace và là Chủ như C01-S03. Quyền quản trị bản cài thật sự là quyền vào máy chủ.
- **Nối với C01-S08:** bước `migrate` (§2 bước 3) thêm email này vào `identity.signup_allowlist` bằng chính đường ghi hệ thống của `pnpm admin:allowlist add` (ADR-014 §4 đã cho phép, qua `kitbase_sys`). Đây là bảng toàn cục, không phải dữ liệu nghiệp vụ workspace, nên không đi qua Lớp lệnh, không cần lệnh đảo ngược. Đổi email quản trị trong file rồi `up` lại: email mới được thêm; email cũ **không** tự bị xoá (người đó đã có tài khoản). Quản lý danh sách cho phép nằm ngoài phạm vi C15.
- **Đăng ký luôn đóng ở production:** khi `NODE_ENV=production`, danh sách cho phép luôn bật; khai `SIGNUP_ALLOWLIST_ENABLED=false` là lỗi cấu hình `not_allowed_in_production`. Chế độ mở chỉ còn ở dev (S04-6). Ai được vào: email quản trị, người đã có tài khoản, người có lời mời còn hạn (chính sách hiện có).
- Thiếu `KITBASE_ADMIN_EMAIL` ở production là lỗi cấu hình, bản cài không khởi động. Như vậy S04-5 được đáp ứng chặt hơn: không khai thì không chạy, dù đã có tài khoản hay chưa.
- **Ai tạo workspace:** theo Q3(a) đã duyệt 22/12/2026, mọi người có tài khoản trong bản cài tạo được workspace như C01-S03. ADR này không đổi gì ở đó.
- Bị từ chối đăng ký: trả câu báo "bản cài chỉ dành cho người được mời" (khoá copy do UX-lite thêm ở S04), không tiết lộ email quản trị. Log chỉ có mã sự kiện, **không có email kể cả dạng che** (S04-7).

### 7. Fixture và công cụ dev không có trong bản cài (câu 7)

- Image chỉ chép `apps/`, `packages/` và phụ thuộc chạy; **loại** `tests/`, `**/*.test.ts`, `packages/platform/tenancy/test-runtime.ts`, `packages/config/e2e-server.ts`, cấu hình Playwright/Vitest và phụ thuộc dev (testcontainers, Playwright, Vitest). Module/kit nạp vào bản cài là đúng danh sách của composition sản phẩm (`apps/api/src/composition.ts`).
- `compose.yaml` trong gói không có Mailpit; ở production schema cấu hình không có giá trị SMTP mặc định.
- **Kiểm tự động trong S02:** build image rồi kiểm (1) không có file thuộc danh sách loại trừ; (2) danh sách module/kit mà `migrate` đăng ký trùng khít composition sản phẩm; (3) `compose.yaml` không có dịch vụ ngoài năm dịch vụ ở §1 và chỉ `caddy` khai `ports`.

### 8. Kiểm tra cần có (S02)

- Test khói chạy được trong CI và trên máy: build image, `compose up` với file compose phụ `tls internal`, chờ khoẻ, gọi trang đăng nhập qua Caddy, chạy bộ test cách ly workspace C01-S09 trỏ vào database của gói (S02-7), chạy `up` lần hai và kiểm không lỗi, không nhân đôi (S02-5).
- `check-config` có test đơn vị cho từng mã lỗi và test rằng đầu ra không chứa giá trị nào của file mẫu.
- Thêm job CI mới (sửa `.github/workflows`) là cấu hình quy trình: cần người dùng giao rõ trong S02; chưa có thì chạy test khói tay và lưu bằng chứng trong PR.

### Story nào dùng mục nào

| Story | Mục | Ghi chú |
|---|---|---|
| C15-S01 (#161) | — | Đã xong (PR #173). `packages/platform/env.ts` của S01 là điểm xuất phát cho schema cấu hình chung ở §4 |
| C15-S02 (#162) | §1, §2, §3, §4, §7, §8 | Image, compose, Caddy, script `kitbase` (`init`, `check`, `up`, `down`, `status`, `logs`), schema cấu hình, API phục vụ admin, IP từ Caddy |
| C15-S03 (#163) | §4 (biến SMTP, `MAIL_FROM_*`), §5 | `smtpMailer` có đăng nhập/TLS, `mail-test`, `./kitbase jobs`; PM sửa S03-5 theo §5 |
| C15-S04 (#164) | §2 bước 3, §4 (`KITBASE_ADMIN_EMAIL`), §6 | Cần khoá copy từ UX-lite |
| C15-S05 (#165) | §1 (máy chủ), §3 (tên miền, cổng), §4 (giải nghĩa mã lỗi, cảnh báo đổi mật khẩu), §5 (`mail-test`) | Ghi đỉnh RAM đo được khi diễn tập |

Thứ tự: S02 trước (S03, S04 cần compose và schema cấu hình). Sau khi S02 merge, S03 và S04 làm song song được: chỉ cùng chạm schema cấu hình (mỗi bên thêm biến của mình). S05 sau cùng.

## Hệ quả

**Dễ hơn**

- Người cài chỉ điền khoảng 8 mục (tên miền, email quản trị, SMTP); mọi bí mật tự sinh. Một lệnh bật toàn bộ, chạy lại an toàn.
- Lỗi cấu hình hiện ra một lần, đủ danh sách, trước khi có gì chạy. API và worker không thể lệch bí mật.
- Bản cài mới không ai lạ vào được; không cần thêm bảng hay vai trò mới (dùng lại C01-S08).
- Cùng image chạy được trong CI, trên máy dev (nếu muốn) và máy khách; lỗi ở khách tái hiện được.

**Khó hơn / đánh đổi**

- Khách phải có **tên miền công khai** và mở cổng 80/443. Doanh nghiệp chỉ có mạng nội bộ chưa dùng được bản đầu.
- Khách **phải dùng Postgres đi kèm**; sao lưu là việc của chính bản cài (C14, M2). Theo PDR-005: chưa có M2 thì chưa nhập dữ liệu thật.
- Thêm một dịch vụ hạ tầng (Caddy) và một phụ thuộc trên máy khách (Docker). Cả hai là image/phần mềm chính thức, không viết code riêng.
- Image chạy mã TS qua `tsx`: khởi động chậm hơn vài giây và image lớn hơn bản bundle.
- Gói phát hành là file, người cài phải chép lên máy chủ; chưa có `docker pull`.
- Bí mật nằm trong biến môi trường container; ai có root trên máy chủ đọc được (chấp nhận được vì root cũng đọc được database).

**Việc phải làm thêm**

- `packages/platform`: schema cấu hình chung mở rộng từ `env.ts` (§4), `smtpMailer` có đăng nhập/TLS và địa chỉ người gửi (§5), API phục vụ admin tĩnh và dùng IP từ Caddy (§1, §3), bước thêm email quản trị trong `db:migrate` (§6), lệnh `check-config`, `mail-test`.
- `infra/selfhost/`: `Dockerfile` (build context là gốc repo), `compose.yaml`, `compose.ci.yaml` (chỉ repo), `Caddyfile`, `kitbase.env.example`, script `kitbase`. Giữ `infra/docker-compose.yml` cho dev như cũ.
- PM: sửa S03-5 (§5), ghi máy chủ tối thiểu vào S05 (§1).
- UX-lite: khoá copy câu báo từ chối đăng ký (S04).
- #168 (rà ADR cũ): ghi chú ADR-001 §7 "Nơi chạy cho pilot" và ADR-008 (giữ chỗ) đã được thay một phần bởi ADR này cho bản tự host.

## Khi nào xem lại

- Có khách thật cần dùng **Postgres có sẵn / có quản lý** → ADR bổ sung hỗ trợ database ngoài (quyền tạo role, `SET ROLE`, extension, giới hạn kết nối).
- Có bản cài **không có tên miền công khai** hoặc máy chủ không nhận kết nối từ Internet → chọn một trong ba hướng ở §3.
- Có khách cần máy chủ **ARM** → build thêm image arm64.
- **Q7 chốt** (đặc biệt nếu mở mã nguồn) hoặc có ≥ 5 bản cài → chuyển sang phát hành qua registry thay cho file.
- Image > 1 GB, hoặc `api`/`workers` khởi động > 30 giây trên máy tối thiểu → chuyển sang bundle thay cho `tsx`.
- Đỉnh RAM đo được khi diễn tập > 1,4 GB trên máy 2 GB → nâng mức tối thiểu (§1).
- C14 thiết kế cập nhật và sao lưu (#167): xem lại §2 (thứ tự `migrate`, xoay mật khẩu role) cho phù hợp.
