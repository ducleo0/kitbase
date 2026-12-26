#!/usr/bin/env bash
# Independent QA/review through OpenCode (agent kb-qa, default model in .opencode/agent/kb-qa.md).
# Usage: scripts/ds-review.sh <worktree> <qa|qa-lite> <story> <pr> <sha> [ci-evidence-path] [--variant high]
# Writes the report to .workflow-results/qa/<story>-<sha7>.md and prints its verdict line.
# Exit 0 = report written (PASS/FAIL/BLOCKED inside); exit 75 = OpenCode/DeepSeek unavailable -> use the Sonnet fallback.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH"

if [ $# -lt 5 ]; then
  echo "usage: scripts/ds-review.sh <worktree> <qa|qa-lite> <story> <pr> <sha> [ci-evidence] [--variant high]" >&2
  exit 64
fi
WT=$(cd "$1" && pwd); ROLE=$2; STORY=$3; PR=$4; SHA=$5; shift 5
CI="(chưa có, tự dùng python3 scripts/github.py pr $PR)"
if [ $# -gt 0 ] && [ "${1#--}" = "$1" ]; then CI=$1; shift; fi
case "$ROLE" in
  qa-lite) READ="CLAUDE.md .claude/agents/qa.md .claude/agents/qa-lite.md" ;;
  qa) READ="CLAUDE.md .claude/agents/qa.md" ;;
  *) echo "role must be qa or qa-lite" >&2; exit 64 ;;
esac

command -v opencode >/dev/null || { echo "opencode not installed -> fallback Sonnet"; exit 75; }
# Model: KB_OC_MODEL overrides the agent default (opencode.json / .opencode/agent/*.md).
MODEL_ARGS=(); [ -n "${KB_OC_MODEL:-}" ] && MODEL_ARGS=(-m "$KB_OC_MODEL")
if [ -z "${DEEPSEEK_API_KEY:-}" ] && ! opencode auth list 2>/dev/null | grep -qiE 'deepseek|opencode'; then
  echo "no OpenCode/DeepSeek credential: user runs 'opencode auth login'" >&2
  exit 75
fi

OUT_DIR="$WT/.workflow-results/qa"; mkdir -p "$OUT_DIR"
REPORT="$OUT_DIR/$STORY-${SHA:0:7}.md"
LOG="$OUT_DIR/$STORY-${SHA:0:7}-opencode.log"
rm -f "$REPORT"
export OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1

PROMPT="Vai: $ROLE (Kitbase). Việc: $STORY · PR #$PR · SHA $SHA.
Đọc hướng dẫn một lần: $READ (bỏ qua frontmatter).
Gói story: .workflow-results/pack-$STORY.md (thiếu thì chạy pnpm story:pack --story $STORY).
CI: $CI
Ghi báo cáo theo quy trình agent kb-qa vào $REPORT, dòng đầu đúng dạng: 'KẾT LUẬN: PASS|FAIL|BLOCKED · $STORY · ${SHA:0:7}'."

opencode run --dir "$WT" --agent kb-qa --title "qa-$STORY-${SHA:0:7}" ${MODEL_ARGS[@]+"${MODEL_ARGS[@]}"} "$@" "$PROMPT" >"$LOG" 2>&1
CODE=$?

if [ $CODE -ne 0 ] || [ ! -s "$REPORT" ]; then
  echo "opencode: exit $CODE, report missing -> fallback Sonnet. log: $LOG"
  grep -i -m3 -E 'error|limit|quota|unauthor|balance|subscription' "$LOG"
  exit 75
fi
echo "report: $REPORT"
head -1 "$REPORT"
exit 0
