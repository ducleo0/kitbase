# Kitbase · hướng dẫn cho Codex

## Ghi nhớ điều phối · 14/11/2026

- Sau khi một bước đã hoàn tất (PR đã merge hoặc người dùng đã duyệt), tự mở phiên Codex mới trong project Kitbase cho issue/bước tiếp theo với model `gpt-6-luna`, reasoning `low` (Luna Light). Người dùng đã cho phép hành vi này; không chỉ nhắc họ mở phiên và không hỏi lại. Dùng công cụ tạo thread nếu có; bàn giao mã issue, nguồn repo và trạng thái ngắn, không chép lịch sử. Phiên mới điều phối Dev/QA theo vai; quyền merge vẫn cần người dùng cho phép rõ ràng cho từng PR. Nếu không có công cụ tạo phiên hoặc model không khả dụng, báo đúng giới hạn, không giả vờ đã mở.
- Người dùng yêu cầu tự xử lý đến bàn giao. Nếu issue kế tiếp còn draft nhưng các phụ thuộc và phê duyệt đã đủ, kiểm bằng chứng, ghi vào issue, chuyển ready và dùng worktree sạch; không chỉ báo preflight lỗi rồi dừng vì checkout cũ bẩn.
- Không để người dùng chờ im lặng hoặc lặp `wait_agent` hàng giờ. Khi không nhận được tiến độ, yêu cầu agent báo ngay SHA, test đã đạt, lệnh đang chờ và blocker; nếu vẫn không phản hồi thì ngắt để lấy trạng thái và tiếp quản. Quy tắc này thay cho thời gian chờ cố định trong workflow điều phối.
- Agent con phải báo chat chính trước khi gọi push hoặc thao tác có thể chờ duyệt quyền. Khi bị treo ở duyệt, chat chính ngắt agent rồi tự chạy lệnh trơn trong lượt chính; không để hai bên push đồng thời. Báo rõ đang chờ duyệt, chưa được duyệt hay bị từ chối; không coi im lặng là đồng ý.
- Khi code đã commit và test đạt, tiếp tục từ SHA đó tới push, PR, CI và QA; không chạy lại test đã đạt khi chưa có thay đổi hoặc nghi vấn mới.
- Cập nhật cho người dùng phải có bằng chứng cụ thể (SHA, số test, PR, CI hoặc blocker), không chỉ nói agent vẫn đang làm. Xin lỗi ngắn khi đã để chờ quá lâu và sửa cách xử lý ngay.

Codex đã tự nạp file này vào ngữ cảnh. **Không chạy `cat AGENTS.md`.**

Quy tắc chung của dự án (cổng duyệt, vùng sở hữu, kiến trúc, Git, bảo mật, định nghĩa xong) nằm trong `CLAUDE.md`, dùng chung cho Claude Code và Codex.

## 1. Lượt đầu tiên của mỗi phiên

Đọc mọi hướng dẫn cần cho vai bằng **đúng một lệnh** dưới đây. Không đọc lại các file này trong cùng phiên, trừ khi chính bạn vừa sửa chúng.

| Vai | Lệnh đầu tiên |
|---|---|
| Chat chính điều phối | `cat CLAUDE.md .claude/skills/orchestrate/SKILL.md` |
| Chat chính tự làm Dev | `cat CLAUDE.md .claude/skills/orchestrate/SKILL.md .claude/agents/dev.md` |
| `dev` | `cat CLAUDE.md .claude/agents/dev.md` |
| `dev-lite` | `cat CLAUDE.md .claude/agents/dev.md .claude/agents/dev-lite.md` |
| `qa` | `cat CLAUDE.md .claude/agents/qa.md` |
| `qa-lite` | `cat CLAUDE.md .claude/agents/qa.md .claude/agents/qa-lite.md` |
| `ux` | `cat CLAUDE.md .claude/agents/ux.md docs/design/principles.md` |
| `ux-lite` | `cat CLAUDE.md .claude/agents/ux.md .claude/agents/ux-lite.md docs/design/principles.md` |
| `pm` | `cat CLAUDE.md .claude/agents/pm.md` |
| `tech-lead` | `cat CLAUDE.md .claude/agents/tech-lead.md` |

- Phần frontmatter đầu file `.claude/agents/*.md` (`model`, `effort`, `tools`, `hooks`, `memory`, `isolation`) là cấu hình của Claude. Bỏ qua. Model/effort của Codex lấy từ `.codex/agents/*.toml`.
- Workflow theo việc, chỉ đọc khi làm đúng việc đó:

| Việc | File |
|---|---|
| Điều phối agent | `.claude/skills/orchestrate/SKILL.md` |
| Spec epic | `.claude/skills/epic/SKILL.md` |
| Soát thiết kế | `.claude/skills/design-review/SKILL.md` |
| Hiện thực story | `.claude/skills/implement/SKILL.md` |
| Nghiệm thu PR | `.claude/skills/verify/SKILL.md` |

Codex không tự đăng ký slash command của Claude. Thay `$ARGUMENTS` trong workflow bằng mã epic/story/PR người dùng đưa.

## 2. Tiết kiệm token (bắt buộc với mọi vai)

Mỗi lần gọi công cụ đều gửi lại toàn bộ ngữ cảnh, nên chi phí xấp xỉ **số lượt × độ lớn ngữ cảnh**. Đầu ra lớn nằm lại trong ngữ cảnh tới hết phiên. PR #45: Dev 73 lượt, ngữ cảnh trung bình khoảng 120k, tốn 8,9M token và hết hạn mức 5 giờ trong 20 phút. Vì vậy:

### 2.1 Đọc file

1. File chưa biết độ dài: chạy `wc -l <file>` trước. Trên 200 dòng thì tìm vị trí bằng `rg -n "<từ khóa>" <file>`, rồi đọc đúng đoạn bằng `sed -n '<từ>,<đến>p' <file>`.
2. Cần nhiều file: đọc trong **một** lệnh (`cat a b c` hoặc nhiều lệnh trong một `Promise.allSettled`). Không mỗi file một lượt. Tổng đầu ra của **cả lượt** (mọi lệnh gộp lại) tối đa khoảng 6000 token: file code dài thì đọc hàm/đoạn cần sửa, không `cat` nguyên file.
3. Không đọc lại file đã đọc trong phiên, trừ khi file vừa bị sửa.
4. Không đọc: `pnpm-lock.yaml`, `node_modules/`, `test-results/`, `docs/design/references/` (chỉ tra mục bằng `rg`), log trong `.workflow-results/` (chỉ đọc `summary.json` hoặc đoạn lỗi).
5. Đầu phiên chỉ đọc đủ để bắt tay vào việc đầu tiên (Dev/QA: gói story, mục 5). Đọc thêm khi tới phần cần dùng, không nạp trước toàn bộ code và tài liệu có thể liên quan.

### 2.2 Đầu ra lệnh

1. Đặt `max_output_tokens` tối đa **6000** cho mỗi lệnh. Chỉ tăng khi đang đọc một đoạn mã nguồn cụ thể.
2. `pnpm verify:story` và `pnpm ci:result` tự lưu log vào file và chỉ in tóm tắt. Chạy thẳng, không thêm `>`, `2>&1`, `| tail` hay `| tee`.
3. Test chạy riêng: giữ đầu ra ngắn bằng **reporter gọn** và `max_output_tokens`, **không** bằng pipe. Lệnh test cần Docker phải viết trơn để được duyệt tự động (mục 2.5):

   ```text
   pnpm test <file> --reporter=dot                 max_output_tokens: 3000
   pnpm e2e <file> --reporter=line   max_output_tokens: 3000
   ```

   Cần log đầy đủ thì chạy `pnpm verify:story --only <bước> --allow-dirty`: script tự lưu log trong `.workflow-results/`.
4. Diff: chạy `git diff --stat` trước, rồi `git diff <base>...HEAD -- <file>` cho từng file cần xem. Không in toàn bộ diff một lần.
5. Playwright: không in snapshot hay accessibility tree của cả trang. Chọn phần tử theo vai/nhãn và chỉ in kết quả kiểm (đúng/sai, chữ hiện ra).
6. Script Python/Node tự viết: chỉ in tóm tắt (số lượng, đường dẫn, dòng lỗi). Không in nội dung file.

### 2.3 Ảnh chụp màn hình

Ảnh đã mở nằm trong ngữ cảnh tới hết phiên; một ảnh 1280px tốn như đọc vài file mã nguồn.

1. **Mặc định không `view_image`.** Bố cục kiểm bằng assertion trong e2e: `expectNoOverflow(page)`, phần tử nằm trong khung (`boundingBox`), chữ hiện đủ (`toHaveText`, `toBeVisible`). Ảnh 360px/1280px vẫn chụp và lưu cho người dùng duyệt; ghi đường dẫn, không mở ra xem.
2. Chỉ mở ảnh khi assertion không diễn tả được điều cần kiểm (màu, căn chỉnh so với màn đã duyệt) hoặc test giao diện fail mà log chưa rõ nguyên nhân. Mở **ảnh 360px** trước; chỉ mở 1280px khi lỗi chỉ có ở khổ rộng.
3. Mỗi ảnh mở **tối đa một lần** trong phiên. Xem xong ghi kết luận ngay.

### 2.4 Chạy kiểm tra

1. CI chạy bộ đầy đủ trên mọi SHA được push. Trên máy **không** chạy `pnpm verify:story` đầy đủ trước khi push; chỉ chạy lint, typecheck và ca liên quan tới phần đang sửa: `pnpm test <file>`, `pnpm e2e <file>`, hoặc `pnpm verify:story --only <bước> --allow-dirty`.
2. Push rồi chờ CI bằng `pnpm ci:result` (mục 5). CI đỏ: đọc đoạn lỗi đã lưu, tái hiện đúng ca đó trên máy.
3. Chỉ chạy `pnpm verify:story` đầy đủ trên máy khi CI không chạy, bị skip hoặc thiếu job; tối đa **một lần cho mỗi SHA**.
4. CI đầy đủ đã xanh trên đúng SHA thì không chạy lại local.
5. **Tài nguyên máy:** nhiều phiên dùng chung một laptop. `pnpm e2e` và `pnpm test` đi qua `scripts/resource-gate.mjs`: cả máy chỉ một bộ e2e và tối đa hai bộ vitest cùng lúc, và chờ khi load > 1,5 × số CPU hoặc RAM/swap trống < 1,5 GB. Không gọi thẳng `pnpm exec playwright test` / `pnpm exec vitest run` (lách cổng). Thấy `[resource-gate] ... Waiting` là bình thường: chờ, không tắt cổng (`KITBASE_GATE=off` chỉ dùng khi người dùng bảo). Mã thoát 75 = chờ quá 60 phút, báo lại thay vì chạy lại ngay. Agent con không tự chạy e2e song song với nhau.

### 2.5 Quyền lệnh

Cách Codex xử lý (đã kiểm trên log PR #41):

- Rule `allow` **không** tự đưa lệnh ra ngoài sandbox. Nó chỉ **tự duyệt** khi bạn gửi lệnh kèm `sandbox_permissions: "require_escalated"`.
- Tự duyệt chỉ áp dụng cho lệnh **viết trơn**: một chương trình, không pipe (`|`), không `;`/`&&`, không chuyển hướng (`>`, `2>&1`), không `FOO=bar` đứng trước, không `$(...)`, không heredoc (`<<'PY'`), không `*`/`?`. Lệnh không trơn có `require_escalated` sẽ bị đưa sang auto-review (chậm, tốn token).
- **Sandbox luôn chặn Docker** (`docker.sock`), kể cả khi đã bật mạng.

Làm đúng như sau:

1. **Lệnh cần Docker**, gửi kèm `require_escalated` **ngay lần đầu**, viết trơn, không pipe:
   - `pnpm verify:story`, `pnpm test`, `pnpm e2e`
   - `pnpm test <file> --reporter=dot` (test trong `tests/contract/` và mọi test dùng Postgres thật)
   - `pnpm e2e <file> --reporter=line`

   Ví dụ đúng: `exec_command({cmd: "pnpm test tests/contract/tenant-isolation.test.ts --reporter=dot", sandbox_permissions: "require_escalated", justification: "Test Postgres thật cần Docker.", max_output_tokens: 3000})`
   Sai: thêm `| tail -n 40`; chạy thử trong sandbox trước rồi mới xin quyền.
2. **Ghi GitHub**, gửi kèm `require_escalated`, viết trơn, nội dung dài đưa qua `--body-file`:
   - `gh issue edit <số> --repo ducleo0/kitbase --add-label … --remove-label …` (đổi mọi nhãn trong **một** lệnh)
   - `gh issue comment <số> --repo ducleo0/kitbase --body-file /tmp/kb-<tên>.md`
   - `gh pr create --repo ducleo0/kitbase --base main --head <nhánh> --title "<tiêu đề>" --body-file /tmp/kb-<tên>.md`
   - `gh pr edit <số> --repo ducleo0/kitbase --body-file …`, `gh pr ready <số> --repo ducleo0/kitbase`, `gh pr comment <số> --repo ducleo0/kitbase --body-file …`

   Viết file nội dung trước bằng `apply_patch` (thư mục `/tmp` ghi được trong sandbox), rồi chạy lệnh `gh` ở một lượt riêng. Dùng `gh` CLI, không dùng công cụ GitHub của connector cho các thao tác này.
3. **`git push -u origin <nhánh-story>`**: viết trơn, kèm `require_escalated`. Lệnh này vẫn đi qua auto-review; gom các commit để push một lần cho mỗi lượt bàn giao.
4. **Lệnh còn lại** trong `.codex/rules/kitbase.rules` (`gh … view/list/diff`, `git status/log/diff/show/fetch/add/commit/switch`, `pnpm lint|typecheck|build`, `pnpm exec prettier|tsc|eslint`, `python3 scripts/github.py|check.py`): chạy bình thường, không xin quyền. Bị sandbox chặn thì chạy lại **đúng lệnh trơn đó** kèm `require_escalated`.
5. `cat`, `rg`, `sed -n`, `wc`, `ls`, `git diff`, `apply_patch` và `curl http://127.0.0.1:<cổng>` (mạng đã bật) **không bao giờ** cần `require_escalated`. Các lệnh này được dùng pipe tự do, ví dụ `rg -n … | head -n 40`.
6. **Không gộp sửa file với chạy lệnh** trong một lệnh: sửa bằng `apply_patch`, chạy bằng lệnh riêng.
7. Không đề xuất `prefix_rule` mới. `gh pr merge` luôn hỏi người dùng. `git push --force` và `git push origin main` bị rule chặn; không tìm cách khác để làm việc đó.

### 2.6 Sửa file

1. Nghĩ xong thay đổi rồi mới sửa. Mọi thay đổi của một file, hoặc nhiều file cùng một ý (code + test của nó), nằm trong **một** `apply_patch`. Không vá từng vài dòng mỗi lượt.
2. Patch sai thì sửa trong patch kế tiếp cùng các thay đổi còn lại; không chạy test sau mỗi patch nhỏ. Chạy ca liên quan sau khi xong một nhóm thay đổi.

### 2.7 Chờ lệnh dài

1. **Không dùng công cụ `sleep`** để chờ lệnh, test hay CI.
2. Lệnh chạy lâu (`pnpm ci:result`, `pnpm verify:story`, vitest/playwright có Docker): gửi kèm `yield_time_ms: 300000`. Lệnh trả về khi chưa xong thì gọi `write_stdin` với `chars: ""` và `yield_time_ms: 300000`, không đặt 1000.
3. `pnpm ci:result` tự chờ tới khi CI xong (mặc định 900 giây). Exit `2` (còn chạy) thì chạy lại đúng lệnh đó một lần.

### 2.8 Ngân sách ngữ cảnh

`.codex/config.toml` đặt `model_auto_compact_token_limit = 100000`: ngữ cảnh vượt khoảng 100k thì Codex tự tóm tắt. Trước khi bị nén, những gì cần giữ (SHA, việc còn lại, lệnh kiểm đã chạy) phải nằm trong commit, mô tả PR hoặc issue, không chỉ trong chat.

### 2.9 Trả lời

Agent con trả lời chat chính tối đa 15 dòng: kết quả, số PR/SHA, lệnh đã chạy và kết quả, việc còn lại. Không dán log; log để trong file và ghi đường dẫn.

## 3. Vai trò và model

- Agent Codex khai báo trong `.codex/agents/*.toml`; model và effort lấy từ đó. Không tự đổi model trong phiên bằng lời nhắc. Model cần dùng không có thì báo rõ để người dùng chọn.
- Effort Light trên giao diện Codex là giá trị `low` trong file cấu hình. Dev và QA core mặc định Sol · medium; high chỉ dùng khi người dùng tự chọn cho phiên đó.
- Chọn vai theo bảng trong `.claude/skills/orchestrate/SKILL.md` mục 3. QA-lite phải đọc diff; auth, phiên, phân quyền/RLS, tiền, dữ liệu khách hoặc migration khó đảo ngược luôn chuyển QA core.
- Chat chính được trực tiếp làm Dev nếu model/effort phù hợp; khi đó QA phải là agent có ngữ cảnh độc lập.

## 4. Giới hạn và phối hợp

- Hook và quyền trong `.claude/settings.json` không áp dụng cho Codex. Vẫn phải tuân thủ vùng ghi theo vai, không đọc `.env`/`.env.*` chứa bí mật, không push lên `main`, không force-push, chỉ merge khi người dùng cho phép rõ ràng. `.env.example` không chứa secret.
- `.codex/rules/kitbase.rules` chặn force-push và push lên `main`, nhưng không chặn ghi file theo vai. Vùng ghi vẫn là trách nhiệm của từng vai.
- Dev/Dev-lite dùng nhánh riêng. Claude và Codex làm đồng thời thì mỗi bên một worktree; không cùng sửa một checkout.
- Chuyển giao qua file, issue và PR. Tiếp tục một story thì kiểm người đang thực hiện để tránh làm trùng.
- Chỉ sửa bộ hướng dẫn/cấu hình agent ở gốc repo, `.claude/`, `.codex/` khi người dùng yêu cầu.

## 5. Script dùng chung

- `python3 scripts/github.py pr <số-hoặc-nhánh>`: snapshot PR, SHA và CI, chỉ đọc; không tự kết luận PASS.
- `python3 scripts/check.py repo|product`: chạy kiểm tra, lưu log ngoài repo, tóm tắt JSON.
- `pnpm ci:result --run <id> --repo ducleo0/kitbase --sha <sha>`: chờ CI một lần, lưu log lỗi đúng attempt.
- `pnpm story:pack --story <mã>`: ghi `.workflow-results/pack-<mã>.md` (khoảng 5–8k token) gồm tiêu chí, task kỹ thuật, mục ADR được dẫn, màn, copy, bản đồ file. Dev/QA đọc gói này thay cho tự tìm trong `docs/`.
- Dev viết test tính năng trong `tests/`; QA review và bổ sung test độc lập. Không xóa hoặc nới test để che lỗi.
