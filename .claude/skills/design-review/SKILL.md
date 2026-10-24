---
name: design-review
description: Soát thiết kế của một epic theo checklist của UI/UX trước khi trình người dùng duyệt giao diện.
argument-hint: <mã epic>, ví dụ C03
---

Soát thiết kế cho epic: $ARGUMENTS

1. Đọc `docs/product/epics/<mã>-*/stories.md` để có danh sách tiêu chí chấp nhận.
2. Đọc `docs/design/flows/<mã>.md`, các màn `docs/design/screens/<mã>-*.html`, component mới trong `docs/design/components/`, chữ mới trong `docs/design/copy/vi.md`.
3. Mở từng màn HTML trong trình duyệt ở 360px và 1280px, chụp lại.
4. Đi qua checklist `/design-review` trong `.claude/agents/ux.md` và checklist cuối `docs/design/principles.md`. Với mỗi mục ghi đạt / chưa đạt kèm vị trí cụ thể và mã luật.
5. Lập bảng: tiêu chí chấp nhận → màn hình thể hiện nó. Tiêu chí nào chưa có màn là lỗi.
6. Có lỗi → giao lại cho agent `ux` sửa, rồi soát lại. Hết lỗi → trình người dùng: danh sách màn kèm đường dẫn file, ảnh chụp, và những chỗ cần họ quyết định.
