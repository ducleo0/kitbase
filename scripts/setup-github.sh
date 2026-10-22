#!/usr/bin/env bash
# Tạo nhãn issue cho repo. Chạy một lần sau khi cài và đăng nhập gh: scripts/setup-github.sh
set -euo pipefail

label() { gh label create "$1" --color "$2" --description "$3" --force; }

for r in pm ux tech-lead dev qa; do label "role:$r" 1d76db "Việc của agent $r"; done
label "status:draft"          cfd3d7 "Đang soạn"
label "status:needs-approval" fbca04 "Chờ người dùng duyệt"
label "status:ready"          0e8a16 "Sẵn sàng làm"
label "status:in-progress"    5319e7 "Đang làm"
label "status:in-review"      c5def5 "Đang nghiệm thu"
label "status:done"           0e8a16 "Xong"
label "size:routine"          bfdadc "Story thường, dùng dev-lite"
label "size:core"             b60205 "Đụng lõi, tiền, quyền hoặc dữ liệu khách; dùng dev"
label "question"              d876e3 "Cần chủ vùng trả lời"

for e in $(seq -w 1 15); do label "epic:E$e" ededed "Epic E$e"; done
