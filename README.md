# Kitbase

SaaS cho doanh nghiệp nhỏ ở Việt Nam: chủ doanh nghiệp chat với agent, agent thao tác trên dữ liệu có cấu trúc, admin và website tự sinh từ dữ liệu, App Kit đóng gói kinh nghiệm theo ngành.

> Trạng thái: **đang xây lõi nền tảng** (PDR-004). Đang ở bước spec của C01; chưa có code sản phẩm.

## Đội xây dựng

Repo được xây bởi 5 agent Claude Code, người dùng là product owner duyệt từng bước: spec, UI demo, test trên máy, merge, release. Quy trình: [CLAUDE.md](CLAUDE.md) mục "Quy trình một epic".

| Agent              | Model         | Vai trò                                  | Quy tắc                                                    |
| ------------------ | ------------- | ---------------------------------------- | ---------------------------------------------------------- |
| `pm`               | Opus          | Spec, epic, story, roadmap, không làm gì | [.claude/agents/pm.md](.claude/agents/pm.md)               |
| `ux`               | Opus          | Luồng, màn hình, token, chữ              | [.claude/agents/ux.md](.claude/agents/ux.md)               |
| `tech-lead`        | Opus (xhigh)  | ADR, ranh giới module, review lõi        | [.claude/agents/tech-lead.md](.claude/agents/tech-lead.md) |
| `dev` / `dev-lite` | Opus / Sonnet | Code, test, PR                           | [.claude/agents/dev.md](.claude/agents/dev.md)             |
| `qa`               | Sonnet        | Nghiệm thu, e2e, eval, review            | [.claude/agents/qa.md](.claude/agents/qa.md)               |

Luật chung cho mọi agent: [CLAUDE.md](CLAUDE.md).

## Làm việc

Mở Claude Code tại thư mục repo, rồi:

| Lệnh                      | Việc                                |
| ------------------------- | ----------------------------------- |
| `/epic C02 Module và kit` | PM viết brief + story, trình duyệt  |
| `/design-review C01`      | Soát thiết kế trước khi trình duyệt |
| `/implement C01-S03`      | Dev làm story tới khi mở PR         |
| `/verify 12`              | QA nghiệm thu PR số 12              |

## Git

- `main` luôn chạy được, chỉ vào qua PR. Agent không push thẳng lên `main`, không force-push; merge PR phải hỏi người dùng trước ([.claude/settings.json](.claude/settings.json)).
- Mỗi story một nhánh `c01/s03-ten-ngan`.
- Merge sau khi QA báo PASS và người dùng đã test trên máy.

## Cấu trúc

```
docs/product/        PM: vision, roadmap, non-goals, quyết định, spec từng epic
docs/design/         UI/UX: luồng, UI demo, chữ trên giao diện
docs/architecture/   Tech Lead: tổng quan, ADR, chuẩn manifest
docs/research/       Tài liệu brainstorm và prototype ban đầu
```

Thư mục code (`apps/`, `packages/`, `tests/`, `infra/`) tạo khi epic đầu tiên được duyệt tới bước code. Roadmap: [docs/product/roadmap.md](docs/product/roadmap.md). Kiến trúc: [docs/architecture/overview.md](docs/architecture/overview.md).

## Chạy nền C01-S00 trên máy

Cần Node.js 24 (>=24.11, <25), pnpm 11 và Docker Desktop đang mở. Các lệnh dưới chạy ở gốc repo. `pnpm install` cài đúng lockfile; không cần Postgres cài trực tiếp.

```sh
pnpm install
docker compose -f infra/docker-compose.yml up -d --wait
```

Mailpit mở tại http://localhost:8025; SMTP tại localhost:1025. S00 chưa gửi email. Postgres chỉ lắng nghe localhost:5432, dữ liệu nằm trong Docker volume.

`.env.example` liệt kê biến môi trường và giá trị mẫu local, không chứa secret thật. Có thể chép thành `.env` trên máy rồi tự nạp; code không tự đọc `.env`. Để thử ngay mà không tạo file:

```sh
export MIGRATION_DATABASE_URL=postgres://postgres:kitbase_local@127.0.0.1:5432/kitbase
export DATABASE_APP_URL=postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase
export DATABASE_SYS_URL=postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase
pnpm db:migrate
pnpm db:migrate
```

Lần hai báo `Database is up to date`. Migration dùng kết nối quản trị để tạo role/schema ban đầu, rồi chuyển sang `kitbase_owner` (NOLOGIN, không BYPASSRLS) cho Kysely Migrator. App và hệ thống dùng hai role riêng, không sở hữu bảng và không có DDL. Mật khẩu của role lấy từ URL khi tạo lần đầu; đổi mật khẩu hiện có qua công cụ quản trị database, không qua migration. Không dùng URL quản trị trong ứng dụng.

Mỗi package có thư mục migration SQL riêng; đăng ký thư mục trong `packages/platform/tenancy/migrations/runner.ts`. Tên migration phải duy nhất và tăng theo thứ tự toàn repo. Chỉ thêm file mới. `register_tenant_table` bật/ép RLS và quyền DML app, chỉ gọi khi migration; chưa có bảng nghiệp vụ ở S00.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm dev:api
# terminal khác
pnpm dev:admin
```

API: http://127.0.0.1:3000/healthz → `{"status":"ok"}`. Admin: http://127.0.0.1:5173, trang khung “Trang chính”, dùng được ở 360px; chưa có đăng nhập hoặc màn nghiệp vụ. Chữ được sinh từ `docs/design/copy/vi.md` bằng `pnpm i18n:generate`, token đọc từ `packages/ui/tokens/tokens.css`.

`pnpm test` mặc định tự tạo và huỷ container Postgres 18 riêng. Test T2 kiểm role không superuser/BYPASSRLS/DDL; T4 dùng pool một kết nối, xen kẽ 100 transaction A/B và đọc không ngữ cảnh, thêm rollback và ghi chéo. CI chạy các kiểm tra trên mọi PR. Chỉ khi không có Docker mới đặt `TEST_DATABASE_URL` tới **database test riêng, chỉ có dữ liệu giả**: test tạo/xoá schema `tenancy_test` và chạy migration nền. Không trỏ tới database đang dùng.

Khởi tạo lại nền local (xoá schema auth, identity, platform; không dùng với dữ liệu cần giữ):

```sh
pnpm db:reset --confirm-local-reset
```

Dừng dịch vụ bằng `docker compose -f infra/docker-compose.yml down`; không thêm `-v` nếu muốn giữ dữ liệu. C01-S01 sẽ thêm đăng nhập; C03 thêm Lớp lệnh, nhật ký và bảng outbox.
