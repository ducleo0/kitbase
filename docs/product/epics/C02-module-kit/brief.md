# C02 · Module, kit và manifest

> Trạng thái: **spec chờ duyệt** · PM · 28/10/2026 · Nguồn: `origin/main` tại `d3f8ef04c02441addf80504dae57ce9a157ed836`.
> Chưa tạo issue. Các đề xuất trong mục câu hỏi cần người dùng duyệt; quyết định kỹ thuật và giao diện còn thiếu phải qua cổng tương ứng trước khi code.

## Vấn đề

Lõi Kitbase phải cho phép thêm module và kit mà không sửa code nền tảng. Nếu mỗi module tự nối quyền, dữ liệu và thao tác cài/gỡ, ranh giới module có thể bị phá, workspace có thể dùng tính năng chưa cài, và người dùng không biết một lần cài sẽ thay đổi gì. C02 cung cấp hợp đồng khai báo và vòng đời cài/gỡ để C05 sinh admin và C06 xây module Liên hệ/Công việc cùng kit “Khởi đầu”.

Nguồn nhu cầu là mục tiêu kiểm lõi trong roadmap §3, tầm nhìn §4/§7 và ADR-005, chưa phải phản hồi shop thật. Chưa có phỏng vấn shop; lợi ích trực tiếp với chủ doanh nghiệp vẫn là **giả định**, cần kiểm chứng ở pilot. Trước C02, đội có thể nối thủ công từng module nhưng cách đó không chứng minh được mục tiêu thêm kit mà không sửa lõi và sẽ chặn C05/C06.

## Mục tiêu

- Đội phát triển khai báo module và kit bằng manifest có kiểm tra; tham chiếu sai, quyền sai hoặc phụ thuộc không hợp lệ bị từ chối trước khi dùng.
- Chủ workspace xem trước, duyệt cài kit/module và vô hiệu hoá module qua Lớp lệnh; thay đổi có nhật ký, chống trùng và phân tách workspace.
- Module vô hiệu hoá không còn thực thi được lệnh/truy vấn; cài lại cùng phiên bản thấy lại dữ liệu cũ.
- C05/C06 nhận hợp đồng đọc manifest, trạng thái cài và cấu hình hiệu lực, không cần thêm nhánh xử lý riêng theo ngành trong lõi.

## Chỉ số thành công

- Bộ kiểm thử dùng ít nhất hai module giả trung lập có quan hệ phụ thuộc và một kit giả, chỉ nằm trong fixture kiểm thử; thêm fixture chỉ cần đăng ký tại điểm ghép ứng dụng, không sửa `packages/platform`.
- 100% fixture sai được liệt kê trong stories bị kiểm tra từ chối với định danh manifest/trường có lỗi; không đăng ký một phần registry lỗi.
- Chạy thử cài/gỡ không đổi dữ liệu nghiệp vụ; áp dụng lỗi giữa chừng không để lại trạng thái cài, cấu hình, dữ liệu mẫu hoặc outbox dở dang.
- Workspace A không đọc hoặc thay đổi trạng thái cài/cấu hình của B; Nhân viên không tự cài/gỡ hoặc tự tăng quyền bằng kit.
- Gỡ rồi cài lại cùng phiên bản giữ nguyên ID và nội dung dữ liệu module; gọi lệnh/truy vấn trực tiếp khi module đã tắt vẫn bị chặn.

## Trong phạm vi

- Hợp đồng manifest TypeScript của module và kit theo ADR-005; kiểm định danh, namespace, schema, quyền, tham chiếu công khai, phụ thuộc và dữ liệu kit tuần tự hoá được.
- Dùng lại `validatePermissionManifest`, schema quyền và `defineQuery` từ C01-S07; không tạo bộ kiểm quyền song song. Kit không cấp `owner_only`, module/kit không dùng ngoại lệ `all_members` của nền tảng hoặc mở rộng danh sách `account`.
- Registry nhận manifest qua điểm ghép ứng dụng, tra cứu phiên bản đã deploy, bản chụp manifest và quan hệ phụ thuộc; lưu trạng thái cài theo workspace.
- Kiểm đối chiếu metadata bảng với migration/database, kiểu dữ liệu theo schema; giữ ranh giới import và kiểm thay đổi hợp đồng bằng semver/changelog trong CI theo ADR-005.
- Cài module, cài kit, vô hiệu hoá và kích hoạt lại module bằng lệnh C03; dữ liệu mẫu tuỳ chọn là danh sách lệnh, chỉ chạy khi người dùng chọn và duyệt.
- Cấu hình hiệu lực tuân thủ mặc định module → kit → tuỳ chỉnh workspace; quyền hiệu lực cập nhật từ trạng thái cài hiện tại, không chỉ từ lúc đăng nhập.
- Khả năng quản lý cài đặt tối thiểu cho Chủ: biết cái gì đã cài, phiên bản/trạng thái, xem trước thay đổi và kết quả cài/gỡ. **Cần UX** xác định luồng, màn và copy; PM không chốt bố cục. C02 không cần màn quản trị nghiệp vụ sinh từ manifest.
- Kiểm toàn bộ vòng đời bằng fixture trung lập, gồm khai báo sự kiện và ghi outbox trong transaction; không cần worker chạy để nghiệm thu.

## Ngoài phạm vi (và vì sao)

- Module/kit theo ngành; các ví dụ `orders`, `retail`, danh sách module Bán lẻ và mã epic E trong tài liệu kiến trúc là ví dụ cũ, không phải danh sách phải làm ở C02. Roadmap hiện hành/R1–R5 và nguyên tắc lõi không biết ngành được ưu tiên.
- Module Liên hệ, Công việc và kit “Khởi đầu”: C06. Fixture C02 không được xuất hiện trong danh mục cài của người dùng hoặc trở thành kit sản phẩm.
- Chuyển phát sự kiện, subscriber, hàng đợi, việc nền, thử lại, lịch và webhook: C04. C02 chỉ khai báo hợp đồng cần thiết và ghi sự kiện vào outbox qua C03; không dùng subscriber để hoàn tất cài/gỡ, đổi quyền hoặc chặn truy cập.
- Bộ truy vấn dùng chung và danh sách/chi tiết/form/kanban admin sinh từ manifest: C05. C02 kiểm cổng thực thi truy vấn và cung cấp metadata, không xây bộ dựng màn.
- Chạy tự động hoá, xuất bản website, onboarding qua chat và sinh công cụ/chat agent: C09, C11, C12, C08. Metadata của các phần này không đồng nghĩa đã có bộ chạy; ranh giới khi cài kit nêu ở Q3.
- Nâng/hạ phiên bản kit/module cho workspace, chuyển đổi giữa các kit, tự hợp nhất cấu hình khi nâng cấp, trình sửa tuỳ chỉnh workspace: chưa cần để chứng minh cài/gỡ lần đầu; chỉ ghi đúng phiên bản và giữ lớp tuỳ chỉnh đã có.
- Xoá dữ liệu khi gỡ, gỡ cả kit bằng một thao tác, tự gỡ dây chuyền module phụ thuộc, chạy DDL lúc cài, cài code từ xa, marketplace/SDK đối tác, sandbox code bên thứ ba, bảng do người dùng tự tạo và vai trò tuỳ chỉnh: ngoài MVP hoặc cần nhu cầu sau pilot (N07, N26, N27).
- Dịch vụ ngoài hoặc dữ liệu cá nhân thật trong fixture; toàn bộ seed C02 phải là lệnh nội bộ, không tạo hiệu ứng ngoài.

## Phụ thuộc

- **Nguồn phạm vi:** [vision](../../vision.md), [roadmap](../../roadmap.md) §2–5 (R1–R5), [non-goals](../../non-goals.md).
- **Hợp đồng nền:** [ADR-005](../../../architecture/adr/ADR-005-manifest-module-kit.md) đã duyệt; [module-manifest](../../../architecture/module-manifest.md) là phác thảo/nguồn ví dụ, không chốt chữ ký SDK mới. Quyền/RLS và Lớp lệnh theo ADR liên quan được ADR-005 dẫn, không đổi luật 1–4 của `CLAUDE.md`.
- **C01 đợt 2:** workspace, thành viên, quyền hiện tại; đặc biệt C01-S07 và [CHANGELOG của platform](../../../../packages/platform/CHANGELOG.md) về validator quyền dùng chung.
- **C03-S01/S02:** lệnh, transaction, chống trùng, nhật ký, đăng ký bảng nghiệp vụ/RLS và `ctx.emit`. **C03-S03/S04:** chạy thử, duyệt đúng bản nháp cho vòng đời cài/gỡ và seed. Chính sách inverse dựa trên hợp đồng C03-S05, cần Q6 được giải quyết trước khi triển khai phần liên quan.
- **Không phụ thuộc C04**; C05/C06 là bên nhận đầu ra. S01–S04 và S10 có thể làm trước phần duyệt C03 hoàn chỉnh; S05–S09 chỉ nghiệm thu đầy đủ khi các hợp đồng C03 cần thiết đã sẵn sàng.

## Rủi ro

- Kit có thể tăng quyền hoặc kích hoạt module ở workspace khác nếu bỏ qua validator quyền, actor hiện tại hoặc RLS; các story có quyền/dữ liệu workspace cần QA core kiểm độc lập.
- Bản chụp cũ, manifest mới và bản nháp đang chờ duyệt có thể lệch nhau; không được áp dụng một kế hoạch khác với bản người dùng đã xem.
- Tài liệu manifest bao gồm nhiều bộ chạy chưa tồn tại. Nếu cài đặt âm thầm bỏ qua một phần kit, người dùng có thể tưởng tính năng đã hoạt động; Q3 cần chốt trước khi làm S07.
- Kiểm ranh giới chỉ dựa vào fixture không chứng minh được một kit thật dùng hằng ngày; C06 mới là mốc kiểm sản phẩm chung đầu tiên.

## Câu hỏi cho người dùng (gồm giả định và câu hỏi còn mở)

| # | Câu hỏi / giả định cần duyệt | Phương án đề xuất | Cổng liên quan |
|---|---|---|---|
| Q1 | Một workspace được cài nhiều kit cùng lúc không? ADR-005 chưa chốt cách hợp nhất giữa nhiều kit. | C02 chỉ có một kit đang dùng/workspace; cài lại đúng kit/phiên bản không chạy seed lại, kit khác bị từ chối với lý do. Chuyển kit/nâng cấp để sau. | Người dùng duyệt phạm vi; **cần tech-lead** chốt ràng buộc và cạnh tranh khi cài, trước S07. |
| Q2 | Cài/gỡ có chỉ dành cho Chủ, và có làm màn quản lý riêng ở C02 không? | Chỉ Chủ cài/gỡ; Nhân viên không được thao tác kể cả API/agent. Có trải nghiệm quản lý tối thiểu, không danh mục marketplace; **cần UX** thiết kế danh sách, xem trước/duyệt và trạng thái lỗi trên điện thoại trước S09. | Người dùng duyệt phạm vi/UI; quyền cụ thể dùng cơ chế C01-S07, không thêm vai trò. |
| Q3 | Cài kit có phải tạo luật/site/onboarding ngay như ví dụ ADR-005 §5 không, khi C09/C11/C12 chưa làm? | C02 nhận và kiểm metadata, giữ preset dưới dạng cấu hình để epic sau dùng; bản nháp ghi rõ phần chưa có bộ chạy, không quảng bá là đã kích hoạt. Không tạo luật/site bằng đường ghi tạm hoặc chờ subscriber. | Người dùng duyệt phần cắt; **cần tech-lead** xác định ranh giới lưu preset/cấu hình và việc cần bổ sung ADR-005 trước S03/S07. Nếu chưa chốt, chưa triển khai cài kit chứa các phần đó. |
| Q4 | Module có `core: true` luôn cài theo ADR-005, trong khi module chung thật chưa làm ở C06: áp dụng khi nào? | Giữ cơ chế chung: module core đã đăng ký luôn khả dụng trong workspace và không gỡ được; kiểm bằng fixture trung lập, không tạo module ngành hoặc Liên hệ thay C06. | **Cần tech-lead** chốt ghi nhận/kích hoạt cho workspace mới và đã có qua C03, không dựa vào C04, trước S05/S06. |
| Q5 | Bản chụp JSON của module lưu phần nào khi manifest tham chiếu handler/schema/component? | Lưu phần mô tả hợp đồng đủ tra phiên bản, cấu hình và nhật ký; tham chiếu code chạy vẫn do registry của bản deploy cung cấp. Không tuần tự hoá hàm hoặc tải code từ DB. | **Cần tech-lead** chốt hình dạng snapshot/hash và cách giữ liên kết với bản deploy, trước S03/S10; PM không chốt định dạng. |
| Q6 | Cài kit kèm seed và gỡ module hoàn tác ở mức nào? | Gỡ giữ dữ liệu và kích hoạt lại; không hứa hoàn tác toàn bộ kit/seed bằng một nút. Mỗi lệnh phải có inverse an toàn hoặc lý do không hoàn tác theo C03; bản nháp thể hiện rõ trước khi duyệt. | Người dùng duyệt giới hạn; **cần tech-lead** chốt inverse, kiểm phụ thuộc và cách lệnh seed chạy trong cùng lô C03 trước S05–S08. |
| Q7 | Có cần màn chỉnh lớp tuỳ chỉnh workspace và tự nâng phiên bản ở C02 không? | Chưa làm; chứng minh thứ tự ưu tiên cấu hình bằng fixture và không ghi đè overlay đã có. Ghi đúng phiên bản cài, không tự nâng khi deploy. | Người dùng duyệt phạm vi; **cần tech-lead** chốt xử lý khi bản deploy không còn phiên bản workspace đang dùng, trước S03/S07. |

## Bàn giao và cổng duyệt

- Có **10 story, đều size:core**: chạm hợp đồng quyền, `packages/platform`, migration, dữ liệu workspace hoặc cơ chế kiểm ranh giới an toàn. Không suy từ nhãn core rằng mọi story đều cần ADR mới; chỉ các câu hỏi cụ thể ở trên cần Tech Lead giải quyết.
- Sau khi người dùng duyệt spec mới tạo issue. Story dùng lại đủ ADR và không có UX/kiến trúc còn mở có thể đi Dev → QA; S09 chờ UX, các story chỉ rõ Q liên quan chờ quyết định tương ứng.
- Trước merge từng story: kiểm thử liên quan, QA độc lập, CI trên SHA cuối và người dùng test trên máy theo quy trình. C02 không thay thế cổng kiểm lõi thực tế của C06.
