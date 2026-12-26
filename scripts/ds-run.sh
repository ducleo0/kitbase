#!/usr/bin/env bash
# Run one task card with the DeepSeek dev agent (OpenCode, headless).
# Usage: scripts/ds-run.sh <worktree> <task-card.md> [--variant high]
# Prints only the agent's final report; the full log goes to .workflow-results/opencode/.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"

if [ $# -lt 2 ]; then
  echo "usage: scripts/ds-run.sh <worktree> <task-card.md> [--variant <v>]" >&2
  exit 64
fi
WT=$(cd "$1" && pwd)
CARD=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
shift 2
command -v opencode >/dev/null || { echo "opencode not installed (npm i -g --prefix ~/.local opencode-ai)" >&2; exit 69; }
[ -f "$CARD" ] || { echo "task card not found: $CARD" >&2; exit 66; }
# Model: KB_OC_MODEL overrides the agent default (opencode.json / .opencode/agent/*.md).
MODEL_ARGS=(); [ -n "${KB_OC_MODEL:-}" ] && MODEL_ARGS=(-m "$KB_OC_MODEL")
if [ -z "${DEEPSEEK_API_KEY:-}" ] && ! opencode auth list 2>/dev/null | grep -qiE 'deepseek|opencode'; then
  echo "no OpenCode/DeepSeek credential: user runs 'opencode auth login'" >&2
  exit 77
fi

TASK_ID=$(basename "$CARD" .md)
LOG_DIR="$WT/.workflow-results/opencode"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/$TASK_ID-$(date +%Y%m%d-%H%M%S).log"
BEFORE=$(git -C "$WT" rev-parse HEAD)

# Skills from ~/.claude are for Claude; keep DeepSeek's context small.
export OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1

set +e
opencode run --dir "$WT" --agent kb-dev --title "$TASK_ID" ${MODEL_ARGS[@]+"${MODEL_ARGS[@]}"} "$@" \
  "Làm phiếu task $TASK_ID tại: $CARD . Đọc phiếu trước, làm đúng quy trình của agent kb-dev, kết thúc bằng mẫu trả lời cuối." \
  >"$LOG" 2>&1
CODE=$?
set -e

AFTER=$(git -C "$WT" rev-parse HEAD)
echo "log: $LOG"
echo "exit: $CODE"
echo "head: $BEFORE -> $AFTER"
git -C "$WT" status --short | head -20
echo "--- report ---"
# The final report block starts at the last "KẾT QUẢ:" line.
awk '/KẾT QUẢ:/{buf=""; on=1} on{buf=buf $0 "\n"} END{printf "%s", buf}' "$LOG" | head -20
exit $CODE
