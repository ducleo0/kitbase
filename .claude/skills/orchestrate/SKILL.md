---
name: orchestrate
description: Quy tắc cho chat chính khi giao việc cho agent, chờ agent và báo cáo. Dev/QA/UX/PM con không cần đọc file này.
disable-model-invocation: true
---

# Điều phối agent

File này chỉ dành cho **chat chính** (phiên người dùng mở). Agent con (dev, qa, ux, pm, tech-lead và bản lite) không đọc file này.

Làm đúng từng bước. Khi một bước ghi giá trị cụ thể (ví dụ `timeout_ms: 3600000`), dùng đúng giá trị đó, không tự chọn giá trị khác.

## 1. Một phiên chỉ làm một bước

- Mỗi bước của epic là một phiên riêng: spec, UI demo, ADR, mỗi story code. Repo và issue đã giữ đủ bối cảnh.
- Một story (Dev → QA → vòng sửa → PASS) nằm trong cùng một phiên.
- Khi bước đã xong (PR đã merge hoặc người dùng đã duyệt), **dừng**. Trả lời người dùng: "Bước <mã> xong. Mở phiên mới cho bước tiếp theo: <mã bước>." Không làm bước tiếp theo trong phiên cũ.
- Phiên chỉ điều phối (không tự code) nên mở bằng **GPT-6 Luna · Light** (giá trị cấu hình `low`). File agent không tự đổi model chat chính.

## 2. Trước khi giao

1. Chạy `git fetch origin`.
2. Chạy `pnpm story:preflight --issue <số> --repo ducleo0/kitbase`; thêm `--continue` nếu story đang `status:in-progress` trên đúng nhánh.
3. Preflight báo lỗi: dừng, báo người dùng đúng dòng lỗi. Không giao việc.
4. Preflight đạt: ghi lại `source`, `revision` và `fingerprint` để đưa vào lời giao việc.
5. Trong worktree của story, chạy `pnpm story:pack --story <mã>` (ví dụ `C01-S05`). Lệnh ghi `.workflow-results/pack-<mã>.md` gồm tiêu chí chấp nhận, task kỹ thuật, mục ADR được dẫn, màn đã duyệt, dòng copy và bản đồ file trong vùng chạm. `ok: false` thì dừng và báo lỗi. Có `warnings` thì ghi vào lời giao việc. Ghi lại `path` (đường dẫn tuyệt đối) để đưa vào lời giao việc.
6. Nếu đang dùng bộ hướng dẫn local chưa commit, thêm `--instructions-from <checkout>` và xử lý lệch trước khi giao. Khi đang sửa chính bộ hướng dẫn, commit rồi dùng `--instructions-ref HEAD`.

## 3. Chọn vai

| Điều kiện | Vai | Model/effort (Codex) |
|---|---|---|
| Story `size:routine`, không đụng auth, phiên, phân quyền/RLS, tiền, dữ liệu khách, migration khó đảo ngược | `dev-lite`, rồi `qa-lite` | Luna · medium |
| Mọi story còn lại hoặc chưa chắc | `dev`, rồi `qa` | Sol · medium |
| Thiết kế mới | `ux` | Sol · medium |
| Chỉnh theo mẫu đã duyệt | `ux-lite` | Luna · medium |
| Quyết định kiến trúc mới (không phải mọi story core) | `tech-lead` | Sol · high |
| Spec, story, roadmap | `pm` | Sol · high |

- Model/effort lấy từ `.codex/agents/<vai>.toml`. Không tự đổi model đang chạy. Astra và Sol · high chỉ dùng khi người dùng tự chọn.
- Dev mới vẫn FAIL QA ở cùng lỗi sau một vòng sửa: dừng, báo người dùng và đề xuất chạy vòng sau bằng Sol · high. Không tự lặp thêm vòng.
- Mục tiêu: **một Dev + một QA cho một story.** Không tạo agent để nhắc tiến độ, format hay chạy lại lệnh.
- Nếu model/effort của chat chính khớp vai Dev thì chat chính tự code, không tạo Dev con. Khi đó vẫn phải tạo một QA với ngữ cảnh mới.
- Vai lite gặp rủi ro ngoài phạm vi: agent ghi bằng chứng vào issue/PR, chat chính chuyển sang vai core.

## 4. Tạo agent con (`spawn_agent`)

- Luôn dùng `fork_turns: "none"`. **Không bao giờ dùng `fork_turns: "all"`**: nó chép toàn bộ lịch sử chat chính sang agent con.
- `message` theo đúng mẫu dưới, không thêm nội dung file, không thêm lịch sử chat, không thêm kết luận của Dev khi giao QA:

```text
Vai: <dev|dev-lite|qa|qa-lite|ux|ux-lite|pm|tech-lead>
Việc: <C01-S03> · issue #<số> · PR #<số nếu có> · nhánh <c01/s03-ten-ngan> · SHA <nếu giao QA>
Hướng dẫn: <source> @ <revision> · fingerprint <fingerprint>
Gói story: <path từ pnpm story:pack>
Đọc thêm: <chỉ thứ gói chưa có, ví dụ comment QA FAIL; để trống nếu không có>
Vùng ghi: <theo vai>
Đầu ra: <PR mở vào main | comment QA PASS/FAIL/BLOCKED trên PR | file ...>
Trả lời chat chính: tối đa 15 dòng, không dán log.
```

## 5. Chờ agent và CI

**Thứ tự cố định, không chạy song song:** Dev bàn giao → CI đầy đủ xanh trên SHA cuối (`pnpm ci:result` exit `0`) → mới tạo QA. Không tạo QA khi Dev còn đang chạy hoặc CI chưa xong. PR #45 tạo QA lúc Dev còn sửa và push SHA mới, nên QA phải kiểm lại và hai phiên lớn cùng tiêu hạn mức.

- `wait_agent` luôn dùng `timeout_ms: 3600000`. Không dùng 1000, 10000, 50000, 60000, 120000 hay 300000.
- Giữa hai lần `wait_agent`, không chạy `git status`, `gh pr view`, `gh run view` để xem tiến độ. Chỉ hành động khi `wait_agent` trả về.
- `wait_agent` trả về: đọc câu trả lời ngắn của agent. Không mở lại log hay ngữ cảnh của agent.
- Chờ CI: chạy **một lần** `pnpm ci:result --run <id> --repo ducleo0/kitbase --sha <sha>` kèm `yield_time_ms: 300000`. Lệnh này tự chờ (mặc định 900 giây). Exit `2` (còn chạy) thì chạy lại đúng lệnh đó; không dùng `gh run view` lặp, không dùng `sleep`.
- CI đỏ: đọc đoạn lỗi script đã lưu, điều tra trước khi rerun.

## 6. Vòng sửa

- QA FAIL: tạo **Dev mới** (cùng vai, mục 4), không `send_message` cho Dev cũ. Ngữ cảnh Dev cũ đã chứa cả quá trình code; mỗi lệnh sửa trong đó gửi lại toàn bộ. Lời giao chỉ thêm: link comment QA FAIL, SHA đã review, `Đầu ra: commit sửa trên nhánh PR, comment SHA mới`. Dev mới đọc báo cáo QA và diff của đúng phần lỗi, không đọc lại toàn bộ story.
- Dev báo đã sửa: gửi `send_message` cho **đúng QA cũ**, chỉ gồm: SHA mới. QA tự review diff từ SHA cũ.
- Story khác hoặc đổi vai: tạo agent mới (mục 4).

## 7. Báo người dùng

- Chỉ báo khi có: PR mới, kết quả QA (PASS/FAIL/BLOCKED), CI đỏ, blocker, hoặc việc cần người dùng làm (test trên máy, duyệt, nói "merge").
- Mỗi lần báo tối đa 10 dòng, không lặp lại điều đã báo.
- Merge: chỉ chạy `gh pr merge <số> --squash` sau khi người dùng nói "merge".

## 8. Nguyên tắc chung

- Quyết định, hợp đồng và kết quả bàn giao nằm trong file, issue hoặc PR; thứ chỉ có trong chat coi như chưa có.
- Dev bàn giao hoàn chỉnh: code, unit/integration/e2e/contract test, endpoint, cổng, môi trường và cách kiểm từng tiêu chí. Không gọi QA giữa lúc code chỉ để viết test.
- QA dùng CI đầy đủ, thành công trên đúng SHA cho bộ tự động (xem các job/step thực chạy, không chỉ màu xanh); vẫn tự kiểm tiêu chí, ca biên và UI. CI thiếu hoặc bị bỏ qua thì chạy phần thiếu và lưu bằng chứng.
- Không xóa hoặc nới test để che lỗi; đổi kỳ vọng test phải có căn cứ trong tiêu chí đã duyệt và QA review.
