# Kitbase: kiến trúc hệ thống và backend (brainstorm)

> Trạng thái: **brainstorm**, viết ngày 22/10/2026 dựa trên prototype v4.
> Tài liệu này trả lời: hệ thống gồm những phần nào, mỗi phần chứa gì, backend chạy và giao tiếp với nhau ra sao.
> Khái niệm sản phẩm (kit, module, luật, agent) xem ở [kien-truc-nen-tang.md](../research/kien-truc-nen-tang.md).
>
> **Cập nhật 23/10/2026:** các ADR lõi (đang chờ duyệt, xem [README.md](README.md)) chốt khác bản brainstorm này ở mấy chỗ. ADR thắng:
> - **Không dùng Redis.** Hàng đợi là pg-boss trên Postgres, sự kiện đi qua bảng outbox và một bộ chuyển phát (ADR-001, ADR-004).
> - **Agent chạy chung tiến trình `api`** ở pilot; mã nằm trong `packages/agent` (ADR-001).
> - **Cài module không chạy migration:** bảng tạo lúc deploy, cài chỉ là ghi dữ liệu. Trường của module gắn vào thực thể dùng chung nằm ở bảng phụ của module (ADR-005).
> - **Sandbox cho code module hoãn** tới khi có code của bên thứ ba (ADR-005).
> - **API là REST/JSON**, không GraphQL (ADR-001; chi tiết truy vấn ở ADR-009, cần viết tiếp).
>
> **Cập nhật 23/12/2026 (tự host, PDR-005, #168):** Kitbase là phần mềm khách tự cài, mỗi bản cài một máy chủ, vẫn chia nhiều workspace. Không có gói cước, hạn mức theo gói (§2.2, §2.3, §8 "giới hạn cứng theo gói cước"); chỉ còn giới hạn tần suất chống lạm dụng. Triển khai trên một máy chủ của khách bằng Docker Compose (ADR-022, đã duyệt); nâng cấp, sao lưu, khôi phục ở ADR-023 (đã duyệt 23/12/2026). Kho tệp S3 và CDN (§2.13, §5) là tuỳ chọn của từng bản cài, chốt khi làm website hoặc kho tệp.

---

## 1. Toàn cảnh

```mermaid
flowchart LR
  subgraph Client["Bề mặt (client)"]
    ADMIN["Admin web<br/>+ khung Agent"]
    STORE["Website bán hàng<br/>(sau này: Zalo Mini App)"]
    EXT["API / MCP<br/>cho bên ngoài"]
  end

  GW["API Gateway<br/>xác thực · chọn workspace · giới hạn tần suất"]

  subgraph Core["Lõi nền tảng"]
    ID["Danh tính & Workspace"]
    REG["Kho Module & Kit"]
    CMD["Lớp lệnh<br/>(Command)"]
    QRY["Truy vấn & Tìm kiếm<br/>(Query)"]
    LOGIC["Bộ chạy logic<br/>máy trạng thái · sandbox"]
    RULES["Bộ máy luật"]
  end

  subgraph Async["Xử lý nền"]
    BUS[("Hàng đợi sự kiện<br/>(outbox → bus)")]
    CONN["Connector<br/>GHN · ZNS · VietQR"]
    WORK["Worker: ảnh, kiểm tra web,<br/>thông báo, thống kê"]
  end

  subgraph AI["Agent"]
    AGT["Agent service<br/>ghép ngữ cảnh · gọi công cụ"]
    LLM["Cổng LLM<br/>nhiều nhà cung cấp"]
  end

  RENDER["Dựng website<br/>+ CDN"]
  DB[("Postgres<br/>nguồn sự thật")]
  OBJ[("Kho tệp<br/>ảnh, bản website")]

  ADMIN --> GW
  STORE --> RENDER
  STORE -- đặt hàng --> GW
  EXT --> GW
  GW --> CMD & QRY & AGT & ID
  AGT --> QRY
  AGT -- "chạy thử (nháp)" --> CMD
  AGT --> LLM
  CMD --> LOGIC
  CMD --> DB
  CMD -- "sự kiện (cùng giao dịch)" --> BUS
  QRY --> DB
  BUS --> RULES & CONN & WORK & RENDER
  RULES -- "lệnh mới" --> CMD
  CONN -- "webhook đã dịch → lệnh" --> CMD
  REG --> CMD & AGT & RENDER & RULES
  WORK --> OBJ
  RENDER --> OBJ
```

**Ba nguyên tắc giữ cho kiến trúc gọn:**

1. **Mọi thay đổi dữ liệu đều đi qua Lớp lệnh.** Agent, admin, website, luật, webhook hay API ngoài đều không ghi thẳng vào database.
2. **Mọi thứ xảy ra sau một thay đổi đều đi qua sự kiện.** Luật, connector, thông báo, dựng lại website, thống kê đều nghe sự kiện, không gọi chéo nhau.
3. **Nền tảng chỉ chạy những gì module khai báo.** Mỗi dịch vụ đọc manifest của module để biết phải làm gì, nên thêm module không phải sửa dịch vụ.

---

## 2. Từng phần chứa gì

### 2.1 Bề mặt (client)

| Phần | Chứa gì | Nói chuyện với |
|---|---|---|
| **Admin web** | Màn hình tự sinh từ manifest (bảng, kanban, form) + màn làm tay (đơn hàng, sản phẩm, luật); khung agent; hiển thị bản nháp | Gateway: REST cho lệnh, query cho đọc, WebSocket/SSE để nhận thay đổi theo thời gian thực |
| **Website bán hàng** | Trang tĩnh được dựng sẵn trên CDN, phần động (giỏ hàng, tồn kho) gọi API | CDN cho trang; Gateway cho giỏ hàng và đặt hàng |
| **API / MCP ngoài** | API key có phạm vi quyền; MCP server cho agent bên ngoài | Gateway, vẫn qua Lớp lệnh |

### 2.2 API Gateway

- Xác thực người dùng, API key và khách mua hàng (ẩn danh).
- **Xác định workspace** cho mỗi request. Từ đây trở đi, mọi lời gọi và mọi sự kiện đều mang `workspace_id`.
- Giới hạn tần suất theo workspace và theo gói cước.
- Định tuyến tới Lệnh, Truy vấn, Agent, Danh tính.

### 2.3 Danh tính & Workspace

- Tài khoản, workspace, thành viên, vai trò, quyền theo từng thao tác (ví dụ "nhân viên được xác nhận đơn, không được tạo khuyến mãi trên 30%").
- Gói cước, hạn mức (số lượt agent, số tin ZNS mỗi tháng).
- Danh sách module đã cài của mỗi workspace.

### 2.4 Kho Module & Kit (Registry)

Lưu **manifest có phiên bản** của từng module và kit. Một module gồm:

```
module: ban-hang@2.3.0
  data/          bảng, trường, quan hệ, ràng buộc, bản chuyển đổi dữ liệu (migration) giữa các phiên bản
  logic/         máy trạng thái (khai báo), hàm sandbox (tính giá…)
  commands/      thao tác: tên, schema đầu vào, quyền, mức rủi ro, hàm xử lý
  events/        sự kiện phát ra + schema payload
  rules/         sự kiện/trường/hành động dùng cho luật + luật mẫu
  agent/         mô tả dữ liệu, playbook, bộ cung cấp ngữ cảnh, công cụ đọc
  admin/         cấu hình màn hình tự sinh + component làm tay
  storefront/    section, token, vùng khoá
  checks/        luật kiểm tra (design linter, dữ liệu)
  connectors/    "khe" cần (ví dụ: giao hàng) — không gắn hãng cụ thể
  evals/         bộ câu hỏi mẫu + kết quả mong đợi cho agent
```

Kit là manifest mỏng hơn: danh sách module + cấu hình + luật mẫu + section website + dữ liệu mẫu + câu hỏi onboarding.

Registry còn lo việc **cài/gỡ**: chạy migration, gắn cấu hình, thêm luật mẫu, báo cho các dịch vụ khác qua sự kiện `module.installed`.

**Lớp tuỳ chỉnh của workspace** (đổi tên trường, thêm trường riêng, ẩn module) lưu riêng, chồng lên manifest gốc. Nhờ vậy nâng phiên bản kit không ghi đè chỉnh sửa của user.

### 2.5 Lớp lệnh (Command): trái tim của hệ thống

Đầu vào là **một lô lệnh**: `insert / update / delete / action / rule / install…`. Mỗi lô có `nguồn` (agent, admin, website, luật X, connector Y, API), `người thực hiện` và `khoá chống trùng`.

Trong **một giao dịch database**, Lớp lệnh:
1. Kiểm tra quyền.
2. Kiểm tra kiểu dữ liệu và ràng buộc theo manifest.
3. Gọi máy trạng thái hoặc hàm sandbox khi cần.
4. Ghi dữ liệu.
5. Ghi **nhật ký thay đổi** (giá trị trước/sau).
6. Ghi **sự kiện vào bảng outbox**.
7. Chạy **luật nội bộ**: luật có hành động chỉ đụng dữ liệu trong hệ thống chạy ngay trong giao dịch, xem mục 4.3.

Có hai chế độ chạy:

| Chế độ | Dùng khi | Kết quả |
|---|---|---|
| **Chạy thử (dry-run)** | Agent đề xuất; chạy thử luật; xem trước lô sửa hàng loạt | Chạy toàn bộ trong giao dịch rồi **huỷ giao dịch**, trả về bản diff + hệ quả (gồm cả luật sẽ chạy và thao tác gọi ra ngoài). Lưu thành **bản nháp (ChangeSet)** chờ duyệt |
| **Áp dụng** | Duyệt bản nháp; thao tác tay; webhook; luật | **Chạy lại lô lệnh trên dữ liệu mới nhất**, giống prototype đang làm, rồi lưu thật |

**Hoàn tác** dùng *lệnh đảo ngược* sinh từ nhật ký thay đổi, không dùng ảnh chụp toàn bộ dữ liệu như prototype. Thao tác đã gọi ra ngoài (tạo vận đơn, gửi ZNS) không hoàn tác được và được đánh dấu rõ.

### 2.6 Bộ chạy logic

- **Máy trạng thái:** đọc định nghĩa từ manifest (`moi → da_xac_nhan → …`), chặn chuyển trạng thái sai.
- **Sandbox chạy code của module:** tính giá, combo, điểm tích luỹ. Code chạy cô lập (V8 isolate hoặc WASM), có giới hạn thời gian và bộ nhớ, không gọi mạng.
- Chạy **đồng bộ** bên trong Lớp lệnh. Website cũng gọi qua đây để tính giá giỏ hàng, nên giá trên web và giá trong đơn luôn khớp.

### 2.7 Truy vấn & Tìm kiếm (Query)

- Đọc theo quyền, có lọc, phân trang, đi qua quan hệ (`đơn → khách → người phụ trách`).
- **Read model** dựng từ sự kiện cho dashboard: doanh thu theo ngày, COD chờ đối soát, khách cần chăm sóc.
- Chỉ mục tìm kiếm (toàn văn + vector) phục vụ **công cụ đọc của agent**.

### 2.8 Hàng đợi sự kiện (Outbox → Bus)

- Sự kiện được ghi vào bảng `outbox` **cùng giao dịch** với dữ liệu, nên không bao giờ có dữ liệu đã đổi mà mất sự kiện.
- Một bộ chuyển phát đọc outbox, đẩy lên bus. Giai đoạn đầu dùng hàng đợi ngay trên Postgres; lên quy mô lớn thì chuyển sang NATS hoặc Kafka.
- Sự kiện có schema và phiên bản do module khai báo, luôn mang `workspace_id`, `event_id`, `nguồn`, `độ sâu` (để chặn chuỗi luật vô hạn).
- **Thứ tự được đảm bảo theo từng bản ghi**: các sự kiện của cùng một đơn đi đúng thứ tự.

### 2.9 Bộ máy luật

- Nghe bus, tải luật của workspace (có cache, xoá cache khi luật thay đổi), xét điều kiện.
- Hành động là **lệnh mới gửi về Lớp lệnh** với nguồn `rule:<id>`, `độ sâu + 1`, khoá chống trùng `rule + event_id`.
- Kiểm tra vòng lặp tĩnh khi lưu luật, giới hạn 3 tầng khi chạy, giới hạn số lần chạy mỗi ngày.
- **Bộ hẹn giờ:** sự kiện theo lịch như `schedule.daily_8am`, `task.overdue`.
- Lưu **lịch sử chạy** của từng luật (`rule_run`) để hiển thị và gỡ lỗi.

### 2.10 Connector (cổng tích hợp)

Mỗi connector là một **adapter** gồm 4 phần: xác thực, hành động gọi ra, webhook gọi vào, bảng quy đổi.

**Gọi ra** (tạo vận đơn, gửi ZNS):
- Worker nhận việc từ bus.
- Gọi kèm khoá chống trùng của bên đối tác.
- Lỗi thì thử lại với thời gian chờ tăng dần, quá số lần thì đưa vào nơi giữ việc lỗi và báo chủ shop.
- Kết quả trả về được gửi lại thành lệnh, ví dụ ghi mã vận đơn.

**Gọi vào** (webhook GHN):
1. Endpoint riêng cho mỗi workspace.
2. Kiểm tra chữ ký.
3. Lưu bản gốc vào `webhook_inbox`.
4. Chống trùng.
5. Dịch trạng thái của hãng sang trạng thái chuẩn của kit.
6. Gửi **lệnh** vào Lớp lệnh, có nguồn `connector:ghn`.

**Kho bí mật:** token đối tác được mã hoá bằng KMS và không bao giờ đưa vào ngữ cảnh của agent.

### 2.11 Agent service

- Lưu hội thoại, bản nháp đang chờ, lịch sử các lần chạy agent (để tra lại, đo chất lượng, tính chi phí).
- **Bộ ghép ngữ cảnh:** lấy phần dành cho agent trong manifest của các module đã cài, cộng ngữ cảnh màn hình (đơn đang chọn, khách đang xem), cộng luật hiện có.
- **Vòng gọi công cụ:**
  - Công cụ đọc → Query.
  - Công cụ ghi → Lớp lệnh ở chế độ chạy thử, nhận bản diff → trả về admin thành thẻ "chờ duyệt".
  - Khi user bấm duyệt, **admin gọi thẳng Lớp lệnh để áp dụng**, không đi qua agent.
- **Agent hành động thay cho user đang chat**, nên chỉ làm được những gì user đó có quyền.
- Che dữ liệu cá nhân (số điện thoại, địa chỉ) trước khi gửi cho LLM khi không cần thiết.

### 2.12 Cổng LLM

- Adapter cho từng nhà cung cấp; công cụ viết ở định dạng trung lập (JSON schema, tương thích MCP).
- Chọn model theo loại việc, có dự phòng khi nhà cung cấp lỗi, có hạn mức và đếm token theo workspace.
- Chạy bộ eval của kit trước khi bật model mới cho kit đó.

### 2.13 Dựng website (Render) + CDN

- Đầu vào: cấu hình site, token giao diện, section của kit, dữ liệu sản phẩm.
- **Publish** = tạo một bản dựng có phiên bản, lưu vào kho tệp, đẩy lên CDN. Quay lại bản cũ chỉ là đổi con trỏ sang bản trước.
- **Trước khi publish** có hai lớp kiểm tra:
  - Design linter: chạy nhanh, đồng bộ.
  - Kiểm tra lúc render: worker chạy trình duyệt headless chụp màn hình, chạy axe và Lighthouse.
- Nghe sự kiện `product.updated`, `promotion.changed` để dựng lại đúng những trang bị ảnh hưởng.

### 2.14 Worker khác

- **Ảnh:** tải lên, tách nền, đưa về cùng tông, đổi kích thước, cảnh báo ảnh mờ.
- **Thông báo:** trong app, push, email; ZNS đi qua connector.
- **Thống kê:** cập nhật read model.
- **Đo lượng dùng:** token agent, tin ZNS, đơn hàng → phục vụ tính tiền.

---

## 3. Các phần giao tiếp với nhau thế nào

| Kiểu | Dùng cho | Công nghệ gợi ý |
|---|---|---|
| **Đồng bộ, từ client** | Lệnh, truy vấn, chat với agent | REST/JSON (lệnh dạng lô), truy vấn REST hoặc GraphQL, SSE để stream câu trả lời của agent |
| **Thời gian thực về client** | Webhook đổi trạng thái đơn → admin thấy ngay; bản nháp mới | WebSocket/SSE, đẩy từ sự kiện |
| **Đồng bộ, nội bộ** | Agent → Query/Command; Command → bộ chạy logic | Gọi hàm trong cùng tiến trình (giai đoạn đầu), sau tách ra thì dùng gRPC |
| **Bất đồng bộ** | Mọi phản ứng sau thay đổi: luật, connector, render, thông báo, thống kê | Outbox → bus; mỗi consumer tự chống trùng theo `event_id` |
| **Từ hệ thống ngoài vào** | Webhook GHN, VietQR | Endpoint riêng → `webhook_inbox` → lệnh |

**Hợp đồng giữa các phần chỉ có 3 loại:** **lệnh** (yêu cầu thay đổi), **sự kiện** (sự thật đã xảy ra), **truy vấn** (đọc). Cả ba đều có schema do module khai báo. Không dịch vụ nào đọc thẳng bảng của dịch vụ khác.

---

## 4. Các luồng chính

### 4.1 Agent đề xuất → user duyệt

```mermaid
sequenceDiagram
  actor U as Chủ shop
  participant A as Admin
  participant AG as Agent service
  participant L as Cổng LLM
  participant Q as Query
  participant C as Lớp lệnh
  U->>A: "Giảm 20% giày cuối tuần"
  A->>AG: tin nhắn + ngữ cảnh màn hình
  AG->>L: prompt ghép từ manifest + công cụ
  L->>AG: gọi công cụ đọc: tìm danh mục "Giày"
  AG->>Q: truy vấn
  Q-->>AG: c3 Giày
  L->>AG: đề xuất lệnh: tạo khuyến mãi
  AG->>C: chạy thử (dry-run)
  C-->>AG: diff + hệ quả (luật sẽ chạy, website đổi)
  AG-->>A: thẻ "1 thay đổi chờ duyệt" + bản nháp
  U->>A: Duyệt
  A->>C: áp dụng ChangeSet (chạy lại trên dữ liệu mới nhất)
  C-->>A: OK + sự kiện promotion.created
  Note over C: outbox → render dựng lại trang có giày
```

### 4.2 Khách đặt hàng trên website

```mermaid
sequenceDiagram
  actor K as Khách
  participant W as Website
  participant C as Lớp lệnh
  participant LG as Bộ chạy logic
  participant B as Bus
  participant R as Bộ máy luật
  participant N as Connector ZNS
  K->>W: Đặt hàng
  W->>C: lệnh order.create (nguồn: website)
  C->>LG: tính giá giỏ (sandbox) + trừ tồn kho
  C->>C: luật nội bộ: chưa có khách trong danh bạ → tạo khách (cùng giao dịch)
  C->>B: order.created, customer.created (outbox)
  C-->>W: mã đơn + tổng tiền
  B->>R: order.created
  R->>R: luật "Khách VIP đặt đơn → gọi cảm ơn"? (không khớp)
  B->>N: nếu có luật gửi ZNS → worker gửi, thử lại khi lỗi
```

### 4.3 Webhook GHN báo giao thành công

```mermaid
sequenceDiagram
  participant G as GHN
  participant CN as Connector GHN
  participant C as Lớp lệnh
  participant B as Bus
  participant A as Admin (thời gian thực)
  participant N as Worker ZNS
  G->>CN: POST /hooks/ghn/{workspace}
  CN->>CN: kiểm tra chữ ký → lưu inbox → chống trùng
  CN->>C: lệnh order.set_carrier_status(delivered) (nguồn: connector)
  C->>C: máy trạng thái: dang_giao → thanh_cong
  C->>C: luật nội bộ: đơn đầu tiên → tạo việc; ≥2 đơn → Khách quen
  C->>B: order.delivered, task.created, customer.stage_changed
  B->>A: đẩy thay đổi lên màn hình
  B->>N: ZNS "đã giao thành công" (bất đồng bộ, có thử lại)
```

**Quyết định quan trọng về luật:**
- **Luật có hành động chỉ đụng dữ liệu nội bộ** (tạo việc, đổi giai đoạn) chạy **ngay trong giao dịch** của lệnh gốc. Nhờ đó kết quả là nguyên khối (hoặc cùng thành công, hoặc cùng huỷ) và bản nháp xem trước khớp đúng với lúc chạy thật, như prototype đang làm.
- **Hành động gọi ra ngoài** (ZNS, GHN) **luôn chạy nền** qua bus và worker, vì có thể chậm, lỗi, tốn tiền.

### 4.4 Cài module hoặc kit

1. Admin hoặc agent gửi lệnh `install` → Lớp lệnh kiểm tra gói cước và các module phụ thuộc.
2. Registry chạy migration của module cho workspace: thêm bảng, thêm trường vào bảng dùng chung, có tiền tố tên module.
3. Thêm luật mẫu khi đã đủ module; áp cấu hình kit; thêm dữ liệu mẫu nếu user muốn.
4. Phát sự kiện `module.installed`. Các phần còn lại tự cập nhật:
   - Agent service xoá cache kỹ năng.
   - Admin tải lại menu.
   - Render nạp section mới.
   - Bộ máy luật nạp sự kiện mới.

### 4.5 Publish website

Cấu hình đổi → design linter (đồng bộ) → tạo bản dựng nháp → worker kiểm tra lúc render → đạt thì user bấm publish → bản dựng có phiên bản đẩy lên CDN → phát `site.published`.

---

## 5. Dữ liệu: lưu ở đâu, chia thế nào

**Postgres là nguồn sự thật**, nhiều workspace chung một database:
- Mọi bảng có cột `workspace_id`, bật **Row Level Security** để dữ liệu workspace này không lộ sang workspace khác.
- **Bảng của module là bảng thật**, sinh ra từ migration trong manifest. Mọi workspace dùng chung cấu trúc, vì kit đã được chuẩn hoá.
- **Trường tự thêm của workspace** (ADR-021): định nghĩa là dữ liệu trong `platform.custom_field`, giá trị trong cột `custom jsonb` + index GIN trên bảng module khai `TableMeta.custom`, ghi qua lệnh tạo/sửa của chính module. Không đổi cấu trúc DB lúc chạy, nên mọi bản cài cùng schema. Khác `ext.<namespace>` là trường mở rộng do module khai (ADR-005 C3, ADR-009 §6).
- Workspace lớn về sau có thể tách sang database riêng.

| Nhóm | Bảng chính |
|---|---|
| Danh tính | `account`, `workspace`, `member`, `role`, `api_key` |
| Registry | `module_version`, `kit_version`, `module_install`, `workspace_overlay` |
| Dữ liệu nghiệp vụ | Bảng của từng module (`product`, `variant`, `order`, `customer`, `task`…) |
| Lớp lệnh | `changeset` (bản nháp), `audit_log` (trước/sau, nguồn, người làm), `outbox_event`, `idempotency_key` |
| Luật | `rule`, `rule_run` |
| Connector | `connector_account` (token đã mã hoá), `webhook_inbox`, `outbound_job` |
| Agent | `conversation`, `message`, `agent_run` (prompt, công cụ đã gọi, token, chi phí) |
| Website | `site_config`, `site_build` (bản dựng có phiên bản), `asset` |

**Tệp** (ảnh, bản dựng website) lưu ở kho tương thích S3 + CDN; có thể chọn nhà cung cấp trong nước nếu cần lưu dữ liệu tại Việt Nam.

---

## 6. Triển khai: bắt đầu bằng modular monolith

**Không nên tách microservice từ đầu.** Đội nhỏ, nhiều phần còn thay đổi. Đề xuất v1 gồm 4 khối triển khai:

| Khối | Gồm | Lý do tách riêng |
|---|---|---|
| **Core API** (modular monolith) | Gateway, Danh tính, Registry, Lớp lệnh, bộ chạy logic, Query, luật nội bộ | Cần giao dịch chung, gọi hàm trực tiếp cho nhanh |
| **Workers** | Chuyển phát outbox, luật bất đồng bộ, connector, ảnh, kiểm tra web, thông báo, thống kê | Tải lên xuống thất thường, cần thử lại; lỗi không được làm sập API |
| **Agent service + cổng LLM** | Hội thoại, ghép ngữ cảnh, vòng gọi công cụ | Request dài (giây đến phút), chi phí riêng, đổi nhanh |
| **Render + CDN** | Dựng website, phục vụ trang | Tải từ khách mua hàng rất khác tải admin; cần chạy ở biên (edge) |

Ranh giới module **trong** Core API phải giữ như thể chúng là các dịch vụ riêng: chỉ giao tiếp qua lệnh, sự kiện, truy vấn. Khi cần, tách ra sẽ dễ.

**Công nghệ gợi ý** (để bàn, chưa chốt):
- Ngôn ngữ và database: TypeScript monorepo; Postgres; hàng đợi trên Postgres giai đoạn đầu (ví dụ Graphile Worker hoặc pg-boss), sau chuyển NATS hoặc Kafka; Redis làm cache.
- Sandbox: isolated-vm hoặc QuickJS/WASM.
- Website: Next.js hoặc Astro dựng sẵn trang tĩnh, cập nhật lại từng phần, đặt trên CDN.
- Kiểm tra web: Playwright + axe + Lighthouse.
- Theo dõi hệ thống: OpenTelemetry, có trace xuyên suốt từ "tin nhắn agent → lệnh → sự kiện → luật → connector".

---

## 7. Đối chiếu prototype với hệ thống thật

| Trong prototype (`kitbase.html`) | Trong hệ thống thật |
|---|---|
| `applyOp`, `buildDraft` | Lớp lệnh (chạy thử / áp dụng), ChangeSet |
| `undoStack` (ảnh chụp toàn bộ state) | Lệnh đảo ngược sinh từ `audit_log` |
| `state.log` | `audit_log` + `outbox_event` + `rule_run` + `webhook_inbox` |
| `emit`, `dispatch`, `runAction` | Outbox + bộ máy luật (nội bộ thì trong giao dịch, gọi ngoài thì qua worker) |
| `FLOW`, `setStatus` | Máy trạng thái khai báo trong manifest, chạy ở bộ chạy logic |
| `priceCart` | Hàm sandbox của module Bán hàng |
| `processWebhook` | Connector GHN: endpoint, inbox, chống trùng, quy đổi → lệnh |
| `SCHEMA`, `APPS`, `KITS`, `RECIPES` | Registry: manifest có phiên bản |
| `rulesFor`, `stateBlock` | Bộ ghép ngữ cảnh của Agent service |
| `sample.json` (một lần, toàn bộ dữ liệu) | Vòng gọi công cụ qua cổng LLM, chỉ lấy dữ liệu cần thiết |
| `lint` | Design linter + worker kiểm tra lúc render |
| `localStorage` theo workspace | Postgres + RLS theo `workspace_id` |

---

## 8. Yêu cầu không chức năng cần chốt sớm

- **Cô lập workspace:** RLS, mọi sự kiện và job mang `workspace_id`, test tự động để bắt rò rỉ dữ liệu giữa workspace.
- **Chống trùng ở mọi lối vào:** lệnh từ client, webhook, job connector, hành động của luật.
- **Thứ tự sự kiện:** đảm bảo theo từng bản ghi; consumer phải chịu được sự kiện đến muộn hoặc lặp lại.
- **Quyền của agent:** agent hành động thay cho user đang chat; bước duyệt phụ thuộc mức rủi ro và vai trò của người duyệt.
- **Dữ liệu cá nhân:** che trước khi gửi LLM, ghi lại ai đã xem gì, tuân thủ Nghị định 13/2023.
- **Chi phí:** đếm token agent và tin ZNS theo workspace; giới hạn cứng theo gói cước.
- **Quan sát được:** trace một yêu cầu xuyên qua agent, lệnh, luật, connector; màn nhật ký cho chủ shop chính là một góc nhìn của hệ thống này.

## 9. Câu hỏi còn mở

- [ ] Luật nội bộ chạy trong giao dịch: giới hạn bao nhiêu hành động để không làm chậm lệnh gốc?
- [ ] Truy vấn cho admin dùng GraphQL hay REST? Agent có cần ngôn ngữ truy vấn riêng an toàn hơn không?
- [ ] Sandbox của module: chỉ đội nền tảng viết, hay mở cho đối tác ngay từ đầu?
- [ ] Bản dựng website: dựng sẵn hoàn toàn hay dựng ở biên theo request?
- [ ] Nhiều workspace chung database tới mức nào thì tách? Gói doanh nghiệp có cần database riêng không?
