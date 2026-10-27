# Kitbase · hướng dẫn cho Codex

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

Mỗi lần gọi công cụ đều gửi lại toàn bộ ngữ cảnh. Đầu ra lớn nằm lại trong ngữ cảnh tới hết phiên. Vì vậy:

### 2.1 Đọc file

1. File chưa biết độ dài: chạy `wc -l <file>` trước. Trên 200 dòng thì tìm vị trí bằng `rg -n "<từ khóa>" <file>`, rồi đọc đúng đoạn bằng `sed -n '<từ>,<đến>p' <file>`.
2. Cần nhiều file: đọc trong **một** lệnh (`cat a b c` hoặc nhiều lệnh trong một `Promise.allSettled`). Không mỗi file một lượt.
3. Không đọc lại file đã đọc trong phiên, trừ khi file vừa bị sửa.
4. Không đọc: `pnpm-lock.yaml`, `node_modules/`, `test-results/`, `docs/design/references/` (chỉ tra mục bằng `rg`), log trong `.workflow-results/` (chỉ đọc `summary.json` hoặc đoạn lỗi).

### 2.2 Đầu ra lệnh

1. Đặt `max_output_tokens` tối đa **6000** cho mỗi lệnh. Chỉ tăng khi đang đọc một đoạn mã nguồn cụ thể.
2. `pnpm verify:story` và `pnpm ci:result` tự lưu log vào file và chỉ in tóm tắt. Chạy thẳng, không thêm `>`, `2>&1` hay `| tail`.
3. Test chạy riêng: dùng reporter gọn và cắt đuôi bằng pipe. Không dùng `>` hay `2>&1`, vì lệnh có chuyển hướng không được xét theo rule và sẽ phải xin quyền (mục 2.5):

   ```sh
   pnpm exec vitest run <file> --reporter=dot | tail -n 40
   pnpm exec playwright test <file> --reporter=line | tail -n 40
   ```

   Không dùng `| tee` (không có trong rules, lệnh sẽ chạy trong sandbox và không tới được Docker). Cần log đầy đủ thì chạy `pnpm verify:story --only <bước> --allow-dirty`: script tự lưu log trong `.workflow-results/`.
4. Diff: chạy `git diff --stat` trước, rồi `git diff <base>...HEAD -- <file>` cho từng file cần xem. Không in toàn bộ diff một lần.
5. Playwright: không in snapshot hay accessibility tree của cả trang. Chọn phần tử theo vai/nhãn và chỉ in kết quả kiểm (đúng/sai, chữ hiện ra).
6. Script Python/Node tự viết: chỉ in tóm tắt (số lượng, đường dẫn, dòng lỗi). Không in nội dung file.

### 2.3 Ảnh chụp màn hình

1. Chỉ `view_image` khi đang kiểm một tiêu chí giao diện.
2. Mỗi lần gọi xem **một** ảnh. Xem xong ghi kết luận ngay; không xem lại ảnh đã kiểm.
3. Ảnh chỉ để lưu bằng chứng thì lưu file và ghi đường dẫn, không mở ra xem.

### 2.4 Chạy kiểm tra

1. `pnpm verify:story` (bộ đầy đủ) tối đa **một lần cho mỗi SHA**.
2. Trong vòng sửa chỉ chạy ca liên quan: `pnpm exec vitest run <file>`, `pnpm exec playwright test <file>`, hoặc `pnpm verify:story --only <bước> --allow-dirty`.
3. CI đầy đủ đã xanh trên đúng SHA thì không chạy lại local.

### 2.5 Quyền lệnh

1. Lệnh khớp `.codex/rules/kitbase.rules` tự chạy ngoài sandbox, không hỏi, không qua auto-review. Gồm: `gh pr|issue|run view/list/diff`, `git status/log/diff/show/fetch/add/commit/switch`, `git worktree add`, `pnpm story:preflight|verify:story|ci:result|lint|typecheck|test|build|e2e`, `pnpm exec vitest|playwright|prettier|tsc|eslint`, `python3 scripts/github.py|check.py`, `docker ps`, và `tail`, `head`, `wc` để cắt đầu ra. Với các lệnh này **không** thêm `sandbox_permissions: "require_escalated"`.
2. Rule chỉ khớp khi lệnh viết trơn. Lệnh có chuyển hướng (`>`, `>>`, `<`, `2>&1`), biến môi trường đứng trước (`FOO=bar cmd`), `$(...)`, heredoc (`<<'PY'`) hoặc ký tự đại diện (`*`, `?`) **không** được xét theo rule. Với lệnh trong danh sách trên, viết trơn; chỉ được nối thêm `| tail -n <số>` hoặc `| head -n <số>`.
3. **Sandbox luôn chặn Docker** (`permission denied … docker.sock`), kể cả khi đã bật mạng. Lệnh cần Docker/testcontainers: `pnpm test`, `pnpm e2e`, `pnpm verify:story`, `pnpm exec vitest` (test tích hợp, `tests/contract/`), `pnpm exec playwright test`. Viết đúng một lệnh trơn, ví dụ:

   ```sh
   pnpm exec vitest run tests/contract/permissions.test.ts --reporter=dot | tail -n 30
   pnpm exec playwright test tests/e2e/permissions.spec.ts --config packages/config/playwright.config.ts --reporter=line | tail -n 40
   ```

   Nếu vẫn gặp `Could not find a working container runtime` hoặc `docker.sock`: chạy lại **đúng lệnh đó** với `sandbox_permissions: "require_escalated"`, một lần, không thêm gì vào lệnh.
4. **Không gộp sửa file với chạy test trong một lệnh.** Sửa file bằng `apply_patch`; chạy test bằng một lệnh riêng theo mục 3. Lệnh `python3 - <<'PY' … PY; pnpm exec …` luôn phải đi duyệt.
5. `cat`, `rg`, `sed -n`, `wc`, `ls`, `git diff` và `apply_patch` trong repo **không bao giờ** cần `require_escalated`.
6. Mạng đã bật trong sandbox (`.codex/config.toml`): `curl http://127.0.0.1:<cổng>` tới API/admin đang chạy không cần xin quyền.
7. Chỉ xin quyền khi lệnh thật sự bị sandbox chặn, hoặc khi ghi ra ngoài: `git push`, `gh pr create`, `gh pr comment`, `gh pr edit`, `gh issue edit`, `gh issue comment`. Không đề xuất `prefix_rule` cho các lệnh này.
8. Gom thao tác ghi GitHub của một bước vào một lần, ví dụ một `gh issue edit` đổi mọi nhãn cùng lúc, một `gh pr comment --body-file <file>` cho cả báo cáo.
9. `git push --force` và `git push origin main` bị rule chặn. Không tìm cách khác để làm việc đó.

### 2.6 Trả lời

Agent con trả lời chat chính tối đa 15 dòng: kết quả, số PR/SHA, lệnh đã chạy và kết quả, việc còn lại. Không dán log; log để trong file và ghi đường dẫn.

## 3. Vai trò và model

- Agent Codex khai báo trong `.codex/agents/*.toml`; model và effort lấy từ đó. Không tự đổi model trong phiên bằng lời nhắc. Model cần dùng không có thì báo rõ để người dùng chọn.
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
- Dev viết test tính năng trong `tests/`; QA review và bổ sung test độc lập. Không xóa hoặc nới test để che lỗi.
