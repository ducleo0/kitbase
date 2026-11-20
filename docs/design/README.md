# Thiết kế · vùng của `ux`

| Thư mục / file | Nội dung |
|---|---|
| `principles.md` | Nguyên tắc thiết kế |
| `components/` | Đặc tả component: trạng thái, biến thể, truy cập |
| `flows/<mã>.md` | Luồng màn hình theo epic |
| `screens/<mã>-*.html` | Prototype HTML từng màn đã duyệt |
| `screens/src/<tên>.tpl.html` | Mẫu của prototype. Sửa mẫu rồi chạy `python3 docs/design/tools/build_screen.py <tên>` để chép token và chữ từ `copy/vi.md` vào; không sửa thẳng file HTML đã sinh |
| `copy/vi.md` | Chữ trên giao diện, có khoá, và bảng thuật ngữ |
| `references/evondevkit/` | Bản tham khảo evondevKit (MIT, ghim commit), chỉ đọc; luật Kitbase ở `principles.md` thắng |
| `research/twenty-crm.md` | Nghiên cứu UI/UX Twenty CRM (ảnh ở `research/twenty-crm/`): bố cục, component, icon, đề xuất T1–T11 chờ UX xét và người dùng duyệt; chưa phải luật |

Token thiết kế nằm ở `packages/ui/tokens/` (cũng do `ux` sở hữu).
