---
name: design-review
description: Soát thiết kế của một epic theo checklist của UI/UX trước khi trình người dùng duyệt giao diện.
argument-hint: <mã epic>, ví dụ C03
---

Soát thiết kế cho epic: $ARGUMENTS

0. UX tự thực hiện trong cùng lượt thiết kế; không tạo thêm reviewer mặc định. Bỏ prototype riêng cho màn tái sử dụng mẫu đã duyệt. Dùng `ux-lite` cho chỉnh theo mẫu, `ux` cho quyết định luồng/component mới.
1. Đọc `docs/product/epics/<mã>-*/stories.md` để có danh sách tiêu chí chấp nhận.
2. Đọc `docs/design/flows/<mã>.md`, các màn `docs/design/screens/<mã>-*.html`, component mới trong `docs/design/components/`, chữ mới trong `docs/design/copy/vi.md`.
3. Mở màn HTML trong trình duyệt ở 360px và 1280px, chụp lại. **Chỉ soi màn mới hoặc vừa đổi** kể từ lần soát trước (xem `git diff` của mẫu trong `docs/design/screens/src/` và của `flows/<mã>.md`). Soát lại toàn bộ màn chỉ khi: soát lần đầu của epic, `tokens.css` hoặc `principles.md` vừa đổi, hoặc người dùng yêu cầu. Chụp ảnh tối đa vài màn đại diện, không chụp mọi màn ở mọi khổ.
4. Đi qua checklist `/design-review` trong `.claude/agents/ux.md` và checklist cuối `docs/design/principles.md`. Với mỗi mục ghi đạt / chưa đạt kèm vị trí cụ thể và mã luật.
5. Lập bảng: tiêu chí chấp nhận → màn hình thể hiện nó. Tiêu chí nào chưa có màn là lỗi.
6. Có lỗi → gom danh sách và tiếp tục đúng agent UX đang làm để sửa, rồi soát lại chỉ những màn vừa sửa. Hết lỗi → trình người dùng: danh sách màn kèm đường dẫn file, ảnh chụp, và những chỗ cần họ quyết định.
