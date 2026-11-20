#!/usr/bin/env bash
# Independent QA/review with Codex CLI (bundled in the VS Code ChatGPT/Codex extension).
# Usage: scripts/codex-review.sh <worktree> <qa|qa-lite> <story> <pr> <sha> [ci-evidence-path]
# Writes the report to .workflow-results/qa/<story>-<sha7>.md and prints its verdict line.
# Exit 0 = report written (PASS/FAIL/BLOCKED inside); exit 75 = Codex unavailable -> use the Sonnet fallback.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH"

if [ $# -lt 5 ]; then
  echo "usage: scripts/codex-review.sh <worktree> <qa|qa-lite> <story> <pr> <sha> [ci-evidence]" >&2
  exit 64
fi
WT=$(cd "$1" && pwd); ROLE=$2; STORY=$3; PR=$4; SHA=$5; CI=${6:-"(chưa có, tự dùng python3 scripts/github.py pr $PR)"}
case "$ROLE" in
  qa-lite) MODEL=gpt-6-luna; READ="CLAUDE.md .claude/agents/qa.md .claude/agents/qa-lite.md" ;;
  qa) MODEL=gpt-6.1-sol; READ="CLAUDE.md .claude/agents/qa.md" ;;
  *) echo "role must be qa or qa-lite" >&2; exit 64 ;;
esac

CODEX=${CODEX_BIN:-$(command -v codex || true)}
if [ -z "$CODEX" ]; then
  CODEX=$(ls -d "$HOME"/.vscode/extensions/openai.chatgpt-*/bin/*/codex 2>/dev/null | sort -V | tail -1)
fi
[ -x "$CODEX" ] || { echo "codex: not found -> fallback Sonnet"; exit 75; }

OUT_DIR="$WT/.workflow-results/qa"; mkdir -p "$OUT_DIR"
REPORT="$OUT_DIR/$STORY-${SHA:0:7}.md"
LOG="$OUT_DIR/$STORY-${SHA:0:7}-codex.log"
rm -f "$REPORT"

PROMPT="Vai: $ROLE (Kitbase). Việc: $STORY · PR #$PR · SHA $SHA.
Đọc hướng dẫn một lần: cat $READ (bỏ qua frontmatter). Code do Dev DeepSeek viết; kiểm độc lập, không tin mô tả PR.
Gói story: .workflow-results/pack-$STORY.md (thiếu thì chạy pnpm story:pack --story $STORY).
CI: $CI
Không sửa code sản phẩm, không push, không ghi GitHub. Chỉ được ghi trong tests/ và file báo cáo.
Ghi báo cáo theo mẫu qa.md vào $REPORT, dòng đầu đúng dạng: 'KẾT LUẬN: PASS|FAIL|BLOCKED · $STORY · ${SHA:0:7}'.
Trả lời cuối tối đa 10 dòng."

"$CODEX" exec --cd "$WT" -m "$MODEL" -c model_reasoning_effort='"medium"' \
  -s workspace-write -c sandbox_workspace_write.network_access=true \
  "$PROMPT" >"$LOG" 2>&1
CODE=$?

if [ $CODE -ne 0 ] || [ ! -s "$REPORT" ]; then
  echo "codex: exit $CODE, report missing -> fallback Sonnet. log: $LOG"
  grep -i -m3 -E 'error|limit|quota|unauthor' "$LOG"
  exit 75
fi
echo "report: $REPORT"
head -1 "$REPORT"
exit 0
