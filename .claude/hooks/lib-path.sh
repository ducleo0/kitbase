# Dùng chung cho only-paths.sh và block-paths.sh.
# Đọc JSON của hook PreToolUse từ stdin, in ra đường dẫn file tương đối với gốc repo chứa file đó
# (gốc repo chính hoặc gốc worktree của agent dev).
# Trả về 1 nếu lệnh không ghi file, hoặc file nằm ngoài mọi repo git (ví dụ file nháp trong /tmp).

hook_rel_path() {
  local input file dir root
  input=$(cat)
  file=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")
  [[ -z "$file" ]] && return 1

  if [[ "$file" != /* ]]; then
    file="$(jq -r '.cwd // empty' <<<"$input")/$file"
  fi

  # File mới chưa tồn tại: đi ngược lên tới thư mục cha có thật để hỏi git
  dir=$(dirname "$file")
  while [[ ! -d "$dir" && "$dir" != "/" ]]; do dir=$(dirname "$dir"); done
  root=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) || return 1

  # git trả đường dẫn thật (/private/tmp…), file có thể dùng đường dẫn tắt (/tmp…)
  local real_dir
  real_dir=$(cd "$dir" && pwd -P)
  file="$real_dir${file#"$dir"}"

  printf '%s\n' "${file#"$root"/}"
}
