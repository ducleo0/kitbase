#!/usr/bin/env bash
# Hook PreToolUse cho Write|Edit: chỉ cho ghi vào các thư mục được liệt kê.
# Dùng: only-paths.sh docs/product/ [thư mục khác…]
set -uo pipefail
source "$(dirname "$0")/lib-path.sh"

rel=$(hook_rel_path) || exit 0

for allowed in "$@"; do
  [[ "$rel" == "$allowed"* ]] && exit 0
done

echo "Chặn: $rel nằm ngoài vùng được ghi của bạn ($*). Cần đổi file này thì comment vào issue, gắn nhãn role:<chủ vùng>." >&2
exit 2
