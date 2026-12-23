# ADR-019 · Bộ lọc có tên, form và chuyển trạng thái trên admin tự sinh

Trạng thái: **§1–§7 đã duyệt 21/11/2026**; các trường mới chỉ được dùng sau story hiện thực và QA. **§6.1 và §8 đề xuất 23/12/2026, chờ người dùng duyệt.**
Ngày: 15/11/2026
Nguồn: [issue #128](https://github.com/ducleo0/kitbase/issues/128), [C05 brief](../../product/epics/C05-admin-tu-sinh/brief.md) cổng 2–6, [stories](../../product/epics/C05-admin-tu-sinh/stories.md) S06/S07/S09/S11; nền `68ed234cd2307633d287fcd0fb37178ee1e12f27`.
Liên quan: ADR-005 §1/§4, ADR-009 §3/§4/§6/§7/§9, ADR-018 §4/§6/§7, ADR-002 §8/§10/§11 · issue #149, UX KI8 ở [`icons.md`](../../design/components/icons.md).

## Bối cảnh

ADR-009 đủ để đọc dữ liệu nhưng chưa định nghĩa bộ lọc có tên, kiểu `stateMachines`, cách bind trường form vào input lệnh và lỗi có bản ghi liên quan. Nếu mỗi màn tự đoán tên input hoặc tự tính trễ hạn, module mới sẽ cần sửa lõi. C06-S09 cần nhận ra việc trễ hạn và biết liên hệ nào đang dùng SĐT trùng, trong quyền hiện tại của người xem.

Tìm kiếm C05-S03 đã được bổ sung trực tiếp trong ADR-009 §5. ADR này **không thay đổi** chuẩn hoá tìm kiếm, toán tử lọc, phân trang, giới hạn lô, quyền, RLS hay chính sách log của ADR-009/018. Ghi ở đây là hợp đồng đề xuất; phê duyệt spec C05 không thay cho phê duyệt ADR này.

## Các phương án

| Vấn đề | Phương án chọn | Phương án khác và chi phí đổi |
|---|---|---|
| Bộ lọc và dấu trên dòng | Cùng khai báo điều kiện; máy chủ đánh giá trong lượt đọc | Client tính lại: dễ sai ngày/quyền, cần đủ cột và hai bộ logic |
| Chuyển trạng thái | Metadata hữu hạn trỏ đúng lệnh; lệnh kiểm lại khi ghi | Hàm JS do module gửi xuống: khó kiểm/schema hoá; ghi thẳng từ kanban phá Lớp lệnh |
| Sửa bản ghi | Bind rõ input → cột, gửi patch những ô đổi | Gửi lại cả bản ghi: ghi đè các ô người dùng chưa sửa |
| Tên trong lỗi | Lỗi chỉ có id; query đích có gate trả tên | Nhét tên vào rejection: lộ PII khi chỉ có quyền ghi; khó thu hồi quyền |
| Icon module | Khoá `icon` tuỳ chọn nhận tên từ từ điển KI8; SDK giữ allowlist có kiểu và kiểm lúc validate manifest | Đọc Markdown khi runtime: phụ thuộc tài liệu và khó kiểm kiểu; nhận chuỗi tuỳ ý: không bảo đảm đúng từ điển |

## Quyết định đề xuất

### 1. Bộ lọc có tên và dấu nhận biết (bổ sung ADR-009 §3/§4/§6)

```ts
// Bổ sung cho defineCollectionQuery; Filter<Q> là đúng kiểu filter đang có.
namedFilters?: Record<string, {
  labelKey: I18nKey;
  filter: Filter<Q>;
  markRows?: true;
}>;
// View list/kanban chọn các khoá được hiện thành lựa chọn một chạm.
// AdminViewDef.namedFilters?: string[];
// Input collection thêm: namedFilter?: string; include.matches?: true;
// Mỗi item thêm khi xin include.matches: matches: string[];
```

- Khoá local trong truy vấn, duy nhất và đúng quy tắc identifier của SDK; không là dữ liệu người dùng lưu. `filter` không rỗng, chỉ trường thuộc `collection.filters`, giá trị/toán tử đúng schema ADR-009 §3 và ADR-018 §6. Không hàm, SQL, OR, `not`, trường mở rộng hay biểu thức tuỳ ý. Ví dụ “chưa xong và trước hôm nay” dùng `status: { in: ['todo', 'doing'] }, due_date: { lt: 'today' }`.
- `namedFilter` chọn tối đa một khai báo. Điều kiện thường, bộ lọc có tên, `ids` và `q` cùng đúng; hai điều kiện trên cùng trường vẫn AND, **không ghi đè** nhau. Không khớp trả danh sách rỗng; khoá không có trả `query.invalid_input`.
- `include.matches` trả danh sách khoá có `markRows: true` mà **từng dòng** khớp, kể cả khi không chọn `namedFilter`; không khớp trả `[]`. Máy chủ tính từ các cột cần thiết trong SQL của trang, độc lập với `select` và không trả các cột bị bỏ chọn. Không thêm HTTP request hoặc truy vấn theo từng dòng. Tổng và đếm nhóm dùng điều kiện danh sách, không bị điều kiện đánh dấu thu hẹp.
- `me` và `today` dùng cùng actor/ngày giờ Việt Nam trong một lô đọc, đồng hồ tiêm được. Thiếu actor người dùng mà bộ lọc được chọn hoặc dấu được xin cần `me` thì `query.invalid_input`. Sau nửa đêm, dữ liệu chỉ cập nhật theo lịch làm mới G7 hiện có, không thêm timer/SSE.
- Băm con trỏ gồm bộ lọc có tên được chọn, định nghĩa hiệu lực và các giá trị động đã resolve của điều kiện lọc. Đổi định nghĩa, actor hoặc ngày làm thay đổi điều kiện lọc thì con trỏ cũ trả `query.cursor_expired`; chỉ thay dấu không đổi tập kết quả thì không cần hết hạn con trỏ.
- Metadata trả khai báo đã kiểm và `labelKey`; JSON Schema sinh enum cho input và `matches`. Dấu có điều kiện dựa trên cột `pii` cũng mang `pii: true` ở schema output `matches`; không log khoá khớp, giá trị điều kiện hay kết quả. UX chọn hình dấu và chữ từ khoá i18n, không suy diễn nghiệp vụ trong admin.
- Validator kiểm view chỉ dùng khoá của đúng query, không trùng; query không khai bộ lọc mới giữ hợp đồng cũ. Khi khai khả năng này, tên cột `matches` không được có trong output fields để tránh đè dữ liệu nghiệp vụ; lỗi chỉ rõ field bị xung đột. Không đưa `namedFilters` vào cơ chế phân biệt lookup/danh sách của C05-S01: query dùng trên admin vẫn phải khai khả năng collection như `filters`.

### 2. Máy trạng thái và `moveWith` (bổ sung ADR-005 §1, ADR-009 §6)

```ts
interface StateMachineDef {
  entity: EntityName;                   // bảng của module sở hữu
  field: string;                        // cột enum; thứ tự enumValues là thứ tự cột
  transitions: Array<{
    from: string; to: string; command: CommandName;
    idInput: string; toInput: string; expectedFromInput: string;
    optional?: string;                  // khoá cấu hình bật/tắt chuyển, không phải quyền
  }>;
}
// Kanban: moveWith?: `stateMachine:${string}`;
```

- Cặp `from → to` duy nhất, khác nhau, cả hai thuộc enum của `field`. `groupBy` của view phải bằng `field`, entity/query khớp máy trạng thái và cột có trong `countsBy`. Không `moveWith` thì chỉ đọc; máy có trạng thái cuối không cần transition đi ra. Kanban giữ cách đọc ADR-009 §4: một query đếm và một query/trạng thái; validator giới hạn enum của view tối đa 19 giá trị để luôn nằm trong 20 query/lô và một HTTP request, không tự tăng giới hạn.
- `command` là lệnh public của chính module, nhận source `admin`, `risk: 'write'`. Ba tên input khác nhau, là thuộc tính cấp đầu của JSON Schema input: UUID id, enum/chuỗi chấp nhận giá trị đích và enum/chuỗi chấp nhận giá trị nguồn. Input do admin dựng là `{ [idInput]: row.id, [toInput]: to, [expectedFromInput]: from }`; không có input bắt buộc nào khác. Lệnh phải có inverse dạng `command` để bảng có hoàn tác theo S11; khả năng hoàn tác lấy từ lệnh, không khai boolean thứ hai có thể lệch.
- Khoá `optional` đọc từ cấu hình hiệu lực `stateMachines.<machine>.optional.<key>` theo ADR-005/016, chỉ bật khi `true`, mặc định tắt; validator kiểm kiểu boolean trong config mặc định. C05 không thêm màn chỉnh cấu hình. Không có khoá này thì transition luôn bật. Lệnh cũng phải kiểm cấu hình hiện tại, không chỉ metadata.
- `platform.get_workspace_schema` trả định nghĩa hiệu lực sau cấu hình và quyền: bỏ transition mà actor thiếu quyền lệnh; giữ đủ enum/cột để người chỉ xem vẫn đọc bảng. Metadata dùng chung cho admin/agent; module tắt thì bỏ cả máy. Trạng thái hiện tại chọn tập transition đi ra; menu chỉ hiện tập đó, đích thả chỉ nhận tập đó. Điều kiện nghiệp vụ phụ thuộc dữ liệu vẫn do lệnh từ chối, không thêm DSL điều kiện.
- Lệnh khoá bản ghi, so trạng thái hiện tại với `expectedFromInput`, kiểm lại cạnh hợp lệ/cấu hình/quyền rồi mới ghi qua C03. Lệch nguồn → mã lỗi nghiệp vụ của module, rollback; kể cả từ trạng thái mới vẫn có cạnh tới cùng đích. Đây là chống stale riêng thao tác chuyển, không mở phạm vi phát hiện sửa chồng của form (N48).
- C06 hiện có `canTransition` và lệnh `tasks.change_task_status` với `{ taskId, status }`. Khi hiện thực S11/C06-S09, module khai máy và bổ sung **optional** `expectedStatus` cho lệnh để các caller cũ giữ nguyên; admin luôn gửi nó. Schema metadata kiểm thuộc tính tồn tại; contract test chứng minh lệnh thực thi kiểm nguồn khi có giá trị. Không thay logic trạng thái đã được C06 duyệt; phải dùng một nguồn định nghĩa cho cạnh và kiểm trong handler, không giữ hai danh sách lệch nhau.
- Hiển thị lạc quan, lỗi trả thẻ về cột trước, làm mới dữ liệu/đếm và báo lý do; retry theo C03. Chỉ khi lệnh đã thành công mới xác nhận toast hoàn tác; lệnh vẫn là chốt bảo vệ nếu client gửi cạnh không hợp lệ.

### 3. Form tạo/sửa và nguồn dữ liệu (bổ sung ADR-009 §6)

```ts
// Bổ sung AdminViewDef khi kind === 'form'; fields vẫn là tên INPUT theo thứ tự.
form?: {
  mode: 'create' | 'edit';
  bindings: Record<string, string>;      // input field → cột entity, kể cả camelCase → snake_case
  idInput?: string;                     // bắt buộc edit; không nằm trong fields
  idOutput: string;                     // output lệnh → id mở trang chi tiết
};
// query bắt buộc cho edit, cùng entity; create không cần query nạp giá trị.
```

- Có tối đa một form mỗi mode/entity ở C05; `command`, `form` và `fields` bắt buộc khi module dùng hợp đồng này. Mỗi trường trong `fields` có đúng một binding tới cột không readOnly của entity; không hai input cùng cột, không binding thừa. Binding không làm đổi tên input lệnh. Kiểu JSON Schema của input phải tương thích kiểu nghĩa cột; nhãn/PII từ cột, required/nullable/giới hạn từ schema input, lỗi nghiệp vụ vẫn do lệnh.
- Validator form sửa bắt buộc `query.fields` chứa **mọi cột đích của bindings**, không chỉ kiểm query cùng entity; thiếu một cột thì từ chối tại binding tương ứng để tránh snapshot thiếu giá trị bị hiểu là ô trống. `form.idInput` bắt buộc khai, phải trỏ thuộc tính UUID không null ở `input.properties` cấp đầu của lệnh, không nằm trong `fields` hay `bindings`; không nhận đường dẫn lồng nhau hoặc đoán tên từ entity. Giá trị id luôn được gửi riêng, không tính là ô thay đổi.
- Kiểm property tồn tại qua `input.properties`, **không qua danh sách `required`**: trường optional vẫn là property hợp lệ để bind. Kiểm kiểu giá trị tương thích với kind của cột riêng với cờ required/nullable; optional cho phép bỏ thuộc tính, không tự cho phép null. Mọi ô của form sửa phải không thuộc `input.required`; schema giá trị vẫn phải tương thích khi được gửi và giữ nguyên các giới hạn/enum. Ví dụ input `contactId?: UUID | null` bind vào cột `contact_id` kiểu ref là hợp lệ; input optional kiểu số bind vào ref vẫn bị từ chối. Refinement nghiệp vụ như “ít nhất một ô đổi” tiếp tục do lệnh kiểm; không biến các ô optional thành required trên UI.
- Form sửa lấy snapshot qua đúng `query` với `ids: [id]`, chọn các cột binding và các trường cần cho trang, `include.refs` khi cần. Không có item thì dùng mẫu không còn thấy bản ghi; không đi đường đọc khác. Khi mở form riêng, đây là một lượt đọc; khi sửa từ chi tiết đã có đủ dữ liệu hợp lệ thì dùng snapshot chi tiết. Không gửi thêm request để lấy từng ô.
- Tạo gửi các giá trị người dùng nhập và default từ schema lệnh; không gửi thuộc tính chưa nhập nếu schema cho phép thiếu, không tự lấy default DB hoặc suy từ `kind`. Các input bắt buộc phải được phủ bởi `fields`; không cho hidden input nghiệp vụ, workspace/actor lấy từ request. `idOutput` phải là thuộc tính UUID cấp đầu trong output của lệnh. Không dùng snapshotId làm id bản ghi.
- Sửa gửi `idInput` từ route đã đọc và **chỉ các input thay đổi** so với snapshot. Mọi input sửa trong `fields` phải optional trong schema lệnh; thiếu nghĩa là giữ nguyên. Xoá giá trị gửi `null` chỉ khi schema cho phép; chuỗi rỗng chỉ đổi thành null khi quy ước schema input yêu cầu, không suy đoán chung. Không đổi ô nào thì không gửi lệnh. Lệnh cần cả bản ghi hoặc input bắt buộc chưa bind không đủ điều kiện cho form sửa chung C05.
- Dùng apply source `admin` và idempotency C03; giữ key cho retry cùng payload khi chưa biết kết quả, payload mới dùng key mới. Khoá nút khi gửi. Thành công dùng `idOutput` mở chi tiết và invalidate dữ liệu liên quan theo G7; lỗi giữ input. Không so revision/updated_at trong form ở C05, không cam kết chống sửa cùng một ô.

### 4. Lỗi theo ô và bản ghi liên quan (bổ sung ADR-002 §11, ADR-018 §4)

```ts
// Bổ sung tương thích vào details của kết quả rejected; không bỏ paths/referencedBy.
field?: string;                         // đường dẫn INPUT; C05 chỉ hỗ trợ ô cấp đầu
reference?: { entity: EntityName; id: UUID };
// Bổ sung manifest.admin: referenceQueries?: Record<EntityName, QueryName>;
```

- `code` ánh xạ khoá copy; `field` ánh xạ ô theo tên input, không theo cột DB. `reference` chỉ hợp lệ cùng `field`; không có tên, SĐT, email, giá trị bị từ chối hay câu SQL. Lỗi schema nhiều ô vẫn trả `details.paths`, admin lấy đường dẫn input hợp lệ và focus ô sai đầu tiên theo thứ tự `fields`; lỗi không ánh xạ được hiện ở banner. `field` là ô chính khi có cả hai dạng; không tạo hai thông báo trùng nhau.
- Hợp đồng hiện tại lưu lỗi trùng của contacts bằng `paths: ['phone', 'contacts.contact/<uuid>']`. Adapter C03 chuẩn hoá mẫu **entity/UUID đã kiểm** thành `field: 'phone', reference: { entity: 'contacts.contact', id }` và giữ `paths` cho caller cũ. Không diễn giải chuỗi tuỳ ý thành URL/HTML hoặc field. Handler mới có thể trả typed details trực tiếp; đổi chữ ký SDK là phần hiện thực, không giả rằng API này đã có trên main.
- Module sở hữu **đích** khai `admin.referenceQueries[entity]` là collection query chính trên bảng của chính nó, có `titleField` trong `fields`; không dùng `resolve_*` của ADR-018 (chỉ trả id/trạng thái). Metadata chỉ trả mapping khi module active và actor có quyền query; mapping không cấp thêm quyền. Máy chủ vẫn kiểm queryGate/RLS ở mỗi request. Runtime chỉ nhận reference trỏ bảng công khai của module phát lỗi hoặc dependency được khai hợp lệ; adapter legacy cũng kiểm allowlist này. Client không tự chọn query từ tên entity.
- Sau rejection có reference, admin tìm mapping trong schema hiện tại và gọi endpoint đọc theo lô với `{ ids: [id], select: [titleField] }`. Tên chỉ đến từ item đọc được; response và JSON Schema giữ đánh dấu `pii`. Mở được route chi tiết chung entity/id trong workspace sau khi kiểm metadata cho detail; không có detail được phép thì có thể hiện tên nhưng không hiện liên kết mở. Lượt resolve lỗi này là lượt đọc theo hành động thất bại, không phải lượt nạp danh sách/chi tiết/kanban của chỉ số một request.
- Không mapping, không đủ quyền, module tắt, không tìm thấy hoặc id khác workspace: cùng fallback lỗi theo ô, không tên, không link, không phân biệt tồn tại; không cố đọc trực tiếp DB. Lỗi mạng khi resolve giữ lỗi chính và input, cho thử lại theo mẫu UX. Thu hồi quyền trong lúc đang resolve phải xoá tên/link cũ, không dùng cache của actor/workspace trước.
- Log rejection chỉ có mã và đường dẫn ô đã kiểm, không log `reference.id`, `paths` thô hoặc dữ liệu resolve. URL không chứa SĐT/tên; id route không chứa giá trị form. Không đưa tên đã resolve ngược vào rejection/nhật ký lệnh.
- `referencedBy` khi hoàn tác bị chặn vẫn là danh sách entity không id/đếm (ADR-018). Đổi thành `TableMeta.labelKey` khi entity có trong metadata **được phép xem**; phần không có nhãn dùng câu chung theo copy. Không nạp lại metadata của module tắt/không quyền để lộ tên loại dữ liệu, không hiện tên kỹ thuật. Không thay quy tắc chặn xoá kể cả module đích đã tắt.

### 5. Kiểu trường hỗ trợ và G9 (bổ sung ADR-009 §6)

- Admin C05 hỗ trợ `text`, `longtext`, `phone`, `email`, `enum`, `date`, `datetime`, `ref`, `member`. `id` là định danh kỹ thuật, không là ô nhập hay cột nghiệp vụ tự sinh. Bộ chọn `ref`/`member` hiện thực ở S10; khai form có hai kiểu này không phải lý do dựng component riêng trong C06.
- Validator kiểm các cột hiển thị ở list/detail/kanban, cột binding của form và trường mở rộng được tự động hiển thị. Từ chối `int`, `money`, `bool`, `address`, `json` hoặc kiểu chưa biết với đường dẫn view/field và tên kind; không âm thầm ẩn ô. Không kiểm cấm cột DB chỉ dùng nội bộ hoặc qua API; không cấm `id`, `workspace_id`, khoá kỹ thuật trong schema query chỉ vì chúng không phải ô giao diện. `groupBy` chỉ enum; bộ lọc vẫn theo allowlist riêng ADR-009/018.
- Ví dụ `orders` trong module-manifest là minh hoạ kit tương lai, không phải fixture admin hợp lệ C05: có money/address chưa được renderer hỗ trợ. Không mở rộng kiểu chỉ để ví dụ đó qua validator.
- **G9 hoãn tới kit ngành.** C05 trả và dùng `labelKey` mặc định của manifest; không áp override nhãn từ kit/config/workspace, không thêm schema override. Nhãn theo ngành cần spec/UX và hợp đồng riêng khi có kit ngành, trước khi Dev làm. Đây là điều chỉnh G9 ở ADR-009 §6 được đề xuất bằng ADR này, không thay luật cấu hình hiệu lực khác.

### 6. Phiên bản và trình tự hiện thực

Chuẩn manifest **1.2 đã được duyệt**, nhưng chưa có hiệu lực trong SDK cho tới khi story tương ứng hoàn tất; bản 1.1 vẫn là bản hiện hành. SDK thêm các kiểu, validator và schema mới ở các story dưới; không migration dữ liệu nghiệp vụ/backfill. `contract_hash`/snapshot phải gồm named filters, state machine, bindings, referenceQueries và `admin.icon` dưới dạng JSON chuẩn hoá, ngoài schema lệnh/query hiện có; `schemaHash` gồm metadata hiệu lực theo quyền/cấu hình.

Thêm khả năng/input optional/output optional là minor SDK/module theo ADR-005/009/016. Bỏ/đổi nghĩa bộ lọc hoặc cạnh chuyển, binding hay query resolve làm caller cũ không còn đúng là major của module. Bắt buộc mới chỉ áp dụng khi module khai **khả năng mới**: `form`/máy trạng thái có kiểu mới, không cưỡng bức đổi snapshot lịch sử. Form cũ vẫn đăng ký được theo 1.1 nhưng renderer mới chỉ dùng form có metadata đầy đủ; module hiện hành chưa có form production phải được cập nhật cùng story trước khi nghiệm thu. Validator bắt kiểu `StateMachineDef` đối với máy được `moveWith` tham chiếu; record cũ không được tham chiếu vẫn đăng ký được như metadata trơ, không xuất thành khả năng chuyển cho admin/agent. Khi muốn dùng máy đó phải khai lại theo kiểu mới và ghi changelog, không đoán input từ tên lệnh. Nếu implementation muốn bỏ tương thích legacy hay bắt validator mới trên mọi record cũ, đó là thay đổi major SDK/module, không được ghi nhầm là minor.

| Cổng | Có sẵn / quyết định mới | Story và bằng chứng Dev/QA bắt buộc |
|---|---|---|
| 1 · Search | ADR-009 §5 đã chốt; không đổi ở đây | S03: tái dùng bằng chứng đã có; không mở ADR search mới |
| 2 · Bộ lọc có tên | §1 mới, toán tử ADR-009/018 giữ nguyên | S07: schema từ chối field/operator/key sai; AND cùng cột; lọc+tìm+cursor; `matches` đúng khi không select cột, không N+1; ngày VN qua nửa đêm; actor `me`; tổng không bị dấu thu hẹp; A↔B và log không PII |
| 3 · Chuyển trạng thái | §2 mới, ghi/undo C03 giữ nguyên | S11: validator cạnh/input/groupBy và tối đa 19 cột, một request; chỉ-view không hành động; optional tắt; gọi thẳng cạnh sai bị chặn; stale nguồn dù cạnh mới hợp lệ; rollback thẻ/đếm; undo; C06-S09 khai lại máy/lệnh của tasks |
| 4 · Form/lỗi | §3/§4 mới; lookup `ids`, gate, RLS, inverse có sẵn | S09: validator từ chối thiếu cột binding trong query.fields, idInput sai kiểu/lồng nhau/nằm trong fields hoặc bindings; nhận optional property đúng kiểu, từ chối optional sai kiểu và ô sửa required; camelCase→snake_case, tạo→idOutput, chỉ ô đổi, null/omit, no-op, retry không trùng, lỗi đúng ô; resolve cùng workspace trong quyền thấy đúng tên; denied/disabled/missing/cross-workspace không tên/link; không PII trong rejection/log; referencedBy nhãn hoặc fallback |
| 5 · Kiểu trường | §5 mới, phạm vi Q1 đã duyệt | S06/S08/S09: validator nêu đúng view/field/kind; kiểu API nội bộ không bị cấm; render đủ allowlist; S10 picker ref/member, người đã rời theo ADR-018; fixture thứ hai S11 AC8 không sửa admin/platform |
| 6 · G9 | §5 hoãn theo spec | S05: metadata/render dùng nhãn manifest dù config kit có override; không thêm hỗ trợ override |

Các story giữ cổng UX và dependency đã duyệt; bảng này không tự chuyển issue sang ready. C06-S09 áp hợp đồng chung, không có nhánh đặc biệt cho contacts/tasks trong lõi. Dev đặt test tính năng trong `tests/`; QA độc lập kiểm request count, PII, RLS và cạnh gọi trực tiếp. Chưa có bằng chứng test sản phẩm cho hợp đồng đề xuất này.

#### 6.1 Mức thay đổi của phần admin trong hợp đồng (làm rõ §6, đề xuất 23/12/2026)

Đoạn trên nói nguyên tắc ("thêm là minor, bỏ/đổi làm caller cũ sai là major") nhưng chưa liệt kê từng trường hợp, nên công cụ CI kiểm phiên bản chưa so được phần admin ([#189](https://github.com/ducleo0/kitbase/issues/189)). Mục này chỉ làm rõ luật đã duyệt, không thêm trường, không đổi `contract_hash`, không migration.

**Cách tính.** Giống quy tắc đã chốt cho lệnh/truy vấn ở [#105](https://github.com/ducleo0/kitbase/issues/105#issuecomment-7989932767): cột Major của bảng dưới đây liệt kê các thay đổi làm caller cũ sai, và mọi thay đổi như vậy là major dù bảng có nêu đích danh hay không; khác biệt còn lại trong phần admin của hợp đồng là minor (xem đoạn "Khác biệt không liệt kê" sau bảng). Kết quả của cả module là mức cao nhất giữa phần admin và phần lệnh/truy vấn/sự kiện. Lý do bảo thủ: với bản tự host, minor chạy thẳng trên máy khách khi nâng cấp, nên nới nhầm một thay đổi phá vỡ thành minor tệ hơn chặn nhầm.

**Phần admin của hợp đồng** là đúng phần đang được băm vào `contract_hash` (§6, §7):

- Máy trạng thái **được một kanban `moveWith` tham chiếu**, nhận diện theo tên máy; cạnh chuyển nhận diện theo cặp `from → to` (duy nhất theo §2).
- Kanban có `moveWith`: `entity`, `query`, `groupBy`, `moveWith`.
- Form có khối `form`, nhận diện theo `entity` + `mode` (tối đa một form mỗi cặp theo §3): `command`, `query`, `fields`, `bindings`, `idInput`, `idOutput`.
- `admin.referenceQueries`, nhận diện theo entity.
- `admin.icon`.

Ngoài danh sách trên **không thuộc hợp đồng**: view list/detail, kanban không có `moveWith`, `columns`, `filters`, `defaultSort`, `related`, `screens`, danh sách `namedFilters` mà view chọn hiện, máy trạng thái không được tham chiếu (metadata trơ), form 1.1 chưa có khối `form`. Đổi những phần này chỉ đổi `manifest_hash`; vẫn phải tăng phiên bản, patch là đủ (ADR-016 §5). Định nghĩa bộ lọc có tên trong `collection.namedFilters` của truy vấn đã theo quy tắc A2 của #105, không so lại ở đây.

| Phần | Minor | Major |
|---|---|---|
| Máy trạng thái | Máy mới vào hợp đồng: kanban mới có `moveWith`, hoặc máy trơ được tham chiếu lần đầu | Máy rời hợp đồng (bỏ `moveWith`, đổi tên máy); đổi `entity` hoặc `field` của máy |
| Cạnh chuyển | Thêm cạnh mới | Bỏ cạnh; đổi bất kỳ giá trị nào của cạnh cũ: `command`, `idInput`, `toInput`, `expectedFromInput`, `optional` (thêm, bỏ hay đổi tên khoá) |
| Kanban có `moveWith` | Thêm kanban | Bỏ kanban; đổi `query`, `groupBy`, `moveWith` hoặc `entity` của kanban cũ (tính như bỏ cái cũ) |
| Form | Thêm form mới; thêm ô mới vào `fields` cùng binding của ô đó; đổi thứ tự `fields` | Bỏ form; đổi `command`, `query`, `idInput`, `idOutput`; bỏ ô khỏi `fields`; bỏ binding hoặc đổi cột đích của binding cũ |
| `referenceQueries` | Thêm entity mới | Bỏ entity; đổi truy vấn của entity đã có |
| `icon` | Thêm, đổi hoặc bỏ | Không có |
| Khoá khác trong phần admin của hợp đồng (nếu sau này thêm vào hash) | Khoá mới xuất hiện | Khoá đã có bị bỏ hoặc đổi |

**Khác biệt không liệt kê.** Khi `contract_hash` đổi mà không rơi vào ô Major nào thì là minor, không phải major. Công cụ so từng phần theo khoá nhận diện chứ không theo vị trí trong mảng: cạnh theo `from → to`, form theo `entity` + `mode`, kanban so như một tập, `referenceQueries` theo entity. Vì vậy các ca sau là minor:

- Đổi thứ tự cạnh trong `transitions`, thứ tự view (kanban, form) hay thứ tự `fields` của form, mà không thêm, bỏ hay đổi giá trị nào.
- Thêm `referenceQueries: {}` rỗng, hoặc một khoá mới xuất hiện lần đầu trong phần admin của hợp đồng.

Ngược lại, thay đổi phá vỡ caller vẫn là major kể cả khi bảng không nêu đích danh. Ví dụ: thêm ô vào `fields` mà không có binding đi kèm (hoặc thêm binding cho ô không có trong `fields`); đổi bất kỳ khoá nào khác `transitions` trong máy trạng thái của hợp đồng; đổi hay bỏ một khoá đã có mà công cụ chưa biết cách so riêng. Đoạn này chỉ ghi đúng hành vi của `adminChange` trong `packages/platform/registry/contract-check.ts` (PR [#198](https://github.com/ducleo0/kitbase/pull/198)), không đổi hướng luật.

Vì sao một số dòng được xếp như vậy:

- **Đổi `optional` của cạnh là major** theo cả ba hướng. Thêm khoá thì cạnh đang dùng bị tắt mặc định trên máy khách. Bỏ khoá thì cạnh mà workspace đang tắt tự bật lại. Đổi tên khoá thì cấu hình của kit/workspace (`stateMachines.<máy>.optional.<khoá>`) mất tác dụng.
- **Đổi truy vấn mà form/kanban trỏ tới là major**, dù truy vấn cũ vẫn còn. Đây là lựa chọn bảo thủ, giống cách xử lý `enum` ở A3 của #105. Hiện chưa có ca thật cần đổi; khi có thì xem lại.
- **Thêm ô vào form là minor** vì chỉ là thêm. Nếu ô mới đi kèm input bắt buộc mới của lệnh thì lệnh đã ra major theo A3, nên không lọt.
- **Icon luôn là minor**: §7 nói icon chỉ dùng để vẽ, không ảnh hưởng quyền, route hay vòng đời, nên không caller nào hỏng khi đổi. Vẫn cần ít nhất minor vì icon nằm trong `contract_hash`.
- **Đổi riêng `labelKey`** vẫn ra "không đổi" như quy tắc đã có. Sau khi phần admin được so đủ, công cụ không cần đoán "có gì đổi" từ `manifest.admin`/`manifest.stateMachines` nữa (quy tắc A4 của #105 được thay bằng bảng này).

### 7. Khoá icon module (bổ sung ADR-005 §1 và `module-manifest.md` §3.5)

`admin.icon?: ModuleIconName` là metadata hiển thị tuỳ chọn của module; nó chỉ dùng để dựng biểu tượng cạnh mục module trong điều hướng admin và không ảnh hưởng quyền, route hay vòng đời module. Khi thiếu khoá, renderer không vẽ icon cho mục module. Không dùng khoá này để khai icon cho từng view/screen, không nhận SVG/component do module cung cấp.

`ModuleIconName` là union hằng trong `@kitbase/sdk`, được duy trì đồng bộ với cột “Khung và ứng dụng” ở `docs/design/components/icons.md` (KI8). Validator từ chối giá trị ngoài union. Không đọc Markdown trong runtime và không thêm dependency UI vào SDK. Khi thêm/bỏ/đổi tên icon trong KI8, cập nhật union và test SDK trong cùng thay đổi; review design vẫn theo cổng UX hiện hành.

Đây là trường optional, chỉ mở rộng hình dạng manifest; thêm tên vào union cũng chỉ mở rộng tập giá trị. Cả hai là bổ sung tương thích trong manifest 1.2 và tăng minor theo ADR-005 §4; trường được đưa vào snapshot/hash chuẩn hoá của manifest. Không cần migration dữ liệu nghiệp vụ hoặc backfill. Chuẩn 1.1 hiện hành và module chưa khai icon giữ nguyên hợp lệ.

| 7 · Icon | §7 mới, KI8 của UX | Story Dev: thêm union `ModuleIconName` và `admin.icon?` vào SDK; validator chỉ nhận union; snapshot/hash giữ trường; test thiếu icon và icon hợp lệ/không hợp lệ; renderer dùng icon theo tên ở bước giao diện riêng |

### 8. Ba bổ sung phát sinh khi hiện thực C05 (đề xuất 23/12/2026)

Ba điểm dưới đây xuất hiện trong PR C05-S09 (#159, đã merge `1b73f3e`) và C05-S11 (#180, SHA `ec6d222`) nhưng chưa nằm trong §1–§7. Tech Lead đã đọc code và ghi lại thành hợp đồng để module sau làm theo, không đoán từ code. Cả ba chỉ thêm, không đổi nghĩa trường cũ, không migration, không hạ tầng mới.

#### 8.1 `details.fieldCodes` cho lỗi schema (bổ sung §4, ADR-002 §11)

```ts
// RejectionDetails, chỉ có khi code === 'command.invalid_input'
fieldCodes?: Record<string, string>;   // input cấp đầu → khoá copy của module sở hữu lệnh
```

- **Vì sao cần:** lỗi schema chỉ có `paths`, nên admin chỉ nói được câu chung ("bắt buộc", "email sai"). Câu riêng như "Tên quá dài" nằm ở kiểm tra schema do module viết (`refine`/`addIssue`), không qua `ctx.reject`. `fieldCodes` cho admin và agent dùng đúng câu đó mà lõi không cần biết module nào.
- **Nguồn:** chỉ lấy `message` của issue zod mà module tự đặt. Lõi giữ khi message có dạng khoá copy (`a.b[.c]`, chữ thường/số/gạch dưới) **và** có tiền tố đúng module sở hữu lệnh. Message mặc định của zod, khoá của module khác hay chuỗi bất kỳ bị bỏ, nên giá trị người nhập không thể lọt ra qua trường này.
- **Hình dạng:** khoá là tên input cấp đầu (định danh, như `field`); mỗi input một khoá copy, lấy issue đầu tiên theo thứ tự zod. Mọi khoá của `fieldCodes` đều nằm trong `paths`. Vẫn HTTP 400, vẫn mã `command.invalid_input`, `paths` giữ nguyên cho caller cũ. Không input nào có khoá thì bỏ cả trường.
- **Không dùng cho** lỗi nghiệp vụ: `ctx.reject` không nhận `fieldCodes`; lỗi nghiệp vụ theo ô vẫn dùng `code` + `field` (+ `reference`) của §4.
- **Thứ tự chọn câu ở admin:** mã nghiệp vụ có copy → `fieldCodes[input]` → câu chung của form. Khoá không có trong copy thì dùng câu chung, không hiện khoá thô. Focus và banner giữ quy tắc §4.
- **Module:** khoá đặt làm message phải có trong `docs/design/copy/vi.md`. Test hợp đồng của lệnh kiểm `fieldCodes` cho mỗi kiểm tra có câu riêng.
- **Log và lưu:** không ghi vào log hay nhật ký lệnh, giống `paths` ở §4. Giá trị chỉ là khoá copy, không có dữ liệu khách.
- **Phiên bản:** trường optional thêm vào kết quả, là minor SDK/platform. Không vào `contract_hash` vì không phải khai báo manifest.

#### 8.2 `CommandContext.config()` để lệnh tự kiểm cấu hình (bổ sung §2, ADR-002 §12, ADR-016)

```ts
interface CommandContext {
  // …giữ nguyên ADR-002 §12
  config(): Promise<Readonly<Record<string, unknown>>>;
}
```

- **Vì sao cần:** §2 yêu cầu lệnh chuyển trạng thái kiểm lại khoá `optional` theo cấu hình hiện tại nhưng chưa nói cách đọc. Lệnh không được đọc bảng `platform.*` hay import code registry (luật 4), nên lõi cấp một cổng đọc qua context.
- **Trả gì:** cấu hình hiệu lực của **module sở hữu lệnh đang chạy** (theo tiền tố tên lệnh), ghép theo ADR-016 §3: mặc định trong snapshot đã cài → cấu hình kit → overlay workspace. Module lõi chưa có bản cài dùng `configDefaults` trong code. Không đọc được cấu hình của module khác; cần thì đi qua truy vấn công khai của module đó.
- **Đọc ở đâu:** trong transaction của lệnh, vai workspace, RLS bật, không dùng vai sys. Lệnh chuyển gọi sau `ctx.lock`, rồi kiểm cạnh, cấu hình, nguồn và ghi trong cùng transaction.
- **Chỉ đọc:** trả bản sao; sửa object trả về không có tác dụng. Đổi overlay vẫn đi qua lệnh C03 của registry.
- **Kiểu:** JSON chưa kiểm theo module. Module tự parse bằng schema hoặc helper của mình (ví dụ `transitionEnabled`). Thiếu khoá hoặc sai kiểu thì theo mặc định an toàn của khoá đó; khoá `optional` mặc định là tắt.
- **Một nguồn ghép:** metadata `platform.get_workspace_schema` và `ctx.config()` dùng chung một hàm đọc cấu hình hiệu lực. Truy vấn registry hiện có (`registry/workspace.ts`) nên chuyển sang dùng hàm này để ba nơi không ghép lệch nhau. Việc này là dọn dẹp, không chặn S11.
- **Chi phí:** mỗi lần gọi tốn tối đa 2 câu SQL. Lệnh gọi tối đa một lần, không gọi trong vòng lặp.
- **Bản nháp:** cấu hình không vào dấu vân tay. Lúc áp dụng, lệnh chạy lại với cấu hình mới. Nếu kết quả khác hoặc bị từ chối thì đi theo luồng duyệt lại/từ chối của ADR-002 §4.
- **Log:** không log nội dung cấu hình. Cấu hình không chứa secret (ADR-016 §5).
- **Phiên bản:** thêm method vào context là minor SDK. Test double của `CommandContext` phải thêm method này. Truy vấn (`QueryContext`) chưa có cổng tương tự; khi cần thì bổ sung riêng.

#### 8.3 `groupBy` của kanban phải nằm trong `filters` của query (làm rõ ADR-009 §4/§6, §2)

- **Luật:** với view `kanban`, ngoài các luật đã có (`groupBy` là cột enum, thuộc `countsBy`, tối đa 19 giá trị), `groupBy` còn phải thuộc `collection.filters` của `query`. Validator báo lỗi tại `admin.views…groupBy`.
- **Vì sao:** ADR-009 §4 dựng mỗi cột bằng một truy vấn lọc theo cột nhóm, mà ADR-009 §3 chỉ nhận bộ lọc trong allowlist `filters`. Thiếu cột này thì bảng hỏng lúc chạy (`query.invalid_input`). Bắt ở lúc đăng ký sẽ rõ lỗi hơn và không phải mở rộng allowlist ngầm.
- **Thu hẹp cột:** admin thêm điều kiện giá trị của cột lên trường `groupBy` và **AND** với điều kiện người dùng trên cùng trường, không ghi đè. Ví dụ người dùng đã chọn `in [a, b]` thì cột `c` phải ra rỗng, không hiện thẻ `c`. Đếm nhóm dùng cùng điều kiện người dùng. Bộ lọc có tên vẫn AND theo §1.
- **Tương thích:** đây là làm rõ luật đã có. Một kanban 1.1 thiếu bộ lọc này vốn không chạy được. Hiện chưa có module sản phẩm nào khai kanban (Công việc khai ở C06-S09), nên không có caller nào bị phá, không phải major.

| Cổng | Bổ sung | Bằng chứng Dev/QA |
|---|---|---|
| 8.1 | `fieldCodes` | Đã có ở #159: test lọc khoá khác module/message mặc định/chuỗi không phải khoá; contacts AC4; admin chọn câu theo thứ tự trên |
| 8.2 | `ctx.config()` | #180: optional tắt thì metadata bỏ cạnh và gọi thẳng lệnh bị từ chối; bật bằng overlay thì chạy được; đọc trong transaction lệnh, RLS A/B |
| 8.3 | `groupBy ∈ filters` | #180: validator từ chối kanban thiếu bộ lọc, chỉ đúng đường dẫn; cột AND với điều kiện cùng trường |

## Hệ quả

Module mới đủ metadata thì dựng được màn và agent dùng cùng hợp đồng; không cần logic ngành trong admin. Máy chủ thêm tính dấu trên trang và validate metadata, nhưng không cần hạ tầng mới. C06 phải thêm khai báo máy/form và mapping đọc tên; lệnh chuyển cần kiểm trạng thái nguồn khi admin gửi. Dữ liệu riêng tư chỉ hiện sau lần đọc được phép, nên lỗi trùng có thể chỉ hiện câu chung nếu actor không có quyền xem liên hệ.

## Cần người dùng duyệt

1. Hợp đồng named filters và `matches` do máy chủ tính (§1).
2. Máy trạng thái có input mapping, expected source và inverse bắt buộc cho kanban C05 (§2).
3. Form sửa dùng patch, typed lỗi và đọc tên qua query có gate; fallback không lộ bản ghi (§3–§4).
4. Allowlist kiểu, hoãn G9 và kế hoạch phiên bản 1.2 (§5–§6).
5. Khoá `admin.icon` optional và union tên icon duy trì trong SDK theo KI8 (§7).
6. **(Chờ duyệt, 23/12/2026)** §6.1: bảng minor/major cho phần admin của hợp đồng (máy trạng thái, cạnh chuyển, kanban, form, `referenceQueries`, icon). Chỉ làm rõ §6, không đổi hash hay dữ liệu.
7. **(Chờ duyệt, 23/12/2026)** §8: lỗi schema có `fieldCodes` chỉ mang khoá copy của chính module; lệnh đọc cấu hình hiệu lực của chính module qua `ctx.config()`; kanban bắt buộc `groupBy` nằm trong `filters`.

Quyết định được người dùng duyệt ngày 21/11/2026 theo chỉ thị tại chat chính; Tech Lead ghi nhận phạm vi và giao story hiện thực tương ứng. Phê duyệt này chỉ áp dụng các hợp đồng §1–§7, không duyệt các thay đổi giao diện/renderer ngoài phạm vi đã nêu.

## Khi nào xem lại

Kit ngành cần tiền/số/địa chỉ hoặc nhãn ghi đè; module cần nhiều form cùng mode, input lồng nhau hay guard theo từng bản ghi; bộ lọc cần OR/bộ lọc người dùng lưu; đo p95 không đạt ADR-009 sau khi thêm dấu. Mỗi nhu cầu cần spec và thay đổi hợp đồng được duyệt, không tự mở rộng DSL trong implementation.
