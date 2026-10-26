# Kitbase · hướng dẫn cho Codex

Đọc `CLAUDE.md` trước khi làm việc. Đây là quy tắc chung của dự án cho cả Claude Code và Codex: cổng duyệt, vùng sở hữu, kiến trúc, Git, bảo mật và định nghĩa hoàn thành.

## Vai trò và model

- Agent Codex được khai báo trong `.codex/agents/*.toml`; model và effort lấy từ các file này.
- Khi nhận một vai, đọc nội dung `.claude/agents/<vai>.md` tương ứng (vai lite đọc thêm vai gốc). Dùng chung trách nhiệm, vùng ghi, checklist và đầu ra; frontmatter `model`, `effort`, `tools`, `hooks`, `memory`, `isolation` là cấu hình riêng của Claude, không phải cấu hình Codex.
- Không tự đổi model trong phiên bằng lời nhắc. Nếu model cần dùng không có hoặc công cụ không hỗ trợ chọn model cho agent, báo rõ và để người dùng chọn model khả dụng.
- Chỉ giao agent cho bước đang được phép làm; story mới dùng ngữ cảnh mới, bản giao việc ngắn và mục tài liệu liên quan. Vòng sửa cùng story có thể tiếp tục đúng Dev/QA với báo cáo lỗi và SHA mới. Không giao QA lịch sử chat của Dev.
- Áp dụng mục "Giao việc cho agent (tiết kiệm token)" trong `CLAUDE.md`. Dùng `ux-lite` chỉnh theo mẫu đã duyệt; UX core cho thiết kế mới. Tech Lead chỉ khi có quyết định kiến trúc mới, không bắt buộc mọi story core. Dùng `dev-lite` và `qa-lite` cho `size:routine` đủ điều kiện; `dev` và `qa` cho core. QA-lite phải kiểm diff; auth, phiên, phân quyền/RLS, tiền, dữ liệu khách hoặc migration khó đảo ngược luôn chuyển QA core. Dùng model/effort đã cấu hình của vai được chọn, không tự đổi trong phiên. Khi cần chờ agent, dùng công cụ đợi thay vì lặp hỏi tiến độ; không đưa log dài vào ngữ cảnh điều phối.

- Chat chính được trực tiếp nhận vai nếu model/effort phù hợp; không bắt buộc tạo Dev con. Nếu chat chính đã code, QA phải là ngữ cảnh độc lập. Cấu hình TOML không tự đổi model chat chính.
- Trước khi giao, dùng `pnpm story:preflight` kiểm source/revision/fingerprint của hướng dẫn; file local chưa commit không tự đi theo worktree. Không đọc đường dẫn tương đối khi đã chỉ định một nguồn hướng dẫn khác mà chưa so khớp.

## Quy trình dùng chung

Các workflow vẫn nằm trong `.claude/skills/`. Khi người dùng yêu cầu công việc tương ứng, đọc file workflow và làm theo các bước với công cụ Codex:

| Công việc | Workflow |
|---|---|
| Spec epic | `.claude/skills/epic/SKILL.md` |
| Soát thiết kế | `.claude/skills/design-review/SKILL.md` |
| Hiện thực story | `.claude/skills/implement/SKILL.md` |
| Nghiệm thu PR | `.claude/skills/verify/SKILL.md` |

Đây là tài liệu quy trình để đọc trực tiếp; không giả định Codex tự đăng ký các slash command của Claude. Thay `$ARGUMENTS` bằng mã epic/story/PR người dùng cung cấp.

## Giới hạn và phối hợp

- `.claude/settings.json` và hook Claude không tự áp dụng cho Codex. Vẫn phải tuân thủ vùng ghi theo vai, không đọc `.env`/`.env.*` chứa bí mật, không push lên `main`, không force-push và chỉ merge khi người dùng cho phép rõ ràng. `.env.example` là tài liệu cấu hình mẫu, không chứa secret.
- Các giới hạn trên là hướng dẫn cho Codex, chưa phải cơ chế chặn file tương đương hook Claude. Quyền thực thi vẫn theo sandbox và chính sách của phiên Codex.
- Dev/Dev-lite dùng nhánh riêng. Nếu Claude và Codex làm đồng thời, mỗi bên dùng worktree riêng; không cùng đổi nhánh hoặc sửa một checkout. `isolation: worktree` của Claude không tạo worktree cho Codex.
- Chuyển giao qua file, issue và PR; ghi vai trò và kết quả kiểm tra trong bản giao việc. Chạy tiếp một story thì kiểm tra người thực hiện hiện tại để tránh nhận trùng.
- Thay đổi bộ hướng dẫn/cấu hình agent ở gốc repo, `.claude/`, `.codex/` chỉ làm khi người dùng yêu cầu, không tự mở rộng quyền ghi của các vai sản phẩm.

## Script dùng chung

- `python3 scripts/github.py pr <số-hoặc-nhánh>`: snapshot PR, SHA và CI chỉ đọc; không tự phân loại rủi ro hay PASS.
- `python3 scripts/check.py repo|product`: chạy kiểm tra, lưu log ngoài repo và tóm tắt JSON. QA được tái sử dụng CI đủ trên đúng SHA theo workflow verify; vẫn kiểm tiêu chí độc lập.
- Dev được viết test tính năng trong `tests/`; QA review và bổ sung test độc lập. Không xóa/nới test để che lỗi.
