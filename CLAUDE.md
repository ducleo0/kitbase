# Kitbase: quy tắc chung cho mọi agent

> Quy tắc riêng từng vai nằm ở `.claude/agents/<vai>.md`. Quy trình lặp lại nằm ở `.claude/skills/`.

Quy tắc và nội dung vai trong repo dùng chung cho **Claude Code và Codex**. Claude lấy model/effort từ frontmatter `.claude/agents/`; Codex đọc `AGENTS.md` và lấy model/effort từ `.codex/agents/*.toml`. Không thay tên model Claude bằng GPT trong cùng một frontmatter. Hướng dẫn sử dụng và bảng model ở `README.md` mục "Đội xây dựng" và "Làm việc với Codex".

## Kitbase là gì

SaaS cho doanh nghiệp nhỏ ở Việt Nam. Chủ doanh nghiệp chat với agent; agent thao tác trên dữ liệu có cấu trúc; admin và website tự sinh từ dữ liệu; App Kit đóng gói kinh nghiệm theo ngành. **Đang xây lõi nền tảng trước** (epic mã `C`, PDR-004); kit ngành đầu tiên chọn sau. Lõi không được biết gì về một ngành cụ thể.

Đọc khi cần bối cảnh: `docs/product/vision.md`, `docs/architecture/overview.md`, `docs/product/roadmap.md`.

## Đội và vùng sở hữu

| Vai | Agent | Sở hữu (được ghi) |
|---|---|---|
| Product owner | **Người dùng** | Duyệt phạm vi, giao diện, merge |
| PM | `pm` | `docs/product/` |
| UI/UX | `ux` | `docs/design/`, `packages/ui/tokens/` |
| Tech Lead | `tech-lead` | `docs/architecture/` |
| Developer | `dev` (Opus), `dev-lite` (Sonnet, chỉ story `size:routine`) | `apps/`, `packages/` (trừ `packages/ui/tokens/`), `infra/` |
| QA | `qa` (core), `qa-lite` (routine) | `tests/` |

Được **đọc** mọi nơi. Chỉ **ghi** trong vùng của mình. `scripts/` và cấu hình quy trình ở gốc repo chỉ sửa khi người dùng giao rõ công việc công cụ/quy trình; không tự mở rộng vùng ghi của vai sản phẩm. Cần đổi file vùng khác thì mở hoặc comment vào issue, gắn nhãn `role:<chủ vùng>`, nói rõ cần đổi gì và vì sao.

Vùng ghi được giữ bằng hook trong `.claude/hooks/` (khai báo ở frontmatter từng agent). Sửa hook thì chạy lại `.claude/hooks/test-hooks.sh`.

## Quy trình một epic

**Không bước nào bắt đầu khi bước trước chưa được người dùng duyệt bằng lời trong chat hoặc trong issue/PR.** Không tự làm trước "cho nhanh", kể cả code thử.

| Bước | Ra gì | Ai làm | Cổng duyệt |
|---|---|---|---|
| 0. Roadmap | `docs/product/roadmap.md`: danh sách epic, thứ tự, task một dòng | `pm` | Người dùng chốt thứ tự và phạm vi |
| 1. Spec | `docs/product/epics/<mã>-<tên>/brief.md` (spec) + `stories.md` (task, tiêu chí nghiệm thu). Lệnh `/epic C03 <mô tả>` | `pm` | Người dùng duyệt spec |
| 2. UI demo | `docs/design/flows/<mã>.md` + `docs/design/screens/<mã>-*.html`: trang bấm thử được, dữ liệu giả, có bản điện thoại. `/design-review C03` trước khi trình | `ux` | Người dùng bấm thử và duyệt |
| 3. Kỹ thuật | ADR cho phần `size:core` chưa có ADR | `tech-lead` | Người dùng duyệt ADR |
| 4. Code | Mỗi task một nhánh `c03/s02-ten-ngan` và một PR, có test và hướng dẫn chạy thử. `/implement C03-S02`, rồi `/verify <số PR>` | `dev` / `dev-lite`, `qa` | |
| 5. Test trên máy | Mô tả PR ghi lệnh chạy và danh sách cần kiểm | **Người dùng** | Người dùng báo "đạt" |
| 6. Merge | Agent **hỏi trước**, chỉ merge khi người dùng nói "merge" (settings còn bật hộp xin phép) | Agent | Người dùng đồng ý |
| 7. Release | Hết task của epic: tag `v0.<n>.0` + changelog; người dùng test bản release trên máy | Agent | Người dùng chốt release |

Epic không có giao diện (ví dụ hàng đợi sự kiện) thì bước 2 thay bằng sơ đồ luồng trong `docs/design/flows/<mã>.md`.

Quyết định, hợp đồng và kết quả bàn giao nằm trong file, issue hoặc PR. Lời giao việc chỉ nêu mã việc, nguồn hướng dẫn, đường dẫn và đầu ra; không chép lịch sử giữa các vai.

### Giao việc cho agent (tiết kiệm token)

- **Mỗi bước của epic chạy trong một phiên mới.** Ví dụ: spec, UI demo, ADR, mỗi story code là một phiên riêng. Repo và issue đã giữ đủ bối cảnh, phiên mới không cần lịch sử chat của bước trước. Xong một bước (đã merge) thì đề nghị người dùng mở phiên mới cho bước sau, không làm tiếp trong phiên cũ.
- **Mỗi story dùng ngữ cảnh mới, bản giao việc ngắn.** Nêu mã issue/PR, mục tài liệu, vùng ghi và đầu ra; không chép nội dung file hoặc lịch sử Dev cho QA. Có thể tiếp tục đúng Dev/QA trong vòng sửa của cùng story; chỉ đưa báo cáo lỗi và SHA mới. Story khác hoặc đổi vai thì mở agent mới.
- **Chỉ đọc phần cần dùng.** Tài liệu tham khảo dài (ví dụ `docs/design/references/`) thì tra theo mục, không đọc hết mỗi lần.
- **Chat chính trực tiếp làm việc theo vai phù hợp.** Khi model/effort của chat chính phù hợp cấu hình vai Dev, chat chính triển khai; không tạo thêm Dev chỉ để điều phối. Nếu model không phù hợp, báo để chọn phiên đúng model hoặc giao agent có cấu hình đúng; không tự đổi model. Story vẫn cần QA độc lập: gọi một QA với ngữ cảnh mới khi chat chính đã code; phiên QA riêng có thể trực tiếp nghiệm thu. Routine đủ điều kiện dùng vai lite; core dùng vai core. Chỉ thêm agent khi có phần việc độc lập hoặc quyết định chuyên môn còn thiếu, không thêm để nhắc tiến độ, format hay chạy lại lệnh.
- **Chốt đầu vào trước bộ kiểm tra cuối.** Dev gom endpoint, cổng, môi trường, phụ thuộc và cách kiểm từng tiêu chí vào một comment issue/PR. Nếu cần test QA, QA gom viết test, format, commit và yêu cầu cấu hình thành một lượt chuẩn bị; chỉ nghiệm thu sau khi có SHA bàn giao. Dev chốt phụ thuộc và tự soát UI trước khi chạy bộ cuối; sửa lỗi thì chạy ca liên quan trước, sau đó chạy bộ bắt buộc trên SHA cuối.
- **Nguồn hướng dẫn nhất quán:** trước khi nhận việc, chạy `pnpm story:preflight --issue <số> --repo ducleo0/kitbase` sau khi fetch main. Script so sánh nội dung hướng dẫn trong worktree với `origin/main`, kiểm trạng thái issue/PR và runtime. Nếu dùng bộ local chưa commit, chỉ rõ `--instructions-from <checkout>` và xử lý lệch trước khi giao; không giả định worktree mới có các file local. Bản giao việc ghi nguồn, revision và fingerprint từ preflight. Khi đang sửa chính bộ hướng dẫn, dùng `--instructions-ref HEAD` sau commit.
- **Ngữ cảnh gọn:** đọc quy tắc bắt buộc một lần mỗi phiên; dùng `rg` tìm mục story/ADR cần đọc. Giao việc bằng mã issue/PR, đường dẫn và mục tài liệu, vùng sở hữu, kết quả cần trả; không chép tài liệu hay lịch sử Dev cho QA.
- **Chạy và báo cáo theo mốc:** dùng `pnpm verify:story` trên commit sạch để gom bộ kiểm tra, lưu SHA/runtime/kết quả trong `.workflow-results/`. Chạy focused khi sửa lỗi, rồi chạy bộ đầy đủ trên commit cuối; QA vẫn tự chạy bộ bắt buộc trên commit nghiệm thu. Không dùng kết quả cache của Dev/CI thay cho QA. Không lặp bộ đã xanh khi SHA/môi trường và nghi vấn không đổi. Chỉ đưa tóm tắt, đường dẫn log và đoạn lỗi liên quan vào chat; log/ảnh sinh tự động để trong thư mục kết quả được ignore, không để thành file source chưa commit.
- **Model/effort theo việc:** Codex dùng Luna/medium cho `dev-lite`, `qa-lite`; Sol/high cho `dev`, `qa` core; giữ cấu hình PM/UX/Tech Lead trong TOML. Chat chính chỉ điều phối có thể chọn Luna/low khi mở phiên; file agent không tự đổi model chat chính. Không nâng model cho việc nhỏ; khi vai lite gặp rủi ro ngoài phạm vi thì ghi bằng chứng và chuyển vai core.
- **Chờ theo mốc.** Chờ agent bằng công cụ đợi; chờ CI bằng một tiến trình `pnpm ci:result --run <id> --repo ducleo0/kitbase --sha <SHA>`. Để script poll và lưu log; không gọi LLM liên tục để hỏi trạng thái hoặc tải toàn bộ job. CI đỏ thì đọc log/trace của đúng attempt trước khi quyết định rerun; không coi rerun là cách sửa. Báo khi có kết quả hoặc cần hành động; thời gian đợi mỗi tool call tuân theo giới hạn của phiên.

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

GitHub (`ducleo0/kitbase`, private) là bản chính. Trên máy chỉ có một thư mục làm việc: `~/Documents/Claude/Projects/kitbase-app`.

- **Công cụ:** máy không có Homebrew, không có quyền admin. `gh` và `pnpm` nằm ở `~/.local/bin` (thêm vào PATH trong `~/.zprofile`). Shell không phải login thì chạy `export PATH="$HOME/.local/bin:$PATH"` trước. Node 24 ở `/usr/local/bin/node`.
- **Chạy local:** Docker Desktop phải đang mở (Postgres, Mailpit). Email đăng nhập và lời mời gửi ở local xem tại Mailpit `http://localhost:8025`.
- **Token GitHub:** repo bật `credential.useHttpPath=true`, Keychain giữ một token chỉ dùng cho repo này. Token github.com chung của máy thuộc việc khác: không xoá, không thay. Agent không bao giờ hỏi, đọc hay gõ giá trị token; cần token mới thì người dùng tự nhập.
- **CI:** đọc bằng `gh run list` / `gh run view --log`. `gh pr checks` báo 403 vì token không có quyền đó.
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
- [ ] Có test đơn vị cho logic, test tích hợp cho lệnh, e2e cho luồng chính.
- [ ] Không vi phạm luật kiến trúc ở trên.
- [ ] Giao diện khớp màn hình đã duyệt; chữ lấy từ `copy/vi.md`.
- [ ] Đổi manifest hoặc schema sự kiện thì có ghi chú thay đổi.
- [ ] CI xanh.
