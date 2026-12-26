---
name: ds-implement
description: Hiện thực story với DeepSeek V4.1 Flash (OpenCode) làm Dev chính. Claude chia story thành phiếu task nhỏ, giao DeepSeek, soát diff, push/PR; QA bằng GPT-6 Luna qua OpenCode (agent kb-qa), không chạy được thì Sonnet.
argument-hint: <mã story hoặc số issue>
disable-model-invocation: true
---

# Story với Dev DeepSeek: $ARGUMENTS

Chat chính (Claude Code, chạy trong VS Code hoặc app) là **điều phối viên**. Không tự viết code sản phẩm, trừ sửa nhỏ dưới 10 dòng khi DeepSeek đã FAILED hai lần ở cùng chỗ.

| Vai | Ai | Chạy bằng |
|---|---|---|
| Điều phối, chia task, soát diff, push, PR, báo cáo | Claude chat chính (Sonnet; story core hoặc khó chia dùng Opus) | Claude Code |
| Dev, story `size:routine` | `opencode-go/deepseek-v4.1-flash` (mặc định của `kb-dev`) | `scripts/ds-run.sh` → `opencode run --agent kb-dev` |
| Dev, story `size:core` | `opencode-go/deepseek-v4-pro` | `KB_OC_MODEL=opencode-go/deepseek-v4-pro scripts/ds-run.sh …` |
| QA lần 1, mọi story | `opencode-go/gpt-6-luna` (mặc định của `kb-qa`), khác họ với Dev để soát độc lập | `scripts/ds-review.sh` → `opencode run --agent kb-qa` |
| QA lần 2 (story core, Luna báo nghi vấn lớn hoặc kết luận khó tin) | `opencode-go/deepseek-v4-pro` | `KB_OC_MODEL=opencode-go/deepseek-v4-pro scripts/ds-review.sh …` |
| QA dự phòng | Claude Sonnet | Agent `qa-lite` (routine) hoặc `qa` với `model: sonnet` (core) |

Model chạy qua gói OpenCode Go (một hạn mức chung, 20% mỗi 5 giờ). Lỗi hết hạn mức thì script trả exit 75: QA chuyển Sonnet, Dev báo người dùng. Bảng chọn ngày 26/12/2026; xem lại sau một tuần theo số lỗi QA bắt được và số lần model dừng giữa chừng. Mọi file đưa cho agent OpenCode phải nằm trong worktree (đường dẫn ngoài bị từ chối và model thường dừng luôn).

Cổng duyệt, vùng ghi, luật kiến trúc và định nghĩa xong vẫn theo `CLAUDE.md`. Thứ tự Dev → CI xanh → QA của `.claude/skills/orchestrate/SKILL.md` mục 5 vẫn áp dụng.

## 1. Chuẩn bị (giống `/implement` bước 1–2)

1. Đọc issue, kiểm `status:ready` và cổng duyệt. Thiếu thì báo đúng phần thiếu, dừng.
2. `git fetch origin`; tạo worktree sạch từ `origin/main`: `git worktree add .claude/worktrees/<c03-s02> -b <c03/s02-ten-ngan> origin/main` (thư mục đã gitignore), rồi `pnpm install --frozen-lockfile` trong đó.
3. `pnpm story:preflight --issue <số> --repo ducleo0/kitbase` rồi `pnpm story:pack --story <mã>` trong worktree. Ghi lại đường dẫn gói. Đổi issue sang `status:in-progress`.

## 2. Chia task

DeepSeek Flash code nhanh và rẻ nhưng dễ lạc khi phạm vi rộng. Mỗi phiếu phải tự đủ để làm mà không cần hiểu cả story.

- Đọc gói story và đúng phần code liên quan (tìm bằng `rg`). Lập danh sách task theo thứ tự phụ thuộc, thường: schema/migration → lệnh + test tích hợp → truy vấn/API → UI → e2e.
- **Mỗi task:** tối đa ~5 file được sửa, khoảng ≤300 dòng diff, một mục tiêu kiểm được bằng lệnh. Lớn hơn thì chia tiếp.
- Ghi sẵn trong phiếu mọi thứ DeepSeek dễ đoán sai: tên lệnh/sự kiện/bảng, chữ ký hàm, khóa copy i18n, mẫu file có sẵn để làm theo (đường dẫn + tên hàm), ca biên phải test.
- Phần nhạy cảm (RLS, auth/phiên, phân quyền, tiền, migration khó đảo ngược): phiếu phải nêu chính xác policy/điều kiện cần viết và test chứng minh; soát diff kỹ hơn ở bước 4. Chỉ một quyết định kiến trúc mới mà ADR chưa có: dừng, gọi `tech-lead`.
- Phiếu lưu ở `<worktree>/.workflow-results/tasks/<MÃ>-T<nn>.md` (không commit). Danh sách task và giả định ghi vào comment issue trước khi giao task đầu.

### Mẫu phiếu task

```markdown
# <C03-S02-T01> · <tiêu đề ngắn>

Nhánh: <c03/s02-ten-ngan> · Worktree: <đường dẫn tuyệt đối>
Story: <mã> · issue #<số> · Gói story: <đường dẫn pack>

## Mục tiêu
<1–3 câu: sau task này cái gì chạy được>

## Đọc trước
- <file:dòng hoặc file#hàm> — <vì sao>
- Mẫu làm theo: <file có sẵn cùng kiểu>

## Được sửa
- <đường dẫn> (tạo mới | sửa)

## Yêu cầu chi tiết
1. <tên hàm/lệnh/bảng, chữ ký, hành vi, lỗi trả về>
2. ...

## Không làm
- <phạm vi task sau, thứ không được đụng>

## Test cần có
- <file test>: <ca chính>, <ca biên: workspace khác, quyền, rỗng, tiếng Việt, tiền lớn…>

## Lệnh kiểm
- pnpm test <file> --reporter=dot
- pnpm -w lint && pnpm -w typecheck   (hoặc lệnh hẹp hơn nếu có)

## Commit
<type(scope): message tiếng Anh>
```

## 3. Giao DeepSeek

- Chạy từng task theo thứ tự, mỗi lần một task (không chạy song song trên cùng worktree):
  `scripts/ds-run.sh <worktree> <phiếu>` — chạy nền (`run_in_background`), chờ thông báo, không poll.
- Script in: `exit`, HEAD trước/sau, `git status` và khối "KẾT QUẢ" của DeepSeek. Log đầy đủ ở `.workflow-results/opencode/`; chỉ đọc log khi cần điều tra.
- `BLOCKED`: sửa phiếu (thêm thông tin còn thiếu) rồi chạy lại; nếu là câu hỏi phạm vi/thiết kế thì hỏi chủ vùng theo `CLAUDE.md`.
- `FAILED` lần 1: thêm vào phiếu mục "Lỗi lần trước" (đoạn lỗi + gợi ý cụ thể), chạy lại. Lần 2 vẫn FAILED: thử `--variant high`; vẫn hỏng thì Claude tự sửa nếu nhỏ, hoặc chia nhỏ task, hoặc báo người dùng.

## 4. Soát sau mỗi task (Claude, ngắn)

- `git diff --stat <HEAD trước>..HEAD` — chỉ file trong "Được sửa"? Có file lạ, test bị xóa/skip, `eslint-disable`, `any`, RLS tắt → trả lại DeepSeek bằng phiếu sửa, không tự nhận.
- Đọc diff các file nhạy cảm (migration, policy, lệnh ghi dữ liệu, auth). File thường chỉ lướt.
- Không chạy lại test DeepSeek đã báo đạt, trừ khi diff có nghi vấn.

## 5. Push, PR, CI

Hết task: Claude (không phải DeepSeek) push nhánh và mở PR theo `/implement` bước 5: mô tả tiếng Việt, tiêu chí → bằng chứng, lệnh chạy thử cho người dùng, ghi "Dev: DeepSeek V4.1 Flash qua OpenCode, điều phối Claude". Chờ CI một lần bằng `pnpm ci:result` (orchestrate mục 5). CI đỏ: tạo phiếu sửa từ đoạn lỗi, giao DeepSeek, quay lại bước 4.

## 6. QA: OpenCode (kb-qa) trước, Sonnet dự phòng

Chỉ khi CI đầy đủ xanh trên SHA cuối.

1. Chọn vai: `qa-lite` cho routine không đụng phần nhạy cảm; còn lại `qa`.
2. Worktree phải đang ở đúng SHA của PR. Chạy nền: `scripts/ds-review.sh <worktree> <qa|qa-lite> <mã> <số PR> <sha> <đường dẫn bằng chứng CI>`.
3. Exit `0`: đọc dòng đầu báo cáo, đăng báo cáo lên PR bằng `gh pr comment <số> --repo ducleo0/kitbase --body-file <báo cáo>`.
4. Exit `75` (OpenCode/DeepSeek không có, hết số dư, lỗi đăng nhập, không ra báo cáo): gọi agent Claude `qa-lite` (routine) hoặc `qa` với `model: "sonnet"` (core) theo mẫu lời giao ở orchestrate mục 4. Ghi trong PR là QA dự phòng và lý do.
5. QA FAIL: mỗi lỗi thành một phiếu sửa cho DeepSeek (bước 3–5), rồi gửi SHA mới cho **cùng** người QA: OpenCode thì chạy lại `ds-review.sh` với SHA mới và ghi "SHA đã review trước: <sha>" trong tham số CI; Sonnet thì `SendMessage` cho agent cũ. Sau 2 vòng FAIL cùng lỗi: dừng, báo người dùng.

## 7. Bàn giao

PASS: issue sang `status:needs-approval`, báo người dùng ≤10 dòng: PR, SHA, CI, QA (model OpenCode nào, hay Sonnet), lệnh test trên máy. Merge chỉ khi người dùng nói "merge".
