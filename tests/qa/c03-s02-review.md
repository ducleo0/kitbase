# QA · C03-S02 · FAIL

PR: https://github.com/ducleo0/kitbase/pull/36 · issue #29.

SHA sản phẩm đã kiểm: `1e51bd35139aa9dc1a497219e7a91226d635d352`.
QA chỉ thêm file trong `tests/`, không sửa sản phẩm hoặc tiêu chí.

## Nguồn và bộ kiểm tra

- Đọc issue #29, brief/stories C03, luồng S01/S02 trong `docs/design/flows/C03.md`, ADR-002 §3/7, ADR-003/014/015, diff PR và log chạy thật. Không dùng lịch sử chat Dev.
- Preflight xác nhận cây sạch trước khi thêm test, SHA, nguồn `origin/main` tại `0b5e4cf61525fb76924161ec080a786d4f20b903`, fingerprint `65667748b094b294dd4bec38863a3d2dfb10ceec7fb2f12b39ccd028e30895f8`, không lệch hướng dẫn hoặc PR trùng. Script trả false vì chỉ chấp nhận ready/in-progress trong khi issue đúng là in-review/role:qa; không đổi trạng thái giả để vượt kiểm tra.
- CI [run 40338339123](https://github.com/ducleo0/kitbase/actions/runs/40338339123) gắn head trên; đã xem job/step và log: repo-checks, workflow, i18n, lint, typecheck, test, build, e2e đều chạy thành công. Checkout CI thực tế là merge SHA `d11e604623033cd776c81f4542536195948d9852`; không coi đây là bằng chứng duy nhất cho head.
- Local `.workflow-results/verify-1793024054571-91ca7cdb/summary.json` và log gốc xác nhận đủ 7 stage trên đúng head, `provisional:false`, `changedDuringRun:false`, `evidenceValid:true`: 73 unit/integration test và 22 e2e. Không chạy lại bộ đã xanh.
- QA chạy riêng regression mới bằng Postgres 18 thật: `pnpm exec vitest run --config tests/contract/vitest.config.ts` → **5 FAIL**. Log: `/private/tmp/c03-s02-qa-nested.log`, ngày 26/10/2026 21:34 giờ Việt Nam.
- Harness QA mới đã qua `pnpm exec eslint tests/contract`, `pnpm exec tsc --noEmit -p tests/contract/tsconfig.json`, `pnpm exec prettier --check tests/contract`.
- Vitest mặc định hiện chỉ include `apps/` và `packages/`; cấu hình trong `tests/contract/` chạy độc lập. Dev cần đưa các regression này vào bộ bắt buộc khi sửa, không chỉ chạy test cũ.

## Tiêu chí chấp nhận

| AC  | Kết quả            | Bằng chứng                                                                                                                                                                          |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | FAIL ở ca biên     | Luồng thành công có run/item, actor/source, ordinal/parent/depth trong `tenancy/audit.test.ts`; nhưng item con bị từ chối vẫn lưu applied khi cha catch.                            |
| 2   | FAIL ở ca biên     | Test tích hợp hiện có đúng insert/update/delete và rollback thông thường; regression QA cho thấy business/audit vẫn commit sau nested reject/error bị cha bắt.                      |
| 3   | Đạt các ca đã kiểm | Guard trong migration và test AC3 chặn insert/update/delete ngoài lệnh; run bịa/run cũ không đủ.                                                                                    |
| 4   | Đạt các ca đã kiểm | Helper bật/ép RLS, policy đọc/ghi và hai trigger; test catalog trên Postgres thật.                                                                                                  |
| 5   | Đạt các ca đã kiểm | Test workspace_id và identity.workspace phân tách theo id, đọc đúng workspace, update khác trả 0, insert khác bị RLS chặn.                                                          |
| 6   | FAIL ở ca biên     | Từ chối trước handler và reject truyền ra ngoài được lưu riêng đúng; nested workspace.forbidden bị cha catch thì applied, giữ nghiệp vụ và không có run rejected.                   |
| 7   | Đạt các ca đã kiểm | Catalog phát hiện bảng chưa đăng ký, RLS/FORCE tắt, từng trigger bị tắt; báo bảng và điều kiện, phục hồi về sạch.                                                                   |
| 8   | FAIL               | Test cũ xác nhận RLS cho cả ba bảng log, không scope trả rỗng, sys không đọc, pool sạch và lọc token/secret/email; regression mới cho thấy API key/private key vẫn lọt vào nhật ký. |

## Lỗi chặn

### 1. Lệnh con lỗi nhưng lô vẫn được áp dụng nếu lệnh cha bắt exception

- Vị trí: `packages/platform/command/index.ts:325-350`, đường `execute`/catch và kiểm trước commit.
- Tái hiện: lệnh con INSERT vào bảng đã đăng ký rồi `ctx.reject('qa.child_rejected')`; cha `try { await ctx.execute(...) } catch {}` và trả output hợp lệ. Lặp với `workspace.forbidden` và `throw new Error(...)` cho cùng kết quả.
- Thực tế: cả ba biến thể trả `applied`; mỗi biến thể còn một dòng nghiệp vụ, một audit, một run applied và hai item applied, bao gồm item con đã lỗi. Với thiếu quyền cũng không có run rejected riêng.
- Kỳ vọng: lỗi lệnh con làm toàn bộ lô rollback theo hợp đồng nguyên tử của S01-AC2 và ADR-002; nhật ký không gắn applied cho lệnh đã bị từ chối. Riêng workspace.forbidden cần rejected metadata ở transaction độc lập theo S02-AC6.
- Test: `tests/contract/command-nested-rollback.test.ts`, ba ca `rolls back the whole batch when a parent catches nested ...`.

### 2. API key/private key vượt bộ lọc bí mật ở cả journal và đăng ký audit

- Vị trí: `packages/platform/command/journal.ts:11` và `packages/platform/tenancy/migrations/sql/0005_command_audit.sql:138`.
- Tái hiện: `journalFields({ apiKey: 'qa-api-credential', api_key: 'qa-api-credential', private_key: 'qa-private-credential' }, ['apiKey', 'api_key', 'private_key'])` trả nguyên ba giá trị; đăng ký cột `api_key text` vào `audit_columns` cũng thành công trên Postgres thật.
- Kỳ vọng: không lưu bí mật xác thực kể cả khi cột/trường bị chọn nhầm vào allowlist, đúng AC8 và lời cam kết loại trường bí mật của hợp đồng nhật ký.
- Test: `excludes API keys and private keys even when opted into command history` và `rejects credential columns when registering business audit fields`.

## Review và giới hạn

- Hai test API thay đổi kỳ vọng từ không mở transaction sang một transaction nhật ký có căn cứ ở AC6; vẫn assert handler không chạy. Số hàm migration thay đổi khớp migration mới, không thấy test bị skip/xóa hoặc nới tiêu chí.
- Audit/run/items dùng khóa ngoại gồm workspace; outbox vẫn trong transaction; helper là SECURITY INVOKER, quyền đăng ký chỉ migration; không thêm gọi dịch vụ ngoài hoặc import xuyên module.
- S02 không có UI riêng theo luồng đã duyệt: không có màn mới để kiểm 360/1280, bàn phím hoặc trạng thái mạng. E2e web hiện hành đã xanh; không dùng prototype làm chứng cứ backend. Dry-run/duyệt/hoàn tác là S03–S05, webhook là C04 nên không áp dụng cho S02.
- Chưa PASS và không merge. Sau sửa cần review diff từ SHA trên, chạy lại các regression lỗi, mở rộng phần nền tảng bị ảnh hưởng và xác minh đủ check bắt buộc trên SHA cuối.
