# Kitbase: kế hoạch xây dựng với đội agent

> Trạng thái: **đề xuất để bàn**, viết ngày 22/10/2026.
> Dựa trên: [kien-truc-nen-tang.md](kien-truc-nen-tang.md), [kien-truc-he-thong.md](kien-truc-he-thong.md) (bản có sơ đồ: [link](https://claude.ai/artifact/UywHW7JtRbh5ArgQUNsUNs)) và prototype v4.

---

## 1. Nguyên tắc vận hành đội agent

1. **Bạn là người duyệt cuối (product owner).** Agent đề xuất và làm, bạn chốt ở các cổng duyệt. Không agent nào tự merge vào nhánh chính.
2. **Repo là nguồn sự thật, không phải đoạn chat.** Spec, thiết kế, quyết định, kết quả kiểm thử đều là file trong repo. Agent sau đọc file của agent trước, không cần đọc lại hội thoại.
3. **Mỗi agent có một vùng file riêng.** Ví dụ PM không sửa code, Dev không tự đổi phạm vi sản phẩm. Muốn đổi thì mở yêu cầu ngược lại cho người sở hữu vùng đó.
4. **Người viết code không tự nghiệm thu.** Dev viết code và test đơn vị; QA (ngữ cảnh mới, không thấy quá trình Dev làm) kiểm tra theo tiêu chí chấp nhận.
5. **Làm theo lát dọc (vertical slice).** Mỗi story chạy được từ database tới màn hình, không làm hết backend rồi mới tới giao diện.

---

## 2. Đội agent

Bạn yêu cầu 3 vai: **PM, UI/UX, Developer**. Mình đề xuất thêm 2 vai nhỏ vì chúng giải quyết hai rủi ro lớn nhất của đội toàn agent: kiến trúc trôi dạt và tự kiểm thử thiếu khách quan.

| Agent | Bắt buộc? | Làm gì | Không được làm | Viết vào |
|---|---|---|---|---|
| **PM** | Có | Tầm nhìn, chia epic, viết story + tiêu chí chấp nhận, roadmap, danh sách **không làm**, nhật ký quyết định sản phẩm, ưu tiên backlog | Viết code, chốt giao diện, chọn công nghệ | `docs/product/` |
| **UI/UX** | Có | Nguyên tắc thiết kế, design token, đặc tả component, luồng màn hình, prototype HTML từng màn, chữ trên giao diện (tiếng Việt), kiểm tra truy cập | Đổi phạm vi story, viết code sản phẩm | `docs/design/`, `packages/ui/tokens/` |
| **Developer** | Có | Hiện thực story, test đơn vị và tích hợp, migration, mở pull request | Đổi tiêu chí chấp nhận, sửa test của QA để cho qua | `apps/`, `packages/`, `infra/` |
| **Tech Lead** | Nên có | Ranh giới module, ADR (quyết định kiến trúc), chia story thành task kỹ thuật, review thiết kế hệ thống | Viết tính năng | `docs/architecture/` |
| **QA / Reviewer** | Nên có | Kiểm tra theo tiêu chí chấp nhận, test e2e (Playwright), eval cho agent sản phẩm, review code, báo lỗi | Sửa code sản phẩm | `tests/`, comment trên PR |

**Đã chốt (22/10): dùng đủ 5 vai.**

### Vòng làm việc của một epic

```
 PM viết brief + story ──► [BẠN DUYỆT phạm vi]
        │
        ▼
 UI/UX: luồng + màn hình + chữ ──► [BẠN DUYỆT giao diện]
        │
        ▼
 Tech Lead: ADR nếu cần + chia task kỹ thuật
        │
        ▼
 Developer: làm từng story trên nhánh riêng, test đơn vị, mở PR
        │
        ▼
 QA: kiểm theo tiêu chí chấp nhận + e2e + review ──► lỗi thì quay lại Developer
        │
        ▼
 [BẠN DUYỆT + merge] ──► PM cập nhật roadmap, ghi bài học
```

**3 cổng duyệt của bạn:** phạm vi (sau PM), giao diện (sau UI/UX), merge (sau QA). Các bước còn lại agent tự chuyển cho nhau qua file và GitHub Issues.

### Định nghĩa "xong" của một story

- [ ] Đạt hết tiêu chí chấp nhận trong `stories.md`, QA đã xác nhận.
- [ ] Có test đơn vị cho logic, e2e cho luồng chính.
- [ ] Mọi thay đổi dữ liệu đi qua Lớp lệnh (không ghi thẳng database).
- [ ] Giao diện khớp màn hình đã duyệt; chữ tiếng Việt lấy từ `docs/design/copy/`.
- [ ] Có nhật ký thay đổi nếu đụng manifest module hoặc schema sự kiện.
- [ ] CI xanh.

---

## 3. Model cho từng agent

Giá tham khảo (Anthropic API, 1 triệu token, vào / ra): **Fable 5.1** $10 / $50 · **Opus 5.5** $4 / $20 · **Sonnet 5.5** $2 / $10 · **Haiku 5.5** $0.10 / $0.50.

| Agent | Model đề xuất | Mức suy luận | Vì sao | Phương án tiết kiệm |
|---|---|---|---|---|
| **PM** | Opus 5.5 | high | Cần phán đoán: cắt phạm vi, đánh đổi, viết tiêu chí chấp nhận chặt. Lượng token không lớn | Không nên hạ; phần này rẻ so với cái giá của spec sai |
| **UI/UX** | Opus 5.5 | high | Opus 5.5 mạnh về đọc ảnh và tạo thiết kế; cần giữ nhất quán hệ thống thiết kế qua nhiều màn | Sonnet 5.5 cho việc lặp lại (thêm màn theo khuôn có sẵn) |
| **Tech Lead** | Opus 5.5, nâng lên **Fable 5.1** cho ADR lõi | xhigh | Quyết định khó đảo ngược: Lớp lệnh, phân tách workspace, outbox, manifest. Fable 5.1 là model mạnh nhất cho suy luận dài | Chỉ dùng Fable cho vài ADR lõi, còn lại Opus |
| **Developer** | Opus 5.5 | high; xhigh cho `packages/platform` | Viết code nhiều bước, nhiều file, cần chạy test và tự sửa | **Sonnet 5.5** (rẻ hơn một nửa) cho story thường: màn CRUD, component UI, connector theo khuôn |
| **QA / Reviewer** | Sonnet 5.5 | high | Đọc code, chạy test, đối chiếu tiêu chí; khối lượng lớn, cần ngữ cảnh mới hơn là model mạnh nhất | Opus 5.5 cho review phần bảo mật, phân quyền, tiền |
| **Việc phụ** (tìm trong code, tóm log, đọc kết quả test dài) | Haiku 5.5 | mặc định | Rẻ hơn Opus 40 lần, đủ cho việc đọc và tóm | — |

**Cách bắt đầu:** để PM, UI/UX, Developer chạy Opus 5.5, QA chạy Sonnet 5.5. Sau 2–3 epic, xem chi phí theo agent rồi mới hạ những chỗ chất lượng vẫn giữ được. Quyết định hạ model là của bạn; bảng trên chỉ đánh dấu chỗ nào hạ ít rủi ro.

> Đây là model cho **đội xây dựng**. Model cho agent **bên trong sản phẩm** Kitbase (agent của chủ shop) là chuyện khác, đã bàn ở tài liệu kiến trúc (cổng LLM, chọn model theo việc, eval từng kit).

### 3.1 Cấu hình trong Claude Code

Mỗi agent là một file `.claude/agents/<tên>.md`. Phần đầu file (frontmatter) khai báo model, mức suy luận và công cụ; phần thân là hướng dẫn vai trò. Đã đối chiếu với tài liệu Claude Code ngày 22/10/2026.

**Bản nháp quy tắc đầy đủ cho từng agent** nằm trong [quy-tac-agent/](quy-tac-agent/): [chung.md](quy-tac-agent/chung.md) (sẽ thành `CLAUDE.md`), [pm.md](quy-tac-agent/pm.md), [ux.md](quy-tac-agent/ux.md), [tech-lead.md](quy-tac-agent/tech-lead.md), [dev.md](quy-tac-agent/dev.md), [qa.md](quy-tac-agent/qa.md). Mỗi file đã có frontmatter, khi dựng repo chỉ cần chép vào `.claude/agents/`.

| Trường | Dùng để | Ghi chú |
|---|---|---|
| `model` | Chọn model | `opus`, `sonnet`, `haiku`, `fable`, hoặc ID đầy đủ như `claude-opus-5-5` nếu muốn ghim phiên bản |
| `effort` | Mức suy luận | `low`, `medium`, `high`, `xhigh`, `max` |
| `tools` / `disallowedTools` | Danh sách công cụ được / không được dùng | Không giới hạn được Bash theo từng lệnh ở đây; muốn chặn lệnh cụ thể (ví dụ `git push`) thì dùng `permissions.deny` trong `.claude/settings.json` |
| `hooks` | Chạy kiểm tra trước khi agent dùng công cụ | Dùng để giữ agent trong vùng file của mình |
| `isolation: worktree` | Mỗi lần chạy làm trên một bản sao repo riêng | Hợp cho Developer khi làm nhiều story song song |
| `memory: project` | Agent nhớ bài học qua các phiên | Hợp cho PM và Tech Lead |

**PM** (`.claude/agents/pm.md`):

```yaml
---
name: pm
description: Product manager của Kitbase. Dùng khi cần viết hoặc sửa brief epic, story, tiêu chí chấp nhận, roadmap, danh sách không làm, quyết định sản phẩm.
model: opus
effort: high
tools: Read, Grep, Glob, Write, Edit, WebSearch, Bash
memory: project
hooks:
  PreToolUse:
    - matcher: "Write|Edit"
      hooks:
        - type: command
          command: ".claude/hooks/only-paths.sh docs/product/"
---
Bạn là PM của Kitbase... (vai trò, quy tắc viết story, mẫu Given/When/Then)
```

**UI/UX** (`ux.md`): `model: opus`, `effort: high`, ghi được vào `docs/design/` và `packages/ui/tokens/`.

**Tech Lead** (`tech-lead.md`): `model: opus`, `effort: xhigh`, `memory: project`, ghi được vào `docs/architecture/`. Với vài ADR lõi, gọi agent này kèm model `fable`.

**Developer** (`dev.md`):

```yaml
---
name: dev
description: Developer của Kitbase. Dùng để hiện thực một story đã duyệt, viết test đơn vị và tích hợp, mở pull request.
model: opus
effort: high
isolation: worktree
tools: Read, Grep, Glob, Write, Edit, Bash
hooks:
  PreToolUse:
    - matcher: "Write|Edit"
      hooks:
        - type: command
          command: ".claude/hooks/block-paths.sh tests/e2e/ tests/evals/ docs/product/"
---
```

Muốn chạy Developer bằng Sonnet cho story thường: tạo thêm `dev-lite.md` với `model: sonnet`, PM gắn nhãn `size:routine` cho story nào được dùng bản này.

**QA** (`qa.md`): `model: sonnet`, `effort: high`, chỉ ghi được vào `tests/`. Không thấy lịch sử làm việc của Developer, chỉ đọc story, diff và kết quả test.

**Luật chung** (`.claude/settings.json`): chặn `git push` lên nhánh chính và `gh pr merge` cho mọi agent, để merge luôn là việc của bạn.

> Hai script `only-paths.sh` / `block-paths.sh` là script nhỏ đọc đường dẫn file từ hook, sai vùng thì trả mã 2 để chặn. Cú pháp `hooks` trong frontmatter cần chạy thử khi dựng repo.

---

## 4. Cấu trúc repo

Monorepo TypeScript, khớp với kiến trúc "modular monolith + 4 khối triển khai".

```
kitbase/
├─ CLAUDE.md                    # luật chung cho mọi agent: nguyên tắc, lệnh hay dùng, định nghĩa "xong"
├─ .claude/
│  ├─ agents/                   # định nghĩa từng agent (model, công cụ, vùng file)
│  │  ├─ pm.md
│  │  ├─ ux.md
│  │  ├─ tech-lead.md
│  │  ├─ dev.md
│  │  └─ qa.md
│  ├─ skills/                   # quy trình lặp lại, gọi bằng /tên
│  │  ├─ epic/                  # /epic: PM tạo brief + story cho một epic
│  │  ├─ design-review/         # /design-review: UI/UX tự soát màn hình theo checklist
│  │  ├─ implement/             # /implement: Dev làm một story từ đầu đến PR
│  │  └─ verify/                # /verify: QA nghiệm thu một PR
│  └─ settings.json             # quyền dùng công cụ cho cả dự án
│
├─ docs/
│  ├─ product/                  # ◄ PM
│  │  ├─ vision.md
│  │  ├─ roadmap.md
│  │  ├─ non-goals.md           # những gì KHÔNG làm, kèm lý do
│  │  ├─ decisions/             # PDR-001-…md: quyết định sản phẩm
│  │  └─ epics/
│  │     └─ E07-don-hang/
│  │        ├─ brief.md         # vấn đề, mục tiêu, ngoài phạm vi, chỉ số
│  │        └─ stories.md       # story + tiêu chí chấp nhận (Given/When/Then)
│  ├─ design/                   # ◄ UI/UX
│  │  ├─ principles.md
│  │  ├─ components/            # đặc tả từng component: trạng thái, biến thể, truy cập
│  │  ├─ flows/                 # luồng màn hình theo epic
│  │  ├─ screens/               # prototype HTML từng màn đã duyệt
│  │  └─ copy/vi.md             # chữ trên giao diện, thuật ngữ thống nhất
│  ├─ architecture/             # ◄ Tech Lead
│  │  ├─ overview.md            # chép từ kien-truc-he-thong.md
│  │  ├─ adr/                   # ADR-001-lop-lenh.md …
│  │  └─ module-manifest.md     # chuẩn manifest module/kit
│  └─ research/                 # tài liệu brainstorm hiện tại + prototype
│
├─ apps/                        # ◄ Developer
│  ├─ api/                      # Core API (modular monolith)
│  ├─ workers/                  # outbox, luật nền, connector, ảnh, kiểm tra web
│  ├─ agent/                    # agent service + cổng LLM
│  ├─ admin/                    # admin web
│  └─ storefront/               # website bán hàng
├─ packages/
│  ├─ platform/                 # lõi: command, query, events, rules, logic, registry, tenancy
│  ├─ modules/                  # mỗi module một thư mục, có manifest
│  │  ├─ catalog/  orders/  shipping/  promotions/  storefront-sections/
│  │  └─ crm/  tasks/           # sau MVP
│  ├─ kits/retail/              # kit Bán lẻ: chọn module + cấu hình + luật mẫu + dữ liệu mẫu
│  ├─ connectors/ghn/  vietqr/  zns/
│  ├─ ui/                       # thư viện component; tokens/ do UI/UX sở hữu
│  └─ sdk/                      # kiểu dữ liệu cho người viết module
├─ tests/                       # ◄ QA
│  ├─ e2e/                      # Playwright theo luồng chính
│  ├─ contract/                 # schema lệnh, sự kiện giữa các module
│  └─ evals/                    # eval cho agent sản phẩm theo từng kit
├─ infra/                       # docker-compose cho môi trường dev (Postgres, Redis), sau là IaC
└─ .github/
   ├─ workflows/                # CI: lint, test, e2e, eval
   ├─ ISSUE_TEMPLATE/story.md
   └─ CODEOWNERS                # ghi rõ vùng của từng agent để review đúng người
```

**Theo dõi công việc:** GitHub Issues + Projects. Mỗi story là một issue có nhãn `epic:E07`, `role:dev`, `status:…`. Agent dùng `gh` để đọc, nhận việc và cập nhật trạng thái. Bạn xem toàn cảnh trên board.

### Git và GitHub

**Đã chốt (22/10): repo private trên GitHub**, code và chạy thử vẫn ở máy. GitHub là nơi lưu, review, chạy CI và theo dõi issue.

| Việc | Cách làm |
|---|---|
| Nhánh `main` | Luôn chạy được. Chỉ vào qua PR, CI phải xanh, cấm force push và cấm xoá, merge kiểu squash |
| Mỗi story | Một nhánh `e07/s03-ten-ngan`. Dev chạy trong worktree riêng nên nhiều story làm song song không đè nhau |
| Review | Dev mở PR → QA comment báo cáo PASS/FAIL → bạn bấm merge trên GitHub |
| Chặn agent tự merge | `.claude/settings.json` cấm `gh pr merge`, `git push` lên `main`, `git push --force` cho mọi agent |
| Triển khai | Sau này: `main` tự lên môi trường staging; production lên bằng tag phát hành, bạn bấm tay |

Mẫu luật cấm trong `.claude/settings.json` (cần chạy thử khi dựng repo):

```json
{
  "permissions": {
    "deny": [
      "Bash(gh pr merge *)",
      "Bash(git push origin main*)",
      "Bash(git push * --force*)",
      "Bash(git push --force*)"
    ]
  }
}
```

Hai lưu ý:

- **Bảo vệ nhánh trên repo private cần gói GitHub Pro** (hoặc Team). Gói Free chỉ bảo vệ nhánh cho repo public. Không có Pro thì `main` chỉ được giữ bằng luật cấm ở trên, vẫn dùng được nhưng không chắc chắn bằng.
- **Agent dùng tài khoản GitHub của bạn** thì GitHub không cho bạn tự approve PR của chính mình, nên không bật "bắt buộc approve". Muốn có bước approve thật: tạo một tài khoản bot (hoặc GitHub App) cho agent, rồi bật bắt buộc 1 approve từ bạn.

**Chuyển tài liệu brainstorm hiện tại vào repo:** `kien-truc-*.md` sang `docs/architecture/`, prototype và demo F&B sang `docs/research/`.

---

## 5. Roadmap

Thời gian dưới đây là **ước lượng thô**, giả định đội agent làm song song và bạn duyệt trong ngày. Tốc độ thật phụ thuộc chủ yếu vào thời gian duyệt của bạn và số lỗi phải quay vòng.

### Giai đoạn 0: Nền móng (1–2 tuần)

| Agent | Đầu ra |
|---|---|
| PM | `vision.md`, PRD MVP, `non-goals.md`, danh sách epic có ưu tiên, kịch bản phỏng vấn 5–10 shop |
| UI/UX | Nguyên tắc thiết kế, token (màu, chữ, khoảng cách), 10 component lõi, khung admin |
| Tech Lead | ADR: Lớp lệnh, phân tách workspace (RLS), outbox, chuẩn manifest, chọn stack |
| Developer | Monorepo, CI, Postgres + migration, đăng nhập, workspace |
| QA | Khung Playwright, khung contract test, CI chạy e2e |
| **Bạn** | Phỏng vấn shop thật (agent soạn kịch bản, bạn đi gặp) |

**Xong khi:** đăng nhập được, tạo được workspace, CI xanh, các ADR lõi đã duyệt.

### Giai đoạn 1: Lõi nền tảng (3–4 tuần)

- **E02 Registry & manifest:** nạp module từ manifest, cài/gỡ, migration.
- **E03 Lớp lệnh:** chạy thử / áp dụng, bản nháp, nhật ký, hoàn tác bằng lệnh đảo ngược, outbox.
- **E04 Admin tự sinh:** bảng, form, kanban từ manifest; thời gian thực qua SSE.
- **E05 Agent v0:** chat, công cụ đọc, đề xuất thành bản nháp, duyệt; cổng LLM với một nhà cung cấp.

**Xong khi:** một module mẫu cài vào workspace; agent đề xuất sửa dữ liệu, bạn duyệt, hoàn tác được; mọi thay đổi có nhật ký.

### Giai đoạn 2: Kit Bán lẻ (4 tuần)

- **E06 Danh mục & biến thể**
- **E07 Đơn hàng & máy trạng thái** (màn kanban làm tay)
- **E08 Khuyến mãi & tính giá** (sandbox)
- **E09 Website:** section, token, design linter, publish có phiên bản, CDN
- **E14 Onboarding:** chat "bạn kinh doanh gì?" để cài kit Bán lẻ

**Xong khi:** từ workspace trống, chat để dựng shop; khách đặt được đơn trên website; giá trên web khớp giá trong đơn.

### Giai đoạn 3: Kết nối & tự động hoá (3 tuần)

- **E10 GHN:** tạo vận đơn, webhook (chữ ký, chống trùng, inbox), bảng quy đổi. Test với môi trường thử của GHN.
- **E11 VietQR/PayOS:** nhận tiền về, đánh dấu đã thanh toán, đối soát COD.
- **E12 Zalo ZNS:** báo trạng thái đơn.
- **E13 Luật tự động:** bộ máy luật, luật mẫu của kit, chạy thử 7 ngày, chặn vòng lặp.

**Xong khi:** một đơn đi trọn vòng: đặt → thanh toán hoặc COD → vận đơn GHN → giao → ZNS → luật chạy, tất cả có nhật ký.

### Giai đoạn 4: Pilot (2–3 tuần)

- **E15 Vận hành:** đo lượng dùng (token, ZNS), giới hạn theo gói, theo dõi hệ thống, sao lưu.
- Bộ eval cho agent kit Bán lẻ (khoảng 50 câu yêu cầu mẫu), chạy trong CI.
- Đưa 5–10 shop thật vào dùng; PM tổng hợp phản hồi thành backlog.

**Xong khi:** các shop pilot dùng hằng ngày được 2 tuần; đo được agent giúp được việc gì nhiều nhất.

### Sau pilot (ưu tiên theo phản hồi)

Module CRM-lite → module Công việc → kênh Zalo Mini App → kit Quán ăn (section "Nguyên liệu thành món") → mở SDK module cho đối tác.

**Tổng đến hết pilot: khoảng 13–17 tuần.**

---

## 6. Rủi ro riêng của đội toàn agent

| Rủi ro | Cách giảm |
|---|---|
| Kiến trúc trôi dạt qua nhiều story | ADR bắt buộc cho thay đổi lõi; Tech Lead review mọi PR đụng `packages/platform` |
| Dev sửa test cho qua | QA sở hữu `tests/`; CODEOWNERS chặn Dev sửa test e2e |
| Spec mơ hồ, agent tự đoán | Story phải có tiêu chí Given/When/Then; Dev được phép trả story về PM kèm câu hỏi |
| Giao diện thiếu nhất quán | Chỉ dùng token và component trong `packages/ui`; UI/UX chạy `/design-review` trước khi bạn duyệt |
| Chi phí model tăng không kiểm soát | Theo dõi chi phí theo agent mỗi tuần; hạ model ở những vai đã có số liệu chất lượng |
| Bạn thành nút thắt duyệt | Gom duyệt theo epic, không theo từng story; chỉ 3 cổng duyệt |
| Agent làm việc ngoài vùng của mình | Giới hạn công cụ và vùng file trong định nghĩa agent; hook chặn ghi ngoài vùng |

---

## 7. Bước tiếp theo

1. Cài GitHub CLI và đăng nhập (`brew install gh`, `gh auth login`); quyết định có mua GitHub Pro để bảo vệ nhánh không.
2. Tạo repo `kitbase` theo cấu trúc mục 4: `CLAUDE.md`, 5 file agent, 4 skill, luật cấm, hook, template issue, CI rỗng; tạo repo private trên GitHub và đẩy lên.
3. Chạy PM cho Giai đoạn 0: viết `vision.md`, PRD MVP, danh sách epic.
