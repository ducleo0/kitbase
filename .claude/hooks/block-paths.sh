#!/usr/bin/env bash
# Hook PreToolUse cho Write|Edit: cấm ghi vào các thư mục được liệt kê.
# Dùng: block-paths.sh tests/e2e/ docs/ [thư mục khác…]
set -uo pipefail
source "$(dirname "$0")/lib-path.sh"

rel=$(hook_rel_path) || exit 0

for blocked in "$@"; do
  if [[ "$rel" == "$blocked"* ]]; then
    echo "Chặn: $rel thuộc vùng của vai khác ($blocked). Cần đổi file này thì comment vào issue, gắn nhãn role:<chủ vùng>." >&2
    exit 2
  fi
done
exit 0
