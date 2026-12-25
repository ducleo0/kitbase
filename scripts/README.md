# Công cụ quy trình

Python 3.9+, Git; GitHub cần `gh` đã đăng nhập, hook test cần `jq`, kiểm sản phẩm cần `pnpm`. Không đọc `.env` hoặc in token. Nếu shell chưa có PATH, thêm `~/.local/bin` theo CLAUDE.md.

## GitHub chỉ đọc

```sh
python3 scripts/github.py pr 12
```

Thay chuỗi lệnh lấy PR → SHA → danh sách run → từng job/step bằng một lệnh. Xuất JSON gồm PR, file đổi, CI pull_request khớp SHA, hạn chế. Không tải log dài, không poll, không comment, nhận issue, tạo PR, push hoặc merge. Dùng `gh run view <id> --log-failed` khi cần điều tra lỗi; không gửi log chứa dữ liệu nhạy cảm vào chat.

QA phải đọc diff, workflow và job/step thực chạy. Không dùng run cũ xanh thay cho run mới đỏ/chưa xong. Không tìm thấy run, 403, SHA thay đổi hoặc kết quả bị giới hạn đều cần kiểm bổ sung. Script không nhận diện rủi ro bảo mật hoặc tự kết luận PASS. Cơ chế CI merge-ref/fork không ánh xạ được về head SHA sẽ không được tự công nhận; xác minh trực tiếp hoặc chạy local.

Các thao tác ghi vẫn dùng `gh issue`/`gh pr` rõ ràng theo phạm vi được giao. Với body nhiều dòng, ghi file rồi dùng `--body-file`; không nội suy nội dung vào shell. Merge vẫn cần người dùng cho phép. Không thêm wrapper merge tự động.

## Chạy kiểm tra và lưu bằng chứng

```sh
python3 scripts/check.py repo
python3 scripts/check.py product
python3 scripts/check.py product --only lint typecheck
```

- `repo`: test hook và các ca kiểm công cụ quy trình. CI hiện tại chỉ có scope này, chưa chứng minh sản phẩm đạt.
- `product`: yêu cầu đủ script lint/typecheck/test/e2e trong package.json. Thiếu là lỗi, không tự bỏ qua. Script chạy được vẫn cần review để tránh script rỗng hoặc test không bao phủ tiêu chí.
- `--only`: chạy phần thiếu hoặc ảnh hưởng; không đại diện cho cả bộ kiểm. Check riêng như build/contract/eval phải chạy thêm nếu story/CI yêu cầu.
- Mã thoát khác 0 khi bất kỳ check lỗi. Log đầy đủ và summary.json ở thư mục tạm `kitbase-check-*`, JSON đầu ra chỉ có SHA, dirty, kết quả, đường dẫn log. Khi cần lưu lâu dài, chuyển bằng chứng đã soát bí mật vào PR/issue.
- `worktree_dirty=true` nghĩa là kết quả chưa chứng minh commit HEAD. Chốt commit và có CI hoặc chạy lại trên checkout sạch trước nghiệm thu. Công cụ không khóa checkout; không sửa file đồng thời khi chạy kiểm tra.

Không thay việc phán đoán tiêu chí, review UI hay kiểm bảo mật bằng script. Ưu tiên tự động hóa thao tác lặp có đầu vào/đầu ra xác định.

## Gói story

```sh
pnpm story:pack --story C01-S05
```

Ghi `.workflow-results/pack-<mã>.md` để Dev/QA đọc một lần thay cho tự tìm trong `docs/`. Gói trích:

1. Mục `### <mã>` trong `docs/product/epics/<epic>-*/stories.md`.
2. Dòng `| SNN …` của bảng "Story → ADR áp dụng" và mục `### SNN` trong `docs/architecture/epics/<epic>.md`.
3. Từng mục `### N.` dưới "## Quyết định" của ADR được dẫn (`ADR-014 §1–§4`). ADR dẫn không kèm mục chỉ ghi đường dẫn.
4. Màn trong `docs/design/screens/src/<epic>-demo.tpl.html` có tiêu chí `SNN-*`, kèm khoá copy màn dùng.
5. Dòng của các khoá đó trong `docs/design/copy/vi.md`.
6. File trong dòng **Chạm:** của task: số dòng và tên export, không có thân hàm.

Không tìm thấy story thì `ok: false`, không ghi file. Thiếu nguồn khác thì ghi vào `warnings`. Gói chỉ là trích dẫn; tài liệu gốc vẫn là nguồn sự thật. Đổi cấu trúc tài liệu (tên mục, bảng ADR, sổ màn) thì cập nhật script và test trong `workflow-tools.test.mjs`.

## Phạm vi job CI (`.github/workflows/ci.yml`)

Job `changes` so file đổi (base...head) rồi quyết định job nào chạy; job bị bỏ qua được GitHub tính là thành công với required checks. Lỗi khi so sánh thì chạy đủ.

- `repo-checks`: luôn chạy.
- `quality` (`pnpm verify:story`): bỏ qua khi PR/push chỉ đổi `docs/**` hoặc `*.md` ngoài `infra/`, `.claude/`, `scripts/`, `tests/` và ngoài các docs mà script/test đọc (`docs/design/**` gồm `copy/vi.md`, `docs/architecture/**`, `docs/product/epics/**`; các file này vẫn chạy `quality`). Mọi thay đổi code vẫn chạy đủ.
- `selfhost-smoke`: chạy với mọi thay đổi (vì code, migration, manifest, lockfile, `package.json`, `apps/**`, `packages/**` đều vào image); chỉ bỏ qua khi toàn bộ file đổi thuộc `docs/**`, `.claude/**`, `.codex/**`, `scripts/**`, `tests/e2e/**`, `.github/**` (trừ `ci.yml`) hoặc `*.md` ngoài `infra/selfhost/`. Lỗi so sánh thì chạy đủ.
- `concurrency`: PR có push mới thì huỷ run cũ; push lên `main` không bị huỷ.

QA: PR chỉ đổi tài liệu sẽ không có bằng chứng `quality`; điều này là chủ ý, không phải CI thiếu.

## resource-gate.mjs

Cổng chung cả máy cho test nặng, để nhiều phiên/agent không chạy e2e cùng lúc làm máy tràn swap. `pnpm e2e` (1 slot) và `pnpm test` (2 slot) đã đi qua cổng.

```
node scripts/resource-gate.mjs <tên> [--slots N] -- <lệnh> [tham số...]
```

- Khoá nằm ở `~/.cache/kitbase/locks/<tên>-<i>/` (đổi bằng `KITBASE_GATE_DIR`); slot của tiến trình đã chết được thu hồi tự động.
- Lấy được slot rồi vẫn chờ khi load 1 phút > `KITBASE_GATE_MAX_LOAD` (mặc định 1,5) × số CPU, hoặc RAM/swap trống < `KITBASE_GATE_MIN_FREE_MIB` (mặc định 1536). Quá `KITBASE_GATE_LOAD_WAIT_MIN` (15) phút thì chạy kèm cảnh báo.
- Chờ slot quá `KITBASE_GATE_LOCK_WAIT_MIN` (60) phút thì thoát mã 75.
- Bỏ qua khi có `CI` hoặc `KITBASE_GATE=off`.
