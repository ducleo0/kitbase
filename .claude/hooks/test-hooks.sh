#!/usr/bin/env bash
# Kiểm tra only-paths.sh và block-paths.sh trên một repo git tạm. Chạy trong CI và khi sửa hook.
set -uo pipefail
HOOKS=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
git -C "$TMP" init -q
mkdir -p "$TMP/docs/product" "$TMP/apps"

fail=0
check() { # check <tên> <mã mong đợi> <script> <file_path> [tham số…]
  local name=$1 want=$2 script=$3 file=$4; shift 4
  local got
  jq -n --arg f "$file" --arg c "$TMP" '{tool_name:"Write",cwd:$c,tool_input:{file_path:$f}}' \
    | "$HOOKS/$script" "$@" 2>/dev/null
  got=$?
  if [[ $got == "$want" ]]; then echo "ok   $name"; else echo "FAIL $name (mong $want, nhận $got)"; fail=1; fi
}

check "pm ghi docs/product"            0 only-paths.sh  "$TMP/docs/product/vision.md"        docs/product/
check "pm ghi file mới trong thư mục mới" 0 only-paths.sh "$TMP/docs/product/epics/E01/brief.md" docs/product/
check "pm ghi apps bị chặn"            2 only-paths.sh  "$TMP/apps/api/index.ts"            docs/product/
check "ux ghi vùng thứ hai"            0 only-paths.sh  "$TMP/packages/ui/tokens/color.json" docs/design/ packages/ui/tokens/
check "đường dẫn tương đối"            0 only-paths.sh  "docs/product/roadmap.md"            docs/product/
check "file ngoài repo được bỏ qua"    0 only-paths.sh  "/nonexistent-dir/scratch.md"        docs/product/
check "dev ghi apps"                   0 block-paths.sh "$TMP/apps/api/index.ts"            docs/ packages/ui/tokens/
check "dev ghi test tính năng"        0 block-paths.sh "$TMP/tests/e2e/orders.spec.ts"     docs/ packages/ui/tokens/
check "dev ghi docs bị chặn"           2 block-paths.sh "$TMP/docs/product/vision.md"       docs/ packages/ui/tokens/
check "tiền tố không khớp nhầm"        0 block-paths.sh "$TMP/docsite/index.md"             docs/ packages/ui/tokens/

echo '{"tool_name":"Bash","tool_input":{"command":"ls"}}' | "$HOOKS/only-paths.sh" docs/product/
[[ $? == 0 ]] && echo "ok   lệnh không ghi file được bỏ qua" || { echo "FAIL lệnh không ghi file"; fail=1; }

exit $fail
