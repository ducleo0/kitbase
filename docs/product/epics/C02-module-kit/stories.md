# C02 · Module, kit và manifest — stories và tiêu chí nghiệm thu

> Trạng thái: **spec chờ duyệt** · PM · 28/10/2026 · Nguồn: `origin/main` tại `d3f8ef04c02441addf80504dae57ce9a157ed836`.
> Đề xuất dưới đây cần người dùng duyệt theo Q1–Q7 trong [brief](brief.md). Chưa tạo issue. Mọi story là **size:core**; QA core nghiệm thu.

## Thứ tự và cách kiểm

- S01 → S02 → S03; S04 và S10 kiểm được độc lập theo hợp đồng S01/S02.
- S03 + S04 → S05 → S06; S05 → S07 → S08; S09 ghép các khả năng S05–S08 sau khi UX được duyệt. S10 là cổng nghiệm thu xuyên suốt, không đợi cuối epic mới kiểm ranh giới.
- S01–S04/S10 dùng fixture test trung lập, không thêm module sản phẩm. Mỗi story phải chứng minh hành vi qua hợp đồng công khai và lỗi quan sát được; không chỉ hoàn thành một lớp API.
- Cài/gỡ/seed ghi dữ liệu qua C03; kiểm cả dry-run, apply, rollback, audit, outbox và RLS trên Postgres thật khi có dữ liệu workspace. Không cần C04 hoặc C05 để chạy các ca nghiệm thu này.
- Không story nào tự triển khai consumer, subscriber, worker hay admin nghiệp vụ tự sinh. Tên fixture, khoá lỗi và mô tả trong test không trở thành copy giao diện; copy mới ở S09 do UX bàn giao.

---

### C02-S01 · Khai báo và kiểm một module bằng hợp đồng công khai

**Là** người phát triển module, **tôi muốn** khai báo một module có kiểm tra ngay từ hợp đồng **để** nền tảng nhận được khả năng của module mà không cần viết nhánh xử lý riêng.

**Tiêu chí chấp nhận**

1. Given fixture module hợp lệ theo ADR-005, When khai báo bằng SDK và đăng ký kiểm tra, Then lấy được ID, semver, phụ thuộc, metadata bảng, quyền và các hợp đồng lệnh/truy vấn/sự kiện; các phần tuỳ chọn không bắt buộc có bộ chạy C04/C05/C08 mới khai báo được.
2. Given ID sai mẫu, tên lệnh/truy vấn/sự kiện/quyền sai namespace hoặc tên trùng trong module, When kiểm manifest, Then từ chối và chỉ rõ module cùng tên/trường vi phạm.
3. Given quyền chưa khai, `all_members` ở module thường, ngoại lệ `account` không hợp lệ hoặc lệnh identity cho phép agent, When kiểm, Then `validatePermissionManifest` dùng chung từ C01-S07 từ chối; không tạo bộ quy tắc quyền thứ hai. Quyền truy vấn dùng hợp đồng `defineQuery` đã có.
4. Given lệnh thiếu inverse/lý do, `emits` trỏ sự kiện không có, sự kiện thiếu schema/phiên bản, hoặc tool agent trỏ tên không tồn tại, When kiểm, Then manifest bị từ chối. Tool trỏ lệnh `agent: forbidden` không được đăng ký.
5. Given module có tool trỏ truy vấn, lệnh write và lệnh external hợp lệ, When đọc metadata công cụ, Then rủi ro lần lượt suy ra là read, write và external từ hợp đồng đích, không nhận giá trị khai lại để giảm mức rủi ro.
6. Given fixture khai metadata tuỳ chọn như admin, subscriptions hoặc storefront, When kiểm, Then chỉ kiểm hình dạng và tham chiếu đã được khai; không khởi động subscriber, dựng màn hình hoặc gọi dịch vụ ngoài.

**Agent:** nhận được mô tả và các tham chiếu thao tác được phép từ manifest; chưa sinh hoặc chạy công cụ agent. Lệnh forbidden không được biến thành công cụ.
**Ngoài phạm vi:** module nghiệp vụ, bộ máy trạng thái/tự động hoá, thực thi subscriber, render admin, thiết kế lại SDK lệnh/quyền đã có.
**Phụ thuộc:** C01-S07, C03-S01; ADR-005 §1/§3/§6 và `module-manifest.md` §3. Không cần UX; dùng ADR hiện hành, chỉ chuyển Tech Lead nếu phát hiện hợp đồng còn thiếu ngoài Q đã ghi. **Size:** core.

---

### C02-S02 · Khai báo kit dữ liệu thuần và bắt tham chiếu sai

**Là** người đóng gói kit, **tôi muốn** chọn module và cấu hình bằng dữ liệu có kiểm tra **để** lỗi kit được phát hiện trước khi Chủ cài vào workspace.

**Tiêu chí chấp nhận**

1. Given kit fixture chỉ tham chiếu hợp đồng công khai của module fixture, When kiểm kiểu và kiểm manifest, Then chấp nhận danh sách module/khoảng phiên bản, cấu hình, quyền staff, seed tuỳ chọn và metadata preset hợp lệ theo ADR-005 §2.
2. Given kit chứa hàm, giá trị không thể khôi phục nguyên vẹn qua JSON hoặc import code thực thi của module, When kiểm, Then từ chối; kit hợp lệ thoả `JSON.parse(JSON.stringify(kit))` bằng dữ liệu kit ban đầu.
3. Given kit trỏ module, quyền, lệnh seed, sự kiện, trường, truy vấn hoặc section không có trong hợp đồng mà kit được dùng, When kiểm, Then từ chối và chỉ rõ đường dẫn tham chiếu sai; input seed không khớp schema lệnh cũng bị từ chối.
4. Given kit cấp quyền staff không được khai, quyền `owner_only` hoặc ngoại lệ chỉ dành cho nền tảng, When kiểm bằng validator dùng chung C01-S07, Then từ chối toàn bộ kit; kit không thể định nghĩa thêm vai trò hoặc đổi chính sách quyền của module.
5. Given tự động hoá mẫu tạo chu trình qua cạnh lệnh → `emits` → sự kiện được nghe, When kiểm tĩnh, Then từ chối và chỉ rõ chu trình; bộ fixture không chu trình được chấp nhận mà không chạy bộ máy luật.
6. Given kit không có seed hoặc các phần tuỳ chọn rỗng theo hợp đồng được duyệt, When khai báo, Then vẫn hợp lệ; không bị buộc thêm nghiệp vụ ngành hoặc tự động hoá để đăng ký kit.

**Agent:** có thể đọc metadata để giải thích nội dung kit ở C08; C02 không cho agent thực thi logic nằm trong kit.
**Ngoài phạm vi:** kit “Khởi đầu”, kit ngành, trình soạn kit, chạy tự động hoá/website/onboarding; kit không chứa logic riêng.
**Phụ thuộc:** C02-S01, C01-S07; ADR-005 §2/§6. Q3 cần chốt trước khi dùng kit có preset trong cài đặt S07, không chặn bộ kiểm khai báo thuần. Không cần UX. **Size:** core.

---

### C02-S03 · Tra cứu registry, phiên bản và cấu hình theo workspace

**Là** người vận hành nền tảng, **tôi muốn** biết manifest nào đã deploy và workspace đang dùng bản nào **để** lần cài và bản nháp luôn tham chiếu được hợp đồng xác định.

**Tiêu chí chấp nhận**

1. Given tập module/kit hợp lệ được điểm ghép ứng dụng truyền vào, When khởi tạo registry, Then tra được theo ID/phiên bản và lấy được thứ tự phụ thuộc; `packages/platform` không import module/kit cụ thể.
2. Given thiếu phụ thuộc, khoảng semver không khớp, vòng phụ thuộc hoặc ID/phiên bản trùng với nội dung khác, When nạp registry, Then từ chối tập đăng ký với danh sách nguyên nhân; không phục vụ registry chỉ nạp một phần.
3. Given bản deploy hợp lệ được đăng ký lặp lại, When đồng bộ bản chụp phiên bản, Then không tạo bản trùng hoặc đổi nội dung của cùng ID/phiên bản đã ghi; có thể truy ngược phiên bản trong trạng thái cài/nhật ký tới bản chụp tương ứng theo hợp đồng snapshot được Tech Lead duyệt.
4. Given workspace A/B có trạng thái cài và overlay khác nhau, When đọc trong ngữ cảnh A, Then chỉ nhận trạng thái/cấu hình của A; thiếu quyền hoặc ngữ cảnh workspace hợp lệ thì không trả cấu hình riêng của workspace.
5. Given cùng khoá có mặc định module, cấu hình kit và overlay workspace, When tính cấu hình hiệu lực, Then overlay thắng kit, kit thắng mặc định; khoá chỉ có ở lớp dưới vẫn còn, đọc không ghi ngược hoặc làm mất overlay.
6. Given bản deploy mới khác phiên bản đã cài, When tra trạng thái workspace, Then giữ đúng phiên bản ghi nhận, không tự nâng hay trộn hợp đồng mới vào bản nháp cũ; trường hợp không còn code phù hợp phải trả trạng thái/lỗi theo quyết định Q7, không thực thi âm thầm bằng bản khác.
7. Given bảng trạng thái cài/cấu hình của workspace được tạo, When ghi ngoài Lớp lệnh hoặc truy cập bằng workspace khác, Then database từ chối theo cơ chế đăng ký bảng nghiệp vụ C03-S02; metadata deploy toàn nền tảng không chứa dữ liệu riêng của workspace.

**Agent:** nhận được mô tả phiên bản/cấu hình đã cài trong quyền người đang chat ở C08; không được đọc overlay workspace khác hoặc tự sửa registry.
**Ngoài phạm vi:** tải module từ DB/Internet, công cụ nâng cấp, màn sửa overlay, cache dựa trên sự kiện C04.
**Phụ thuộc:** C02-S01/S02, C01-S03/S07, C03-S02; ADR-005 §4/§6. **Cần tech-lead:** Q3/Q5/Q7 về snapshot có tham chiếu code, lưu preset và phiên bản không còn được deploy; không tự quyết mô hình dữ liệu chưa được ADR bao phủ. Không cần UX. **Size:** core.

---

### C02-S04 · Chứng minh bảng, metadata và kiểu của module khớp nhau

**Là** người phát triển module, **tôi muốn** phát hiện lệch giữa migration, metadata và kiểu dữ liệu **để** tính năng khai trong manifest không đọc sai hoặc bỏ sót dữ liệu workspace.

**Tiêu chí chấp nhận**

1. Given module fixture có bảng đã migrate và metadata tương ứng, When chạy kiểm hợp đồng trên database thật, Then đối chiếu bảng/cột theo cả hai chiều đạt; thiếu cột trong manifest hoặc khai cột không có trong DB đều báo đúng tên bảng/cột.
2. Given module có bảng phụ mở rộng thực thể của module khác, When kiểm, Then bảng phụ thuộc sở hữu schema module mở rộng, tham chiếu đúng thực thể công khai và phụ thuộc đã khai; khai sửa bảng của module khác bị từ chối.
3. Given bảng nghiệp vụ fixture có `workspace_id`, When chạy kiểm bảo vệ, Then chứng minh đã đăng ký RLS, trigger audit và chặn ghi ngoài lệnh bằng C03-S02; thiếu bất kỳ bảo vệ bắt buộc nào làm kiểm tra thất bại.
4. Given kiểu database của module được sinh, When kiểm đầu ra, Then chỉ chứa bảng thuộc schema của module đó; thay schema mà chưa cập nhật kiểu làm kiểm tra thất bại.
5. Given migration fixture tạo/sửa đối tượng ngoài schema sở hữu, tên không kèm schema hoặc khoá ngoại sang module không có trong `dependsOn` (trừ `identity.workspace`), When kiểm migration, Then từ chối và chỉ rõ vi phạm.
6. Given module chưa cài cho bất kỳ workspace nào, When cài fixture bằng S05, Then schema/bảng đã có từ deploy và số lần chạy DDL trong thao tác cài bằng không.

**Agent:** chưa có thao tác mới; metadata hợp lệ là đầu vào cho các công cụ đọc/nháp của C08.
**Ngoài phạm vi:** bảng tự tạo, schema riêng theo workspace, module Liên hệ/Công việc, bộ truy vấn ghép trường mở rộng hoặc màn admin.
**Phụ thuộc:** C02-S01, C03-S02; ADR-005 §B/§C/§6, hợp đồng phân tách workspace được ADR-005 dẫn. Dùng ADR hiện hành; nếu kiểm tra khả thi nêu ở cuối ADR-005 thất bại thì cần Tech Lead xử lý trước khi đổi phương án. Không cần UX. **Size:** core.

---

### C02-S05 · Chủ cài module qua bản nháp và duyệt

**Là** Chủ workspace, **tôi muốn** xem trước rồi cài một module cùng phụ thuộc cần thiết **để** bật khả năng mới có kiểm soát và biết dữ liệu nào sẽ đổi.

**Tiêu chí chấp nhận**

1. Given module và phụ thuộc tương thích trong registry, When Chủ chạy thử `platform.install_module` qua C03, Then bản nháp nêu module/phiên bản, phụ thuộc sẽ bật và cấu hình thay đổi; không ghi trạng thái cài, dữ liệu module hoặc outbox đã commit.
2. Given bản nháp còn hợp lệ, When Chủ duyệt, Then trạng thái active và phiên bản của module/phụ thuộc được ghi theo thứ tự phụ thuộc trong một lô C03; có nhật ký và `platform.module_installed` trong outbox cùng transaction, không chạy DDL hoặc gọi worker.
3. Given lỗi ở một module phụ thuộc, When áp dụng, Then toàn bộ lô rollback; không còn trạng thái active hay outbox của phần đã chạy trước đó.
4. Given module cùng phiên bản đã active, When cài lại hoặc gửi lại cùng khoá chống trùng, Then không tạo lần cài/sự kiện/seed mới; Given yêu cầu nâng phiên bản ngoài phạm vi, Then từ chối rõ lý do thay vì tự nâng.
5. Given Nhân viên, người ngoài workspace hoặc agent muốn áp dụng trực tiếp, When gọi endpoint/lệnh, Then bị từ chối và không đổi dữ liệu; quyền của Chủ được kiểm lại khi duyệt, không chỉ lúc tạo bản nháp.
6. Given registry, dữ liệu cài hoặc quyền thay đổi sau khi xem trước, When duyệt, Then dùng cơ chế C03 để từ chối hoặc yêu cầu duyệt bản nháp mới; không áp dụng kế hoạch khác với bản đã xem.
7. Given module `core: true` đã đăng ký, When kiểm workspace mới/đã có theo cơ chế Q4 được duyệt, Then module luôn khả dụng và trạng thái được ghi nhận qua C03; không có tên module ngành gắn cứng trong nền tảng.

**Agent:** chỉ đề xuất bản nháp cài trong quyền Chủ đang chat; không duyệt hoặc áp dụng. C08 mới cung cấp tool/chat thật.
**Ngoài phạm vi:** seed tuỳ ý khi cài module lẻ, nâng phiên bản, chạy DDL, kích hoạt bằng subscriber, giao diện quản lý (S09).
**Phụ thuộc:** C02-S03/S04, C01-S07, C03-S01–S04; ADR-005 §5. **Cần tech-lead:** Q4/Q6 về module core và inverse của vòng đời; cổng quyền theo Q2 cần người dùng duyệt. **Size:** core.

---

### C02-S06 · Vô hiệu hoá module, chặn sử dụng và cài lại giữ dữ liệu

**Là** Chủ workspace, **tôi muốn** ngừng dùng một module mà giữ dữ liệu **để** thu gọn khả năng đang dùng và có thể bật lại an toàn.

**Tiêu chí chấp nhận**

1. Given module active không phải core và không còn module active phụ thuộc vào nó, When Chủ chạy thử rồi duyệt `platform.uninstall_module`, Then chuyển sang disabled qua C03, có nhật ký và sự kiện vòng đời khai trong manifest được ghi outbox; không xoá bảng hoặc dữ liệu nghiệp vụ.
2. Given còn module active phụ thuộc trực tiếp hoặc gián tiếp, When chạy thử gỡ, Then bị chặn và trả danh sách module đang ngăn gỡ; không tự gỡ dây chuyền. Given module core, Then từ chối gỡ dù không có module khác phụ thuộc.
3. Given module chưa cài hoặc disabled ở workspace A, When gọi trực tiếp lệnh/truy vấn của module bằng quyền từng có, Then cổng thực thi chặn trước handler; workspace B vẫn dùng module active bình thường. Quyết định không cần sự kiện được chuyển phát hoặc tải lại trang.
4. Given metadata lệnh/truy vấn/tool/admin của module disabled, When bên tiêu thụ đọc danh sách khả năng khả dụng cho workspace, Then chúng không được công bố; gọi thẳng bằng tên đã biết vẫn bị chặn. Không cần C05/C08 có giao diện thật để kiểm hợp đồng này.
5. Given module đã disabled có dữ liệu fixture, When Chủ cài lại cùng phiên bản qua S05, Then kích hoạt lại và giữ nguyên ID/nội dung dữ liệu; quyền staff chỉ khôi phục theo chính sách hiện tại, không lấy quyền cũ đã bị thu hồi.
6. Given người không phải Chủ hoặc sai workspace, When yêu cầu gỡ/cài lại, Then từ chối không đổi trạng thái; Given module đã disabled, When gửi lại cùng yêu cầu gỡ, Then không lặp thay đổi hay sự kiện.
7. Given bản nháp nghiệp vụ được tạo trước khi gỡ module, When module đã disabled rồi người dùng duyệt bản nháp đó, Then bị từ chối và không ghi nghiệp vụ; quyền/trạng thái cài phải được kiểm tại lúc thực thi.

**Agent:** có thể đề xuất gỡ/kích hoạt lại cho Chủ theo hợp đồng cho phép, không tự áp dụng; không còn nhận công cụ của module disabled.
**Ngoài phạm vi:** xoá dữ liệu, gỡ kit, xử lý việc nền đang chạy, dừng luật tự động hoá đã chạy ở C09; C02 chưa có các bộ chạy đó.
**Phụ thuộc:** C02-S05, C01-S07, C03-S01–S04; ADR-005 §5. **Cần tech-lead:** Q4/Q6; xác định điểm nối chung kiểm active cho lệnh/truy vấn nếu hợp đồng hiện có chưa bao phủ, không xây bộ truy vấn C05. Không cần UX riêng ngoài S09. **Size:** core.

---

### C02-S07 · Cài kit cùng cấu hình và quyền mặc định bằng một lần duyệt

**Là** Chủ workspace, **tôi muốn** xem rõ kit sẽ bật những gì rồi duyệt cả kế hoạch **để** không tự ghép từng module và không bị áp cấu hình ngoài ý muốn.

**Tiêu chí chấp nhận**

1. Given workspace chưa có kit và kit fixture hợp lệ, When chạy thử `platform.install_kit`, Then bản nháp liệt kê module/phụ thuộc/phiên bản sẽ cài hoặc đã có, cấu hình đổi, quyền staff đổi, lựa chọn seed và preset chưa có bộ chạy theo Q3; không lưu thay đổi nghiệp vụ.
2. Given bản nháp được Chủ duyệt, When mọi bước thành công, Then module được kích hoạt qua hợp đồng S05, phiên bản kit và cấu hình/quyền được ghi trong cùng lô C03; `platform.kit_installed` cùng sự kiện module cần thiết vào outbox, không chờ consumer để hoàn tất.
3. Given một bước cài hoặc kiểm quyền/cấu hình thất bại, When áp dụng, Then rollback toàn bộ lô, kể cả module đã bật trước đó trong lô; không đổi module vốn đã active trước lần cài thất bại.
4. Given overlay workspace đã có, When cài cấu hình kit, Then overlay vẫn thắng theo S03; quyền thực tế của request tiếp theo dùng chính sách hiện tại từ C01-S07, kit không thể cấp quyền `owner_only` cho staff hoặc làm quyền module disabled có hiệu lực.
5. Given cùng kit/phiên bản đã cài, When gửi lại yêu cầu, Then không tạo cấu hình, quyền hoặc seed trùng; Given kit khác hoặc phiên bản khác, Then từ chối theo giới hạn Q1/Q7 đã duyệt và không ghi đè cấu hình đang dùng.
6. Given kit chứa metadata tự động hoá/website/onboarding, When cài theo quyết định Q3 được duyệt, Then metadata được lưu/tra cứu theo hợp đồng đã duyệt nhưng không có luật, site hay onboarding được báo là đã chạy; không có đường ghi tạm bỏ qua C03 hoặc consumer C04.
7. Given quyền, manifest hoặc cấu hình hiện tại đổi sau chạy thử, When duyệt, Then áp cơ chế kiểm lại của C03 và yêu cầu duyệt lại nếu kế hoạch đổi; Nhân viên/agent không có đường tự duyệt.

**Agent:** đề xuất kit và soạn bản nháp trong quyền Chủ; không tự chọn đồng ý seed, không tự cài hoặc tăng quyền staff.
**Ngoài phạm vi:** nhiều kit đồng thời, chuyển kit, nâng kit, gỡ kit, chạy tự động hoá/site/onboarding; seed thực thi ở S08.
**Phụ thuộc:** C02-S02/S03/S05, C01-S07, C03-S01–S04; ADR-005 §2/§4/§5. **Cần tech-lead:** Q1/Q3/Q5/Q6/Q7 trước khi code; dùng Q2 cho cổng quyền. Không cần UX riêng ngoài S09. **Size:** core.

---

### C02-S08 · Chỉ thêm dữ liệu mẫu khi Chủ chọn và duyệt lệnh

**Là** Chủ workspace, **tôi muốn** quyết định có thêm dữ liệu mẫu lúc cài kit **để** thử tính năng mà không bị trộn dữ liệu ngoài ý muốn.

**Tiêu chí chấp nhận**

1. Given kit có seed tuỳ chọn, When chạy thử mà chưa chọn seed, Then kế hoạch cài không chứa lệnh thêm dữ liệu mẫu; hệ thống không suy đồng ý từ việc chọn kit hoặc lời đề xuất của agent.
2. Given Chủ chọn seed, When chạy thử cài kit, Then từng lệnh seed được kiểm schema/quyền/phụ thuộc và có thay đổi dự kiến trong bản nháp C03; không insert trực tiếp bảng hoặc để lại dữ liệu sau dry-run.
3. Given bản nháp có seed hợp lệ được duyệt, When áp dụng, Then seed chạy qua Lớp lệnh trong cùng lô nguyên tử với cài kit, có nhật ký và outbox theo hợp đồng lệnh; một lệnh seed bị từ chối làm rollback cả lần cài.
4. Given yêu cầu được gửi lặp lại hoặc kit/phiên bản đã được cài trước đó, When cài lại cùng nội dung, Then không sinh thêm bản ghi mẫu; thao tác chạy lại seed độc lập không được cung cấp ở C02.
5. Given seed trỏ lệnh external, forbidden đối với agent trong ngữ cảnh đề xuất hiện tại, không đủ quyền, hoặc module không thuộc kế hoạch cài, When kiểm kế hoạch, Then bị từ chối với lý do; không gọi dịch vụ ngoài để tạo dữ liệu mẫu.
6. Given seed có lệnh không hoàn tác được theo chính sách Q6, When xem bản nháp, Then lý do thể hiện trước khi duyệt; Given dữ liệu bị sửa tiếp sau cài, When có yêu cầu inverse, Then cơ chế C03 không ghi đè xung đột.

**Agent:** có thể mô tả seed và đưa lựa chọn cho Chủ; chỉ soạn lệnh seed được phép, không tự đồng ý hay thực thi.
**Ngoài phạm vi:** nhập dữ liệu thật, nhập Excel, seed chứa thông tin cá nhân thật hoặc gọi dịch vụ ngoài, nút chạy lại/xoá toàn bộ dữ liệu mẫu.
**Phụ thuộc:** C02-S07, C03-S01–S04 và hợp đồng inverse C03-S05; ADR-005 §2/§5. **Cần tech-lead:** Q6 về lô seed/inverse trước khi code. Không cần UX riêng ngoài S09. **Size:** core.

---

### C02-S09 · Chủ quản lý cài đặt và duyệt kết quả trên điện thoại

**Là** Chủ workspace, **tôi muốn** biết module/kit nào đang dùng và thao tác cài/gỡ từ một luồng có xem trước **để** tự kiểm soát khả năng của workspace mà không cần thao tác kỹ thuật.

**Tiêu chí chấp nhận**

1. Given Chủ mở quản lý cài đặt, When workspace có hoặc chưa có kit/module, Then thấy đúng trạng thái, phiên bản và lựa chọn hợp lệ theo thiết kế UX đã duyệt; trạng thái rỗng không hiển thị fixture kiểm thử hoặc kit chưa deploy.
2. Given Chủ chọn cài kit/module hoặc gỡ module, When tiếp tục theo luồng đã duyệt, Then xem được bản nháp từ S05–S08 với phụ thuộc, cấu hình/quyền đổi, lựa chọn seed và giới hạn hoàn tác; chỉ áp dụng sau thao tác duyệt rõ ràng của người dùng.
3. Given thiếu phụ thuộc, module core/đang được dùng hoặc kit khác đã cài, When thao tác bị chặn, Then người dùng nhận lý do và biết điều kiện cần xử lý theo nội dung UX; không báo thành công khi lệnh thất bại.
4. Given request mất kết nối hoặc bị gửi lại trong khi cài, When tải lại kết quả, Then trạng thái khớp dữ liệu đã commit, không cài/seed hai lần; lỗi vẫn cho phép kiểm lại trạng thái thật.
5. Given Chủ chuyển workspace A sang B, When dữ liệu A phản hồi muộn hoặc quyền bị thu hồi, Then không hiển thị trạng thái/cấu hình A trong B và không cho thao tác bằng quyền cũ; Nhân viên hoặc người ngoài không đọc/ghi qua API vượt chính sách Q2.
6. Given màn hình rộng 360px và 1280px, When đi hết luồng chính, Then không tràn ngang, nội dung bản nháp/lý do chặn đọc đủ và điều khiển chính dùng được theo mẫu đã duyệt; có ảnh lưu cho người dùng test, kiểm bố cục bằng assertion trước.
7. Given kit có preset chờ epic sau theo Q3, When xem chi tiết/bản nháp, Then phân biệt được dữ liệu đã lưu và khả năng chưa thực thi, không báo tự động hoá/website đã hoạt động.

**Agent:** không thêm chat/tool UI; agent sau này dùng cùng hợp đồng cài/gỡ, không có quyền cao hơn người đang chat.
**Ngoài phạm vi:** marketplace, màn chỉnh manifest/overlay, danh sách/form dữ liệu nghiệp vụ tự sinh, onboarding chọn ngành.
**Phụ thuộc:** C02-S05–S08, C01-S07, C03-S03/S04; ADR-005 §5. **Cần UX:** thiết kế luồng quản lý/trạng thái rỗng/lỗi, xem trước/duyệt, seed và copy trên điện thoại; Q2/Q3 phải được duyệt, không tự chọn màn/component. **Size:** core.

---

### C02-S10 · Chặn phá ranh giới module và thay đổi hợp đồng không khai báo

**Là** người bảo trì nền tảng, **tôi muốn** CI bắt import sai và hợp đồng đổi không tăng phiên bản **để** thêm module/kit không làm hỏng module khác hoặc đưa nghiệp vụ vào lõi.

**Tiêu chí chấp nhận**

1. Given fixture import nội bộ module khác hoặc import manifest từ nơi không được ADR-005 cho phép, When chạy kiểm ranh giới, Then thất bại và chỉ rõ cạnh vi phạm; import `/contract` hợp lệ của phụ thuộc đã khai vẫn đạt.
2. Given platform import module/kit/connector, kit import code chạy ngoài SDK/hợp đồng, module có phụ thuộc vòng, hoặc thư mục commands import HTTP/connector, When kiểm, Then thất bại; package exports không cho resolve đường dẫn nội bộ bị cấm.
3. Given `dependsOn` khác quan hệ phụ thuộc package, When kiểm, Then báo sai lệch; migration/kiểu/manifest không khớp tiếp tục bị S04 bắt trong cùng cổng kiểm phù hợp.
4. Given hợp đồng công khai bỏ tên/đổi kiểu schema hoặc bỏ khoá quyền, When so với nhánh gốc, Then kiểm yêu cầu tăng major và changelog; thêm hợp đồng yêu cầu ít nhất minor và ghi thay đổi. Tăng phiên bản mà thiếu changelog không đủ để qua kiểm.
5. Given chỉ đổi triển khai nội bộ không đổi hợp đồng, When so hash theo quyết định Q5, Then không bị báo thay đổi phá hợp đồng giả; fixture lỗi và đúng của từng trường hợp đều có kết quả xác định.
6. Given thêm module/kit fixture trung lập tại điểm ghép ứng dụng, When chạy bộ nghiệm thu xuyên suốt, Then đăng ký → cài → gọi trong quyền → gỡ → bị chặn → cài lại giữ dữ liệu đạt mà không sửa code lõi, không cần C04/C05/C06 hoạt động.
7. Given manifest/schema sự kiện đổi, When bàn giao PR triển khai, Then có ghi chú thay đổi tương ứng và kết quả kiểm trên SHA cuối; không hạ kiểm hiện có để chấp nhận fixture sai.

**Agent:** không có thao tác sản phẩm mới; các công cụ tương lai chỉ được sinh từ hợp đồng đã qua kiểm.
**Ngoài phạm vi:** marketplace, sandbox code không tin cậy, tự tạo module bằng agent, thay cấu hình workflow ngoài nhu cầu giữ ranh giới đã duyệt.
**Phụ thuộc:** C02-S01/S02/S04; nghiệm thu xuyên suốt cần S05–S08. ADR-005 §4/§6. **Cần tech-lead:** Q5 về hash/snapshot; quy tắc import còn lại dùng ADR đã duyệt, không cần UX. **Size:** core.
