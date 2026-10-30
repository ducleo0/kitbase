# ADR-004 · Outbox, sự kiện và hàng đợi việc nền trên Postgres

Trạng thái: đã duyệt (23/10/2026)
Ngày: 2026-10-23
Liên quan: ADR-001 (stack), ADR-002 (Lớp lệnh), ADR-003 (workspace, role), ADR-005 (manifest khai báo sự kiện và subscriber) · `overview.md` §2.8–2.10, §3, §4.2–4.3, §8 · `CLAUDE.md` luật 3, 5, 6

> [ADR-017](ADR-017-chuyen-phat-su-kien-viec-nen-c04.md) **đã duyệt 30/10/2026**, thay một phần §5 bước 3 (thứ tự xử lý so với sự kiện trước đó đã giao cho chính subscriber, không còn `seq = last_seq + 1`) và bổ sung §3, §4, §7, §10–§11 cho C04. Chỗ nào mâu thuẫn, ADR-017 thắng.

## Bối cảnh

- **Luật 3:** sự kiện ghi vào outbox trong cùng transaction với thay đổi dữ liệu.
- **Luật 5:** gọi GHN, ZNS, thanh toán, LLM không nằm trong transaction; chạy ở worker, có khoá chống trùng và thử lại.
- **Việc chạy sau một thay đổi:**
  - tự động hoá bất đồng bộ (E13), ví dụ gửi ZNS theo trạng thái đơn (E12);
  - tạo và huỷ vận đơn GHN (E10);
  - nhận webhook GHN và thanh toán (E10, E11);
  - đẩy thay đổi lên admin theo thời gian thực;
  - cập nhật read model (doanh thu, COD chờ);
  - việc theo lịch (hết hạn bản nháp, dọn dẹp, đối soát trạng thái GHN).
- **Ca biên bắt buộc** (PRD §6): GHN báo trạng thái trùng hoặc sai thứ tự; ZNS gửi một lần, lỗi thì thử lại và báo chủ shop.
- **M8:** ≥ 99% cập nhật GHN và ZNS xử lý đúng, kể cả sau thử lại.
- **Ước lượng tải:**
  - Pilot: 3.000 đơn/tháng × khoảng 10 sự kiện/đơn, cộng sửa sản phẩm và đổi giá hàng loạt → dưới 100.000 sự kiện/tháng, **trung bình ≈ 0,04 sự kiện/giây**. Đỉnh là một lô đổi giá khoảng 500 biến thể = 500 sự kiện trong vài giây. Việc nền ≈ sự kiện × 1–3 subscriber, tức khoảng 200.000 việc/tháng.
  - 1.000 shop cùng mức dùng: khoảng 3 triệu sự kiện/tháng ≈ **1,2/giây trung bình**, đỉnh khoảng 50/giây.
  - Một hàng đợi trên Postgres dùng `SKIP LOCKED` thường xử lý cỡ hàng trăm tới hàng nghìn việc/giây trên máy vừa phải (bậc độ lớn, chưa đo trên hạ tầng của ta). Dư khoảng 20–100 lần so với 1.000 shop.

## Các phương án

### A. Hàng đợi việc nền

| Phương án | Ưu | Nhược | Chi phí đổi sau này |
|---|---|---|---|
| **pg-boss 12** | Chạy trên chính Postgres. Có sẵn thử lại có backoff, hàng đợi việc lỗi (dead letter), cron. Phát triển đều (12.0 ra 11/2025, 12.38 ra 10/2026). Có adapter Kysely để thêm việc trong transaction có sẵn (từ 12.20, 06/2026). Có policy `key_strict_fifo` giữ thứ tự theo khoá (từ 12.10, 02/2026). Chạy bằng polling, có thể thêm LISTEN, nên đi qua được pooler | Nhiều tính năng mới ra nhanh: ghim minor, đọc changelog khi nâng | Thấp: nằm sau giao diện subscriber của platform |
| graphile-worker | Thêm việc bằng hàm SQL `add_job` từ bất kỳ transaction nào; độ trễ thấp nhờ LISTEN; `job_key` chống trùng; cron | 0.18 mới ra 08/09/2026, 0.17 ra 06/2026, sau gần 2 năm đứng ở 0.16. Tài liệu khuyên **không** dùng named queue có tên nhiều giá trị (ví dụ mỗi đơn một queue), nên không giữ thứ tự theo bản ghi được. LISTEN cần kết nối trực tiếp | Thấp |
| Tự viết bảng việc + `SKIP LOCKED` | Không phụ thuộc thư viện | Phải tự viết thử lại, cron, việc lỗi, giám sát; mã hạ tầng do agent viết là chỗ dễ có lỗi khó thấy | Trung bình |
| Redis + BullMQ | Trưởng thành, nhanh | Thêm một kho dữ liệu phải vận hành và sao lưu. Thêm việc **không** nằm trong transaction Postgres, nên vẫn cần outbox. Không có lợi ích gì ở 0,04 sự kiện/giây | Trung bình |
| NATS hoặc Kafka | Lên quy mô lớn, phát lại | Thừa ít nhất 3 bậc độ lớn so với nhu cầu; vận hành cluster; tốn tiền cố định | Cao |

### B. Đưa sự kiện từ outbox tới subscriber

| Phương án | Ưu | Nhược |
|---|---|---|
| **B1. Bảng `outbox_event` + một bộ chuyển phát** đọc outbox và tạo việc cho từng subscriber | Đúng mẫu "transactional outbox" (luật 3). Lớp lệnh không phụ thuộc thư viện hàng đợi. Phát lại được (đặt lại `dispatched_at`). Chuyển sang NATS/Kafka sau này chỉ đổi bộ chuyển phát | Thêm một vòng lặp nhỏ trong `workers`; độ trễ thêm vài trăm ms |
| B2. Lớp lệnh tạo việc cho từng subscriber ngay trong transaction | Không cần bộ chuyển phát | Lớp lệnh gắn chặt vào pg-boss; danh sách subscriber chốt lúc ghi; vẫn phải giữ outbox làm nhật ký sự kiện |

### C. Thứ tự sự kiện

| Phương án | Ưu | Nhược |
|---|---|---|
| C1. Không đảm bảo thứ tự | Đơn giản | ZNS "đang giao" có thể tới trước "đã xác nhận"; "huỷ vận đơn" có thể chạy trước "tạo vận đơn" |
| C2. Chỉ dựa vào FIFO theo khoá của thư viện (`key_strict_fifo`) | Ít code | Đúng hay sai phụ thuộc chi tiết của thư viện (thứ tự khi nhiều việc tạo cùng một transaction, khi việc bị xoá hay chuyển sang hàng lỗi) |
| **C3. Mỗi sự kiện mang số thứ tự theo bản ghi gốc (`aggregate_seq`). Consumer cần thứ tự giữ con trỏ và tự kiểm; `key_strict_fifo` chỉ để bớt việc chạy lại** | Đúng bất kể thư viện nào; tự chống trùng luôn; test được | Thêm một bảng con trỏ và một bước kiểm |

## Quyết định

**Nói gọn:**

- Khi một thay đổi được lưu, hệ thống ghi luôn **"việc gì vừa xảy ra"** (sự kiện) vào cùng chỗ, trong cùng một lần lưu. Không bao giờ có chuyện đơn đã đổi mà mất sự kiện, hay có sự kiện cho một thay đổi không được lưu.
- Một bộ phận chạy nền đọc các sự kiện đó và giao việc: gửi ZNS, tạo vận đơn, cập nhật màn hình admin…
- **Mọi thứ nằm trong Postgres**, không thêm Redis, Kafka hay dịch vụ hàng đợi riêng. Ở mức pilot, hệ thống chỉ có khoảng một sự kiện mỗi 25 giây; Postgres dư sức gấp nhiều lần, kể cả khi có 1.000 shop.
- **Gọi ra ngoài** (GHN, ZNS) luôn diễn ra sau khi đã lưu. Lỗi thì tự thử lại với khoảng chờ tăng dần, trong khoảng 2–3 giờ. Vẫn lỗi thì báo chủ shop kèm nút thử lại.
- **Không bao giờ gửi trùng:** mỗi lần gọi ra ngoài có mã chống trùng. GHN báo trùng hay báo sai thứ tự thì hệ thống tự bỏ qua bản cũ.
- **Thứ tự được giữ theo từng đơn:** tin ZNS "đã xác nhận" luôn đi trước "đang giao" của cùng một đơn.

Chọn **A: pg-boss 12 (≥ 12.20)** + **B1** + **C3**.

### 1. Bảng outbox và phong bì sự kiện

`platform.outbox_event`, ghi bởi `ctx.emit` trong transaction của lệnh (ADR-002):

| Cột | Ghi chú |
|---|---|
| `id bigint generated always as identity` | Thứ tự chuyển phát |
| `event_id uuid` (unique) | UUIDv7; khoá chống trùng của consumer |
| `workspace_id uuid` | RLS (ADR-003) |
| `type text`, `version int` | `orders.order_confirmed`, `1` |
| `aggregate_type`, `aggregate_id`, `aggregate_seq bigint` | Bản ghi gốc và số thứ tự của sự kiện trên bản ghi đó |
| `payload jsonb` | **Chỉ ID và trường không nhạy cảm.** Không có tên, SĐT, địa chỉ khách (luật 6). Consumer cần thì đọc lại qua truy vấn |
| `source jsonb`, `actor_account_id`, `command_run_id`, `depth int` | Nguồn, người làm, lần chạy lệnh, độ sâu chuỗi luật |
| `occurred_at timestamptz` | UTC |
| `dispatched_at timestamptz null` | Có partial index `WHERE dispatched_at IS NULL` |

**`aggregate_seq`:**

- Lấy từ `platform.aggregate_seq(workspace_id, aggregate_type, aggregate_id, seq)` bằng `INSERT … ON CONFLICT DO UPDATE SET seq = seq + 1 RETURNING seq`.
- Dòng này bị khoá tới khi transaction kết thúc. Vì vậy hai lệnh cùng sửa một đơn luôn nhận số liên tiếp, đúng thứ tự commit.

Phong bì sự kiện mà consumer nhận:

```ts
interface EventEnvelope<T> {
  eventId: string;
  type: EventName;               // 'orders.order_confirmed'
  version: number;               // luôn là bản mới nhất sau khi nâng cấp (upcast)
  workspaceId: string;
  aggregate: { type: string; id: string; seq: number };
  payload: T;                    // ID + trường không nhạy cảm
  source: Source;
  actorAccountId?: string;
  commandRunId: string;
  depth: number;                 // chuỗi luật tối đa 3 tầng
  occurredAt: string;            // ISO, UTC
}
```

### 2. Phiên bản schema sự kiện

- Mỗi sự kiện khai báo trong manifest module (ADR-005): `type`, `version`, schema zod của payload, bản ghi gốc.
- **Thêm trường không bắt buộc** → giữ nguyên `version`. Consumer bỏ qua trường lạ (zod không ở chế độ strict).
- **Đổi tên, bỏ trường, đổi nghĩa** → `version + 1`.
  - Bên phát chỉ phát bản mới nhất.
  - Module giữ schema bản cũ và một hàm **nâng cấp** `vN → vN+1`. Consumer và lần phát lại luôn nhận bản mới nhất.
- Tên sự kiện không bao giờ dùng lại cho nghĩa khác.
- QA giữ snapshot JSON Schema của từng phiên bản trong `tests/contract/`. Sửa schema của phiên bản đã phát hành thì CI đỏ.

### 3. Subscriber (khai báo trong manifest)

```ts
defineSubscriber({
  id: 'notifications.order_status_zns',         // cũng là tên hàng đợi pg-boss
  on: ['orders.order_confirmed', 'shipping.shipment_in_transit', 'orders.order_completed'],
  ordered: true,                                 // giữ thứ tự theo bản ghi gốc
  kind: 'external',                              // 'internal' = chỉ đụng DB; 'external' = gọi ra ngoài
  retry: 'connector',                            // dùng bộ tham số thử lại cho connector
  handler: async (ctx, event) => { /* … */ },
});
```

- Nền tảng có sẵn subscriber `platform.rules`: xét các luật bất đồng bộ của workspace (E13, chi tiết ở ADR-011).
- Chỉ subscriber của module **đã cài** trong workspace của sự kiện mới nhận việc.

### 4. Bộ chuyển phát (trong `workers`)

- **Chỉ một bản chạy tại một thời điểm.** Giữ advisory lock theo phiên trên một **kết nối trực tiếp** (ADR-003 §5). Tiến trình `workers` thứ hai đứng chờ.
- **Thức dậy khi:**
  - nhận `NOTIFY outbox_event`, do trigger trên `outbox_event` phát; NOTIFY chỉ tới khi commit, nên bản nháp ROLLBACK không đánh thức gì;
  - hoặc mỗi 2 giây (dự phòng).
- **Mỗi vòng, một transaction (role `kitbase_sys`):**
  1. Lấy tối đa 100 sự kiện chưa chuyển, `ORDER BY id FOR UPDATE SKIP LOCKED`.
  2. Với mỗi sự kiện và mỗi subscriber khớp: `boss.send(subscriberId, { eventId, workspaceId }, { db: fromKysely(trx), singletonKey })`. Có `singletonKey` = `aggregate_type:aggregate_id` khi `ordered`.
  3. Đánh dấu `dispatched_at`, commit.

  Việc tạo và đánh dấu nằm cùng một transaction, nên không mất, không nhân đôi.
- **Không dùng "mốc id lớn nhất đã chuyển".** Chọn theo `dispatched_at IS NULL`, nên sự kiện commit muộn với id nhỏ hơn vẫn được chuyển ở vòng sau.
- **Hàng đợi:** `standard` cho subscriber thường; `key_strict_fifo` cho subscriber `ordered`.

### 5. Consumer: workspace, chống trùng, thứ tự

Platform bọc mọi handler:

1. `withWorkspace(job.workspaceId, system('subscriber:<id>'))`. Đọc sự kiện theo `eventId` qua RLS; không thấy thì lỗi không thử lại.
2. **Chống trùng:** đã có `platform.processed_event(subscriber, event_id)` thì bỏ qua.
3. **Thứ tự** (nếu `ordered`): khoá `platform.consumer_cursor(subscriber, aggregate_type, aggregate_id, last_seq)`.
   - `seq ≤ last_seq` → sự kiện cũ hoặc trùng: đánh dấu xong, bỏ qua.
   - `seq > last_seq + 1` → sự kiện trước chưa xử lý: báo "thử lại sau".
   - Bằng `last_seq + 1` → xử lý.
4. Nâng cấp payload lên phiên bản mới nhất, gọi handler.
5. Handler ghi dữ liệu **qua lệnh** (ADR-002), khoá chống trùng `<subscriber>:<eventId>`.
6. Ghi `processed_event` và `consumer_cursor`. Với consumer `internal`, việc này nằm cùng transaction với lệnh.

### 6. Gọi ra ngoài (consumer `external`, connector)

Ba bước, **không bước nào giữ transaction khi đang gọi HTTP**:

1. **Transaction 1:**
   - kiểm chống trùng và thứ tự;
   - đọc dữ liệu cần gửi (được đọc dữ liệu cá nhân khi đối tác cần, ví dụ địa chỉ cho GHN);
   - upsert `platform.outbound_request(idempotency_key = <subscriber>:<eventId>, connector, action, status = in_flight, attempts + 1)`;
   - commit.
2. **Gọi đối tác:**
   - timeout 15 giây;
   - **khoá chống trùng của đối tác**: GHN là mã đơn của ta (ID vận đơn); ZNS là mã theo dõi = ID `outbound_request` (cần kiểm tên trường).
3. **Transaction 2:**
   - ghi kết quả bằng lệnh (`source: connector:<id>`), ví dụ `shipping.record_shipment_created`;
   - cập nhật `outbound_request` thành `succeeded` hoặc `failed`;
   - ghi `processed_event`, `consumer_cursor`.

**Nếu tiến trình chết giữa bước 2 và 3,** lần thử lại thấy `outbound_request` đang `in_flight`. Mỗi hành động connector khai báo cách xử lý:

| Cách | Làm gì |
|---|---|
| `partner_key` | Đối tác tự chống trùng theo khoá: gọi lại an toàn |
| `lookup_then_create` | Hỏi đối tác "đã có bản ghi với khoá này chưa" rồi mới tạo |
| `none` | Không được dùng cho hành động tốn tiền |

`outbound_request` chỉ lưu tóm tắt **không có dữ liệu cá nhân**. Nó cũng là nguồn cho dòng "ZNS gửi lúc nào" trên nhật ký đơn (PRD §6 bước 13).

### 7. Thử lại, backoff, hàng đợi việc lỗi

| Bộ tham số (giá trị khởi điểm, chỉnh theo số đo) | `retryLimit` | `retryDelay` | `retryBackoff` | `retryDelayMax` | Tổng thời gian thử ≈ |
|---|---|---|---|---|---|
| `internal` | 5 | 5 giây | có | 10 phút | 3 phút |
| `connector` | 10 | 10 giây | có | 1 giờ | 2–3 giờ |

- Mỗi hàng đợi có hàng việc lỗi riêng `dlq.<subscriber>`. Consumer của hàng việc lỗi:
  - ghi `platform.job_failure`;
  - báo đội qua theo dõi lỗi;
  - với connector: gửi lệnh `notifications.raise_owner_alert`, ví dụ "Tạo vận đơn GHN cho đơn DH0042 thất bại", kèm nút thử lại (lệnh `shipping.retry_shipment`).
- **Lỗi không nên thử lại** (dữ liệu sai, 4xx rõ nghĩa từ đối tác) → báo lỗi không thử lại, chuyển thẳng sang hàng lỗi.
- **Số việc chạy song song mỗi hàng đợi:** internal 5, connector 3. Chỉnh theo giới hạn tần suất của đối tác (cần kiểm GHN, ZNS).
- **Tin ZNS trạng thái đã cũ** (sự kiện xảy ra > 24 giờ trước khi gửi được): không gửi, báo chủ shop. Xem câu hỏi cho PM.

### 8. Webhook nhận vào (GHN, sau là PayOS/SePay)

1. `POST /hooks/ghn/:endpointToken`. Token ngẫu nhiên 32 byte cho từng kết nối của shop, đổi được → tra workspace (`withSystem`).
2. **Xác thực:**
   - chữ ký nếu đối tác có (**cần kiểm: GHN có ký webhook không**);
   - nếu không: token bí mật trong URL + kiểm schema (zod) + danh sách IP nếu GHN công bố;
   - với trạng thái chạm tới tiền hoặc kết thúc đơn (giao thành công, hoàn hàng, đã thu COD), **gọi API tra cứu đơn của GHN để xác nhận** trước khi áp dụng.
3. Ghi `platform.webhook_inbox`:
   - các cột `workspace_id, connector, external_key, received_at, body, status`;
   - unique `(workspace_id, connector, external_key)`, trùng thì bỏ qua;
   - tạo việc `ghn.process_webhook` trong **cùng transaction** (adapter Kysely của pg-boss). Transaction này chạy bằng `withSystem`, vì chỉ `kitbase_sys` có quyền trên bảng của pg-boss; `workspace_id` lấy từ token, không lấy từ body.

   `external_key` là mã sự kiện của đối tác nếu có; không có thì hash của (mã vận đơn, trạng thái, thời điểm).
4. Trả **200 ngay** (< 1 giây). Ghi lỗi thì trả 5xx để đối tác gửi lại (cần kiểm GHN có gửi lại không).
5. **Việc xử lý:**
   1. Đọc body và kiểm schema.
   2. Đổi trạng thái của hãng sang trạng thái chuẩn của kit, theo bảng quy đổi của connector.
   3. **Sai thứ tự:** thời điểm sự kiện của GHN ≤ `shipment.last_carrier_event_at` thì đánh dấu `ignored`.
   4. Gửi lệnh `shipping.apply_carrier_update`, khoá chống trùng `ghn:<external_key>`.
   5. Trạng thái lạ → `needs_attention`, báo đội, không chặn các webhook khác.
6. **Đối soát:** việc theo lịch mỗi 6 giờ hỏi lại GHN trạng thái các vận đơn chưa kết thúc, để bù webhook bị lỡ (M8).
7. Body webhook có thể chứa tên, SĐT, địa chỉ người nhận: **không ghi ra log**; làm sạch body sau 30 ngày.

### 9. Thời gian thực lên admin

- Trigger trên `outbox_event` phát `NOTIFY` kèm `{workspaceId, eventId, type, aggregate}`. Không có dữ liệu cá nhân, dưới giới hạn 8 KB của payload NOTIFY.
- Mỗi tiến trình `api` giữ **một** kết nối `LISTEN` trực tiếp và đẩy qua SSE tới các admin đang mở của đúng workspace. Chỉ đẩy loại sự kiện mà vai trò được phép xem.
- Admin dùng sự kiện để làm mới truy vấn liên quan, không dùng payload làm dữ liệu hiển thị.
- Mất kết nối thì admin tự nối lại và tải lại.

### 10. Việc theo lịch

Dùng `schedule` của pg-boss: hết hạn ChangeSet (mỗi giờ), dọn khoá chống trùng và `processed_event` (mỗi ngày), làm sạch dữ liệu hết hạn giữ (mỗi ngày), đối soát GHN (6 giờ), kiểm độ trễ outbox (mỗi phút, báo động nếu vượt ngưỡng). Không có lịch do người dùng đặt trong MVP (N21).

### 11. Thời gian giữ dữ liệu

| Dữ liệu | Giữ |
|---|---|
| `outbox_event` | 90 ngày sau khi chuyển, rồi xoá (sau này: lưu trữ sang kho tệp) |
| `processed_event` | 30 ngày |
| `consumer_cursor`, `aggregate_seq` | Giữ (mỗi bản ghi gốc một dòng) |
| `webhook_inbox` | Làm sạch body sau 30 ngày; xoá dòng sau 180 ngày |
| `outbound_request` | 180 ngày (nhật ký cho chủ shop) |
| Việc pg-boss | Việc xong: 7 ngày (mặc định); việc lỗi: 30 ngày |

## Hệ quả

**Với bạn (product owner):**

- Không có thêm dịch vụ hạ tầng nào phải trả tiền, theo dõi hay sao lưu ngoài Postgres.
- Nhật ký đơn (PRD §6 bước 13) có đủ: sự kiện nào xảy ra, GHN báo gì (inbox), ZNS gửi lúc nào và lỗi ra sao (`outbound_request`), tự động hoá nào chạy.
- Khi GHN hay ZNS lỗi kéo dài, chủ shop thấy thông báo và nút thử lại sau khoảng 2–3 giờ tự thử. Đội nhận báo động ngay khi có việc rơi vào hàng lỗi.
- Có một độ trễ nhỏ (thường dưới 1 giây) giữa lúc đơn đổi trạng thái và lúc tin ZNS được xếp hàng gửi.

**Với đội:**

- Dễ:
  - Viết subscriber chỉ cần khai báo và viết handler.
  - Chống trùng, thứ tự, workspace, thử lại do platform lo.
  - Chuyển sang NATS/Kafka sau này chỉ đổi bộ chuyển phát và nơi lấy việc.
- Khó hơn:
  - Payload sự kiện không chứa dữ liệu cá nhân, nên consumer phải đọc lại qua truy vấn.
  - Consumer `ordered` có thể bị chặn nếu một sự kiện trước rơi vào hàng lỗi. Đó là cố ý, có báo động.
- Việc phải làm (E03, E10, E12, E15):
  - Bảng `outbox_event`, `aggregate_seq`, `processed_event`, `consumer_cursor`, `outbound_request`, `webhook_inbox`, `job_failure`.
  - Bộ chuyển phát, `defineSubscriber`, khung connector theo mục 6.
  - Việc theo lịch, báo động độ trễ.
  - Test tích hợp: sự kiện trùng, sai thứ tự, tiến trình chết giữa bước gọi ngoài và bước ghi kết quả, webhook trùng và sai chữ ký.

## Cần kiểm khi dựng

- Hành vi của pg-boss `key_strict_fifo` khi nhiều việc cùng khoá được tạo trong **một** transaction. Đúng sai không phụ thuộc vào đó nhờ C3, nhưng ảnh hưởng số lần chạy lại.
- `fromKysely(trx)` của pg-boss chạy đúng với transaction do `withSystem` mở.
- Tắt việc pg-boss tự tạo schema lúc chạy (ADR-003).
- GHN: có ký webhook không, có mã sự kiện không, có gửi lại khi nhận 5xx không, có API tra đơn theo mã của ta không, `client_order_code` có chống trùng không. Zalo ZNS: tham số chống trùng hoặc theo dõi (`tracking_id`?). Giới hạn tần suất của cả hai.

## Câu hỏi cho PM

1. **Tin ZNS trạng thái đã cũ.** Nếu ZNS lỗi kéo dài và tới lúc gửi được thì đơn đã sang trạng thái sau (ví dụ "đã xác nhận" gửi được khi đơn đã "đang giao"), có còn gửi tin cũ không?
   - *Đề xuất:* không gửi tin của trạng thái đã qua, hoặc tin cũ hơn 24 giờ; báo chủ shop trong nhật ký đơn.
   - **Đã duyệt 23/10/2026:** theo đề xuất.
2. **Thông báo lỗi kết nối cho chủ shop** sau khoảng 2–3 giờ tự thử lại. Có cần báo sớm hơn cho tạo vận đơn không, vì shop chờ để in phiếu?
   - *Đề xuất:* tạo vận đơn báo ngay ở lần lỗi đầu tiên (vẫn tự thử lại); ZNS báo khi hết lượt thử.
   - **Đã duyệt 23/10/2026:** theo đề xuất.

## Khi nào xem lại

Thường ngày, độ trễ từ commit tới lúc việc bắt đầu là dưới 1 giây. Xem lại kiến trúc hàng đợi (NATS JetStream trước, Kafka sau) khi **một** trong các điều sau xảy ra:

- p95 độ trễ commit → bắt đầu việc > 5 giây trong 3 ngày liên tiếp, sau khi đã chỉnh số việc song song.
- Liên tục > 200 sự kiện/giây hoặc > 500 việc/giây trong các khung 15 phút.
- Bảng outbox và pg-boss cộng lại > 10 triệu dòng đang sống, hoặc chiếm > 20% CPU database.
- Có consumer nằm ngoài repo (đội khác, dịch vụ khác), hoặc cần giữ và phát lại sự kiện > 90 ngày (phân tích, huấn luyện).
- Cần chạy nhiều vùng (multi-region).

Riêng `outbox_event` > 50 triệu dòng: chia partition theo tháng trước, chưa cần đổi kiến trúc.
