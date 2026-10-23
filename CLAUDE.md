# Kitbase: quy tắc chung cho mọi agent

> Quy tắc riêng từng vai nằm ở `.claude/agents/<vai>.md`. Quy trình lặp lại nằm ở `.claude/skills/`.

## Kitbase là gì

SaaS cho shop nhỏ ở Việt Nam. Chủ shop chat với agent; agent thao tác trên dữ liệu có cấu trúc; admin và website tự sinh từ dữ liệu; App Kit đóng gói kinh nghiệm theo ngành (bắt đầu với kit Bán lẻ).

Đọc khi cần bối cảnh: `docs/product/vision.md`, `docs/architecture/overview.md`, `docs/product/roadmap.md`.

## Đội và vùng sở hữu

| Vai | Agent | Sở hữu (được ghi) |
|---|---|---|
| Product owner | **Người dùng** | Duyệt phạm vi, giao diện, merge |
| PM | `pm` | `docs/product/` |
| UI/UX | `ux` | `docs/design/`, `packages/ui/tokens/` |
| Tech Lead | `tech-lead` | `docs/architecture/` |
| Developer | `dev` (Opus), `dev-lite` (Sonnet, chỉ story `size:routine`) | `apps/`, `packages/` (trừ `packages/ui/tokens/`), `infra/` |
| QA | `qa` | `tests/` |

Được **đọc** mọi nơi. Chỉ **ghi** trong vùng của mình. Cần đổi file vùng khác thì mở hoặc comment vào issue, gắn nhãn `role:<chủ vùng>`, nói rõ cần đổi gì và vì sao.

Vùng ghi được giữ bằng hook trong `.claude/hooks/` (khai báo ở frontmatter từng agent). Sửa hook thì chạy lại `.claude/hooks/test-hooks.sh`.

## Quy trình một epic

| Bước | Lệnh | Agent | Cổng duyệt |
|---|---|---|---|
| 1. Brief + story | `/epic E07 <mô tả>` | `pm` | Người dùng duyệt phạm vi |
| 2. Luồng + màn hình | `/design-review E07` sau khi `ux` thiết kế | `ux` | Người dùng duyệt giao diện |
| 3. ADR + task kỹ thuật | gọi `tech-lead` cho story `size:core` | `tech-lead` | Người dùng duyệt ADR |
| 4. Code + test + PR | `/implement E07-S03` | `dev` / `dev-lite` | |
| 5. Nghiệm thu | `/verify <số PR>` | `qa` | Người dùng merge |

Agent truyền việc cho nhau qua file trong repo và issue, không qua chat.

## Repo là nguồn sự thật

- Mọi quyết định, spec, thiết kế, kết quả kiểm thử phải nằm trong file hoặc issue. Thứ chỉ nói trong chat coi như chưa có.
- Trước khi làm, đọc: issue của story, `brief.md` + `stories.md` của epic, luồng và màn hình trong `docs/design/`, ADR liên quan.
- Khi phải giả định, ghi giả định vào issue hoặc mô tả PR để người sau kiểm tra được.

## Luật kiến trúc (không tự ý phá)

Những luật này đến từ ADR đã duyệt. Muốn thay đổi thì Tech Lead viết ADR mới và người dùng duyệt.

1. **Mọi thay đổi dữ liệu nghiệp vụ đi qua Lớp lệnh.** Không ghi thẳng bảng từ API handler, worker hay agent. Lệnh có chế độ chạy thử (trả bản nháp) và áp dụng.
2. **Mọi bảng nghiệp vụ có `workspace_id` và bật RLS.** Không truy vấn bỏ qua workspace, kể cả trong worker.
3. **Sự kiện ghi vào outbox trong cùng transaction** với thay đổi dữ liệu. Không phát sự kiện trực tiếp ra hàng đợi.
4. **Module chỉ nói chuyện với nhau qua hợp đồng công khai** (lệnh, sự kiện, truy vấn khai báo trong manifest). Không import code nội bộ của module khác.
5. **Gọi dịch vụ ngoài (GHN, ZNS, cổng thanh toán, LLM) không nằm trong transaction.** Chạy ở worker, có khoá chống trùng (idempotency key) và thử lại.
6. **Không ghi dữ liệu cá nhân ra log** (tên, số điện thoại, địa chỉ khách). Theo Nghị định 13/2023.
7. **Tiền lưu số nguyên đơn vị đồng.** Thời gian lưu UTC, hiển thị giờ Việt Nam.

## Ngôn ngữ

- Tài liệu, issue, mô tả PR: tiếng Việt.
- Code, tên biến, tên bảng, commit message: tiếng Anh.
- Chữ trên giao diện: chỉ lấy từ `docs/design/copy/vi.md` (qua file i18n). Không tự đặt chữ mới trong code.

## Quy ước làm việc

- **Nhánh:** `e07/s03-ten-ngan` (epic/story).
- **Commit:** Conventional Commits (`feat(orders): …`, `fix(ghn): …`).
- **Nhãn issue:** `epic:E07`, `role:dev|ux|pm|qa|tech-lead`, `status:draft|needs-approval|ready|in-progress|in-review|done`, `size:routine|core`, `question`, `bug`.
- **Theo dõi:** dùng `gh issue` và `gh pr` để đọc, nhận việc, cập nhật trạng thái. Nhận việc thì đổi sang `status:in-progress`, xong thì chuyển trạng thái và comment kết quả.

## Khi không chắc

Hỏi chủ vùng, đừng đoán. Comment vào issue với nhãn `question`, nêu: câu hỏi, các phương án mình thấy, phương án đề xuất. Nếu việc khác không phụ thuộc vào câu trả lời thì làm tiếp việc đó trong lúc chờ.

## Không bao giờ

- Merge PR, push lên `main`, sửa lịch sử git đã push.
- Sửa migration đã merge (chỉ thêm migration mới).
- Commit secret, token, file `.env`.
- Hạ tiêu chí chấp nhận hoặc sửa test để cho qua.
- Tắt RLS, lint hay type check để code chạy được.

## Lệnh hay dùng

> Dự kiến theo ADR-001, sẽ cập nhật khi dựng repo. Máy dev không cần quyền admin: Node 24 có sẵn, cài pnpm bằng `npm install -g pnpm@11 --prefix ~/.local`.

```bash
pnpm install
pnpm dev            # chạy api + admin + storefront
pnpm test           # test đơn vị + tích hợp
pnpm e2e            # Playwright
pnpm lint && pnpm typecheck
docker compose -f infra/docker-compose.yml up -d   # Postgres 18, Mailpit
```

## Định nghĩa "xong" của một story

- [ ] Đạt hết tiêu chí chấp nhận; QA đã xác nhận PASS.
- [ ] Có test đơn vị cho logic, test tích hợp cho lệnh, e2e cho luồng chính.
- [ ] Không vi phạm luật kiến trúc ở trên.
- [ ] Giao diện khớp màn hình đã duyệt; chữ lấy từ `copy/vi.md`.
- [ ] Đổi manifest hoặc schema sự kiện thì có ghi chú thay đổi.
- [ ] CI xanh.
