# Kitbase

SaaS cho doanh nghiệp nhỏ ở Việt Nam: chủ doanh nghiệp chat với agent, agent thao tác trên dữ liệu có cấu trúc, admin và website tự sinh từ dữ liệu, App Kit đóng gói kinh nghiệm theo ngành.

> Trạng thái: **đang xây lõi nền tảng** (PDR-004). Đang ở bước spec của C01; chưa có code sản phẩm.

## Đội xây dựng

Repo dùng 5 vai trò (8 cấu hình agent) trên Claude Code hoặc Codex, người dùng là product owner duyệt từng bước: spec, UI demo, test trên máy, merge, release. Quy trình: [CLAUDE.md](CLAUDE.md) mục "Quy trình một epic".

| Agent | Claude · effort | Codex · effort | Vai trò | Quy tắc |
|---|---|---|---|---|
| `pm` | Opus · high | GPT-6.1 Sol · high | Spec, epic, story, roadmap, quyết định phạm vi | [.claude/agents/pm.md](.claude/agents/pm.md) |
| `ux` | Opus · medium | GPT-6.1 Sol · medium | Luồng, màn hình, token, chữ | [.claude/agents/ux.md](.claude/agents/ux.md) |
| `ux-lite` | Sonnet · medium | GPT-6 Luna · medium | Chỉnh theo mẫu đã duyệt | [.claude/agents/ux-lite.md](.claude/agents/ux-lite.md) |
| `tech-lead` | Opus · high | GPT-6.1 Sol · high | Quyết định kiến trúc mới, ADR khi cần | [.claude/agents/tech-lead.md](.claude/agents/tech-lead.md) |
| `dev` | Opus · high | GPT-6.1 Sol · high | Story core, code, test, PR | [.claude/agents/dev.md](.claude/agents/dev.md) |
| `dev-lite` | Sonnet · medium | GPT-6 Luna · medium | Story routine theo khuôn có sẵn | [.claude/agents/dev-lite.md](.claude/agents/dev-lite.md) |
| `qa` | Sonnet · high (Opus cho bảo mật/tiền) | GPT-6.1 Sol · high | Nghiệm thu core, e2e, eval, review | [.claude/agents/qa.md](.claude/agents/qa.md) |
| `qa-lite` | Sonnet · medium | GPT-6 Luna · medium | Nghiệm thu routine; tái sử dụng CI đủ trên đúng SHA | [.claude/agents/qa-lite.md](.claude/agents/qa-lite.md) |

Quyết định kiến trúc đặc biệt khó có thể được người dùng chọn Astra/effort cao cho phiên riêng. Bảng trên là cấu hình mặc định, không khẳng định hai hãng có năng lực tương đương.

Luật chung cho mọi agent: [CLAUDE.md](CLAUDE.md).

## Làm việc

Mở Claude Code tại thư mục repo, rồi:

| Lệnh | Việc |
|---|---|
| `/epic C02 Module và kit` | PM viết brief + story, trình duyệt |
| `/design-review C01` | Soát thiết kế trước khi trình duyệt |
| `/implement C01-S03` | Dev làm story tới khi mở PR |
| `/verify 12` | QA nghiệm thu PR số 12 |

### Làm việc với Codex

Mở repo bằng Codex và bắt đầu phiên mới để nạp [AGENTS.md](AGENTS.md) cùng các [agent TOML](.codex/agents/). Cấu hình theo [tài liệu custom agent OpenAI](https://learn.chatgpt.com/docs/agent-configuration/subagents). Claude tiếp tục dùng cấu hình `.claude/` hiện có.

Để tiết kiệm, chat chính chỉ điều phối có thể chọn **GPT-6 Luna · low** khi mở phiên mới. Dùng `dev-lite`/`qa-lite` cho routine; auth, phiên, phân quyền/RLS, tiền, dữ liệu khách hoặc migration khó đảo ngược dùng vai core. Model trong TOML không đổi model chat chính hoặc agent đã chạy; mở phiên/agent mới để nạp cấu hình mới.

Trong Codex, yêu cầu bằng lời và gọi rõ agent, ví dụ:

- "Dùng agent pm viết spec C03 theo workflow epic."
- "Dùng agent ux soát thiết kế C01 theo workflow design-review."
- "Dùng agent dev làm C01-S00, issue #13, theo workflow implement."
- "Dùng agent qa nghiệm thu PR #<số> theo workflow verify."
- "Dùng agent dev-lite làm story routine, sau đó qa-lite nghiệm thu; gặp rủi ro core thì bàn giao vai core."

Các workflow `.claude/skills/` được Codex đọc như tài liệu quy trình; slash command Claude không tự đăng ký trong Codex. Model trong TOML áp dụng cho agent được gọi, không tự đổi model của chat chính. Nếu phiên Codex chưa nhận custom agent hoặc không có model được cấu hình, báo rõ; có thể mở chat mới, chọn model/effort trong bảng và yêu cầu đọc file vai tương ứng, không âm thầm đổi model.

Hook và quyền trong `.claude/settings.json` chỉ chạy ở Claude. Codex tuân thủ hướng dẫn vùng ghi, bí mật và merge trong `AGENTS.md`, nhưng chưa có cơ chế chặn file theo vai tương đương hook Claude. Hai công cụ dùng chung issue/PR; nếu chạy đồng thời phải dùng worktree riêng.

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

## Quy trình gọn và script

Story thông thường: phạm vi/mẫu/ADR đã duyệt → Dev → QA → người dùng test và cho phép merge. UX chỉ tham gia thiết kế mới; Tech Lead chỉ tham gia quyết định kiến trúc mới. Dev viết cả test tính năng; QA review độc lập và bổ sung ca thiếu. CI đủ trên đúng SHA được tái sử dụng, không chạy trùng toàn bộ local.

Script hiện có trước đợt tối ưu: `.claude/hooks/*.sh` kiểm quyền ghi và `docs/design/tools/build_screen.py` dựng demo; chưa có wrapper GitHub. Script mới và cách dùng: [scripts/README.md](scripts/README.md). Chúng không tự tạo issue, gửi comment, push hay merge.

Thử quy trình trên 3–5 story, ghi thời gian tới PASS, số vòng sửa và token nếu công cụ cung cấp; không suy diễn token từ số lệnh.
