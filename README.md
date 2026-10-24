# Kitbase

SaaS cho doanh nghiệp nhỏ ở Việt Nam: chủ doanh nghiệp chat với agent, agent thao tác trên dữ liệu có cấu trúc, admin và website tự sinh từ dữ liệu, App Kit đóng gói kinh nghiệm theo ngành.

> Trạng thái: **đang xây lõi nền tảng** (PDR-004). Đang ở bước spec của C01; chưa có code sản phẩm.

## Đội xây dựng

Repo được xây bởi 5 agent Claude Code, người dùng là product owner duyệt từng bước: spec, UI demo, test trên máy, merge, release. Quy trình: [CLAUDE.md](CLAUDE.md) mục "Quy trình một epic".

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
| `/epic C02 Module và kit` | PM viết brief + story, trình duyệt |
| `/design-review C01` | Soát thiết kế trước khi trình duyệt |
| `/implement C01-S03` | Dev làm story tới khi mở PR |
| `/verify 12` | QA nghiệm thu PR số 12 |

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
