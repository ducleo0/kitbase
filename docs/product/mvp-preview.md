# Bản xem trước MVP (E01-preview)

> 23/10/2026. Mục tiêu: chạy được trên máy để xem luồng chính, không phải bản pilot.

## Có gì

| Phần | Làm được |
|---|---|
| Agent (chat) | Dán đoạn chat chốt đơn → đơn nháp; đổi giá hàng loạt theo nhóm; hỏi doanh thu, đơn mới, sắp hết hàng; nháp tạo vận đơn GHN. Có `ANTHROPIC_API_KEY` thì dùng Claude (mặc định `claude-haiku-5-5`), không có thì chạy chế độ mẫu hiểu vài câu cố định |
| Bản nháp | Agent chỉ chạy thử; thẻ nháp hiện thay đổi theo ngôn ngữ chủ shop; Duyệt mới ghi. Dữ liệu đổi sau lúc soạn → nháp "Dữ liệu đã đổi", phải soạn lại (ADR-002) |
| Admin | Tổng quan, Đơn hàng (kanban, xác nhận, tạo vận đơn, huỷ), Sản phẩm (thêm, sửa giá/tồn tại chỗ, ẩn/hiện), Khách hàng, Nhật ký (ai làm, từ đâu, đổi gì) |
| GHN giả lập | Tạo vận đơn qua outbox, trả mã vận đơn; nút giả lập webhook "đã lấy hàng / đã giao / hoàn" đổi trạng thái đơn, ghi COD đã thu. Báo trùng, sai thứ tự bị bỏ qua |
| Nền tảng | Postgres + RLS ép buộc theo workspace, role `kitbase_app` không bypass; trigger chặn mọi lối ghi ngoài Lớp lệnh và ghi nhật ký; module tách package, kit Bán lẻ là dữ liệu |

## Chưa có (làm ở bản pilot)

- Đăng nhập, mời nhân viên, phân quyền Chủ shop / Nhân viên (ADR-006). Admin mở thẳng shop mẫu đầu tiên.
- Website bán hàng (E09), ZNS, thanh toán VietQR, GHN thật.
- Hoàn tác, hết hạn bản nháp, che dữ liệu cá nhân trước khi gửi LLM, hạn mức chi phí LLM.
- pg-boss và tiến trình `workers` riêng: outbox đang chạy trong tiến trình `api`.
- Test tự động.
