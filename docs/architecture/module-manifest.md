# Chuẩn manifest module và kit

Trạng thái: **đề xuất**, đi kèm [ADR-005](adr/ADR-005-manifest-module-kit.md) · 2026-10-23
Liên quan: [ADR-002](adr/ADR-002-lop-lenh.md) (lệnh), [ADR-003](adr/ADR-003-phan-tach-workspace.md) (quyền, RLS), [ADR-004](adr/ADR-004-outbox-su-kien-hang-doi.md) (sự kiện, subscriber)

Tài liệu này là spec cho Dev khi viết module hoặc kit, và cho QA khi viết contract test. Quyết định và lý do nằm ở ADR-005; ở đây là **hình dạng cụ thể** và **ví dụ**.

> Ví dụ dưới đây là hình mẫu. Tên trường và chữ ký hàm chốt khi dựng `packages/sdk` (E02). Đổi thì cập nhật file này trong cùng PR.

## 1. Vì sao TypeScript, không phải YAML

- **Module tham chiếu code:** schema zod của lệnh, handler, component màn hình. Viết bằng TS thì manifest trỏ thẳng vào đó: một nguồn sự thật, sai là typecheck đỏ. YAML phải trỏ bằng chuỗi, nên lỗi chỉ lộ ra lúc chạy.
- **Kit là dữ liệu thuần**, nhưng nó nhắc tới tên sự kiện, lệnh, section, quyền của module. Viết bằng TS với kiểu suy từ hợp đồng của module thì gõ sai `orders.order_confirmd` là CI đỏ. Người viết kit trong MVP là Dev agent, không phải người không biết code.
- **Kit vẫn xuất ra JSON được:** test bắt buộc kit tuần tự hoá được (không có hàm, không có giá trị lạ). Khi mở cho đối tác (N26), xuất JSON Schema của kit và cho soạn bằng YAML/JSON là việc cộng thêm, không phải viết lại.

## 2. Cấu trúc một package module

```
packages/modules/orders/
  package.json          name: @kitbase/mod-orders
                        exports: ./manifest  ./contract  ./admin   (không có gì khác)
                        dependencies: @kitbase/sdk, @kitbase/mod-customers, @kitbase/mod-catalog, @kitbase/mod-pricing
  CHANGELOG.md          bắt buộc khi đổi hợp đồng (ADR-005 §4)
  migrations/
    20261105T0900_orders_init.sql
  src/
    contract.ts         tên + schema zod của lệnh, truy vấn, sự kiện công khai; kiểu xuất ra ngoài
    manifest.ts         defineModule({...})
    db.generated.ts     kiểu Kysely sinh từ schema `orders` (pnpm db:types); không sửa tay
    state-machine.ts
    commands/           handler; không HTTP, không connector (ADR-002 §3)
    queries/
    subscribers/
    agent/
      description.md    mô tả dữ liệu cho agent (tiếng Việt)
      playbook.md       hướng dẫn nghiệp vụ cho agent (tiếng Việt)
    admin/              màn làm tay (React), xuất qua ./admin; chỉ apps/admin import
  test/                 test đơn vị + tích hợp (Postgres thật)
```

## 3. Hình dạng manifest module

```ts
// packages/sdk — phác thảo kiểu
interface ModuleManifest {
  id: ModuleId;                          // 'orders' = schema Postgres = tiền tố mọi tên
  version: SemVer;                       // '1.0.0'
  core?: boolean;                        // true: luôn cài, không gỡ được (ví dụ 'customers')
  labelKey: I18nKey;                     // khoá trong docs/design/copy/vi.md
  dependsOn: Record<ModuleId, SemVerRange>;

  permissions: Record<PermissionKey, { labelKey: I18nKey }>;
  tables: Record<TableName, TableMeta>;  // nghĩa của cột; cấu trúc thật ở migrations/
  extends?: ExtensionDef[];              // bảng phụ gắn vào thực thể của module khác
  stateMachines?: Record<string, StateMachineDef>;

  commands: CommandDef[];                // ADR-002 §1
  events: EventDef[];                    // ADR-004 §1–2
  queries: QueryDef[];
  subscriptions?: SubscriberDef[];       // ADR-004 §3

  rules?: { triggers: EventName[]; conditionFields: FieldPath[]; actions: CommandName[] };
  admin?: { views: AdminViewDef[]; screens?: AdminScreenRef[] };
  storefront?: { sections?: SectionDef[]; locked?: SectionId[] };
  agent?: AgentDef;
  checks?: CheckDef[];
  slots?: Record<string, { interface: string; required: boolean }>;
  migrations: string;                    // đường dẫn thư mục
}

interface TableMeta {
  labelKey: I18nKey;
  aggregateRoot?: boolean;               // bản ghi gốc của sự kiện (ADR-004)
  columns: Record<string, ColumnMeta>;
}

interface ColumnMeta {
  kind: 'id' | 'ref' | 'text' | 'longtext' | 'int' | 'money' | 'bool' | 'enum'
      | 'datetime' | 'phone' | 'email' | 'address' | 'json';
  labelKey?: I18nKey;                    // bỏ trống cho cột kỹ thuật (workspace_id, created_at)
  pii?: boolean;                         // dữ liệu cá nhân: che trước LLM, làm sạch khi xoá (E16)
  enumValues?: readonly string[];        // nhãn từng giá trị: khoá i18n `<table>.<column>.<value>`
  ref?: `${ModuleId}.${TableName}`;
  searchable?: boolean;
  readOnly?: boolean;                    // admin không cho sửa trực tiếp (chỉ qua lệnh riêng)
}

interface AgentToolDef {
  use: CommandName | QueryName;          // mức rủi ro suy ra: truy vấn = read, lệnh write = draft, lệnh external = draft + cảnh báo
  descriptionKey?: string;               // mô tả cho LLM (mặc định lấy từ định nghĩa lệnh/truy vấn)
  needsPii?: string[];                   // trường cá nhân công cụ thật sự cần (cổng LLM không che)
}

interface CheckDef {
  id: string;                            // 'orders.missing_phone'
  target: `${ModuleId}.${TableName}` | 'site';
  severity: 'block' | 'warn';
  query: QueryName;                      // truy vấn trả về các bản ghi vi phạm
  messageKey: I18nKey;
}
```

## 4. Ví dụ: module `orders`

### 4.1 Migration (cấu trúc thật)

```sql
-- packages/modules/orders/migrations/20261105T0900_orders_init.sql
CREATE SCHEMA IF NOT EXISTS orders;

CREATE TABLE orders.sales_order (
  id               uuid PRIMARY KEY,                    -- UUIDv7 từ ctx.newId()
  workspace_id     uuid NOT NULL REFERENCES identity.workspace (id),
  order_number     text NOT NULL,                       -- 'DH0042', bộ đếm theo workspace
  status           text NOT NULL CHECK (status IN
                     ('new','confirmed','awaiting_pickup','in_transit','completed','returned','cancelled')),
  channel          text NOT NULL CHECK (channel IN ('manual','chat','storefront')),
  customer_id      uuid NOT NULL,
  payment_method   text NOT NULL CHECK (payment_method IN ('cod','bank_transfer')),
  items_total      bigint NOT NULL,                     -- đồng
  discount_total   bigint NOT NULL DEFAULT 0,
  shipping_fee     bigint NOT NULL DEFAULT 0,
  grand_total      bigint NOT NULL,
  cod_amount       bigint NOT NULL DEFAULT 0,
  recipient_name   text NOT NULL,
  recipient_phone  text NOT NULL,
  shipping_address jsonb NOT NULL,                      -- {line, ward, district, province}
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, order_number),
  FOREIGN KEY (workspace_id, customer_id) REFERENCES customers.customer (workspace_id, id)
);
CREATE INDEX sales_order_ws_status_created ON orders.sales_order (workspace_id, status, created_at DESC);
SELECT platform.register_business_table('orders.sales_order');   -- RLS + trigger nhật ký (ADR-002, ADR-003)

CREATE TABLE orders.order_line (
  id             uuid PRIMARY KEY,
  workspace_id   uuid NOT NULL REFERENCES identity.workspace (id),
  order_id       uuid NOT NULL,
  variant_id     uuid NOT NULL,
  product_name   text NOT NULL,                         -- chụp lại lúc đặt
  variant_label  text NOT NULL,
  unit_price     bigint NOT NULL,
  quantity       int    NOT NULL CHECK (quantity > 0),
  line_total     bigint NOT NULL,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, order_id)   REFERENCES orders.sales_order (workspace_id, id),
  FOREIGN KEY (workspace_id, variant_id) REFERENCES catalog.variant (workspace_id, id)
);
SELECT platform.register_business_table('orders.order_line');

-- Bảng phụ gắn vào khách hàng (ADR-005 C3): hiển thị dưới customer.orders.*
CREATE TABLE orders.customer_stats (
  workspace_id   uuid NOT NULL,
  customer_id    uuid NOT NULL,
  order_count    int    NOT NULL DEFAULT 0,
  total_spent    bigint NOT NULL DEFAULT 0,
  last_order_at  timestamptz,
  PRIMARY KEY (workspace_id, customer_id),
  FOREIGN KEY (workspace_id, customer_id) REFERENCES customers.customer (workspace_id, id)
);
SELECT platform.register_business_table('orders.customer_stats');
```

Khoá ngoại sang schema khác chỉ được trỏ tới bảng của module có trong `dependsOn`, hoặc tới `identity.workspace`. Lint migration kiểm điều này.

### 4.2 Hợp đồng công khai

```ts
// packages/modules/orders/src/contract.ts — module khác chỉ được import file này
import { z } from 'zod';
import { defineCommandContract, defineEventContract, defineQueryContract } from '@kitbase/sdk';

export const OrderStatus = z.enum(['new', 'confirmed', 'awaiting_pickup', 'in_transit', 'completed', 'returned', 'cancelled']);
const Money = z.number().int().nonnegative();          // đồng

export const Address = z.object({ line: z.string().min(1), ward: z.string(), district: z.string(), province: z.string() });

export const createOrder = defineCommandContract('orders.create_order', {
  input: z.object({
    channel: z.enum(['manual', 'chat']),
    customer: z.object({ name: z.string().min(1), phone: z.string().regex(/^0\d{9}$/) }),
    shippingAddress: Address,
    paymentMethod: z.enum(['cod', 'bank_transfer']),
    lines: z.array(z.object({ variantId: z.string().uuid(), quantity: z.number().int().positive() })).min(1),
    note: z.string().max(500).optional(),
  }),
  output: z.object({ orderId: z.string().uuid(), orderNumber: z.string(), grandTotal: Money }),
});

// Lệnh nội bộ: module giao hàng gọi lồng (ctx.execute) khi trạng thái vận chuyển đổi
export const applyFulfillmentUpdate = defineCommandContract('orders.apply_fulfillment_update', {
  input: z.object({ orderId: z.string().uuid(), to: z.enum(['awaiting_pickup', 'in_transit', 'completed', 'returned', 'confirmed']) }),
  output: z.object({ from: OrderStatus, to: OrderStatus }),
});

export const orderConfirmed = defineEventContract('orders.order_confirmed', {
  version: 1,
  aggregate: 'order',
  payload: z.object({ orderId: z.string().uuid(), confirmedBy: z.string().uuid().optional() }),   // không có tên/SĐT/địa chỉ
});

export const orderStatusChanged = defineEventContract('orders.order_status_changed', {
  version: 1,
  aggregate: 'order',
  payload: z.object({ orderId: z.string().uuid(), from: OrderStatus, to: OrderStatus }),
});

export const getOrder = defineQueryContract('orders.get_order', {
  input: z.object({ orderId: z.string().uuid() }),
  output: z.object({ /* … đơn + dòng + trường mở rộng do registry ghép (customer.orders.*, order.shipping.*, order.payments.*) */ }),
});
// … confirmOrder, cancelOrder, placeStorefrontOrder, orderCreated, orderCancelled, orderCompleted, listOrders, salesSummary
```

### 4.3 Manifest

```ts
// packages/modules/orders/src/manifest.ts
import { defineModule, defineCommand } from '@kitbase/sdk';
import * as c from './contract';
import * as customers from '@kitbase/mod-customers/contract';
import * as catalog from '@kitbase/mod-catalog/contract';
import * as pricing from '@kitbase/mod-pricing/contract';
import { orderStatusMachine } from './state-machine';
import { handlers } from './commands';
import { queries } from './queries';
import { refreshCustomerStats } from './subscribers/refresh-customer-stats';

export default defineModule({
  id: 'orders',
  version: '1.0.0',
  labelKey: 'modules.orders.name',                       // "Đơn hàng"
  dependsOn: { customers: '^1.0.0', catalog: '^1.0.0', pricing: '^1.0.0' },

  permissions: {
    'orders.view':         { labelKey: 'permissions.orders.view' },          // xem đơn
    'orders.manage':       { labelKey: 'permissions.orders.manage' },        // tạo, sửa, xác nhận, huỷ đơn
    'orders.view_revenue': { labelKey: 'permissions.orders.view_revenue' },  // xem doanh thu
  },

  tables: {
    sales_order: {
      labelKey: 'orders.sales_order', aggregateRoot: true,
      columns: {
        id:               { kind: 'id' },
        order_number:     { kind: 'text', labelKey: 'orders.sales_order.order_number', searchable: true, readOnly: true },
        status:           { kind: 'enum', labelKey: 'orders.sales_order.status', enumValues: c.OrderStatus.options, readOnly: true },
        channel:          { kind: 'enum', labelKey: 'orders.sales_order.channel', enumValues: ['manual', 'chat', 'storefront'], readOnly: true },
        customer_id:      { kind: 'ref', ref: 'customers.customer', labelKey: 'orders.sales_order.customer' },
        payment_method:   { kind: 'enum', labelKey: 'orders.sales_order.payment_method', enumValues: ['cod', 'bank_transfer'] },
        items_total:      { kind: 'money', labelKey: 'orders.sales_order.items_total', readOnly: true },
        discount_total:   { kind: 'money', labelKey: 'orders.sales_order.discount_total', readOnly: true },
        shipping_fee:     { kind: 'money', labelKey: 'orders.sales_order.shipping_fee' },
        grand_total:      { kind: 'money', labelKey: 'orders.sales_order.grand_total', readOnly: true },
        cod_amount:       { kind: 'money', labelKey: 'orders.sales_order.cod_amount' },
        recipient_name:   { kind: 'text',    labelKey: 'orders.sales_order.recipient_name',   pii: true, searchable: true },
        recipient_phone:  { kind: 'phone',   labelKey: 'orders.sales_order.recipient_phone',  pii: true, searchable: true },
        shipping_address: { kind: 'address', labelKey: 'orders.sales_order.shipping_address', pii: true },
        note:             { kind: 'longtext', labelKey: 'orders.sales_order.note', pii: true },  // ghi chú tự do có thể chứa dữ liệu cá nhân
        workspace_id:     { kind: 'id' },
        created_at:       { kind: 'datetime', labelKey: 'common.created_at', readOnly: true },
        updated_at:       { kind: 'datetime', labelKey: 'common.updated_at', readOnly: true },
      },
    },
    order_line:     { labelKey: 'orders.order_line', columns: { /* … */ } },
    customer_stats: { labelKey: 'orders.customer_stats', columns: {
      order_count:   { kind: 'int',      labelKey: 'customers.orders.order_count', readOnly: true },
      total_spent:   { kind: 'money',    labelKey: 'customers.orders.total_spent', readOnly: true },
      last_order_at: { kind: 'datetime', labelKey: 'customers.orders.last_order_at', readOnly: true },
      /* workspace_id, customer_id */
    } },
  },

  extends: [
    { entity: 'customers.customer', table: 'customer_stats', namespace: 'orders',
      fields: ['order_count', 'total_spent', 'last_order_at'] },              // → customer.orders.total_spent
  ],

  stateMachines: { order_status: orderStatusMachine },
  // Mới → Đã xác nhận → Chờ lấy hàng → Đang giao → Thành công | Hoàn hàng ; Mới/Đã xác nhận → Đã huỷ
  // Chuyển tuỳ chọn 'self_delivery': Đã xác nhận → Đang giao (shop tự giao); kit bật/tắt.
  // Chuyển nào undoable được khai trong state-machine.ts.

  commands: [
    defineCommand({
      ...c.createOrder,
      permission: 'orders.manage',
      sources: ['admin', 'agent'],
      visibility: 'public',
      risk: 'write',
      agent: 'propose',
      emits: ['orders.order_created'],
      inverse: {
        kind: 'command',
        // chỉ chạy được khi đơn còn ở 'new' (nền tảng kiểm xung đột trước, ADR-002 §8)
        build: ({ output }) => [{ name: 'orders.discard_created_order', input: { orderId: output.orderId } }],
      },
      handler: handlers.createOrder,
      // handler: ctx.execute(customers.upsertCustomerByPhone, …)   → khách tự tạo, chống trùng theo SĐT
      //          ctx.query(pricing.priceCart, …)                    → một nguồn tính giá (M9)
      //          ctx.execute(catalog.reserveStock, …)                → hết tồn thì ctx.reject('catalog.out_of_stock')
      //          ctx.emit('orders.order_created', { orderId }, { type: 'order', id: orderId })
    }),
    defineCommand({
      ...c.confirmOrder,
      permission: 'orders.manage', sources: ['admin', 'agent', 'rule'], visibility: 'public',
      risk: 'write', agent: 'propose',
      emits: ['orders.order_confirmed', 'orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ input }) => [{ name: 'orders.restore_order_status', input: { orderId: input.orderId, to: 'new' } }] },
      handler: handlers.confirmOrder,
    }),
    defineCommand({
      ...c.cancelOrder,
      permission: 'orders.manage', sources: ['admin', 'agent'], visibility: 'public',
      risk: 'write', agent: 'propose',
      emits: ['orders.order_cancelled', 'orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ changes, input }) => [{ name: 'orders.restore_order_status',
        input: { orderId: input.orderId, to: beforeStatus(changes) } }] },     // khôi phục giữ lại tồn kho; hết tồn thì bị từ chối kèm lý do
      handler: handlers.cancelOrder,      // đã có vận đơn đang hoạt động → ctx.reject('orders.cancel_shipment_first')
    }),
    defineCommand({
      ...c.placeStorefrontOrder,
      permission: 'public', sources: ['storefront'], visibility: 'public',
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_created'],
      inverse: { kind: 'none', reason: 'orders.inverse.customer_placed' },     // chủ shop huỷ đơn thay vì hoàn tác
      handler: handlers.placeStorefrontOrder,
    }),
    defineCommand({
      ...c.applyFulfillmentUpdate,
      permission: 'orders.manage', sources: [], visibility: 'internal',       // chỉ gọi lồng từ module shipping
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_status_changed', 'orders.order_completed', 'orders.order_returned'],
      inverse: { kind: 'none', reason: 'orders.inverse.carrier_driven' },
      handler: handlers.applyFulfillmentUpdate,
    }),
    defineCommand({
      ...c.restoreOrderStatus,
      permission: 'orders.manage', sources: ['undo'], visibility: 'internal',
      risk: 'write', agent: 'forbidden',
      emits: ['orders.order_status_changed'],
      inverse: { kind: 'command', build: ({ input, changes }) => [{ name: 'orders.restore_order_status',
        input: { orderId: input.orderId, to: beforeStatus(changes) } }] },     // hoàn tác của hoàn tác = làm lại (ADR-002 §8)
      handler: handlers.restoreOrderStatus,    // tự trừ/hoàn tồn kho theo chuyển trạng thái; hết tồn thì ctx.reject
    }),
    // … discard_created_order (internal, undo), mark_self_delivering, mark_delivered, update_order_details, refresh_customer_stats (internal)
  ],

  events: [c.orderCreated, c.orderConfirmed, c.orderStatusChanged, c.orderCancelled, c.orderCompleted, c.orderReturned],

  queries: [
    { ...c.listOrders,    permission: 'orders.view',         handler: queries.listOrders },
    { ...c.getOrder,      permission: 'orders.view',         handler: queries.getOrder },
    { ...c.salesSummary,  permission: 'orders.view_revenue', handler: queries.salesSummary },   // doanh thu theo ngày; Nhân viên không có quyền
    { ...c.ordersMissingPhone, permission: 'orders.view',    handler: queries.ordersMissingPhone },
  ],

  subscriptions: [
    { id: 'orders.refresh_customer_stats',
      on: ['orders.order_completed', 'orders.order_returned', 'orders.order_cancelled'],
      ordered: false,                       // tính lại từ dữ liệu gốc, không phụ thuộc thứ tự
      kind: 'internal', retry: 'internal',
      handler: refreshCustomerStats },      // gọi lệnh nội bộ orders.refresh_customer_stats
  ],

  rules: {
    triggers: ['orders.order_created', 'orders.order_confirmed', 'orders.order_status_changed', 'orders.order_completed'],
    conditionFields: ['order.status', 'order.channel', 'order.payment_method', 'order.grand_total', 'customer.orders.order_count'],
    actions: ['orders.confirm_order'],
  },

  admin: {
    views: [
      { entity: 'orders.sales_order', kind: 'list', permission: 'orders.view',
        columns: ['order_number', 'created_at', 'customer_id', 'grand_total', 'payment_method', 'status'],
        filters: ['status', 'channel', 'created_at'], defaultSort: { created_at: 'desc' } },
      { entity: 'orders.sales_order', kind: 'kanban', groupBy: 'status', permission: 'orders.view',
        moveWith: 'stateMachine:order_status' },   // kéo thả gọi đúng lệnh của chuyển trạng thái, sai thì bị chặn
      { entity: 'orders.sales_order', kind: 'detail', permission: 'orders.view', related: ['order_line'] },
    ],
    screens: [
      { id: 'orders.create_from_chat', labelKey: 'orders.screens.create_from_chat', permission: 'orders.manage' },  // màn làm tay: dán đoạn chat
    ],
  },

  agent: {
    descriptionFile: './agent/description.md',
    playbookFile: './agent/playbook.md',      // "hỏi lại khi thiếu SĐT/địa chỉ, không đoán" (PDR-003)
    tools: [
      { use: 'orders.list_orders' },          // read: agent tự chạy
      { use: 'orders.get_order' },
      { use: 'orders.sales_summary' },
      { use: 'orders.create_order', needsPii: ['recipient_name', 'recipient_phone', 'shipping_address'] },  // write → bản nháp
      { use: 'orders.confirm_order' },
      { use: 'orders.cancel_order' },
      { use: 'orders.mark_self_delivering' },
    ],
    contextProviders: ['orders.get_order'],   // đơn đang mở trên màn hình
  },

  checks: [
    { id: 'orders.missing_phone', target: 'orders.sales_order', severity: 'warn',
      query: 'orders.orders_missing_phone', messageKey: 'orders.checks.missing_phone' },
  ],

  migrations: '../migrations',
});
```

Ghi chú:

- **Giao hàng tác động lên trạng thái đơn bằng lệnh lồng.** Module `shipping` (phụ thuộc `orders`) gọi `ctx.execute(orders.applyFulfillmentUpdate, …)` ngay trong lệnh `shipping.apply_carrier_update`. Trạng thái đơn và trạng thái vận đơn vì vậy đổi cùng một transaction. `orders` không biết `shipping` tồn tại.
- **Trường thanh toán và vận chuyển hiện trên đơn** (`order.payments.status`, `order.shipping.tracking_code`) do `payments` và `shipping` khai báo `extends: [{ entity: 'orders.sales_order', … }]`. Registry ghép khi đọc. Không có phụ thuộc vòng.
- **`needsPii`** ở `orders.create_order`: tạo đơn từ đoạn chat dán vào (PDR-003) cần LLM đọc tên, SĐT, địa chỉ. Cổng LLM chỉ để lộ các trường này cho công cụ này, và ghi lại lần gửi (E16; xem ADR-007 cần viết tiếp).

## 5. Danh sách module dự kiến cho MVP

| id | Tên (khoá chữ) | Sở hữu | Phụ thuộc | Epic |
|---|---|---|---|---|
| `customers` (`core`) | Khách hàng | `customer` (tên, SĐT duy nhất trong shop, địa chỉ) | — | E07 |
| `catalog` | Danh mục | `category`, `product`, `variant` (giá niêm yết, tồn), `product_image` | — | E06 |
| `pricing` | Giá & khuyến mãi | `promotion`; truy vấn `pricing.price_cart` (nguồn tính giá duy nhất) | `catalog` | E08 |
| `orders` | Đơn hàng | `sales_order`, `order_line`, `customer_stats` | `customers`, `catalog`, `pricing` | E07 |
| `shipping` | Giao hàng | `shipment`, khe `carrier`; mở rộng `sales_order` | `orders` | E10 |
| `payments` | Thanh toán | `payment` (VietQR, COD); mở rộng `sales_order` | `orders` | E11 |
| `notifications` | Báo khách và báo chủ shop | `message_log`, `owner_alert`; khe `customer_messaging` | `orders` | E12 |
| `storefront` | Website | `site_config`, `site_build`, định nghĩa section, vùng khoá | `catalog`, `pricing`, `orders` | E09 |

Connector (`packages/connectors/`): `ghn` (khe `carrier`), `vietqr` (PayOS hoặc SePay, chốt ở E11), `zns` (khe `customer_messaging`).

Danh sách này là đề xuất, sẽ chốt ở story E02/E06. Thêm, bớt hay đổi tên module thì sửa bảng này.

## 6. Hình dạng manifest kit

```ts
interface KitManifest<M extends ModuleId> {
  id: KitId; version: SemVer; labelKey: I18nKey;
  modules: Record<M, SemVerRange>;
  config: { [K in M]?: ModuleConfig<K> };            // kiểu cấu hình suy từ module
  roles: { staff: PermissionKeyOf<M>[] };            // Chủ shop luôn có mọi quyền
  automations: AutomationTemplate<M>[];
  storefront: StorefrontPreset<M>;
  seed?: { optional: true; commands: Array<{ name: CommandNameOf<M>; input: unknown }> };
  onboarding: OnboardingQuestion[];
  agent?: { playbookFile: string };
}

interface AutomationTemplate<M> {
  id: string;
  titleKey: I18nKey;
  when: EventNameOf<M>[];
  if?: Array<{ field: FieldPathOf<M>; op: '=' | '!=' | '<' | '<=' | '>' | '>=' | 'in'; value: unknown }>;
  then: Array<{ command: CommandNameOf<M>; input: Record<string, unknown> }>;   // giá trị dạng '{{event.aggregate.id}}', '{{params.x}}'
  params?: Record<string, { type: 'int' | 'money' | 'bool' | 'enum'; default: unknown; min?: number; max?: number; labelKey: I18nKey }>;
  defaultEnabled: boolean;
  costWarningKey?: I18nKey;                           // hiện khi bật nếu hành động tốn phí (ZNS)
}
```

## 7. Ví dụ: kit `retail`

```ts
// packages/kits/retail/src/kit.ts — chỉ dữ liệu: không hàm, không logic
import { defineKit } from '@kitbase/sdk';

export default defineKit({
  id: 'retail',
  version: '1.0.0',
  labelKey: 'kits.retail.name',                                   // "Bán lẻ online"
  modules: {
    customers: '^1.0.0', catalog: '^1.0.0', pricing: '^1.0.0', orders: '^1.0.0',
    shipping: '^1.0.0', payments: '^1.0.0', notifications: '^1.0.0', storefront: '^1.0.0',
  },

  config: {
    catalog:  { variantAxes: ['size', 'color'], lowStockThreshold: 3 },
    pricing:  { roundTo: 1000 },                                  // làm tròn 1.000đ
    orders:   { orderNumberPrefix: 'DH', stateMachines: { order_status: { optional: { self_delivery: true } } } },
    payments: { methods: ['cod', 'bank_transfer'] },
    notifications: { zns: { templates: ['order_confirmed', 'order_in_transit', 'order_completed'] } },
  },

  roles: {
    // J7: nhân viên xử lý đơn, không sửa giá, không xem doanh thu
    staff: ['orders.view', 'orders.manage', 'customers.view', 'catalog.view', 'shipping.create_shipment'],
  },

  automations: [
    {
      id: 'zns_order_status',
      titleKey: 'kits.retail.automations.zns_order_status',      // "Báo khách qua Zalo khi đơn đổi trạng thái"
      when: ['orders.order_confirmed', 'shipping.shipment_in_transit', 'orders.order_completed'],
      then: [{ command: 'notifications.send_order_status_zns',
               input: { orderId: '{{event.aggregate.id}}', trigger: '{{event.type}}' } }],
      defaultEnabled: false,                                      // bật ở bước 6 của hành trình, sau khi kết nối OA
      costWarningKey: 'kits.retail.automations.zns_cost_warning',
    },
    {
      id: 'auto_create_shipment',
      titleKey: 'kits.retail.automations.auto_create_shipment',  // "Tự tạo vận đơn GHN khi xác nhận đơn"
      when: ['orders.order_confirmed'],
      if: [{ field: 'order.channel', op: 'in', value: ['chat', 'storefront', 'manual'] }],
      then: [{ command: 'shipping.create_shipment', input: { orderId: '{{event.aggregate.id}}' } }],
      defaultEnabled: false,
      costWarningKey: 'kits.retail.automations.ghn_cost_warning',
    },
    {
      id: 'low_stock_alert',
      titleKey: 'kits.retail.automations.low_stock_alert',       // "Báo khi sắp hết hàng"
      when: ['catalog.stock_changed'],
      if: [{ field: 'variant.stock', op: '<=', value: '{{params.threshold}}' }],
      then: [{ command: 'notifications.raise_owner_alert',
               input: { kind: 'low_stock', variantId: '{{event.aggregate.id}}' } }],
      params: { threshold: { type: 'int', default: 3, min: 0, max: 1000, labelKey: 'kits.retail.automations.threshold' } },
      defaultEnabled: true,
    },
  ],

  storefront: {
    moods: ['fresh', 'minimal', 'sporty'],                        // UX định nghĩa token cho từng mood
    fontPairs: ['be_vietnam_pro__inter', 'lora__inter'],
    accentChoices: 8,                                             // số màu nhấn cho chọn; dải màu do hệ token sinh
    pages: {
      home:     [{ section: 'storefront.hero_split' },
                 { section: 'storefront.product_grid', settings: { source: 'featured', limit: 8 } },
                 { section: 'storefront.promo_banner' }],
      category: [{ section: 'storefront.product_grid', settings: { source: 'category' } }],
      product:  [{ section: 'storefront.product_gallery' }, { section: 'storefront.buy_box' }],
    },
    locked: ['storefront.cart', 'storefront.checkout', 'storefront.buy_box'],   // agent không sửa
  },

  seed: {
    optional: true,                                               // chỉ chạy khi chủ shop chọn "dùng dữ liệu mẫu"
    commands: [
      { name: 'catalog.create_category', input: { ref: 'c_ao', name: 'Áo chạy bộ' } },
      { name: 'catalog.create_product',  input: { categoryId: { $ref: 'c_ao.categoryId' }, name: 'Áo thun chạy bộ',
                                                  variants: [{ size: 'M', color: 'Đen', price: 250000, stock: 10 }] } },
    ],
  },

  onboarding: [
    { id: 'has_staff', kind: 'boolean', promptKey: 'kits.retail.onboarding.has_staff',
      apply: { 'roles.staff.enabled': '{{answer}}' } },
    { id: 'ships_with_ghn', kind: 'boolean', promptKey: 'kits.retail.onboarding.ships_with_ghn',
      apply: { 'checklist.connect_ghn': '{{answer}}' } },
  ],

  agent: { playbookFile: './agent/playbook.md' },                 // "xả hàng", "đồng giá", cách làm tròn giá…
});
```

- Mọi tên trong kit (`orders.order_confirmed`, `shipping.create_shipment`, `storefront.buy_box`, `orders.manage`…) được kiểm kiểu theo hợp đồng của các module đã liệt kê. Sai tên thì typecheck đỏ.
- Chữ hiển thị là khoá i18n. Dữ liệu mẫu (tên sản phẩm) là dữ liệu, không phải chữ giao diện, nên viết thẳng.

## 8. CI kiểm gì (tóm tắt ADR-005 §6)

- [ ] `exports` của package module chỉ gồm `./manifest`, `./contract`, `./admin`, `./storefront`.
- [ ] dependency-cruiser:
  - platform không biết module;
  - module chỉ import `/contract` của module khác;
  - không vòng;
  - kit chỉ import `sdk` và `/contract`.
- [ ] Kiểu Kysely của module chỉ chứa bảng của schema module; `pnpm db:types` không sinh ra khác biệt.
- [ ] Migration chỉ tạo hoặc sửa đối tượng trong schema của module. Khoá ngoại chỉ trỏ tới module trong `dependsOn` hoặc `identity.workspace`. Mọi bảng gọi `platform.register_business_table`.
- [ ] Manifest:
  - tiền tố tên đúng;
  - quyền đã khai;
  - lệnh có `inverse` hoặc lý do;
  - `emits` hợp lệ;
  - sự kiện có phiên bản;
  - công cụ agent trỏ tới thứ có thật;
  - cột manifest ↔ cột DB khớp hai chiều.
- [ ] Kit:
  - tham chiếu hợp lệ;
  - tự động hoá qua kiểm vòng lặp tĩnh (cạnh "lệnh → sự kiện trong `emits` → luật nghe sự kiện đó");
  - tuần tự hoá được.
- [ ] Hash hợp đồng: đổi phá hợp đồng thì phải tăng major và có `CHANGELOG.md`.

## 9. Ghi chú thay đổi

Đổi manifest hoặc schema sự kiện thì ghi vào `CHANGELOG.md` của module (`CLAUDE.md`, "Định nghĩa xong"):

```markdown
## 1.1.0 · 2026-11-20 · E07-S05
- Thêm lệnh `orders.update_order_details` (minor).
- Sự kiện `orders.order_status_changed` thêm trường `reason` (không bắt buộc, giữ version 1).
```
