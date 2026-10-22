---
name: implement
description: Giao một story đã sẵn sàng cho developer - chọn dev hoặc dev-lite theo size, làm trên nhánh riêng tới khi mở PR.
argument-hint: <mã story hoặc số issue>, ví dụ E07-S03
disable-model-invocation: true
---

Hiện thực story: $ARGUMENTS

1. Tìm issue của story (`gh issue view` hoặc trong `docs/product/epics/*/stories.md`). Kiểm tra:
   - Có `status:ready`. Chưa có thì dừng, báo người dùng thiếu bước nào (duyệt phạm vi, duyệt giao diện, task kỹ thuật).
   - Story `size:core` phải có comment task kỹ thuật của `tech-lead`. Chưa có thì giao `tech-lead` làm trước.
2. Chọn agent: `size:core` → `dev`; `size:routine` → `dev-lite`.
3. Giao cho agent đó, kèm: mã story, đường dẫn `stories.md`, màn hình liên quan, ADR liên quan. Yêu cầu làm trên nhánh `<epic>/<story>-<tên-ngắn>`, theo quy trình trong `.claude/agents/dev.md`, tới khi push nhánh và mở PR (hoặc in link mở PR nếu chưa có `gh`).
4. Khi agent xong, báo người dùng: nhánh, link PR, tóm tắt thay đổi, giả định đã ghi. Đề nghị chạy `/verify` cho PR đó.
