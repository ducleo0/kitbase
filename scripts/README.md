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
