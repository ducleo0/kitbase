# evondevKit · bản tham khảo

Bản chép nguyên văn thư mục `skills/ui-ux/references/` và `SKILL.md` của
[evondev/evondevKit](https://github.com/evondev/evondevKit), commit `4d02153` (bản 0.3.27, 22/10/2026).
Giấy phép MIT, xem `LICENSE`.

**Chỉ để tham khảo.** Luật của Kitbase nằm ở `docs/design/principles.md` và token ở `packages/ui/tokens/`.
Chỗ nào trong thư mục này trái với Kitbase thì luật Kitbase thắng. Khác biệt chính:

- Bản gốc viết cho dashboard trên máy tính, dùng Tailwind và token `--primary`, `--surface`…; Kitbase thiết kế
  điện thoại trước (360px) và chỉ dùng token `--kb-*`.
- Bản gốc cho nút 32px trong bảng dày; Kitbase giữ vùng chạm tối thiểu 44px.
- Bản gốc tự viết chữ trên giao diện; Kitbase chỉ lấy chữ từ `docs/design/copy/vi.md`.
- Quy trình trong `SKILL.md` (brief, 2–3 wireframe, cổng chờ, `check-update.mjs`, `probe.mjs`) không áp dụng;
  Kitbase theo quy trình epic trong `CLAUDE.md`.

Không sửa file trong thư mục này. Muốn lấy bản mới hơn thì chép lại cả thư mục và cập nhật commit ở trên.
