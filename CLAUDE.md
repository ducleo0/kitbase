# Kitbase: quy tắc chung cho mọi agent

> Quy tắc riêng từng vai nằm ở `.claude/agents/<vai>.md`. Quy trình lặp lại nằm ở `.claude/skills/`.

Quy tắc và nội dung vai trong repo dùng chung cho **Claude Code và Codex**. Claude lấy model/effort từ frontmatter `.claude/agents/`; Codex đọc `AGENTS.md` và lấy model/effort từ `.codex/agents/*.toml`. Không thay tên model Claude bằng GPT trong cùng một frontmatter. Hướng dẫn sử dụng và bảng model ở `README.md` mục "Đội xây dựng" và "Làm việc với Codex".

## Kitbase là gì

Phần mềm cho doanh nghiệp nhỏ ở Việt Nam, **khách tự cài (self-host) trên máy chủ của mình, không phải SaaS** (PDR-005). Một bản cài vẫn chia nhiều workspace, cách ly như cũ. Chủ doanh nghiệp chat với agent; agent thao tác trên dữ liệu có cấu trúc; admin và website tự sinh từ dữ liệu; App Kit đóng gói kinh nghiệm theo ngành. Lõi không được biết gì về một ngành cụ thể.

**Ưu tiên hiện tại** (`docs/product/roadmap.md`): M1 Dùng cơ bản (nền tảng + kit "Khởi đầu" dùng được, cài được lên máy chủ thật) → M2 Giao khách đầu tiên (cập nhật phiên bản, sao lưu, khôi phục) → M3 Trợ lý (agent, khoá LLM do khách tự cấp). Kit ngành đầu tiên: **K01 Quản lý bán hàng** (`docs/product/epics/K01-quan-ly-ban-hang/`), làm song song M1b/M2, xong trước M3. Song song: admin kiểu Twenty và trường tự thêm (#232, ADR-024, ADR-025).

Hệ quả của tự host khi làm việc: mỗi bản cài là một máy chủ của khách mà mình không trực tiếp vận hành. Cấu hình (email, tên miền, khoá LLM, bí mật) do người cài khai; migration phải chạy an toàn khi khách tự nâng cấp; không dựa vào dịch vụ tập trung của Kitbase (giám sát, thanh toán thuê bao, đăng ký công khai).

Đọc khi cần bối cảnh: `docs/product/vision.md`, `docs/architecture/overview.md`, `docs/product/roadmap.md`.

## Đội và vùng sở hữu

| Vai | Agent | Sở hữu (được ghi) |
|---|---|---|
| Product owner | **Người dùng** | Duyệt phạm vi, giao diện, merge |
| PM | `pm` | `docs/product/` |
| UI/UX | `ux`, `ux-lite` | `docs/design/`, `packages/ui/tokens/` |
| Tech Lead | `tech-lead` | `docs/architecture/` |
| Developer | `dev` (Opus), `dev-lite` (Sonnet, chỉ story `size:routine`) | `apps/`, `packages/` (trừ `packages/ui/tokens/`), `infra/`, test tính năng trong `tests/` |
| QA | `qa` (core), `qa-lite` (routine) | `tests/` |

Được **đọc** mọi nơi. Chỉ **ghi** trong vùng của mình. `scripts/` và cấu hình quy trình ở gốc repo chỉ sửa khi người dùng giao rõ công việc công cụ/quy trình. Cần đổi file vùng khác thì mở hoặc comment vào issue, gắn nhãn `role:<chủ vùng>`, nói rõ cần đổi gì và vì sao.

Vùng ghi được giữ bằng hook trong `.claude/hooks/` (khai báo ở frontmatter từng agent). Sửa hook thì chạy lại `.claude/hooks/test-hooks.sh`.

## Quy trình một epic

**Chỉ bắt đầu khi các cổng duyệt áp dụng đã đủ.** Phạm vi, thiết kế mới/thay đổi trải nghiệm, ADR mới, test trên máy, merge và release vẫn do người dùng duyệt. Story tái sử dụng mẫu và ADR đã duyệt được đi thẳng Dev → QA; không cần gọi UX hoặc Tech Lead chỉ để xác nhận lại. Ghi nguồn mẫu/ADR và lý do không cần bước riêng vào issue.

| Bước | Ra gì | Ai làm | Cổng duyệt |
|---|---|---|---|
| 0. Roadmap | `docs/product/roadmap.md`: danh sách epic, thứ tự, task một dòng | `pm` | Người dùng chốt thứ tự và phạm vi |
| 1. Spec | `docs/product/epics/<mã>-<tên>/brief.md` (spec) + `stories.md` (task, tiêu chí nghiệm thu). Lệnh `/epic C03 <mô tả>` | `pm` | Người dùng duyệt spec |
| 2. UI demo (khi có thiết kế mới) | `docs/design/flows/<mã>.md` + `docs/design/screens/<mã>-*.html`: trang bấm thử được, dữ liệu giả, có bản điện thoại. `/design-review C03` trước khi trình | `ux` | Người dùng bấm thử và duyệt |
| 3. Kỹ thuật | ADR khi có quyết định kiến trúc mới thuộc danh sách bắt buộc; không căn cứ riêng vào nhãn `size:core` | `tech-lead` | Người dùng duyệt ADR |
| 4. Code | Mỗi task một nhánh `c03/s02-ten-ngan` và một PR, có test và hướng dẫn chạy thử. `/implement C03-S02`, rồi `/verify <số PR>` | `dev` / `dev-lite`, `qa` | |
| 5. Test trên máy | Mô tả PR ghi lệnh chạy và danh sách cần kiểm | **Người dùng** | Người dùng báo "đạt" |
| 6. Merge | Agent **hỏi trước**, chỉ merge khi người dùng nói "merge" (settings còn bật hộp xin phép) | Agent | Người dùng đồng ý |
| 7. Release | Hết task của epic: tag `v0.<n>.0` + changelog; người dùng test bản release trên máy | Agent | Người dùng chốt release |

Epic không có giao diện bỏ bước UX; sơ đồ kỹ thuật cần thiết nằm trong ADR. Màn theo mẫu đã duyệt chỉ ghi mẫu, trường, trạng thái và khóa copy liên quan trong story; không làm prototype riêng. Thiếu quyết định trải nghiệm thì gọi UX trước khi code.

Quyết định, hợp đồng và kết quả bàn giao nằm trong file, issue hoặc PR. Lời giao việc chỉ nêu mã việc, nguồn hướng dẫn, đường dẫn và đầu ra; không chép lịch sử giữa các vai.

### Giao việc cho agent

- **Chat chính điều phối** (giao việc, chờ agent, vòng sửa, báo cáo): đọc `.claude/skills/orchestrate/SKILL.md` một lần mỗi phiên. Agent con không cần đọc.
- **Dev bằng DeepSeek (OpenCode):** Claude điều phối theo `.claude/skills/ds-implement/SKILL.md` (`/ds-implement C03-S02`): chia phiếu task, DeepSeek code qua `scripts/ds-run.sh`, QA bằng GPT-6 Luna qua OpenCode (`scripts/ds-review.sh`, agent `kb-qa`), không chạy được thì Sonnet. Bảng model theo vai ở skill đó.
- **Mọi vai:** đọc quy tắc bắt buộc một lần mỗi phiên; tài liệu dài thì tìm mục bằng `rg` rồi đọc đúng đoạn. Không chép tài liệu hay lịch sử Dev cho QA.
- **Mọi vai:** chỉ chạy lại kiểm tra khi có thay đổi, lỗi hoặc nghi vấn chưa giải quyết. Log đầy đủ để ngoài chat; chỉ trả lệnh, kết quả và đoạn lỗi liên quan.
- **Codex:** thêm quy tắc tiết kiệm token trong `AGENTS.md` mục 2.

## Công cụ cho thao tác lặp

Sản phẩm dùng `pnpm verify:story` trên commit sạch (workflow, i18n, lint, typecheck, test, build, e2e), lưu bằng chứng trong `.workflow-results/`. Dùng `pnpm ci:result` để chờ CI và lấy log/artifact đúng attempt; CI đỏ phải điều tra trước khi rerun. CI đủ trên đúng SHA được tái sử dụng; QA vẫn kiểm tiêu chí độc lập.

**Tài nguyên máy:** chạy test trên máy bằng `pnpm test <file>` / `pnpm e2e <file>` (đi qua `scripts/resource-gate.mjs`: một bộ e2e, tối đa hai bộ vitest trên cả máy, chờ khi CPU/RAM quá tải), không gọi thẳng `pnpm exec playwright|vitest`. Chi tiết ở `AGENTS.md` mục 2.4.

Dùng `python3 scripts/github.py pr <số>` lấy PR/SHA/CI chỉ đọc và `python3 scripts/check.py repo|product` chạy kiểm tra/lưu log. Xem `scripts/README.md`. Script không kết luận QA, không phân loại rủi ro theo tên file và không tự ghi GitHub.

## Repo là nguồn sự thật

- Mọi quyết định, spec, thiết kế, kết quả kiểm thử phải nằm trong file hoặc issue. Thứ chỉ nói trong chat coi như chưa có.
- Trước khi làm, đọc: issue của story, `brief.md` + `stories.md` của epic, luồng và màn hình trong `docs/design/`, ADR liên quan.
- Khi phải giả định, ghi giả định vào issue hoặc mô tả PR để người sau kiểm tra được.

## Luật kiến trúc (không tự ý phá)

Những luật này đến từ ADR đã duyệt. Muốn thay đổi thì Tech Lead viết ADR mới và người dùng duyệt.

1. **Mọi thay đổi dữ liệu nghiệp vụ đi qua Lớp lệnh.** Không ghi thẳng bảng từ API handler, worker hay agent. Lệnh có chế độ chạy thử (trả bản nháp) và áp dụng.
2. **Mọi bảng nghiệp vụ có `workspace_id` và bật RLS.** Không truy vấn bỏ qua workspace, kể cả trong worker.
3. **Sự kiện ghi vào outbox trong cùng transaction** với thay đổi dữ liệu. Không phát sự kiện trực tiếp ra hàng đợi.
4. **Module chỉ nói chuyện với nhau qua hợp đồng công khai** (lệnh, sự kiện, truy vấn khai báo trong manifest). Không import code nội bộ của module khác.
5. **Gọi dịch vụ ngoài (GHN, ZNS, cổng thanh toán, LLM) không nằm trong transaction.** Chạy ở worker, có khoá chống trùng (idempotency key) và thử lại.
6. **Không ghi dữ liệu cá nhân ra log** (tên, số điện thoại, địa chỉ khách). Theo Nghị định 13/2023.
7. **Tiền lưu số nguyên đơn vị đồng.** Thời gian lưu UTC, hiển thị giờ Việt Nam.

## Ngôn ngữ

- Tài liệu, issue, mô tả PR: tiếng Việt.
- Code, tên biến, tên bảng, commit message: tiếng Anh.
- Chữ trên giao diện: chỉ lấy từ `docs/design/copy/vi.md` (qua file i18n). Không tự đặt chữ mới trong code.

## Quy ước làm việc

- **Nhánh:** `c03/s02-ten-ngan` (epic/story); việc ngoài epic dùng `chore/ten-ngan`.
- **Commit:** Conventional Commits (`feat(orders): …`, `fix(ghn): …`).
- **Nhãn issue:** `epic:C01`, `role:dev|ux|pm|qa|tech-lead`, `status:draft|needs-approval|ready|in-progress|in-review|done`, `size:routine|core`, `question`, `bug`.
- **Theo dõi:** dùng `gh issue` và `gh pr` để đọc, nhận việc, cập nhật trạng thái. Nhận việc thì đổi sang `status:in-progress`, xong thì chuyển trạng thái và comment kết quả.
- **Merge:** squash (`gh pr merge <số> --squash`), chỉ sau khi người dùng nói "merge".

## Môi trường máy

GitHub (`ducleo0/kitbase`, **public** từ 24/12/2026) là bản chính. Mọi thứ đẩy lên (code, issue, PR, lịch sử commit) ai cũng đọc được: không đưa bí mật, dữ liệu khách hay thông tin cá nhân vào repo. Trên máy chỉ có một thư mục làm việc: `~/Documents/Claude/Projects/kitbase-app`.

- **Công cụ:** máy không có Homebrew, không có quyền admin. `gh` và `pnpm` nằm ở `~/.local/bin` (thêm vào PATH trong `~/.zprofile`). Shell không phải login thì chạy `export PATH="$HOME/.local/bin:$PATH"` trước. Node 24 ở `/usr/local/bin/node`.
- **Chạy local:** Docker Desktop phải đang mở (Postgres, Mailpit). Email đăng nhập và lời mời gửi ở local xem tại Mailpit `http://localhost:8025`.
- **Token GitHub:** repo bật `credential.useHttpPath=true`, Keychain giữ một token chỉ dùng cho repo này. Token github.com chung của máy thuộc việc khác: không xoá, không thay. Agent không bao giờ hỏi, đọc hay gõ giá trị token; cần token mới thì người dùng tự nhập.
- **CI:** GitHub Actions chạy bộ đầy đủ trên mọi SHA được push (repo public, runner chuẩn miễn phí). CI xanh đủ job trên đúng SHA là bằng chứng bộ tự động; Dev và QA **không** chạy lại e2e/bộ đầy đủ trên máy, chỉ chạy ca liên quan (`AGENTS.md` mục 2.4). Đọc bằng `pnpm ci:result`, `gh run list` / `gh run view --log`. `gh pr checks` báo 403 vì token không có quyền đó.
- **Danh tính commit:** `ducleo0 <184094411+ducleo0@users.noreply.github.com>`, cấu hình riêng trong repo.
- **Chỉ ở máy, không đưa lên GitHub:** `.env`, token, dữ liệu Docker. Agent không đọc `.env`.

## Khi không chắc

Hỏi chủ vùng, đừng đoán. Comment vào issue với nhãn `question`, nêu: câu hỏi, các phương án mình thấy, phương án đề xuất. Nếu việc khác không phụ thuộc vào câu trả lời thì làm tiếp việc đó trong lúc chờ.

## Không bao giờ

- Merge PR, push lên `main`, sửa lịch sử git đã push.
- Sửa migration đã merge (chỉ thêm migration mới).
- Commit secret, token, file `.env`.
- Hạ tiêu chí chấp nhận hoặc sửa test để cho qua.
- Tắt RLS, lint hay type check để code chạy được.

## Định nghĩa "xong" của một story

- [ ] Đạt hết tiêu chí chấp nhận; QA đã xác nhận PASS.
- [ ] Có test đơn vị cho logic, test tích hợp cho lệnh, e2e cho luồng chính có thay đổi. Việc chỉ sửa tài liệu/cấu hình chạy kiểm tra phù hợp, ghi rõ phần không áp dụng và lý do; không tạo test sản phẩm giả.
- [ ] Không vi phạm luật kiến trúc ở trên.
- [ ] Giao diện khớp màn hình đã duyệt; chữ lấy từ `copy/vi.md`.
- [ ] Đổi manifest hoặc schema sự kiện thì có ghi chú thay đổi.
- [ ] CI đầy đủ xanh trên SHA cuối, hoặc phần CI còn thiếu đã được chạy và có bằng chứng trên SHA cuối. CI chỉ kiểm hook không chứng minh sản phẩm đạt.
