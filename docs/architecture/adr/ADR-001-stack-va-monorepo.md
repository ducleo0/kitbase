# ADR-001 · Stack kỹ thuật và cấu trúc monorepo

Trạng thái: đã duyệt (23/10/2026)
Ngày: 2026-10-23
Liên quan: ADR-002 (Lớp lệnh), ADR-003 (workspace), ADR-004 (outbox, hàng đợi), ADR-005 (manifest), ADR-006 (đăng nhập) · `overview.md` §6 · `CLAUDE.md` · `prd-mvp.md` §8–9

> **Ghi chú tự host (23/12/2026, #168).** PDR-005 (product owner quyết 22/12/2026): Kitbase là phần mềm khách tự cài. §7 "Nơi chạy cho pilot" (H1/H2/H3), câu hỏi PM 3 (luật sư về nơi đặt máy chủ) và 4 (tên miền của Kitbase, project Google Cloud) **không còn là việc cần chốt**: khách chọn máy chủ và tên miền của mình. Cách đóng gói và cài ở ADR-022 (đã duyệt 23/12/2026); nâng phiên bản, sao lưu ở ADR-023 (đã duyệt 23/12/2026). Stack, Postgres là hạ tầng duy nhất, ba tiến trình giữ nguyên. Câu hỏi luật sư về gửi dữ liệu cá nhân cho LLM ở nước ngoài vẫn thuộc C07.

## Bối cảnh

**Ai xây.** Các agent Claude Code (PM, UX, Tech Lead, Dev, QA) và một product owner không chuyên code. Vì vậy stack cần:

- Dev agent viết tốt, tài liệu nhiều, ít "phép màu" ngầm.
- Kiểu dữ liệu mạnh, để trình biên dịch bắt lỗi trước khi tới người duyệt.
- Ít phần chạy: ít dịch vụ, ít công cụ, ít cấu hình.
- Dựng máy dev dễ trên macOS, không cần quyền admin.

**Quy mô.** Tới hết pilot: 5–10 shop, tổng khoảng 3.000 đơn/tháng (≈ 100 đơn/ngày). Mỗi đơn sinh khoảng 10 sự kiện trong vòng đời, tức khoảng 1.000 sự kiện/ngày. Một Postgres nhỏ và vài tiến trình Node là dư sức. Thiết kế không được chặn đường lên hàng nghìn shop, nhưng không trả trước chi phí cho quy mô đó.

**Chi phí.** M10: chi phí biến đổi (LLM + hạ tầng) ≤ 100.000đ/shop/tháng.

**Pháp lý.** Dữ liệu cá nhân của khách mua hàng Việt Nam (NĐ 13/2023, E16). Lưu dữ liệu ở đâu và việc gửi dữ liệu sang LLM ở nước ngoài là câu hỏi pháp lý còn mở. ADR này ghi các phương án kỹ thuật, không chốt thay luật sư.

**Đã nêu trong tài liệu khác.** TypeScript monorepo, Postgres, modular monolith (`overview.md` §6); zod (`dev.md`); pnpm (`CLAUDE.md`); Playwright (`qa.md`); Postgres thật qua testcontainers (`dev.md`).

**Máy dev hiện tại** (kiểm ngày 23/10/2026):

- macOS 15.1.1, Apple Silicon (arm64), 16 GB RAM.
- Node 24.15.0 ở `/usr/local/bin` (thuộc root), npm 11.12.1, corepack 0.34.6.
- Docker Desktop 29.8.0, đang chạy.
- Không có Homebrew, pnpm, Postgres.

**Phiên bản thư viện** trong ADR này được tra trên npm registry ngày 23/10/2026.

> **Quy tắc chọn phiên bản:** dùng major mới nhất đã phát hành **ít nhất 3 tháng** và tương thích với phần còn lại của stack. Major mới hơn thì chờ đủ 3 tháng mới nâng.

## Các phương án

Chỉ so sánh ở những chỗ chọn sai thì tốn công đổi.

### 1. Runtime

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **Node.js 24 LTS** | Chuẩn phổ biến nhất; mọi thư viện dưới đây hỗ trợ; máy dev đã có | Chậm hơn Bun ở vài benchmark (không quan trọng ở quy mô này) | Thấp |
| Bun | Nhanh, có sẵn test runner và bundler | Một số thư viện Node chưa tương thích hoàn toàn; ít tài liệu cho ca khó | Thấp–trung bình |
| Deno | An toàn mặc định, có sẵn công cụ | Hệ sinh thái npm qua lớp tương thích; Dev agent ít kinh nghiệm hơn | Trung bình |

Node 26 đang ở giai đoạn "Current", chưa lên LTS, nên chưa dùng.

### 2. Quản lý gói và monorepo

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **pnpm workspaces, không thêm công cụ** | Một công cụ. Workspace nghiêm ngặt: package không khai báo phụ thuộc thì không import được, nên ranh giới module có sẵn từ trình quản lý gói | Không có cache build; CI chạy lại toàn bộ | Thấp: thêm Turborepo chỉ là một file cấu hình |
| pnpm + Turborepo | Cache, chạy song song theo đồ thị phụ thuộc | Thêm một công cụ và một khái niệm (pipeline) khi repo còn nhỏ | Thấp |
| Nx | Mạnh: generator, ràng buộc ranh giới có sẵn | Nặng, nhiều cấu hình, nhiều quy ước riêng | Trung bình–cao |

### 3. Framework API

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **Hono 4** (chạy trên Node qua `@hono/node-server`) | Nhỏ, kiểu tốt; theo chuẩn Web `Request`/`Response`, nên Better Auth (ADR-006) gắn vào chỉ một dòng. Có sẵn SSE, middleware zod. Đọc raw body cho webhook dễ | Ít plugin hơn Fastify; log và rate limit phải tự gắn (vài dòng) | Thấp: API chỉ có vài nhóm route (lệnh, truy vấn, auth, webhook, SSE) |
| Fastify 5 | Rất ổn định, nhiều plugin, có sẵn logger pino | API riêng của Node, phải chuyển đổi sang Web Request cho Better Auth; zod qua plugin bên thứ ba | Thấp |
| NestJS | Có khuôn sẵn cho đội lớn | DI và decorator nặng; hệ module riêng chồng lên hệ module của Kitbase (ADR-005) | Cao |

API của Kitbase có ít route vì mọi thao tác ghi đi qua một cửa lệnh (ADR-002). Ưu thế "nhiều plugin" của Fastify vì thế ít giá trị.

### 4. Truy cập database và migration

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **Kysely 0.29 + migration SQL thuần** | Viết gần SQL, không phép màu; transaction tường minh nên dễ đặt biến RLS cho từng transaction (ADR-003). Migration bằng SQL thuần chứa được RLS, trigger, grant. Mỗi module tự khai kiểu bảng của mình, nên module này không gõ được bảng của module kia. Better Auth cũng chạy trên Kysely | Kiểu bảng phải tự viết hoặc sinh từ DB; ít tiện ích hơn ORM | Trung bình: mọi truy vấn viết bằng Kysely |
| Drizzle ORM | Schema viết bằng TS, tự suy ra kiểu, tự sinh migration | Vẫn 0.x, bản 1.0 còn beta (registry 23/10/2026). Công cụ sinh migration giả định một schema chung, khó tách migration theo module. RLS sinh từ schema thêm một lớp trừu tượng | Trung bình |
| Prisma | Phổ biến nhất | RLS phải làm đường vòng; transaction tương tác có giới hạn; thêm bước sinh code; migration sinh từ một file schema chung | Cao |

### 5. Giao diện

| Phần | Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|---|
| Admin | **Vite + React SPA** (TanStack Router + TanStack Query) | Admin nằm sau đăng nhập, không cần SEO, nên SPA là đơn giản nhất. Route có kiểu; build ra file tĩnh, không cần server riêng | Không có SSR (không cần) | Trung bình |
| Admin | Next.js | Một framework cho cả admin và website | Mô hình server/client component và cache phức tạp, dễ sai với app nhiều trạng thái thời gian thực | Trung bình |
| Website | **Astro (SSR trên Node) + React island cho giỏ hàng** | HTML render sẵn, ít JS, nên nhanh trên điện thoại và tốt cho SEO. Section là component thường. Phần tương tác (giỏ, đặt hàng) là React island dùng chung `packages/ui`. Middleware đọc tên miền để biết shop nào | Thêm một framework thứ hai (cùng React cho phần tương tác) | Trung bình |
| Website | Next.js | Tài liệu nhiều nhất | Cache đổi nhiều qua các bản 13→16; nặng JS hơn cho trang chủ yếu tĩnh | Trung bình |
| Website | Dựng tĩnh hoàn toàn mỗi lần publish | Phục vụ chỉ bằng CDN | Cần pipeline build cho từng shop; xem trước bản nháp trên website (PRD §5) khó | Trung bình |

### 6. Test, lint

| Phương án | Ưu | Nhược |
|---|---|---|
| **Vitest 4 + testcontainers 12 (Postgres thật) + Playwright** | Nhanh, cấu hình ít, hợp Vite; đúng `dev.md`/`qa.md` | Testcontainers cần Docker |
| Jest | Quen thuộc | Chậm hơn, cấu hình ESM/TS phiền |
| **ESLint 10 + typescript-eslint 8 + Prettier 3 + dependency-cruiser 18** | Có luật cần kiểu, ví dụ `no-floating-promises` (quên `await` trong transaction là lỗi tiền bạc). Chặn import xuyên module. Agent quen | Chậm hơn Biome; hai công cụ |
| Biome 2 | Một công cụ, rất nhanh | Ít luật cần kiểu hơn; không thay được luật ranh giới |

### 7. Nơi chạy cho pilot

Chưa chốt được vì phụ thuộc kết luận pháp lý (xem "Câu hỏi cho PM"). Ba hướng:

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **H1. PaaS ở Singapore** (Render, Railway hoặc Fly.io) + Postgres có quản lý | Deploy từ GitHub; TLS và tên miền con wildcard có sẵn; sao lưu do nhà cung cấp lo. Ít việc vận hành nhất cho đội không có người trực | Dữ liệu nằm ngoài Việt Nam; giá tính theo dịch vụ | Thấp (Docker image + Postgres chuẩn) |
| **H2. Cloud trong nước** (VNG Cloud, Viettel IDC, FPT Cloud, BizFly…): 1 máy ảo chạy Docker Compose + Postgres có quản lý nếu có | Dữ liệu ở Việt Nam, an toàn nếu luật buộc lưu trong nước | Phải tự lo deploy, TLS wildcard, giám sát, sao lưu (nếu không có Postgres có quản lý) | Thấp–trung bình |
| H3. AWS hoặc GCP ở Singapore (container + Postgres có quản lý + S3 + CDN) | Bền, đủ dịch vụ, lên quy mô dễ | Phức tạp nhất (IAM, mạng) cho người không chuyên | Trung bình |

Ước lượng tải pilot rất nhỏ. Hạ tầng gần như là **chi phí cố định**: 1 Postgres nhỏ, 3 tiến trình Node, kho tệp, email. Thêm một shop gần như không tốn thêm hạ tầng. Giá cụ thể của từng nhà cung cấp chưa kiểm, cần tra khi chọn.

## Quyết định

**Nói gọn:**

- Toàn bộ viết bằng **TypeScript chạy trên Node.js 24**, trong một repo, quản lý bằng **pnpm**.
- Dữ liệu nằm trong **một Postgres duy nhất**. Hàng đợi, phiên đăng nhập, cache… cũng ở Postgres. **Không dùng Redis**, không thêm dịch vụ hạ tầng nào khác cho tới khi có số đo chứng minh cần.
- Admin là một ứng dụng web React. Website bán hàng dựng bằng Astro để nhanh trên điện thoại và tốt cho Google.
- Pilot chạy **3 tiến trình** từ cùng một mã nguồn: `api`, `workers`, `storefront`.
- Nơi đặt máy chủ chốt sau khi luật sư trả lời câu hỏi về lưu dữ liệu trong nước. Mã nguồn viết sao cho chạy được ở cả Singapore lẫn cloud trong nước.

### Stack

| Lớp | Chọn | Phiên bản ghim (major) | Ghi chú |
|---|---|---|---|
| Runtime | Node.js LTS | **24** (`engines: >=24.11 <25`) | Máy dev có 24.15.0; bản 24 mới nhất là 24.22.1 |
| Quản lý gói | pnpm workspaces | **11** | 12.0 ra 26/08/2026, chưa đủ 3 tháng |
| Ngôn ngữ | TypeScript `strict` + `noUncheckedIndexedAccess` | **6.0** | 7.0 (bản viết lại bằng Go) ra 08/07/2026, nhưng typescript-eslint 8.72 chỉ hỗ trợ `typescript < 6.1`. Lên 7 khi typescript-eslint hỗ trợ |
| API | Hono + `@hono/node-server` + `@hono/zod-validator` | **4** / 2 / 0.9 | REST/JSON; SSE cho agent và cập nhật thời gian thực |
| Kiểm dữ liệu | zod | **4** | Mọi dữ liệu từ ngoài vào (API, webhook, LLM); `z.toJSONSchema` cho công cụ agent |
| Database | PostgreSQL | **18** | 19 mới ở bản RC. Không dùng tính năng chỉ có ở 18 (ví dụ `uuidv7()` sinh ở app), để nhà cung cấp chỉ có 17 vẫn chạy được |
| Truy cập DB | Kysely + `pg` (node-postgres) | **0.29** / 8 | Một driver dùng chung cho Kysely, pg-boss, Better Auth |
| Migration | File SQL thuần trong từng module, chạy bằng `Migrator` của Kysely với provider gom migration của mọi module (ADR-005) | | Chỉ thêm, không sửa migration đã merge |
| Hàng đợi việc nền | pg-boss (trên Postgres) | **12** (≥ 12.20) | Lý do ở ADR-004 |
| Đăng nhập | Better Auth (tự host) | **1** | Lý do ở ADR-006 |
| Admin | React + Vite + TanStack Router + TanStack Query | **19** / 8 / 1 / 5 | Build ra file tĩnh; tiến trình `api` phục vụ cùng origin |
| Website | Astro SSR (`@astrojs/node`) + React island | **7** / 11 | `@astrojs/react` lấy bản đi kèm Astro 7 |
| CSS | Tailwind CSS đọc token của UX dưới dạng CSS variables | **4** | Thư viện component không kiểu dáng (Radix hoặc React Aria) chốt cùng UX khi dựng `packages/ui` |
| Log | pino, có `redact` cho trường cá nhân | **10** | Luật 6 |
| Test | Vitest + `@testcontainers/postgresql` + Playwright | **4** / 12 / 1 | Vitest 5.0 ra 03/09/2026, chưa đủ 3 tháng |
| Lint, định dạng | ESLint + typescript-eslint + Prettier + dependency-cruiser | **10** / 8 / 3 / 18 | |
| Chạy TS khi dev | tsx | **4** | Build `api`/`workers` bằng một bundler nền esbuild (tsup hoặc tsdown); chi tiết build, đổi dễ |

Không dùng: Redis, GraphQL, Turborepo/Nx (khi chưa cần), ORM có bước sinh code.

### Cấu trúc repo

```
apps/
  api/          Hono: /api/auth/*, /api/w/:workspaceId/{commands,queries,changesets,events(SSE)}, /hooks/*,
                + phục vụ file tĩnh của admin; gắn packages/agent cho route chat
  workers/      pg-boss: bộ chuyển phát outbox, consumer của module, connector, cron
  admin/        Vite + React SPA
  storefront/   Astro SSR; gọi API nội bộ qua HTTP, không truy cập DB trực tiếp
packages/
  platform/     lõi: tenancy, command, query, events, registry, identity; không biết gì về "đơn hàng"
  sdk/          kiểu và hàm define* cho người viết module/kit (defineModule, defineCommand…)
  agent/        agent service + cổng LLM (thư viện); apps/api gắn vào
  modules/<id>/ mỗi module một package @kitbase/mod-<id> (ADR-005)
  kits/retail/  @kitbase/kit-retail: chỉ dữ liệu cấu hình
  connectors/<id>/  ghn, vietqr, zns
  ui/           component React dùng chung admin và website; tokens/ do UX sở hữu
  config/       tsconfig, eslint, prettier dùng chung
infra/
  docker-compose.yml   Postgres 18 + Mailpit (bắt email magic link khi dev)
```

- Package nội bộ xuất thẳng mã nguồn TS (`exports` trỏ vào `src/`). App tự bundle, nên không có bước build từng package.
- Chạy lệnh cho cả repo: `pnpm -r --parallel <script>`; chạy riêng: `pnpm --filter <pkg>`.

### Khối chạy cho pilot

| Tiến trình | Gồm | Vì sao tách |
|---|---|---|
| `api` | Gateway, đăng nhập, Lớp lệnh, Truy vấn, Agent (thư viện `packages/agent`), webhook nhận vào, SSE, phục vụ file admin | Cần transaction chung; một tiến trình là đủ cho 10 shop |
| `workers` | Chuyển phát outbox, consumer, connector gọi ra, việc theo lịch | Lỗi hoặc tải ở việc nền không được làm sập API (`overview.md` §6) |
| `storefront` | Render website | Tải từ khách mua hàng khác tải admin; đặt sau CDN |

So với `overview.md` §6: Agent service **chưa tách** thành khối riêng. Mã agent nằm trong `packages/agent` và chạy trong `api`. Khi cần tách, chỉ thêm một `apps/agent` gắn cùng package đó.

### Quy ước kỹ thuật chung

- **ID:** UUIDv7 sinh ở app (`ctx.newId()`, ADR-002). Mã đơn dễ đọc cho người (ví dụ `DH0042`) là cột riêng.
- **Tiền:** `bigint` đơn vị đồng. **Thời gian:** `timestamptz`, lưu UTC (luật 7).
- **Schema Postgres:** `platform`, `identity`, `auth` cho nền tảng; mỗi module một schema trùng id module (`customers`, `catalog`, `orders`, `shipping`…). Chi tiết ở ADR-003 và ADR-005.

## Hệ quả

**Với bạn (product owner):**

- Chi phí hạ tầng pilot chủ yếu là cố định (1 database, 3 tiến trình nhỏ, kho tệp, email), không tăng theo số shop. Phần biến đổi theo shop gần như chỉ là LLM. Vì vậy M10 thực chất là ngân sách LLM (xem câu hỏi bên dưới).
- Không có Redis hay dịch vụ hàng đợi riêng, nên ít thứ hỏng, ít hoá đơn, ít thứ phải sao lưu: sao lưu Postgres là sao lưu gần như toàn bộ hệ thống (trừ ảnh).
- Chọn nơi đặt máy chủ phải chờ luật sư. Đội vẫn làm được tới hết GĐ2 mà không cần chốt, vì môi trường thử (staging) chỉ có dữ liệu giả.

**Với đội:**

- Dễ:
  - Một ngôn ngữ cho mọi phần.
  - Kiểu chạy xuyên từ schema zod của lệnh tới client admin.
  - Một database để test, sao lưu, theo dõi.
  - Ranh giới module được giữ bằng chính pnpm (không khai báo phụ thuộc thì không import được).
- Khó hơn:
  - Kysely bắt viết SQL rõ ràng; mỗi module tự khai kiểu bảng. ADR-005 có mẫu.
  - Có hai framework giao diện (Vite SPA và Astro). Phần dùng chung là React component trong `packages/ui`.
  - Không có cache build: CI chạy lại toàn bộ.
- Việc phải làm thêm (story dựng monorepo của GĐ0):
  - `pnpm-workspace.yaml`; `packageManager: pnpm@11.x` và `engines.node` trong `package.json` gốc; `.node-version` = 24.
  - tsconfig, ESLint, dependency-cruiser dùng chung.
  - `infra/docker-compose.yml` (Postgres 18 + Mailpit).
  - CI GitHub Actions chạy `pnpm lint && pnpm typecheck && pnpm test`.
  - Script `pnpm db:migrate` và `pnpm db:reset`.
- `CLAUDE.md` và `infra/README.md` đang ghi "Postgres, Redis" cho docker compose. Cần sửa thành "Postgres, Mailpit" sau khi ADR này được duyệt. Hai file này không thuộc vùng tech-lead, nên ghi thành việc cho người sở hữu.

### Máy dev cần gì

| Thứ | Có sẵn trên máy hiện tại? | Cần admin? | Ghi chú |
|---|---|---|---|
| Node 24 | Có (24.15.0) | Không | Đủ dùng. Muốn cập nhật mà không có admin: dùng trình quản lý Node cài vào thư mục người dùng (fnm, mise, volta). Bản ở `/usr/local/bin` thuộc root nên không tự cập nhật được |
| pnpm 11 | Chưa | Không | `npm install -g pnpm@11 --prefix ~/.local` (`~/.local/bin` đã có trong PATH). Không dùng `corepack enable` mặc định vì nó ghi vào `/usr/local/bin` |
| Docker | Có (Docker Desktop 29.8.0) | Không (đã cài) | Chạy Postgres + Mailpit và testcontainers. Kiểm điều khoản giấy phép Docker Desktop nếu dự án thuộc tổ chức lớn |
| Postgres cài trên máy | Không cần | | Chạy trong Docker. Không có Docker thì đặt `DATABASE_URL`/`TEST_DATABASE_URL` trỏ tới một Postgres khác (dữ liệu giả) |
| Trình duyệt cho Playwright | Chưa | Không | `pnpm exec playwright install chromium`, tải vào `~/Library/Caches` |
| Dung lượng đĩa | | | Khoảng 3–5 GB (image Docker, `node_modules`, trình duyệt) |

## Cần kiểm khi dựng

- Cặp phiên bản `astro` 7 / `@astrojs/react` / `@astrojs/node` 11 cài cùng nhau được: `@astrojs/react` 7.0 mới ra 22/09/2026; nếu 7.x lỗi thì dùng 6.x.
- Plugin Vite của TanStack Router và Tailwind 4 chạy với Vite 8.
- tsup 9 (ra 14/10/2026) hay tsup 8 / tsdown để bundle `api`/`workers`.
- `Migrator` của Kysely nhận provider tuỳ chỉnh và các lựa chọn về thứ tự migration (ví dụ `allowUnorderedMigrations`).
- `corepack enable --install-directory ~/.local/bin` có chạy được không, nếu muốn dùng corepack thay cho cài pnpm toàn cục.

## Câu hỏi cho PM

1. **M10 và chi phí cố định.** M10 ghi "chi phí biến đổi". Xác nhận rằng chi phí hạ tầng cố định của pilot **không** chia đầu shop để so với M10. Chia ra thì với 10 shop, riêng phần cố định đã có thể chiếm phần lớn ngưỡng.
   - *Đề xuất:* tách hai số: (a) cố định, mục tiêu ≤ 2,5 triệu đ/tháng cho toàn pilot (con số mục tiêu, chưa phải báo giá); (b) biến đổi/shop theo M10.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
2. **M10 gần như là ngân sách LLM.** Nếu một shop nhắn khoảng 20 tin/ngày (≈ 600 tin/tháng, giả định), mỗi tin chỉ được tốn khoảng **150đ** tiền LLM, kể cả các lần gọi công cụ. Mức này buộc phần lớn lượt chat phải dùng model nhỏ, cache prompt và hạn mức cứng. Chọn nhà cung cấp và model thuộc ADR-007 (cần viết tiếp).
   - *Đề xuất:* giữ M10, đặt thêm hạn mức tin nhắn/shop/ngày cho pilot, đo từ E05.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
3. **Câu hỏi cho luật sư (Q7) nên hỏi thêm:**
   - (a) Kitbase có thuộc diện phải **lưu dữ liệu người dùng tại Việt Nam** theo NĐ 53/2022 (hướng dẫn Luật An ninh mạng) không?
   - (b) Luật Bảo vệ dữ liệu cá nhân thông qua năm 2025 có thay NĐ 13/2023 không, và hồ sơ chuyển dữ liệu ra nước ngoài (cho LLM, cho máy chủ ở Singapore nếu có) gồm gì?

   Kết luận (a) quyết định chọn H1 hay H2. *Đề xuất:* hỏi trong buổi luật sư ở GĐ0. Staging GĐ1 chạy H1 với dữ liệu giả; production chốt bằng ADR-008 trước GĐ3. GĐ3 cần địa chỉ công khai để nhận webhook GHN.

   **Đã duyệt 23/10/2026:** theo đề xuất. Việc tạo đơn từ đoạn chat gửi tên, SĐT, địa chỉ khách sang LLM ở nước ngoài (PDR-003) cũng đưa vào buổi luật sư.
4. **Tên miền.** Đăng nhập bằng email (ADR-006) và website shop cần tên miền thật trước GĐ1.
   - *Đề xuất:* hai tên miền: một cho admin và email (ví dụ `app.<tên miền chính>`), một cho website shop (`<shop>.<tên miền website>`), để cookie và uy tín email của admin tách khỏi website shop.
   - Ai đứng tên đăng ký (tên miền `.vn` cần giấy tờ người/đơn vị ở Việt Nam)?
   - **Đã duyệt 23/10/2026:** hai tên miền. **Còn mở:** ai đứng tên đăng ký. Cần xong trước GĐ1, cùng một project Google Cloud (đăng nhập Google) và một dịch vụ gửi email.

## Khi nào xem lại

- **Thêm Turborepo:** CI chạy > 10 phút, hoặc `pnpm typecheck` trên máy > 2 phút.
- **Tách `packages/agent` thành tiến trình riêng:** request agent chiếm > 30% CPU của `api`, hoặc cần deploy agent khác nhịp với API.
- **Thêm Redis hay cache ngoài:** p95 truy vấn admin > 300 ms sau khi đã có index, và hồ sơ truy vấn cho thấy nghẽn ở Postgres không giải được bằng index/read model. Hoặc cần rate limit chung cho > 1 tiến trình `api` mà Postgres làm không kịp.
- **Lên TypeScript 7:** typescript-eslint hỗ trợ chính thức.
- **Đổi framework website:** đo được Lighthouse mobile < 80 trên trang sản phẩm mà không sửa được trong Astro.
- **Rà toàn bộ bảng phiên bản:** mỗi 6 tháng, theo quy tắc "≥ 3 tháng".
