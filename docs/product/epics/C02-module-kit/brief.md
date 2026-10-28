# C02 · Module, kit và manifest

> Trạng thái: **spec đã duyệt** (người dùng, 28/10/2026, PR #57; kỹ thuật theo ADR-016) · PM · 28/10/2026 · Nguồn: `origin/main` tại `d3f8ef04c02441addf80504dae57ce9a157ed836`.
> Chưa tạo issue. Các đề xuất trong mục câu hỏi cần người dùng duyệt; sau duyệt spec, Tech Lead cập nhật ADR-005 hoặc ADR thay thế và trình duyệt trước khi tạo issue. C02 không có giao diện, không cần UX.

## Vấn đề

Lõi Kitbase phải cho phép thêm module và kit mà không sửa code nền tảng. Nếu mỗi module tự nối quyền, dữ liệu và thao tác cài/gỡ, ranh giới module có thể bị phá, workspace có thể dùng tính năng chưa cài, và người dùng không biết một lần cài sẽ thay đổi gì. C02 cung cấp hợp đồng khai báo và vòng đời cài/gỡ để C05 sinh admin và C06 xây module Liên hệ/Công việc cùng kit “Khởi đầu”.

Nguồn nhu cầu là mục tiêu kiểm lõi trong roadmap §3, tầm nhìn §4/§7 và ADR-005, chưa phải phản hồi doanh nghiệp thật. Chưa có phỏng vấn doanh nghiệp; lợi ích trực tiếp với chủ doanh nghiệp vẫn là **giả định**, cần kiểm chứng ở pilot. Trước C02, đội có thể nối thủ công từng module nhưng cách đó không chứng minh được mục tiêu thêm kit mà không sửa lõi và sẽ chặn C05/C06.

## Mục tiêu

- Đội phát triển khai báo module và kit bằng manifest có kiểm tra; tham chiếu sai, quyền sai hoặc phụ thuộc không hợp lệ bị từ chối trước khi dùng.
- Hợp đồng API cho phép actor có khoá quyền quản lý cài đặt xem trước, duyệt cài kit/module và vô hiệu hoá module qua Lớp lệnh; thay đổi có nhật ký, chống trùng và phân tách workspace. Chưa có màn cho người dùng cuối ở C02.
- Module vô hiệu hoá không còn thực thi được lệnh/truy vấn; cài lại cùng phiên bản thấy lại dữ liệu cũ. Việc nối registry/gate active bảo toàn hành vi lõi C01 theo ADR được duyệt.
- C05/C06 nhận hợp đồng đọc manifest, trạng thái cài và cấu hình hiệu lực, không cần thêm nhánh xử lý riêng theo ngành trong lõi.

## Chỉ số thành công

- Bộ kiểm thử dùng ít nhất hai module giả trung lập có quan hệ phụ thuộc và một kit giả, chỉ nằm trong fixture kiểm thử; thêm fixture chỉ cần đăng ký tại điểm ghép ứng dụng, không sửa `packages/platform`.
- 100% fixture sai được liệt kê trong stories bị kiểm tra từ chối với định danh manifest/trường có lỗi; không đăng ký một phần registry lỗi.
- Chạy thử cài/gỡ không đổi dữ liệu nghiệp vụ; áp dụng lỗi giữa chừng không để lại trạng thái cài, cấu hình hoặc outbox dở dang. C02 không thực thi seed; yêu cầu chạy seed bị từ chối rõ lý do.
- Workspace A không đọc hoặc thay đổi trạng thái cài/cấu hình của B; actor thiếu khoá quyền quản lý không tự cài/gỡ hoặc tự tăng quyền bằng kit.
- Gỡ rồi cài lại cùng phiên bản giữ nguyên ID và nội dung dữ liệu module; gọi lệnh/truy vấn trực tiếp khi module đã tắt vẫn bị chặn.
- Bộ test C01 hiện có đạt nguyên trạng sau khi tích hợp validator/registry/gate active; không sửa hoặc nới kỳ vọng để phù hợp cơ chế C02. Người dùng kiểm trên máy qua API và bộ test với fixture, không cần màn quản lý hoặc kit thật.

## Trong phạm vi

- Hợp đồng manifest TypeScript của module và kit theo ADR-005; kiểm định danh, namespace, schema, quyền, tham chiếu công khai, phụ thuộc và dữ liệu kit tuần tự hoá được.
- Dùng lại `validatePermissionManifest`, schema quyền và `defineQuery` từ C01-S07; không tạo bộ kiểm quyền song song. Kit không cấp `owner_only`, module/kit không dùng ngoại lệ `all_members` của nền tảng hoặc mở rộng danh sách `account`.
- Registry nhận manifest qua điểm ghép ứng dụng, tra cứu phiên bản đã deploy, bản chụp manifest và quan hệ phụ thuộc; lưu trạng thái cài theo workspace.
- Kiểm đối chiếu metadata bảng với migration/database, kiểu dữ liệu theo schema; giữ ranh giới import và kiểm thay đổi hợp đồng bằng semver/changelog trong CI theo ADR-005.
- Cài module, cài kit không chạy seed, vô hiệu hoá và kích hoạt lại module bằng lệnh C03; kiểm khai báo seed là danh sách lệnh trong manifest để C06 dùng sau.
- Cấu hình hiệu lực tuân thủ mặc định module → kit → tuỳ chỉnh workspace; quyền hiệu lực cập nhật từ trạng thái cài hiện tại, không chỉ từ lúc đăng nhập.
- Hợp đồng API đọc trạng thái/phiên bản, xem trước và duyệt kết quả cài/gỡ; kiểm quyền bằng khoá `owner_only` theo ADR-015, không kiểm vai trò trực tiếp. Tên khoá đề xuất ở Q2 chưa phải quyết định kỹ thuật.
- Kiểm toàn bộ vòng đời bằng fixture trung lập, gồm khai báo sự kiện và ghi outbox trong transaction; không cần worker chạy để nghiệm thu.

## Ngoài phạm vi (và vì sao)

- Module/kit theo ngành; các ví dụ `orders`, `retail`, danh sách module Bán lẻ và mã epic E trong tài liệu kiến trúc là ví dụ cũ, không phải danh sách phải làm ở C02. Roadmap hiện hành/R1–R5 và nguyên tắc lõi không biết ngành được ưu tiên.
- Module Liên hệ, Công việc và kit “Khởi đầu”: C06. **Đề xuất chuyển C02-S08 (thực thi seed tuỳ chọn) và C02-S09 (màn quản lý cài đặt) sang C06** để kiểm cùng module/kit thật; C06 sẽ viết story và trình UX khi tới lượt. C02 giữ mã S01–S07 và S10, không đánh lại số. Fixture C02 không được xuất hiện trong danh mục cài của người dùng hoặc trở thành kit sản phẩm.
- Chuyển phát sự kiện, subscriber, hàng đợi, việc nền, thử lại, lịch và webhook: C04. C02 chỉ khai báo hợp đồng cần thiết và ghi sự kiện vào outbox qua C03; không dùng subscriber để hoàn tất cài/gỡ, đổi quyền hoặc chặn truy cập.
- Bộ truy vấn dùng chung và danh sách/chi tiết/form/kanban admin sinh từ manifest: C05. C02 kiểm cổng thực thi truy vấn và cung cấp metadata, không xây bộ dựng màn.
- Chạy tự động hoá, xuất bản website, onboarding qua chat và sinh công cụ/chat agent: C09, C11, C12, C08. Metadata của các phần này không đồng nghĩa đã có bộ chạy; ranh giới khi cài kit nêu ở Q3.
- Nâng/hạ phiên bản kit/module cho workspace, chuyển đổi giữa các kit, tự hợp nhất cấu hình khi nâng cấp, trình sửa tuỳ chỉnh workspace: chưa cần để chứng minh cài/gỡ lần đầu; chỉ ghi đúng phiên bản và giữ lớp tuỳ chỉnh đã có.
- Xoá dữ liệu khi gỡ, gỡ cả kit bằng một thao tác, tự gỡ dây chuyền module phụ thuộc, chạy DDL lúc cài, cài code từ xa, marketplace/SDK đối tác, sandbox code bên thứ ba, bảng do người dùng tự tạo và vai trò tuỳ chỉnh: ngoài MVP hoặc cần nhu cầu sau pilot (N07, N26, N27).
- Dịch vụ ngoài hoặc dữ liệu cá nhân thật trong fixture; C02 không thực thi dữ liệu mẫu. C06 phải giới hạn seed qua lệnh nội bộ và được người dùng chọn/duyệt, không tạo hiệu ứng ngoài.

## Phụ thuộc

- **Nguồn phạm vi:** [vision](../../vision.md), [roadmap](../../roadmap.md) §2–5 (R1–R5), [non-goals](../../non-goals.md).
- **Hợp đồng nền:** [ADR-005](../../../architecture/adr/ADR-005-manifest-module-kit.md) đã duyệt nhưng còn ví dụ Bán lẻ, module `customers` core và hành vi tạo luật/site chưa khớp roadmap lõi; cần Tech Lead cập nhật hoặc thay phần liên quan trước khi tạo issue. [ADR-015](../../../architecture/adr/ADR-015-khoa-quyen-loi.md) §1–5 quy định khoá quyền, cách tính và kiểm quyền. [module-manifest](../../../architecture/module-manifest.md) là phác thảo/nguồn ví dụ, không chốt chữ ký SDK mới. Ngoại lệ ghi metadata phiên bản toàn nền tảng phải được ADR giải quyết theo Q5; Dev không tự đổi luật 1–4 của `CLAUDE.md`.
- **C01 đợt 2:** workspace, thành viên, quyền hiện tại; đặc biệt C01-S07 và [CHANGELOG của platform](../../../../packages/platform/CHANGELOG.md) về validator quyền dùng chung.
- **C03-S01/S02:** lệnh, transaction, chống trùng, nhật ký, đăng ký bảng nghiệp vụ/RLS và `ctx.emit`. **C03-S03/S04:** chạy thử, duyệt đúng bản nháp cho vòng đời cài/gỡ. Chính sách inverse dựa trên hợp đồng C03-S05, được giải quyết trong cổng ADR chung ở Q6.
- **Không phụ thuộc C04**; C05/C06 là bên nhận đầu ra. Sau cổng ADR chung, S01–S04 và phần kiểm độc lập của S10 có thể làm trước phần duyệt C03 hoàn chỉnh; S05–S07 chỉ nghiệm thu đầy đủ khi các hợp đồng C03 cần thiết đã sẵn sàng.

## Rủi ro

- Kit có thể tăng quyền hoặc kích hoạt module ở workspace khác nếu bỏ qua validator quyền, actor hiện tại hoặc RLS; các story có quyền/dữ liệu workspace cần QA core kiểm độc lập.
- Bản chụp cũ, manifest mới và bản nháp đang chờ duyệt có thể lệch nhau; không được áp dụng một kế hoạch khác với bản người dùng đã xem.
- Tài liệu manifest bao gồm nhiều bộ chạy chưa tồn tại. Nếu cài đặt âm thầm bỏ qua một phần kit, người dùng có thể tưởng tính năng đã hoạt động; Q3 cần được giải quyết trong ADR chung. Seed chưa thực thi phải bị từ chối nếu được yêu cầu ở C02.
- Kiểm ranh giới chỉ dựa vào fixture không chứng minh được một kit thật dùng hằng ngày; C06 mới là mốc kiểm sản phẩm chung đầu tiên.

## Câu hỏi cho người dùng (gồm giả định và câu hỏi còn mở)

| # | Câu hỏi / giả định cần duyệt | Phương án đề xuất | Cổng liên quan |
|---|---|---|---|
| Q1 | Một workspace được cài nhiều kit cùng lúc không? ADR-005 chưa chốt cách hợp nhất giữa nhiều kit. | C02 chỉ có một kit đang dùng/workspace; cài lại đúng kit/phiên bản không tạo thay đổi trùng, kit khác bị từ chối với lý do. Chuyển kit/nâng cấp để sau. | Người dùng duyệt phạm vi; Tech Lead giải quyết ràng buộc và cạnh tranh khi cài trong **cổng ADR chung**. |
| Q2 | Có dùng một khoá quyền `owner_only` để quản lý cài/gỡ và chuyển seed/màn quản lý sang C06 không? | Dùng cơ chế C01-S07/ADR-015, gợi ý khoá `platform.manage_modules` với `grant: owner_only`; kiểm `actor.permissions`, không kiểm vai trò trực tiếp hoặc thêm vai trò. C02 chỉ API và test; chuyển S08/S09 sang C06 cùng kit “Khởi đầu”, không cần UX ở C02. | Người dùng duyệt phạm vi và chính sách quyền; tên/vị trí khai khoá theo ADR được duyệt. C06 trình thiết kế UX trước khi làm màn. |
| Q3 | Cài kit có phải tạo luật/site/onboarding ngay như ví dụ ADR-005 §5 không, khi C09/C11/C12 chưa làm? | C02 nhận và kiểm metadata, giữ preset dưới dạng cấu hình để epic sau dùng; bản nháp ghi rõ phần chưa có bộ chạy, không quảng bá là đã kích hoạt. Không tạo luật/site bằng đường ghi tạm hoặc chờ subscriber. | Người dùng duyệt phần cắt; Tech Lead giải quyết ranh giới lưu preset/cấu hình trong **cổng ADR chung**. |
| Q4 | `identity`, `command` và `corePermissions` hiện có nằm ở đâu trong registry? Có thành module `core: true` không; gate active có áp lên lệnh/truy vấn identity (kể cả `account`) không? Cơ chế core áp dụng cho workspace mới/đã có thế nào? | Không chốt biểu diễn registry ở spec. Yêu cầu dùng validator chung cho khai báo quyền/lệnh lõi, bảo toàn hành vi C01 và các ngoại lệ đã duyệt; bộ test C01 hiện có đạt nguyên trạng. Module core kiểm bằng fixture trung lập, không tạo module ngành hoặc Liên hệ thay C06. | Tech Lead giải quyết vị trí identity/command/corePermissions, phạm vi gate active và cách ghi nhận core qua C03, không dựa vào C04, trong **cổng ADR chung**; không để ngoại lệ ngầm trong Dev. |
| Q5 | Snapshot lưu phần nào khi manifest tham chiếu handler/schema/component? Ai ghi `platform.module_version`/`platform.kit_version`, khi nào và bằng quyền database nào nếu ghi ngoài Lớp lệnh? | Lưu mô tả đủ tra phiên bản, cấu hình và nhật ký; code chạy do registry bản deploy cung cấp, không tuần tự hoá hàm/tải code từ DB. Hai bảng phiên bản toàn nền tảng theo ADR-005 §4 không có workspace: đề nghị ADR xác định rõ chủ thể ghi, thời điểm deploy/đăng ký, database role/privilege và giới hạn ngoại lệ luật mọi thay đổi qua Lớp lệnh. | Tech Lead giải quyết snapshot/hash, liên kết bản deploy và ngoại lệ ghi toàn nền tảng trong **cổng ADR chung**. Dev không tự chọn đường ghi hoặc quyền DB. |
| Q6 | Cài/gỡ module và cài kit hoàn tác ở mức nào khi thực thi seed chuyển sang C06? | Gỡ giữ dữ liệu và kích hoạt lại; không hứa hoàn tác toàn bộ kit bằng một nút. Mỗi lệnh C02 có inverse an toàn hoặc lý do không hoàn tác theo C03, bản nháp thể hiện rõ. C06 nhận yêu cầu seed chỉ chạy khi chọn/duyệt qua Lớp lệnh, không chạy dịch vụ ngoài. | Người dùng duyệt giới hạn; Tech Lead giải quyết inverse và kiểm phụ thuộc của vòng đời C02 trong **cổng ADR chung**; hợp đồng thực thi seed được xử lý khi spec C06. |
| Q7 | Có cần màn chỉnh lớp tuỳ chỉnh workspace và tự nâng phiên bản ở C02 không? | Chưa làm; chứng minh thứ tự ưu tiên cấu hình bằng fixture và không ghi đè overlay đã có. Ghi đúng phiên bản cài, không tự nâng khi deploy. | Người dùng duyệt phạm vi; Tech Lead giải quyết khi bản deploy không còn phiên bản workspace đang dùng trong **cổng ADR chung**. |

## Bàn giao và cổng duyệt

- Có **8 story, đều size:core**: S01–S07 và S10; chạm hợp đồng quyền, `packages/platform`, migration, dữ liệu workspace hoặc cơ chế kiểm ranh giới an toàn. S08/S09 được đề xuất chuyển sang C06, không nằm trong nghiệm thu C02.
- **Đề xuất một cổng Tech Lead chung:** sau khi người dùng duyệt spec/phạm vi, Tech Lead cập nhật ADR-005 hoặc viết ADR thay phần liên quan, giải quyết gộp Q1 và Q3–Q7, đối chiếu PDR-004/roadmap và chính sách Q2. Người dùng duyệt ADR đó rồi mới tạo issue triển khai; không tạo issue trước và không để từng story tự chờ một Q riêng. Các tham chiếu Q trong story chỉ để truy vết nội dung ADR phải giải quyết.
- **Không cần UX cho C02.** Nghiệm thu bằng hợp đồng API và test với fixture trung lập, có hướng dẫn để người dùng chạy trên máy. C06 nhận seed thực thi và màn quản lý cùng kit thật, trình phạm vi/UX khi tới lượt.
- Trước merge từng story: kiểm thử liên quan, QA core độc lập, CI trên SHA cuối và người dùng test trên máy theo quy trình. C02 không thay thế cổng kiểm lõi thực tế của C06; status vẫn **spec chờ duyệt**, chưa tạo issue.
