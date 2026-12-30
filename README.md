# Kitbase

Phần mềm cho doanh nghiệp nhỏ ở Việt Nam, khách tự cài (self-host) trên máy chủ của mình, một bản cài chia nhiều workspace: chủ doanh nghiệp chat với agent, agent thao tác trên dữ liệu có cấu trúc, admin và website tự sinh từ dữ liệu, App Kit đóng gói kinh nghiệm theo ngành.

> Trạng thái: **đang làm mốc M1 Dùng cơ bản** (PDR-005, `docs/product/roadmap.md`). Đã có C01–C04, phần lớn C05 và C06; còn form tạo/sửa, chọn liên kết, bảng trạng thái và gói cài tự host (C15).

## Đội xây dựng

Repo dùng 5 vai trò (8 cấu hình agent) trên Claude Code hoặc Codex, người dùng là product owner duyệt từng bước: spec, UI demo, test trên máy, merge, release. Quy trình: [CLAUDE.md](CLAUDE.md) mục "Quy trình một epic".

| Agent       | Claude · effort                       | Codex · effort       | Vai trò                                             | Quy tắc                                                    |
| ----------- | ------------------------------------- | -------------------- | --------------------------------------------------- | ---------------------------------------------------------- |
| `pm`        | Opus · high                           | GPT-6.1 Sol · high   | Spec, epic, story, roadmap, quyết định phạm vi      | [.claude/agents/pm.md](.claude/agents/pm.md)               |
| `ux`        | Opus · medium                         | GPT-6.1 Sol · medium | Luồng, màn hình, token, chữ                         | [.claude/agents/ux.md](.claude/agents/ux.md)               |
| `ux-lite`   | Sonnet · medium                       | GPT-6 Luna · medium  | Chỉnh theo mẫu đã duyệt                             | [.claude/agents/ux-lite.md](.claude/agents/ux-lite.md)     |
| `tech-lead` | Opus · high                           | GPT-6.1 Sol · high   | Quyết định kiến trúc mới, ADR khi cần               | [.claude/agents/tech-lead.md](.claude/agents/tech-lead.md) |
| `dev`       | Opus · high                           | GPT-6.1 Sol · medium | Story core, code, test, PR                          | [.claude/agents/dev.md](.claude/agents/dev.md)             |
| `dev-lite`  | Sonnet · medium                       | GPT-6 Luna · medium  | Story routine theo khuôn có sẵn                     | [.claude/agents/dev-lite.md](.claude/agents/dev-lite.md)   |
| `qa`        | Sonnet · high (Opus cho bảo mật/tiền) | GPT-6.1 Sol · medium | Nghiệm thu core, e2e, eval, review                  | [.claude/agents/qa.md](.claude/agents/qa.md)               |
| `qa-lite`   | Sonnet · medium                       | GPT-6 Luna · medium  | Nghiệm thu routine; tái sử dụng CI đủ trên đúng SHA | [.claude/agents/qa-lite.md](.claude/agents/qa-lite.md)     |

Quyết định kiến trúc đặc biệt khó có thể được người dùng chọn Astra/effort cao cho phiên riêng. Dev/QA Codex để `medium` vì hạn mức 5 giờ: PR #45 chạy Sol · high tiêu khoảng 70% hạn mức trong 20 phút; cần sâu hơn thì người dùng tự chọn high cho phiên đó. Bảng trên là cấu hình mặc định, không khẳng định hai hãng có năng lực tương đương.

Luật chung cho mọi agent: [CLAUDE.md](CLAUDE.md).

## Làm việc

Mở Claude Code tại thư mục repo, rồi:

| Lệnh                      | Việc                                |
| ------------------------- | ----------------------------------- |
| `/epic C02 Module và kit` | PM viết brief + story, trình duyệt  |
| `/design-review C01`      | Soát thiết kế trước khi trình duyệt |
| `/implement C01-S03`      | Dev làm story tới khi mở PR         |
| `/verify 12`              | QA nghiệm thu PR số 12              |

### Làm việc với Codex

Mở repo bằng Codex và bắt đầu phiên mới để nạp [AGENTS.md](AGENTS.md) cùng các [agent TOML](.codex/agents/). Cấu hình theo [tài liệu custom agent OpenAI](https://learn.chatgpt.com/docs/agent-configuration/subagents). Claude tiếp tục dùng cấu hình `.claude/` hiện có.

Để giảm bàn giao, chat chính trực tiếp làm Dev khi model/effort phù hợp cấu hình vai, chỉ thêm QA độc lập khi nghiệm thu. Không bắt buộc thêm Dev con. Nếu chủ động dùng chat chỉ điều phối, có thể chọn **GPT-6 Luna · Light** (giá trị cấu hình `low`) khi mở phiên mới; cách này vẫn có chi phí đọc và bàn giao riêng. Dùng `dev-lite`/`qa-lite` cho routine; auth, phiên, phân quyền/RLS, tiền, dữ liệu khách hoặc migration khó đảo ngược dùng vai core. Model trong TOML không đổi model chat chính hoặc agent đã chạy; mở phiên/agent mới để nạp cấu hình mới.

Trong Codex, yêu cầu bằng lời; chỉ gọi agent riêng khi cần vai/ngữ cảnh khác, ví dụ:

- "Dùng agent pm viết spec C03 theo workflow epic."
- "Dùng agent ux soát thiết kế C01 theo workflow design-review."
- "Trực tiếp làm Dev cho C01-S03 theo workflow implement; khi có PR gọi QA core độc lập."
- "Dùng agent qa nghiệm thu PR #<số> theo workflow verify."
- "Dùng agent dev-lite làm story routine, sau đó qa-lite nghiệm thu; gặp rủi ro core thì bàn giao vai core."

Các workflow `.claude/skills/` được Codex đọc như tài liệu quy trình; slash command Claude không tự đăng ký trong Codex. Model trong TOML áp dụng cho agent được gọi, không tự đổi model của chat chính. Nếu phiên Codex chưa nhận custom agent hoặc không có model được cấu hình, báo rõ; có thể mở chat mới, chọn model/effort trong bảng và yêu cầu đọc file vai tương ứng, không âm thầm đổi model.

Cấu hình Codex cấp dự án (chỉ có hiệu lực khi project đã được trust):

- `.codex/config.toml`: bật mạng trong sandbox `workspace-write` để `gh`, `git fetch` và `curl localhost` không phải xin quyền. Sandbox vẫn chặn Docker socket.
- `.codex/rules/kitbase.rules`: tự duyệt (không hỏi, không auto-review) các lệnh viết trơn kèm `require_escalated`: đọc GitHub, git cục bộ, script kiểm tra (kể cả lệnh cần Docker), ghi nhãn/bình luận issue và tạo/sửa PR. `gh pr merge` luôn hỏi; chặn force-push và push lên `main`. Cách viết lệnh cho agent: [AGENTS.md](AGENTS.md) mục 2.5. Kiểm một lệnh: `codex execpolicy check -r .codex/rules/kitbase.rules gh pr view 37`.
- Kiểm đã nạp: mở Codex trong repo, chạy `/debug-config`; hoặc `codex debug prompt-input "x"` rồi tìm "Network access is enabled" và "Approved command prefixes".
- Quy tắc điều phối (chờ agent, tạo agent, vòng sửa) nằm ở [.claude/skills/orchestrate/SKILL.md](.claude/skills/orchestrate/SKILL.md); quy tắc tiết kiệm token cho mọi vai ở [AGENTS.md](AGENTS.md) mục 2.

### Làm việc với OpenCode (DeepSeek, GPT Luna)

Claude điều phối; qua gói OpenCode Go: Dev routine `deepseek-v4.1-flash`, Dev core `deepseek-v4-pro`, QA `gpt-6-luna` (QA lần 2 `deepseek-v4-pro`, dự phòng Sonnet). Đổi model một lần chạy bằng biến `KB_OC_MODEL`. Quy trình đầy đủ: [.claude/skills/ds-implement/SKILL.md](.claude/skills/ds-implement/SKILL.md).

| Việc                                                         | Ai                                                                      | File                                                                                                                           |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Chia story thành phiếu task ≤5 file, soát diff, push, PR, CI | Claude Code (VS Code extension hoặc app)                                | `/ds-implement <mã>`                                                                                                           |
| Code từng phiếu, commit, không push                          | DeepSeek trong OpenCode                                                 | [opencode.json](opencode.json), [.opencode/agent/kb-dev.md](.opencode/agent/kb-dev.md), [scripts/ds-run.sh](scripts/ds-run.sh) |
| QA độc lập, chỉ ghi báo cáo                                  | DeepSeek trong OpenCode, agent `kb-qa`; lỗi/hết số dư thì Claude Sonnet | [.opencode/agent/kb-qa.md](.opencode/agent/kb-qa.md), [scripts/ds-review.sh](scripts/ds-review.sh)                             |

Cài một lần: `npm i -g --prefix ~/.local opencode-ai`, rồi tự chạy `opencode auth login` (tài khoản OpenCode, hoặc DeepSeek kèm API key; agent không nhập key). Script dừng với lỗi gói hết hạn hoặc hết số dư thì nạp lại trên trang OpenCode, hoặc dùng model miễn phí mặc định. Muốn xem DeepSeek làm gì: mở terminal VS Code trong worktree story và chạy `opencode` (TUI, agent `kb-dev`); phiên do script tạo nằm trong danh sách phiên. Quyền OpenCode chặn `git push`, `gh`, đọc `.env`; push/PR/merge vẫn do Claude và người dùng.

Hook và quyền trong `.claude/settings.json` chỉ chạy ở Claude. Codex tuân thủ hướng dẫn vùng ghi, bí mật và merge trong `AGENTS.md`, nhưng chưa có cơ chế chặn file theo vai tương đương hook Claude. Hai công cụ dùng chung issue/PR; nếu chạy đồng thời phải dùng worktree riêng.

## Công cụ workflow

Ba script chạy bằng Node.js, không dùng LLM để poll CI hoặc gom log. Kết quả sinh trong `.workflow-results/` được gitignore; không đọc `.env` và không ghi giá trị biến môi trường bí mật vào report.

```sh
# Trước story: tạo nhánh/worktree từ main đã fetch, rồi kiểm đầu vào.
pnpm story:preflight --issue 15 --repo ducleo0/kitbase
# Khi tiếp tục cùng story in-progress trên đúng nhánh:
pnpm story:preflight --issue 15 --repo ducleo0/kitbase --continue
# So khớp với hướng dẫn local chưa commit ở checkout khác:
pnpm story:preflight --issue 15 --repo ducleo0/kitbase --instructions-from /path/to/source-checkout
```

Preflight chỉ đọc: kiểm nhánh/worktree sạch, fingerprint các file hướng dẫn, issue ready/PR trùng, script bắt buộc, phiên bản Node/pnpm, Docker và Chromium. Khác fingerprint hoặc thiếu file là lỗi để giải quyết trước khi giao; không tự copy, stash, đổi nhãn hoặc tạo worktree. Mặc định so với local ref `origin/main`, vì vậy cần fetch trước. Với PR sửa chính hướng dẫn, commit rồi dùng `--instructions-ref HEAD`. `--offline --skip-runtime` chỉ dùng chẩn đoán hướng dẫn, không xác nhận đã sẵn sàng nghiệm thu (`readyForStory: false`). Script không kiểm tra tài khoản nào đang làm việc ngoài issue/PR; người giao vẫn phải xác minh người thực hiện và phần duyệt kỹ thuật.

```sh
# Sau khi code/test source đã commit, chạy bộ chuẩn (cũng được CI dùng):
pnpm verify:story
# Trong lúc sửa, chạy focused; kết quả này không thay bộ cuối:
pnpm verify:story --only workflow,lint --allow-dirty
# Kiểm thử riêng các công cụ workflow, không cần Docker/GitHub:
pnpm test:workflow
```

`verify:story` dừng ở lỗi đầu tiên, lưu log riêng từng lệnh cùng `summary.json` có SHA/runtime/thời gian. Bộ đầy đủ: workflow tests → chữ i18n → lint → typecheck → unit/tích hợp → build → e2e. Mặc định từ chối checkout bẩn, và báo lỗi nếu SHA/trạng thái git đổi khi đang chạy. Chỉ report `evidenceValid: true` cho bộ đầy đủ trên commit sạch; QA được tái sử dụng CI đủ, thành công trên đúng SHA sau khi kiểm workflow/job/step; report Dev không thay việc QA kiểm tiêu chí độc lập. Máy local cần cài Chromium bằng `pnpm exec playwright install chromium` lần đầu; testcontainers cần Docker.

```sh
# Chờ bằng một tiến trình; SHA phải khớp commit đang nghiệm thu:
pnpm ci:result --run 40211631738 --repo ducleo0/kitbase --sha 258827b397d7334a2dae7bf9ff20382fde9a7e05
```

`ci:result` poll im lặng mỗi 15 giây, timeout mặc định 900 giây; `--no-wait` trả trạng thái ngay. Exit code: `0` thành công, `1` thất bại/lỗi công cụ, `2` còn chạy hoặc timeout. Chạy bằng công cụ shell có hỗ trợ session và chờ tiến trình theo giới hạn phiên; không gọi LLM để đọc lại toàn bộ job mỗi lần poll. CI đỏ thì script lưu log lỗi và tải ZIP theo artifact ID của đúng attempt, không tự giải nén. Artifact từ attempt cũ bị loại; thiếu quyền tải hoặc thiếu artifact được ghi rõ, không tự thay bằng artifact cũ. CI mới đặt tên artifact kèm số attempt. Không rerun/merge hoặc sửa credential tự động.

Các script có thể thất bại rõ ràng nếu thiếu quyền GitHub/runtime; không đổi một lỗi thành PASS. Đọc trace của ca lỗi để quyết định sửa sản phẩm, sửa test hay rerun.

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

Code nằm trong `apps/`, `packages/`, `tests/`, `infra/`; script workflow nằm trong `scripts/`. Roadmap: [docs/product/roadmap.md](docs/product/roadmap.md). Kiến trúc: [docs/architecture/overview.md](docs/architecture/overview.md).

## Chạy Kitbase trên máy

Cần Node.js 24 (>=24.11, <25), pnpm 11 và Docker Desktop đang mở. Các lệnh dưới chạy ở gốc repo. `pnpm install` cài đúng lockfile; không cần Postgres cài trực tiếp.

```sh
pnpm install
docker compose -f infra/docker-compose.yml up -d --wait
```

Postgres chỉ lắng nghe localhost:5432, dữ liệu nằm trong Docker volume. Mailpit (hộp thư giả cho local) mở tại http://localhost:8025, nhận thư qua SMTP localhost:1025; email đăng nhập và lời mời ở local xem tại đây.

### Biến môi trường

Code không tự đọc file `.env`: biến phải có trong shell trước khi chạy lệnh. Thiếu hoặc sai một biến bắt buộc thì migrate, API và worker dừng ngay, in tên biến (không in giá trị) rồi thoát.

Biến bắt buộc:

| Biến                      | Lệnh cần                    | Dùng để làm gì                                                                                 | Giá trị mẫu local                                                 |
| ------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `MIGRATION_DATABASE_URL`  | migrate, reset              | Kết nối quản trị database, chỉ dùng để tạo role/bảng. Không đưa vào API hay worker.            | `postgres://postgres:kitbase_local@127.0.0.1:5432/kitbase`        |
| `DATABASE_APP_URL`        | migrate, reset, API, worker | Kết nối của ứng dụng (role `kitbase_app`). Migrate lấy mật khẩu trong URL để tạo role lần đầu. | `postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase` |
| `DATABASE_SYS_URL`        | migrate, reset, API, worker | Kết nối hệ thống (role `kitbase_sys`): đăng nhập, hàng đợi việc nền.                           | `postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase` |
| `BUILD_SHA`               | migrate, reset              | Mã bản code đang cài, ghi vào sổ triển khai. Local ghi gì cũng được.                           | `local`                                                           |
| `DEPLOY_ACTOR`            | migrate, reset              | Ai chạy migrate, ghi vào sổ triển khai.                                                        | `local-dev`                                                       |
| `INVITATION_TOKEN_SECRET` | API, worker                 | Khoá ký đường dẫn trong email lời mời, ít nhất 32 ký tự.                                       | `local-invitation-secret-0123456789abcdef`                        |

API và worker có giá trị mặc định cho local của `DATABASE_APP_URL` và `DATABASE_SYS_URL` (như cột mẫu), nhưng migrate thì bắt buộc khai.

Biến tuỳ chọn (đã có mặc định cho local):

| Biến                                  | Lệnh dùng                | Dùng để làm gì                                                                                                                        | Mặc định                            |
| ------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `APP_ORIGIN`                          | API, worker              | Địa chỉ trang Admin; worker dùng để dựng đường dẫn lời mời.                                                                           | `http://127.0.0.1:5173`             |
| `SMTP_HOST`, `SMTP_PORT`              | API, worker              | Máy gửi thư; local là Mailpit.                                                                                                        | `127.0.0.1`, `1025`                 |
| `SMTP_SECURITY`                       | API, worker, `mail:test` | `starttls` (thường cổng 587) hoặc `tls` (thường 465). Bỏ trống chỉ được ở local (Mailpit, không mã hoá).                              | bỏ trống                            |
| `SMTP_USER`, `SMTP_PASSWORD`          | API, worker, `mail:test` | Đăng nhập máy chủ email; khai cả hai hoặc bỏ cả hai.                                                                                  | bỏ trống                            |
| `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | API, worker, `mail:test` | Địa chỉ và tên người gửi trên email đăng nhập, lời mời.                                                                               | `no-reply@kitbase.local`, `Kitbase` |
| `AUTH_SECRET`                         | API                      | Khoá ký phiên đăng nhập, ít nhất 32 ký tự. Local bỏ trống thì mỗi lần khởi động lại API phải đăng nhập lại; ngoài localhost bắt buộc. | sinh ngẫu nhiên mỗi lần chạy        |
| `API_HOST`, `API_PORT`                | API                      | Địa chỉ API lắng nghe.                                                                                                                | `127.0.0.1`, `3000`                 |
| `WORKERS_HEALTH_PORT`                 | worker                   | Cổng kiểm tra sức khoẻ của worker.                                                                                                    | `3001`                              |

Khi `NODE_ENV=production` (bản cài, ADR-022 §4, §5): `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM_ADDRESS` bắt buộc, không còn mặc định Mailpit; `APP_ORIGIN` phải là `https://<tên miền>`, không phải localhost hay IP. Gửi thử: `pnpm mail:test <địa chỉ>` in `mail-test: sent` (thoát 0) hoặc `auth_failed` / `unreachable` / `rejected` kèm mã SMTP (thoát 1); không in mật khẩu, không in lại địa chỉ.

**Phải giống nhau giữa API và worker:** `INVITATION_TOKEN_SECRET` (khác nhau thì đường dẫn trong email lời mời báo không hợp lệ), `APP_ORIGIN`, `DATABASE_APP_URL`, `DATABASE_SYS_URL`. Hai URL database cũng phải giống lúc chạy migrate.

Dán một lần vào mỗi terminal (hoặc tự chép vào file riêng rồi `source`):

```sh
export MIGRATION_DATABASE_URL=postgres://postgres:kitbase_local@127.0.0.1:5432/kitbase
export DATABASE_APP_URL=postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase
export DATABASE_SYS_URL=postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase
export BUILD_SHA=local
export DEPLOY_ACTOR=local-dev
export INVITATION_TOKEN_SECRET=local-invitation-secret-0123456789abcdef
```

Giá trị trên chỉ dành cho máy local, không dùng cho máy chủ thật.

### Tạo database và chạy

```sh
pnpm db:migrate
pnpm db:migrate
```

Lần hai báo `Database is up to date`. Migration dùng kết nối quản trị để tạo role/schema ban đầu, rồi chuyển sang `kitbase_owner` (NOLOGIN, không BYPASSRLS) cho Kysely Migrator. App và hệ thống dùng hai role riêng, không sở hữu bảng và không có DDL. Mật khẩu của role lấy từ URL khi tạo lần đầu; đổi mật khẩu hiện có qua công cụ quản trị database, không qua migration. Không dùng URL quản trị trong ứng dụng.

Mỗi package có thư mục migration SQL riêng; đăng ký thư mục trong `packages/platform/tenancy/migrations/runner.ts`. Migration lõi đánh số `0001`–`0999`, migration module `1001`–`9999`, đúng bốn chữ số. Trong cùng một nguồn (lõi, hoặc một module), số mới phải lớn hơn mọi số đã có của nguồn đó và không trùng; giữa các module không bắt buộc tăng chung. Chỉ thêm file mới, không đổi tên hay sửa nội dung file đã phát hành. Quy tắc đầy đủ ở ADR-023 §3 (`docs/architecture/adr/ADR-023-nang-cap-sao-luu-khoi-phuc-tu-host.md`).

Chạy ba terminal, mỗi terminal đã có biến ở trên:

```sh
pnpm dev:api
# terminal thứ hai: việc nền (gửi email lời mời...)
pnpm dev:workers
# terminal thứ ba
pnpm dev:admin
```

API: http://127.0.0.1:3000/healthz → `{"status":"ok"}`. Admin: http://127.0.0.1:5173. Giữ `pnpm dev:api` và `pnpm dev:workers` chạy đồng thời; thiếu worker thì email lời mời không được gửi. Đăng nhập bằng email bất kỳ, mã đăng nhập xem trong Mailpit. Mời thành viên trong Admin, mở thư lời mời trong Mailpit và bấm đường dẫn để nhận lời mời.

Kiểm tra code: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. Chữ giao diện được sinh từ `docs/design/copy/vi.md` bằng `pnpm i18n:generate`, token đọc từ `packages/ui/tokens/tokens.css`.

### Đưa database local về trắng

Xoá toàn bộ tài khoản, workspace, dữ liệu module và việc nền đang chờ (schema `auth`, `identity`, `platform`, `pgboss` và schema của từng module), rồi chạy lại migration. Không dùng với dữ liệu cần giữ.

1. Dừng `pnpm dev:api` và `pnpm dev:workers` (Ctrl+C).
2. Trong terminal đã có các biến ở trên:

   ```sh
   pnpm db:reset --confirm-local-reset
   ```

3. Chạy lại API và worker. Worker không chạy lại việc cũ nào vì hàng đợi đã được tạo mới.

Lệnh chỉ chạy khi `MIGRATION_DATABASE_URL` trỏ tới `localhost`, `127.0.0.1` hoặc `[::1]` và có cờ `--confirm-local-reset`; trỏ tới máy khác thì từ chối, không xoá gì. Thư cũ trong Mailpit không bị xoá; đường dẫn trong thư cũ không còn dùng được, có thể xoá thư trong giao diện Mailpit.

Dừng dịch vụ Docker bằng `docker compose -f infra/docker-compose.yml down`; không thêm `-v` nếu muốn giữ dữ liệu.

### Mở bản local trên điện thoại cùng Wi-Fi

Dùng khi cần thử bản local trên điện thoại thật: mở trang đăng nhập, đọc thư trong Mailpit, bấm đường dẫn đăng nhập và đường dẫn lời mời. Chỉ dùng trong **mạng Wi-Fi ở nhà**, không dùng ở Wi-Fi công cộng (quán cà phê, khách sạn, văn phòng chung). Không chạy `pnpm dev:lan` thì mọi thứ giữ nguyên như các mục trên, chỉ mở trên `127.0.0.1`.

Chế độ này mở trang Admin bằng HTTPS với chứng chỉ tự ký tại `https://<IP-máy-tính>:5173`. API, Postgres và cổng gửi thư của Mailpit vẫn chỉ nghe trên máy tính. Giao diện Mailpit mở ra mạng Wi-Fi có mật khẩu, và chỉ trong lúc lệnh đang chạy.

1. Dừng `pnpm dev:api`, `pnpm dev:workers`, `pnpm dev:admin` nếu đang chạy (Ctrl+C), vì chế độ này tự chạy cả ba. Docker Desktop phải đang mở.
2. Trong terminal đã có các biến ở mục "Biến môi trường" (không đặt `AUTH_OTP_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`, `SIGNUP_ALLOWLIST_ENABLED`), thêm email của chủ vào danh sách được đăng ký. Chế độ này luôn bật danh sách này; người khác chỉ đăng ký được qua lời mời còn hạn.

   ```sh
   pnpm admin:allowlist add <email-của-chủ>
   ```

3. Chạy:

   ```sh
   pnpm dev:lan
   ```

   Lệnh tự dò IP của máy trong mạng Wi-Fi, tạo chứng chỉ, bật Mailpit chế độ mạng rồi chạy API, worker và Admin. Terminal in ra địa chỉ Admin, địa chỉ Mailpit, tên đăng nhập Mailpit (`kitbase`) và mật khẩu Mailpit. Mật khẩu đổi mỗi lần chạy, chỉ in ra terminal; không gửi cho ai.

4. Trên điện thoại (cùng Wi-Fi), mở địa chỉ Admin `https://<IP>:5173`. Lần đầu trình duyệt báo chứng chỉ không tin cậy, vì chứng chỉ do máy tính tự ký:
   - iPhone (Safari): bấm **Hiển thị chi tiết** → **truy cập trang web này** → **Truy cập trang web**.
   - Android (Chrome): bấm **Nâng cao** → **Tiếp tục truy cập**.

   Làm tương tự một lần cho địa chỉ Mailpit `https://<IP>:8025`, rồi nhập tên và mật khẩu Mailpit. Máy tính cũng mở bằng `https://<IP>:5173`; `http://127.0.0.1:5173` không chạy trong chế độ này, và phải đăng nhập lại vì phiên của chế độ thường không dùng chung được.

5. Đăng nhập bằng email của chủ, mở thư trong Mailpit trên điện thoại và bấm đường dẫn đăng nhập. Đường dẫn trong thư đăng nhập và thư lời mời bắt đầu bằng `https://<IP>:5173`.

Lưu ý:

- **Tường lửa macOS:** lần đầu macOS hỏi có cho `node` nhận kết nối không thì bấm **Cho phép**. Điện thoại vẫn không mở được thì vào **Cài đặt hệ thống → Mạng → Tường lửa** kiểm tra `node` không bị chặn.
- **IP đổi:** router có thể cấp IP khác sau khi máy tính ngủ hoặc kết nối lại. Mỗi lần chạy, lệnh dò lại IP và tạo chứng chỉ mới khi IP đổi hoặc chứng chỉ sắp hết hạn (hạn 30 ngày), nên phải bấm qua cảnh báo lại một lần. Đường dẫn trong thư cũ trỏ IP cũ sẽ không dùng được; gửi lại thư mới. Máy có nhiều mạng thì chọn IP bằng `env KITBASE_LAN_IP=192.168.1.20 pnpm dev:lan`; chỉ nhận IP mạng riêng (`10.x`, `172.16–31.x`, `192.168.x`).
- **Mailpit:** bật và tắt chế độ này đều tạo lại hộp thư Mailpit, nên thư cũ bị xoá. Trong lúc chạy, `localhost:8025` trên máy tính cũng cần HTTPS và mật khẩu.
- **Phiên đăng nhập:** không đặt `AUTH_SECRET` thì lệnh tạo khoá ngẫu nhiên cho lần chạy đó; chạy lại lệnh là phải đăng nhập lại. Muốn giữ phiên, đặt `AUTH_SECRET` (ít nhất 32 ký tự) trong shell trước khi chạy.
- **Sửa code:** chế độ này không tự tải lại trang và không tự chạy lại API/worker khi sửa code. Tải lại trang bằng tay, hoặc Ctrl+C rồi chạy lại lệnh.
- **Chứng chỉ** lưu ngoài repo ở `~/.kitbase-dev/lan/` (chỉ người dùng máy đọc được). Xoá thư mục này thì lần chạy sau tạo chứng chỉ mới.

**Tắt:** bấm Ctrl+C trong terminal đang chạy `pnpm dev:lan`. Lệnh dừng API, worker, Admin và trả Mailpit về chỉ nghe trên máy tính. Nếu một trong ba dừng vì lỗi, lệnh cũng tự dừng phần còn lại. Nếu terminal bị đóng đột ngột hoặc máy tắt khi lệnh đang chạy, khôi phục Mailpit bằng tay:

```sh
docker compose -f infra/docker-compose.yml up -d mailpit
docker port kitbase-mailpit-1
```

Lệnh thứ hai chỉ được in ra các dòng `127.0.0.1`.

### Mở Kitbase local khi cổng 3000 đã được ứng dụng khác dùng

Nếu trang Admin hiện “Mất kết nối mạng”, kiểm tra `http://127.0.0.1:3000/healthz`. Cổng 3000 có thể đang trả lời ứng dụng khác; khi đó chạy API Kitbase ở 3001 và trỏ proxy Admin vào API này. Sau khi Docker/Postgres đã chạy như hướng dẫn trên, mở hai terminal tại gốc repo:

```sh
env API_PORT=3001 pnpm dev:api
```

```sh
env API_PROXY_TARGET=http://127.0.0.1:3001 pnpm dev:admin
```

Worker mặc định dùng cổng 3001 để kiểm tra sức khoẻ, nên khi API chạy ở 3001 thì chạy worker bằng `env WORKERS_HEALTH_PORT=3002 pnpm dev:workers`.

Xác nhận API Kitbase trả `{"status":"ok"}` tại http://127.0.0.1:3001/healthz, rồi mở Admin tại http://127.0.0.1:5173. Giữ cả hai terminal chạy trong lúc sử dụng. Khi cổng 3000 trống, dùng lệnh mặc định `pnpm dev:api` và `pnpm dev:admin` ở trên.

`pnpm test` mặc định tự tạo và huỷ container Postgres 18 riêng. Test T2 kiểm role không superuser/BYPASSRLS/DDL; T4 dùng pool một kết nối, xen kẽ 100 transaction A/B và đọc không ngữ cảnh, thêm rollback và ghi chéo. CI chạy các kiểm tra trên mọi PR. Chỉ khi không có Docker mới đặt `TEST_DATABASE_URL` tới **database test riêng, chỉ có dữ liệu giả**: test tạo/xoá schema `tenancy_test` và chạy migration nền. Không trỏ tới database đang dùng.

## Quy trình gọn và script

Story thông thường: phạm vi/mẫu/ADR đã duyệt → Dev → QA → người dùng test và cho phép merge. UX chỉ tham gia thiết kế mới; Tech Lead chỉ tham gia quyết định kiến trúc mới. Dev viết cả test tính năng; QA review độc lập và bổ sung ca thiếu. CI đủ trên đúng SHA được tái sử dụng, không chạy trùng toàn bộ local.

Giữ các công cụ Node `story:preflight`, `verify:story`, `ci:result` hiện có. Script mới và cách dùng: [scripts/README.md](scripts/README.md). Chúng không tự tạo issue, gửi comment, push hay merge.

Thử quy trình trên 3–5 story, ghi thời gian tới PASS, số vòng sửa và token nếu công cụ cung cấp; không suy diễn token từ số lệnh.
