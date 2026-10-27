# C01-S04 · Bằng chứng Dev

Nguồn: issue #19, story S04, demo C01 C1/C1k/C1x/C1n/C2/C2e/C2r/C2v/C2f/C3m/C3/C3f/C5, ADR-002/006/014/015 đã duyệt. Đây là tự soát Dev; QA nghiệm thu độc lập sau PR.

## Kiểm tra

- `pnpm story:preflight --issue 19 --repo ducleo0/kitbase`: PASS; nguồn `origin/main` @ `90b29c286fc3b15746cf35f3f441dc547a63246a`, fingerprint `3a91f37f99689b9072e01f72571200f2a8ef2e8fd23d5d023e02c134d3cd4854`.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: PASS trong vòng triển khai.
- Vitest liên quan: 8 file / 52 test PASS (lời mời, token, journal, SDK, tenant isolation, quyền, workspace, API commands). Sau đó bổ sung tra token qua `withSystem('invitation.lookup')`, chạy lại contract lời mời: 8/8 PASS.
- Playwright `tests/e2e/invitations.spec.ts`: 4/4 PASS (hai ca × 360/1280). Sau chỉnh thẻ vai trò chạy lại luồng chính: 2/2 PASS. Bộ đầy đủ trên SHA sạch được ghi trong mô tả PR và `.workflow-results/`.

| AC  | Bằng chứng                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Contract Postgres + Mailer quan sát được invitation đã commit từ connection khác; e2e gửi SMTP thật vào Mailpit, hai nhóm, đúng vai trò/hạn |
| 2   | Contract và e2e từ chối email thành viên, không có lời mời/email mới                                                                        |
| 3   | Contract dùng lại pending/quá hạn, đổi vai trò, hạn và send_seq; e2e giữ cùng ID và email mới ghi vai trò mới                               |
| 4–5 | Contract resend/revoke, token cũ superseded và token đã huỷ revoked; e2e menu, hạn mới và xác nhận huỷ                                      |
| 6   | Contract phiên Nhân viên thật: cả ba API 403, 3 journal rejected; e2e C5 ẩn thao tác                                                        |
| 7   | Contract kiểm email/vai trò/actor/thời gian cho cả ba journal; outbox v1 và log không có token; unit tiếp tục chặn secret/PII khác          |
| 8   | E2e tên là phần trước @, email đầy đủ trong DOM/tooltip; email mời ghi email đầy đủ người mời; lookup chỉ trả chi tiết với chữ ký hợp lệ    |

Kiểm bổ sung: hai lần mời đồng thời chỉ một pending; replay không gửi trùng email; SMTP lỗi vẫn giữ lời mời và gửi lại thành công; đăng ký có lời mời còn hạn vượt allowlist; RLS A/B, guard ghi ngoài lệnh và system không được UPDATE. Catalog S09 thêm fixture invitation A/B và route mới vào bộ kiểm tự liệt kê.

## Ảnh

`members-pending-{360,1280}.png`, `invite-form-{360,1280}.png`, `revoke-confirm-{360,1280}.png`. Dữ liệu là email kiểm thử. Đã xem trực tiếp danh sách 360px và form 1280px; email dài rút gọn phần trước @, giữ miền; hai thẻ vai trò đủ chiều rộng và khoảng đệm; không tràn ngang.

## Giả định và giới hạn

- Pending đã quá hạn không hiện trong danh sách; mời lại dùng dòng cũ theo task kỹ thuật S04.
- E2E C5 thay phản hồi context thành staff, vì nhận lời mời tạo thành viên thuộc S05. Contract dùng phiên staff thật để kiểm API/quyền/journal. E2E C2f/C3f thay cờ phản hồi để kiểm UI; contract gây lỗi Mailer thật và chứng minh dữ liệu đã commit.
- S04 tạo liên kết và capability tra token; trang/endpoint nhận lời mời thuộc S05 (#20).
- Chưa có C04: email gửi sau commit trong request, không có tự thử lại. Khoá lời mời local bỏ trống sẽ đổi khi API khởi động lại; cấu hình `INVITATION_TOKEN_SECRET` để giữ liên kết.

## Chạy thử trên máy

Chạy migration, API và admin theo lệnh hiện có. Đăng nhập, mở **Thành viên**, mời email với hai vai trò; xem Mailpit tại `http://localhost:8025`; mời lại/gửi lại rồi huỷ. Không nhận lời mời trong S04.

Xem nhật ký bằng SQL (chạy sau khi đã mời/gửi lại/huỷ):

```sh
docker compose -f infra/docker-compose.yml exec postgres psql -U postgres -d kitbase -c "SELECT r.started_at, r.actor, r.status, i.name, i.input FROM platform.command_run r JOIN platform.command_run_item i ON i.workspace_id=r.workspace_id AND i.command_run_id=r.id WHERE i.name IN ('identity.invite_member','identity.resend_invitation','identity.revoke_invitation') ORDER BY r.started_at DESC LIMIT 30;"
```
