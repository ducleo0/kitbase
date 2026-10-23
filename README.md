# Kitbase

SaaS cho shop nhỏ ở Việt Nam: chủ shop chat với agent, agent thao tác trên dữ liệu có cấu trúc, admin và website tự sinh từ dữ liệu, App Kit đóng gói kinh nghiệm theo ngành.

> Trạng thái: **bản xem trước MVP** chạy được trên máy. Có gì, chưa có gì: [docs/product/mvp-preview.md](docs/product/mvp-preview.md).

## Chạy thử

Cần Node 24, Docker Desktop đang chạy, pnpm 11 (`npm install -g pnpm@11 --prefix ~/.local` nếu chưa có).

```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Mở http://localhost:5173. Muốn agent dùng Claude thật thì điền `ANTHROPIC_API_KEY` trong `.env` rồi chạy lại `pnpm dev`; để trống thì agent chạy chế độ mẫu. Xoá dữ liệu làm lại từ đầu: `pnpm db:reset`.

## Đội xây dựng

Repo được xây bởi 5 agent Claude Code, người dùng là product owner duyệt ở 3 cổng: phạm vi, giao diện, merge.

| Agent | Model | Vai trò | Quy tắc |
|---|---|---|---|
| `pm` | Opus | Spec, epic, story, roadmap, không làm gì | [.claude/agents/pm.md](.claude/agents/pm.md) |
| `ux` | Opus | Luồng, màn hình, token, chữ | [.claude/agents/ux.md](.claude/agents/ux.md) |
| `tech-lead` | Opus (xhigh) | ADR, ranh giới module, review lõi | [.claude/agents/tech-lead.md](.claude/agents/tech-lead.md) |
| `dev` / `dev-lite` | Opus / Sonnet | Code, test, PR | [.claude/agents/dev.md](.claude/agents/dev.md) |
| `qa` | Sonnet | Nghiệm thu, e2e, eval, review | [.claude/agents/qa.md](.claude/agents/qa.md) |

Luật chung cho mọi agent: [CLAUDE.md](CLAUDE.md).

## Làm việc

Mở Claude Code tại thư mục repo, rồi:

| Lệnh | Việc |
|---|---|
| `/epic E07 Đơn hàng` | PM viết brief + story, trình duyệt |
| `/design-review E07` | Soát thiết kế trước khi trình duyệt |
| `/implement E07-S03` | Dev làm story tới khi mở PR |
| `/verify 12` | QA nghiệm thu PR số 12 |

## Git

- `main` luôn chạy được, chỉ vào qua PR. Agent không được merge hay push lên `main` (chặn trong [.claude/settings.json](.claude/settings.json)).
- Mỗi story một nhánh `e07/s03-ten-ngan`.
- Người dùng merge sau khi QA báo PASS.

## Cấu trúc

```
docs/product/        PM: vision, roadmap, non-goals, quyết định, epic
docs/design/         UI/UX: nguyên tắc, component, luồng, màn hình, chữ
docs/architecture/   Tech Lead: tổng quan, ADR, chuẩn manifest
docs/research/       Tài liệu brainstorm và prototype ban đầu
apps/                api, workers, agent, admin, storefront
packages/            platform, modules, kits, connectors, ui, sdk
tests/               e2e, contract, evals (QA)
infra/               môi trường dev, hạ tầng
```

Kiến trúc: [docs/architecture/overview.md](docs/architecture/overview.md). Kế hoạch và roadmap ban đầu: [docs/research/ke-hoach-xay-dung.md](docs/research/ke-hoach-xay-dung.md).
