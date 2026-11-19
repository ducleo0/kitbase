# ADR-020 · Phục hồi đọc danh sách khi module phụ thuộc bị tắt

Trạng thái: **đã duyệt (Accepted)** · người dùng · 19/11/2026, gồm cả ba phạm vi ở mục “Nội dung người dùng đã duyệt”.
Ngày: 2026-11-19
Liên quan: [ADR-005](ADR-005-manifest-module-kit.md) §5, [ADR-009](ADR-009-truy-van-api-doc.md) §6–8, [ADR-015](ADR-015-khoa-quyen-loi.md) §3–4, [ADR-016](ADR-016-registry-vong-doi-module-kit.md) §5/§7; C05-S04 [#129](https://github.com/ducleo0/kitbase/issues/129), PR [#140](https://github.com/ducleo0/kitbase/pull/140).

## Bối cảnh

Người dùng đã chọn giữ nguyên AC2 của C05-S04: thiếu quyền xem bảng đích hoặc module đích tắt thì liên kết giữ id, trả `title: null, hidden: true`; bản ghi nguồn vẫn đọc được. ADR-009 §6 đã quy định hình dạng tham chiếu này.

ADR-005 §5 và ADR-016 §7 chặn gỡ module còn dependent active. Vì vậy, lệnh lifecycle hợp lệ không tạo trạng thái nguồn active nhưng dependency bắt buộc disabled. Tuy nhiên, AC2 vẫn đòi hỏi cách đọc an toàn khi gặp trạng thái bất nhất đó; không thêm chức năng cho người dùng tạo trạng thái này.

QA tại PR #140, SHA `439f4ca2919d37a63466785645e460092da6b6e4`, chủ động đặt dependency `targets` thành disabled rồi gọi `records.list` qua `createWorkspaceModuleAccess.executeQueries`. Kết quả là `query.unavailable` trước khi expansion chạy, thay vì trả nguồn với tham chiếu ẩn. [Báo cáo QA](https://github.com/ducleo0/kitbase/pull/140#issuecomment-7002665624); [kết luận Tech Lead](https://github.com/ducleo0/kitbase/issues/129#issuecomment-7002929420).

Đối chiếu main `6429c6c8941f82ff0f72a289292cb4dadcd5cc05`: `registry/access.ts` dùng `available()` đệ quy dependency cho cả query, command, subscriber, quyền và capabilities. `executeQueries` vẫn gọi handler `execute`, nên chỉ nới tập module cho mọi query sẽ mở rộng thực thi ngoài bộ chạy lõi. Chỉ truyền danh sách module khác vào `collectionLookup` trong test không chứng minh cửa truy vấn thật đáp ứng AC2.

ADR-019 đang được đề xuất riêng ở PR #138 cho hợp đồng admin; ADR này chỉ giải quyết phục hồi đọc C05-S04.

## Các phương án

| Phương án | Lợi ích | Rủi ro / chi phí đổi sau này |
|---|---|---|
| Giữ từ chối toàn bộ và bỏ ca disabled khỏi AC2 | Giữ một gate chung | Không đáp ứng lựa chọn giữ AC2 của người dùng |
| Bỏ kiểm dependency active trong gate dùng chung | Thay ít code | Cho phép handler tùy ý, command và subscriber chạy khi thiếu dependency hoạt động; phạm vi lớn |
| **Ngoại lệ đọc danh sách do bộ chạy lõi, tách quyền và điều kiện thực thi** | Giữ AC2, uninstall và tương thích | Cần phân biệt nguồn được đọc phục hồi với module được thực thi; có test cho mọi cửa đọc |

## Quyết định

Có hiệu lực từ ngày duyệt 19/11/2026: ADR này bổ sung ngoại lệ hẹp cho ADR-016 §7 và làm rõ ADR-009 §6, ADR-015 §3 trong trường hợp đọc phục hồi. Không thay chính sách cài/gỡ hay tương thích của ADR-016 §5.

### 1. Khi nào được phục hồi đọc

Một truy vấn danh sách khai báo đủ điều kiện khi:

- Chính module nguồn active ở đúng workspace, có snapshot cài hợp lệ, code cùng major và không thấp hơn bản đã cài; hợp đồng được kiểm tương thích theo ADR-016 §5.
- Toàn bộ cây dependency trong snapshot đã cài và manifest code vẫn có metadata/bản cài/code hợp lệ, cùng major, code không thấp hơn bản cài, thỏa mọi range và kiểm tương thích hiện hành. Chỉ được bỏ điều kiện **status active của dependency**. Thiếu bản cài, thiếu code, lỗi snapshot, vòng phụ thuộc hoặc không tương thích vẫn từ chối trước khi đọc.
- Truy vấn là danh sách khai báo thuộc module nguồn, thực thi hoàn toàn bằng bộ chạy collection lõi đã kiểm; actor có quyền đọc theo §2. Ngoại lệ không phụ thuộc việc request có xin `include.refs` hay không.

Đây là dung sai đọc đối với trạng thái bất nhất đã tồn tại. Không có cờ cho client/agent chọn bỏ gate. Module nguồn disabled hoặc chưa cài vẫn bị chặn; dependency chưa cài không thuộc ngoại lệ. Không tự thay trạng thái, phiên bản hoặc dữ liệu để khôi phục.

### 2. Quyền đọc tách khỏi quyền thực thi nghiệp vụ

- Tại cửa đọc, tính quyền đọc của nguồn đủ điều kiện bằng quy tắc ADR-015 từ thành viên, vai trò và kit hiện tại: Chủ có khóa đã khai; Nhân viên chỉ có khóa `kit` khi kit hiện tại cấp; `owner_only` không cấp cho Nhân viên; `all_members` vẫn chỉ dành cho lõi. Không tự tạo khóa hoặc đổi cách cấp quyền.
- Tập khai báo phục vụ phép tính đọc này có thể chứa khóa đọc của nguồn active bị loại khỏi tập thực thi chỉ vì dependency disabled. Không nhập các khóa phục hồi đó vào `permissionPolicy` chung hay hợp vào tập quyền actor dùng cho command/subscriber; không làm module đó xuất hiện là thực thi nghiệp vụ được.
- Kiểm thành viên và quyền ở mỗi request, không cache theo người hoặc phiên. Quyền bị thu hồi, thành viên bị gỡ và mọi giới hạn actor hiện hành vẫn có hiệu lực. Ngữ cảnh đọc phải do nền tảng tính từ dữ liệu tin cậy, không tin quyền/role/kit do client gửi. Actor thiếu quyền đọc nguồn bị từ chối `workspace.forbidden`; actor không phải người dùng tiếp tục bị từ chối ở cửa batch như hiện tại.
- Phần triển khai phải tách ngữ cảnh quyền đọc này với quyền thực thi; không sửa `actor.permissions` chung để làm test AC2 đạt. Khi không có dependency disabled, quyền và kết quả phải giống đường đọc hiện hành.

### 3. Chỉ bộ chạy lõi được đọc phục hồi

- Áp dụng thống nhất cho mọi cửa thực thi truy vấn danh sách khai báo đang công khai, gồm batch và cửa gọi đơn tương ứng; cùng chính sách, lỗi và ranh giới quyền. Không thêm endpoint hoặc loại truy vấn công khai mới.
- Nhận diện nguồn/truy vấn bằng manifest đã đăng ký và metadata đã kiểm. Không coi việc một object có `query.collection`, tên hợp đồng đúng hoặc một cờ client là đủ tin cậy.
- Đường phục hồi gọi bộ chạy lõi trực tiếp, không chạy handler `execute` tùy ý của module. Truy vấn tùy ý và `resolve`, command, undo/lệnh lồng, subscriber/worker vẫn chịu gate đầy đủ hiện hành. Không cho module đích disabled chạy handler của nó.
- Giữ gate thực thi đầy đủ cho capabilities và metadata giao diện hiện hành; ADR này không làm xuất hiện menu, màn phục hồi hay khả năng nghiệp vụ mới. Có thể gọi truy vấn danh sách đã biết qua cửa đọc; thiết kế UI phục hồi nếu cần là quyết định sản phẩm riêng.

### 4. Tham chiếu, extension và dữ liệu

- Tách tập nguồn đủ điều kiện đọc phục hồi khỏi tập module đủ gate đầy đủ dùng để mở rộng dữ liệu. Không đưa mọi module disabled vào tập expansion để lấy metadata.
- Với mỗi id tham chiếu có sẵn ở bản ghi nguồn: đích disabled, không đủ gate đầy đủ hoặc actor không có quyền đọc đích thì trả `{ id, title: null, hidden: true }`; không đọc bảng/title đích trong trường hợp đó. Không suy ra tiêu đề từ cache hay dữ liệu của workspace khác.
- Đích đủ gate và quyền tiếp tục được batch expansion như ADR-009. Một module chỉ đủ điều kiện phục hồi đọc không tự được dùng để cung cấp title hoặc extension cho module khác.
- Extension chỉ hiện khi module mở rộng đủ gate đầy đủ và actor có quyền hiện tại; thiếu quyền hoặc module tắt thì bỏ namespace, không làm hỏng trang nguồn. Metadata PII và quy tắc thành viên đã rời giữ nguyên.
- Nguồn, tham chiếu và extension cùng chịu RLS và bộ lọc workspace. Không dùng owner/system connection để phục hồi. Kiểm trạng thái/quyền và đọc trong cùng transaction chỉ đọc, snapshot nhất quán theo ADR-016 §7; không cache trạng thái xuyên transaction.
- Giữ số câu SQL cố định theo trang/loại expansion, không theo dòng; giữ giới hạn, phân trang, timeout, schema kết quả hiện hành. Không ghi dữ liệu nghiệp vụ, không phát outbox và không ghi PII vào log trong luồng đọc.

### 5. Lifecycle và khả năng hoàn tác

Uninstall vẫn khóa theo workspace, chặn dependent active trực tiếp/gián tiếp và không gỡ dây chuyền. Cài lại, undo lifecycle, snapshot và sự kiện giữ nguyên ADR-016. Không thêm đường ghi trực tiếp hoặc lệnh disable cưỡng bức; SQL tạo trạng thái bất nhất chỉ nằm trong fixture test.

Không cần migration, backfill hoặc đổi chuẩn manifest cho chính sách này. Hoàn tác code phục hồi đưa cửa đọc về lỗi unavailable cũ, không thay dữ liệu; khi đó AC2 lại chưa đạt, không được kết luận story đã xong. Không sửa migration hoặc snapshot đã đăng ký để hoàn tác.

## Hệ quả và rủi ro

- Có thể đọc dữ liệu nguồn còn active trong một trạng thái thiếu dependency hoạt động, trong khi thao tác nghiệp vụ tiếp tục bị chặn. Cần giữ hai quyết định này rõ ràng trong code, không tái sử dụng nhầm tập module phục hồi.
- Quyền là rủi ro chính: nới `available()` hoặc cộng quyền vào actor chung có thể mở command/handler ngoài phạm vi. Tách quyền tại cửa đọc và test phủ nhận là điều kiện triển khai.
- Dữ liệu bất nhất vẫn còn; đọc phục hồi không bảo đảm việc ghi hoặc liên kết đó hợp lệ. Giữ id và cờ ẩn theo hợp đồng giúp không lộ dữ liệu đích.
- C05-S04 cần thêm ca kiểm và CI trên base mới; không hạ AC, không coi comment Tech Lead hoặc draft này là QA PASS.

## Bằng chứng bắt buộc khi triển khai

1. Giữ ca QA AC2 qua cổng thật với fixture nguồn phụ thuộc đích, đích disabled; trả nguồn và `{id,title:null,hidden:true}`. Kiểm cả batch/cửa đơn được hỗ trợ, cả có và không xin refs; không chỉ gọi trực tiếp helper.
2. Chủ và Nhân viên có quyền hiện tại đọc được nguồn; Nhân viên thiếu/đã mất grant bị từ chối; thành viên bị gỡ và actor không hợp lệ bị từ chối. Không tăng quyền command, subscriber hoặc capabilities của cùng actor.
3. Nguồn disabled/chưa cài vẫn unavailable. Dependency chưa cài, thiếu code, version/major/range không hợp lệ hoặc snapshot không hợp lệ vẫn bị chặn; kiểm cả cây phụ thuộc trực tiếp/gián tiếp và khi bản cài khác minor với code.
4. Handler tùy ý không chạy khi module chỉ đủ điều kiện phục hồi, kể cả gắn metadata collection hoặc giả cùng tên. Command, undo/lệnh lồng, resolve và subscriber giữ gate cũ.
5. Không truy vấn bảng title đích disabled; thiếu quyền đích trả cùng hình dạng ẩn. Extension disabled/thiếu quyền bị bỏ. Giữ PII và hành vi member/date đã đạt.
6. RLS A↔B cho nguồn/refs/ext; không lộ title qua cache. Số SQL cố định giữa trang 1 và 25 dòng; không cache gate xuyên transaction; lần đọc sau thay trạng thái/quyền dùng trạng thái mới.
7. Gỡ đích khi nguồn active vẫn trả `platform.module_has_dependents`, không đổi dữ liệu/outbox; cài lại hợp lệ và đường đọc bình thường không hồi quy.

Test hợp đồng dùng Postgres thật; CI đầy đủ trên SHA cuối sau cập nhật base, QA core độc lập. Không cần test UI mới cho quyết định API này.

## Nội dung người dùng đã duyệt (19/11/2026)

1. Ngoại lệ phục hồi đọc danh sách của nguồn active khi dependency đã cài nhưng disabled, chỉ cho bộ chạy lõi; không cho handler tùy ý và không nới lifecycle.
2. Tính quyền đọc nguồn riêng theo vai trò/kit hiện tại tại cửa đọc, giữ quyền thực thi chung và các kiểm tương thích/RLS/PII.
3. Phạm vi API và bộ test bắt buộc trên; không tạo UI phục hồi hoặc chức năng disable khi còn dependent.

Bằng chứng duyệt: người dùng đã duyệt rõ ràng ADR-020, gồm cả ba phạm vi trên, trong phiên Codex ngày 19/11/2026; chat chính chuyển giao xác nhận này cho Tech Lead để cập nhật trạng thái. Đây là phê duyệt ADR riêng, sau lựa chọn giữ AC2; không suy ra từ lựa chọn AC2. Tech Lead chỉ ghi nhận quyết định của người dùng, không tự duyệt ADR.

## Khi nào xem lại

- Muốn cho phép disable dependency hợp lệ khi dependent còn active, hoặc hỗ trợ dependency tùy chọn.
- Muốn phục hồi truy vấn tùy ý, resolve, ghi dữ liệu, chạy worker hoặc thêm UI phục hồi.
- Thay mô hình vai trò/grant, phiên bản module, tương thích hoặc cơ chế cách ly thực thi.
