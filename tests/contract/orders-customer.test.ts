// K01-S07-T02: customer, recipient, channel, discount and shipping fee on the
// order header through the command layer on real Postgres (ADR-026 §3.3,
// §3.4, §13.2, K01-S07 AC1-9).
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  productCommands,
  productEvents,
  productModuleMigrations,
  productModules,
} from '../../apps/api/src/composition.js';
import { CommandBus } from '../../packages/platform/command/index.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../packages/platform/registry/kit-install.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  resolvePermissions,
  workspaceAggregates,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import {
  catalogCommandNames,
  catalogPermissions,
} from '../../packages/modules/catalog/src/contract.js';
import {
  contactsCommandNames,
  contactsPermissions,
  contactsRejections,
} from '../../packages/modules/contacts/src/contract.js';
import {
  ordersCommandNames,
  ordersPermissions,
  ordersQueryNames,
  ordersRejections,
} from '../../packages/modules/orders/src/contract.js';
import {
  defineKit,
  type ApplyResult,
  type CommandBatch,
  type UserActor,
} from '../../packages/sdk/src/index.js';

const shopKit = defineKit({
  id: 'orders_customer',
  version: '1.0.0',
  modules: {
    catalog: '^1.3.0',
    contacts: '^1.10.0',
    inventory: '^1.0.0',
    orders: '^2.0.0',
  },
  roles: {
    // Staff can create and edit orders but cannot create contacts.
    staff: [
      catalogPermissions.view,
      contactsPermissions.view,
      ordersPermissions.view,
      ordersPermissions.edit,
    ],
  },
});
const registry = createModuleRegistry(
  [...platformModules, ...productModules],
  [shopKit],
);
const access = createWorkspaceModuleAccess(() => registry);
const ownerId = crypto.randomUUID();
const staffAccountId = crypto.randomUUID();
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
    deployment: { registry, build: 'orders-customer-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: { info: () => undefined },
  });
  bus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    aggregates: workspaceAggregates,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...createKitCommands(() => registry),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...kitLifecycleEvents,
      ...productEvents,
    ],
  });
  for (const [id, email] of [
    [ownerId, `${ownerId}@example.test`],
    [staffAccountId, `${staffAccountId}@example.test`],
  ] as const)
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${id},'Test',${email},true)`.execute(
      admin,
    );
}, 180_000);

afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actor(
  workspaceId: string,
  accountId = ownerId,
  role: 'owner' | 'staff' = 'owner',
): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId,
    role,
    permissions: new Set(),
  };
  return {
    ...probe,
    permissions: resolvePermissions({
      role,
      ...(await access.permissionPolicy(tenancy, workspaceId, probe)),
    }),
  };
}
function batch(
  workspaceId: string,
  who: UserActor,
  commands: CommandBatch['commands'],
): CommandBatch {
  return {
    workspaceId,
    actor: who,
    source: { kind: 'admin' },
    commands,
    idempotencyKey: crypto.randomUUID(),
  };
}
async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  who?: UserActor,
): Promise<ApplyResult> {
  return bus.applyDirect(
    batch(workspaceId, who ?? (await actor(workspaceId)), [{ name, input }]),
  );
}
async function applied(result: Promise<ApplyResult>) {
  const done = await result;
  if (done.status !== 'applied')
    throw new Error(`not applied: ${JSON.stringify(done)}`);
  return { runId: done.runId, output: done.outputs[0] };
}
async function rejected(result: Promise<unknown>, code: string) {
  const done = (await result) as {
    status?: string;
    code?: string;
    details?: unknown;
  };
  expect(done).toMatchObject({ status: 'rejected', code });
  return done;
}
async function workspace() {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: {
        kind: 'account',
        accountId: ownerId,
        email: `${ownerId}@example.test`,
      },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Tiệm Lan' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(id, 'platform.install_kit', {
      kitId: shopKit.id,
      version: shopKit.version,
    }),
  ).toMatchObject({ status: 'applied' });
  return id;
}
async function memberId(workspaceId: string, accountId = ownerId) {
  const rows = (
    await sql<{ id: string }>`select id from identity.member
      where workspace_id=${workspaceId} and account_id=${accountId} and status='active'`.execute(
      admin,
    )
  ).rows;
  const member = rows[0];
  if (!member) throw new Error('member missing');
  return member.id;
}
async function inviteStaff(workspaceId: string) {
  const invited = await applied(
    run(workspaceId, 'identity.invite_member', {
      email: `${staffAccountId}@example.test`,
      role: 'staff',
    }),
  );
  const { invitationId } = invited.output as { invitationId: string };
  expect(
    await bus.applyDirect({
      ...batch(workspaceId, await actor(workspaceId), [
        {
          name: 'identity.accept_invitation',
          input: { invitationId, sendSeq: 1 },
        },
      ]),
      actor: {
        kind: 'account',
        accountId: staffAccountId,
        email: `${staffAccountId}@example.test`,
      },
    }),
  ).toMatchObject({ status: 'applied' });
  return {
    actor: await actor(workspaceId, staffAccountId, 'staff'),
    memberId: await memberId(workspaceId, staffAccountId),
  };
}
function productInput(name: string, price: number, cost: number) {
  return {
    name,
    price,
    cost,
    sku: `SP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    barcode: `893${crypto
      .randomUUID()
      .replace(/\D/g, '')
      .padEnd(10, '0')
      .slice(0, 10)}`,
  };
}
async function createProduct(
  workspaceId: string,
  { name = 'Áo thun basic', price = 150_000, cost = 80_000 } = {},
) {
  const { output } = await applied(
    run(
      workspaceId,
      catalogCommandNames.createProduct,
      productInput(name, price, cost),
    ),
  );
  return output as { productId: string; variantId: string };
}
async function createContact(
  workspaceId: string,
  input: { name: string; phone: string },
) {
  const { output } = await applied(
    run(workspaceId, contactsCommandNames.create, input),
  );
  return (output as { contactId: string }).contactId;
}
interface RawOrder {
  id: string;
  code: string;
  buyer: string | null;
  note: string | null;
  contact_id: string | null;
  channel: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  address: string | null;
  save_contact: boolean;
  discount: string | null;
  discount_value: string;
  discount_amount: string;
  shipping_fee: string;
  assignee_member_id: string | null;
  created_by_member_id: string | null;
  subtotal: string;
  total: string;
  revision: number;
}
type Order = Omit<
  RawOrder,
  'discount_value' | 'discount_amount' | 'shipping_fee' | 'subtotal' | 'total'
> & {
  discount_value: number;
  discount_amount: number;
  shipping_fee: number;
  subtotal: number;
  total: number;
};
const ORDER_COLUMNS = `
  id, code, buyer, note, contact_id, channel, recipient_name, recipient_phone,
  address, save_contact, discount, discount_value, discount_amount,
  shipping_fee, assignee_member_id, created_by_member_id, subtotal, total,
  revision`;
function toOrder(row: RawOrder): Order {
  return {
    ...row,
    discount_value: Number(row.discount_value),
    discount_amount: Number(row.discount_amount),
    shipping_fee: Number(row.shipping_fee),
    subtotal: Number(row.subtotal),
    total: Number(row.total),
  };
}
async function orderRows(workspaceId: string): Promise<Order[]> {
  const rows = (
    await sql<RawOrder>`select ${sql.raw(ORDER_COLUMNS)}
      from orders.sales_order where workspace_id=${workspaceId}
      order by placed_at, code`.execute(admin)
  ).rows;
  return rows.map(toOrder);
}
async function orderById(workspaceId: string, orderId: string) {
  const rows = (
    await sql<RawOrder>`select ${sql.raw(ORDER_COLUMNS)}
      from orders.sales_order
      where workspace_id=${workspaceId} and id=${orderId}`.execute(admin)
  ).rows;
  const row = rows[0];
  return row ? toOrder(row) : undefined;
}
async function contactRows(workspaceId: string) {
  return (
    await sql<{
      id: string;
      name: string;
      phone: string | null;
    }>`select id, name, phone from contacts.contact
      where workspace_id=${workspaceId}
      order by created_at, id`.execute(admin)
  ).rows;
}
async function lineRows(workspaceId: string, orderId: string) {
  return (
    await sql<{
      id: string;
      variant_id: string;
      quantity: number;
      unit_price: string;
      amount: string;
    }>`select id, variant_id, quantity, unit_price, amount
      from orders.order_line
      where workspace_id=${workspaceId} and order_id=${orderId}
      order by position, id`.execute(admin)
  ).rows;
}
async function read(
  workspaceId: string,
  name: string,
  input: unknown = {},
  who?: UserActor,
) {
  const { results } = await access.executeQueries(
    tenancy,
    workspaceId,
    who ?? (await actor(workspaceId)),
    [{ name, input }],
  );
  const result = results[0];
  return result?.ok
    ? { ok: true as const, data: result.data }
    : { ok: false as const, code: result?.code };
}
interface QuoteValues {
  values: { subtotal: number; discount_amount: number; total: number };
  defaults?: {
    recipientName?: string;
    recipientPhone?: string;
    address?: string;
    channel?: string;
  };
  issues: { code: string; field: string }[];
}
async function quoted(workspaceId: string, input: unknown, who?: UserActor) {
  const result = await read(
    workspaceId,
    ordersQueryNames.quoteOrder,
    input,
    who,
  );
  if (!result.ok) throw new Error(`quote failed: ${JSON.stringify(result)}`);
  return result.data as QuoteValues;
}
async function undo(workspaceId: string, runId: string) {
  const draft = await bus.undo(workspaceId, await actor(workspaceId), runId);
  if (!('id' in draft)) return draft;
  return bus.applyChangeSet(workspaceId, await actor(workspaceId), draft.id);
}

describe('orders customer, channel and money (K01-S07)', () => {
  it('computes percent, amount and shipping fee the same in create and quote', async () => {
    const id = await workspace();
    const product = await createProduct(id, { price: 300_000 });
    const lines = [{ variantId: product.variantId, quantity: 1 }];

    const percent = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        discount: 'percent',
        discountValue: 10,
      }),
    );
    const percentOrder = await orderById(
      id,
      (percent.output as { orderId: string }).orderId,
    );
    expect(percentOrder).toMatchObject({
      subtotal: 300_000,
      discount: 'percent',
      discount_value: 10,
      discount_amount: 30_000,
      shipping_fee: 0,
      total: 270_000,
    });
    expect(
      (
        await quoted(id, {
          lines,
          discount: 'percent',
          discountValue: 10,
        })
      ).values,
    ).toEqual({ subtotal: 300_000, discount_amount: 30_000, total: 270_000 });

    const amount = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        discount: 'amount',
        discountValue: 10_000,
        shippingFee: 30_000,
      }),
    );
    const amountOrder = await orderById(
      id,
      (amount.output as { orderId: string }).orderId,
    );
    expect(amountOrder).toMatchObject({
      subtotal: 300_000,
      discount: 'amount',
      discount_value: 10_000,
      discount_amount: 10_000,
      shipping_fee: 30_000,
      total: 320_000,
    });
    expect(
      (
        await quoted(id, {
          lines,
          discount: 'amount',
          discountValue: 10_000,
          shippingFee: 30_000,
        })
      ).values,
    ).toEqual({ subtotal: 300_000, discount_amount: 10_000, total: 320_000 });

    // Percent discounts floor to the đồng on an odd subtotal.
    const odd = await createProduct(id, { name: 'Cốc sứ', price: 101 });
    const floored = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: odd.variantId, quantity: 1 }],
        discount: 'percent',
        discountValue: 33,
      }),
    );
    expect(
      await orderById(id, (floored.output as { orderId: string }).orderId),
    ).toMatchObject({
      subtotal: 101,
      discount_amount: 33,
      total: 68,
    });

    // A large product does not overflow before dividing by 100.
    const large = await createProduct(id, {
      name: 'Máy lớn',
      price: 1_000_000_000_000_000,
      cost: 0,
    });
    const largeOrder = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: large.variantId, quantity: 1 }],
        discount: 'percent',
        discountValue: 33,
      }),
    );
    expect(
      await orderById(id, (largeOrder.output as { orderId: string }).orderId),
    ).toMatchObject({
      subtotal: 1_000_000_000_000_000,
      discount_amount: 330_000_000_000_000,
      total: 670_000_000_000_000,
    });
  });

  it('rejects discounts, fee, phone and address outside the rules without writing', async () => {
    const id = await workspace();
    const product = await createProduct(id, { price: 300_000 });
    const lines = [{ variantId: product.variantId, quantity: 1 }];

    const over = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        discount: 'amount',
        discountValue: 300_001,
      }),
      ordersRejections.discountOver,
    );
    expect(over).toMatchObject({ details: { field: 'discountValue' } });

    const percentOver = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        discount: 'percent',
        discountValue: 101,
      }),
      ordersRejections.percent,
    );
    expect(percentOver).toMatchObject({
      details: { field: 'discountValue' },
    });

    const percentNegative = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        discount: 'percent',
        discountValue: -1,
      }),
      'command.invalid_input',
    );
    expect(percentNegative).toMatchObject({
      details: { paths: ['discountValue'] },
    });
    const negativeQuote = await quoted(id, {
      lines,
      discount: 'percent',
      discountValue: -1,
    });
    expect(negativeQuote.issues).toContainEqual({
      code: ordersRejections.percent,
      field: 'discountValue',
    });

    const negativeFee = await rejected(
      run(id, ordersCommandNames.createOrder, { lines, shippingFee: -1 }),
      'command.invalid_input',
    );
    expect(negativeFee).toMatchObject({
      details: { fieldCodes: { shippingFee: 'orders.error.fee' } },
    });
    const feeQuote = await quoted(id, { lines, shippingFee: -1 });
    expect(feeQuote.issues).toContainEqual({
      code: ordersRejections.fee,
      field: 'shippingFee',
    });

    const badPhone = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        recipientPhone: '12345',
      }),
      'command.invalid_input',
    );
    expect(badPhone).toMatchObject({
      details: {
        paths: ['recipientPhone'],
        fieldCodes: { recipientPhone: 'orders.error.invalid_phone' },
      },
    });

    const longRecipient = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        recipientName: 'x'.repeat(201),
      }),
      'command.invalid_input',
    );
    expect(longRecipient).toMatchObject({
      details: {
        paths: ['recipientName'],
        fieldCodes: { recipientName: 'orders.error.recipient_name_long' },
      },
    });

    const longAddress = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        address: 'x'.repeat(501),
      }),
      'command.invalid_input',
    );
    expect(longAddress).toMatchObject({
      details: { fieldCodes: { address: 'orders.error.address_long' } },
    });
    const longAddressQuote = await quoted(id, {
      lines,
      address: 'x'.repeat(501),
    });
    expect(longAddressQuote.issues).toContainEqual({
      code: ordersRejections.addressLong,
      field: 'address',
    });

    expect(await orderRows(id)).toEqual([]);
  });

  it('quote suggests the recipient, last customer address and the viewer channel for a create form', async () => {
    const id = await workspace();
    const other = await workspace();
    const product = await createProduct(id, { price: 100_000 });
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const contactId = await createContact(id, {
      name: 'Nguyễn Thị Lân',
      phone: '0912 345 678',
    });
    const withoutPhone = (
      await applied(
        run(id, contactsCommandNames.create, { name: 'Khách Không Số' }),
      )
    ).output as { contactId: string };
    const owner = await actor(id);
    // Fixture only: make every earlier order clearly older than the next one.
    const age = () =>
      admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`update orders.sales_order
          set placed_at = placed_at - interval '1 hour'
          where workspace_id=${id}`.execute(tx);
      });

    // No order yet: only the contact name and phone; a contact without a
    // phone has no phone key; without contactId no personal key at all.
    expect((await quoted(id, { contactId, lines })).defaults).toEqual({
      recipientName: 'Nguyễn Thị Lân',
      recipientPhone: '0912345678',
    });
    expect(
      (await quoted(id, { contactId: withoutPhone.contactId, lines })).defaults,
    ).toEqual({ recipientName: 'Khách Không Số' });
    expect((await quoted(id, { lines })).defaults).toEqual({});

    // Two orders of the customer: the latest address wins and the channel is
    // the latest order of the viewer creating them.
    for (const [address, channel] of [
      ['12 Trần Phú, Hội An', 'facebook'],
      ['34 Bạch Đằng, Hội An', 'zalo'],
    ] as const) {
      await applied(
        run(id, ordersCommandNames.createOrder, {
          lines,
          contactId,
          address,
          channel,
        }),
      );
      await age();
    }
    expect((await quoted(id, { contactId, lines })).defaults).toEqual({
      recipientName: 'Nguyễn Thị Lân',
      recipientPhone: '0912345678',
      address: '34 Bạch Đằng, Hội An',
      channel: 'zalo',
    });

    // Another member's order never becomes the owner's channel suggestion.
    const clerk = await inviteStaff(id);
    await applied(
      run(
        id,
        ordersCommandNames.createOrder,
        { lines, contactId: withoutPhone.contactId, channel: 'phone' },
        clerk.actor,
      ),
    );
    await age();
    expect((await quoted(id, { lines })).defaults).toEqual({ channel: 'zalo' });
    expect((await quoted(id, { lines }, clerk.actor)).defaults).toEqual({
      channel: 'phone',
    });

    // A viewer who may not read contacts still gets the channel and address.
    const withoutContacts: UserActor = {
      ...owner,
      permissions: new Set(owner.permissions),
    };
    withoutContacts.permissions.delete(contactsPermissions.view);
    expect(
      (await quoted(id, { contactId, lines }, withoutContacts)).defaults,
    ).toEqual({ address: '34 Bạch Đằng, Hội An', channel: 'zalo' });

    // A contact of another workspace is unknown here, never an error.
    const foreign = await createContact(other, {
      name: 'Khách Xa',
      phone: '0900000000',
    });
    expect((await quoted(id, { contactId: foreign, lines })).defaults).toEqual({
      channel: 'zalo',
    });

    // Editing an order never suggests header defaults (create form only).
    const created = await applied(
      run(id, ordersCommandNames.createOrder, { lines, contactId }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    expect(
      (await quoted(id, { orderId, lines, contactId })).defaults,
    ).toBeUndefined();
  });

  it('saves the recipient as a contact, reuses a known phone and checks contact permission', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];

    const first = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Nguyễn Thị Lân',
        recipientPhone: '0912 345 678',
        address: '12 Trần Phú, Hội An',
      }),
    );
    const firstOutput = first.output as {
      orderId: string;
      code: string;
      createdContactId: string | null;
    };
    expect(firstOutput.code).toBe('DH000001');
    expect(firstOutput.createdContactId).toEqual(expect.any(String));
    expect(await contactRows(id)).toEqual([
      {
        id: firstOutput.createdContactId,
        name: 'Nguyễn Thị Lân',
        phone: '0912345678',
      },
    ]);
    expect(await orderById(id, firstOutput.orderId)).toMatchObject({
      contact_id: firstOutput.createdContactId,
      buyer: null,
      save_contact: true,
      recipient_name: 'Nguyễn Thị Lân',
      recipient_phone: '0912345678',
      address: '12 Trần Phú, Hội An',
    });

    // The same phone (even written differently) reuses the existing contact.
    const second = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Tên Khác',
        recipientPhone: '+84 912 345 678',
      }),
    );
    const secondOutput = second.output as {
      orderId: string;
      createdContactId: string | null;
    };
    expect(secondOutput.createdContactId).toBeNull();
    expect(await contactRows(id)).toHaveLength(1);
    expect((await contactRows(id))[0]?.name).toBe('Nguyễn Thị Lân');
    expect(await orderById(id, secondOutput.orderId)).toMatchObject({
      contact_id: firstOutput.createdContactId,
      buyer: null,
      recipient_phone: '0912345678',
    });

    const clerk = await inviteStaff(id);
    expect(clerk.actor.permissions.has(ordersPermissions.edit)).toBe(true);
    expect(clerk.actor.permissions.has(contactsPermissions.edit)).toBe(false);
    const denied = await rejected(
      run(
        id,
        ordersCommandNames.createOrder,
        {
          lines,
          saveContact: true,
          recipientName: 'Trần Văn Bình',
          recipientPhone: '0987654321',
        },
        clerk.actor,
      ),
      ordersRejections.contactDenied,
    );
    expect(denied).toMatchObject({
      details: { paths: ['saveContact'] },
    });
    expect(await orderRows(id)).toHaveLength(2);
    expect(await contactRows(id)).toHaveLength(1);

    // Without the checkbox the same staff member saves the order and no
    // contact; the refused attempt did not consume an order number.
    const withoutContact = await applied(
      run(
        id,
        ordersCommandNames.createOrder,
        {
          lines,
          recipientName: 'Trần Văn Bình',
          recipientPhone: '098 765 4321',
          address: '99 Lê Lợi',
        },
        clerk.actor,
      ),
    );
    expect(withoutContact.output).toMatchObject({
      code: 'DH000003',
      createdContactId: null,
    });
    expect(await contactRows(id)).toHaveLength(1);
    expect(
      await orderById(
        id,
        (withoutContact.output as { orderId: string }).orderId,
      ),
    ).toMatchObject({
      contact_id: null,
      buyer: 'walk_in',
      save_contact: false,
      recipient_name: 'Trần Văn Bình',
      recipient_phone: '0987654321',
      assignee_member_id: clerk.memberId,
      created_by_member_id: clerk.memberId,
    });
  });

  it('undoes the created contact with the order and keeps contacts that are reused or in use', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const ownerMember = await memberId(id);

    // New contact goes away with the order.
    const fresh = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Khách Mới',
        recipientPhone: '0911111111',
      }),
    );
    expect(
      (fresh.output as { createdContactId: string | null }).createdContactId,
    ).toEqual(expect.any(String));
    expect(await undo(id, fresh.runId)).toMatchObject({ status: 'applied' });
    expect(await orderRows(id)).toEqual([]);
    expect(await contactRows(id)).toEqual([]);

    // A pre-existing contact is not deleted on undo.
    const knownContact = await createContact(id, {
      name: 'Trần Văn Bình',
      phone: '0922222222',
    });
    const reused = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        contactId: knownContact,
        saveContact: true,
      }),
    );
    expect(
      (reused.output as { createdContactId: string | null }).createdContactId,
    ).toBeNull();
    expect(await undo(id, reused.runId)).toMatchObject({ status: 'applied' });
    expect(await orderRows(id)).toEqual([]);
    expect(await contactRows(id)).toEqual([
      { id: knownContact, name: 'Trần Văn Bình', phone: '0922222222' },
    ]);

    // A contact created with one order but still used by another blocks the
    // undo; the order, the other order and the contact stay as they are.
    const creator = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Khách Chung',
        recipientPhone: '0933333333',
      }),
    );
    const contactId = (creator.output as { createdContactId: string | null })
      .createdContactId;
    if (!contactId) throw new Error('contact was not created');
    const sharer = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Khách Chung',
        recipientPhone: '0933333333',
      }),
    );
    expect(
      (sharer.output as { createdContactId: string | null }).createdContactId,
    ).toBeNull();
    const before = await orderRows(id);
    expect(before).toHaveLength(2);
    await rejected(undo(id, creator.runId), contactsRejections.contactInUse);
    expect(await orderRows(id)).toEqual(before);
    expect(await contactRows(id)).toContainEqual({
      id: contactId,
      name: 'Khách Chung',
      phone: '0933333333',
    });
    expect(
      (await orderRows(id)).every(
        (row) =>
          row.contact_id === contactId &&
          row.created_by_member_id === ownerMember,
      ),
    ).toBe(true);
  });

  it('creates exactly one contact when two orders with the same new phone run together', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const [first, second] = await Promise.all([
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Khách Một',
        recipientPhone: '0944444444',
      }),
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Khách Hai',
        recipientPhone: '0944 444 444',
      }),
    ]);
    if (first.status !== 'applied' || second.status !== 'applied')
      throw new Error(
        `concurrent create failed: ${JSON.stringify([first, second])}`,
      );
    const outputs = [first.outputs[0], second.outputs[0]] as {
      orderId: string;
      createdContactId: string | null;
    }[];
    const contacts = await contactRows(id);
    expect(contacts).toHaveLength(1);
    expect(contacts[0]?.phone).toBe('0944444444');
    expect(
      outputs.filter((output) => output.createdContactId !== null),
    ).toHaveLength(1);
    for (const output of outputs)
      expect((await orderById(id, output.orderId))?.contact_id).toBe(
        contacts[0]?.id,
      );
  });

  it('defaults the assignee to the creator and refuses removed, foreign or foreign-workspace references', async () => {
    const id = await workspace();
    const other = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const ownerMember = await memberId(id);
    const clerk = await inviteStaff(id);

    const created = await applied(
      run(id, ordersCommandNames.createOrder, { lines }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    expect(await orderById(id, orderId)).toMatchObject({
      assignee_member_id: ownerMember,
      created_by_member_id: ownerMember,
    });

    const reassigned = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        assigneeMemberId: clerk.memberId,
      }),
    );
    expect(reassigned.runId).toEqual(expect.any(String));
    expect((await orderById(id, orderId))?.assignee_member_id).toBe(
      clerk.memberId,
    );

    const second = await applied(
      run(id, ordersCommandNames.createOrder, { lines }),
    );
    const secondOrderId = (second.output as { orderId: string }).orderId;

    expect(
      await run(id, 'identity.remove_member', { memberId: clerk.memberId }),
    ).toMatchObject({ status: 'applied' });

    // Keeping a removed assignee untouched stays allowed.
    await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        note: 'Giữ người phụ trách cũ',
      }),
    );
    expect(await orderById(id, orderId)).toMatchObject({
      assignee_member_id: clerk.memberId,
      note: 'Giữ người phụ trách cũ',
    });
    const removedOnUpdate = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId: secondOrderId,
        assigneeMemberId: clerk.memberId,
      }),
      ordersRejections.assigneeUnavailable,
    );
    expect(removedOnUpdate).toMatchObject({
      details: { paths: ['assigneeMemberId'] },
    });
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        assigneeMemberId: clerk.memberId,
      }),
      ordersRejections.assigneeUnavailable,
    );

    const foreignMember = await memberId(other);
    const foreignContact = await createContact(other, {
      name: 'Khách Nơi Khác',
      phone: '0955555555',
    });
    await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        assigneeMemberId: foreignMember,
      }),
      ordersRejections.assigneeUnavailable,
    );
    const foreignOnCreate = await rejected(
      run(id, ordersCommandNames.createOrder, {
        lines,
        contactId: foreignContact,
      }),
      ordersRejections.contactNotFound,
    );
    expect(foreignOnCreate).toMatchObject({
      details: { paths: ['contactId'] },
    });
    const foreignOnUpdate = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId: secondOrderId,
        contactId: foreignContact,
      }),
      ordersRejections.contactNotFound,
    );
    expect(foreignOnUpdate).toMatchObject({
      details: { paths: ['contactId'] },
    });
    expect(
      (await orderRows(id)).filter(
        (row) =>
          row.contact_id === foreignContact ||
          row.assignee_member_id === foreignMember,
      ),
    ).toEqual([]);
  });

  it('takes the channel of the newest order of the same creator unless null is sent', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const clerk = await inviteStaff(id);
    // Fixture only: make every earlier order clearly older than the next one.
    const age = () =>
      admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`update orders.sales_order
          set placed_at = placed_at - interval '1 hour'
          where workspace_id=${id}`.execute(tx);
      });

    const first = await applied(
      run(id, ordersCommandNames.createOrder, { lines, channel: 'facebook' }),
    );
    expect(
      (await orderById(id, (first.output as { orderId: string }).orderId))
        ?.channel,
    ).toBe('facebook');

    await age();
    const inherited = await applied(
      run(id, ordersCommandNames.createOrder, { lines }),
    );
    expect(
      (await orderById(id, (inherited.output as { orderId: string }).orderId))
        ?.channel,
    ).toBe('facebook');

    await age();
    const staffOrder = await applied(
      run(id, ordersCommandNames.createOrder, { lines }, clerk.actor),
    );
    expect(
      (await orderById(id, (staffOrder.output as { orderId: string }).orderId))
        ?.channel,
    ).toBeNull();

    await age();
    const explicitNull = await applied(
      run(id, ordersCommandNames.createOrder, { lines, channel: null }),
    );
    expect(
      (
        await orderById(
          id,
          (explicitNull.output as { orderId: string }).orderId,
        )
      )?.channel,
    ).toBeNull();

    await age();
    await applied(
      run(id, ordersCommandNames.createOrder, { lines, channel: 'zalo' }),
    );
    await age();
    const latest = await applied(
      run(id, ordersCommandNames.createOrder, { lines }),
    );
    expect(
      (await orderById(id, (latest.output as { orderId: string }).orderId))
        ?.channel,
    ).toBe('zalo');
  });

  it('updates header fields, snapshots the old header and restores it on undo', async () => {
    const id = await workspace();
    const product = await createProduct(id, { price: 150_000 });
    const lines = [{ variantId: product.variantId, quantity: 2 }];
    const contactId = await createContact(id, {
      name: 'Khách Quen',
      phone: '0912345678',
    });
    const ownerMember = await memberId(id);

    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        note: 'Ghi chú cũ',
        discount: 'percent',
        discountValue: 10,
        shippingFee: 20_000,
        channel: 'facebook',
        recipientName: 'Người Nhận A',
        recipientPhone: '0912 345 678',
        address: 'Địa chỉ A',
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    expect(await orderById(id, orderId)).toMatchObject({
      note: 'Ghi chú cũ',
      subtotal: 300_000,
      discount: 'percent',
      discount_value: 10,
      discount_amount: 30_000,
      shipping_fee: 20_000,
      total: 290_000,
      contact_id: null,
      buyer: 'walk_in',
      channel: 'facebook',
      recipient_name: 'Người Nhận A',
      recipient_phone: '0912345678',
      address: 'Địa chỉ A',
      assignee_member_id: ownerMember,
    });

    // K01-S07-T05: clearing the discount and fee sends null, and the quote
    // accepts null to preview them gone.
    const storedLines = await lineRows(id, orderId);
    const clearedQuote = await quoted(id, {
      orderId,
      lines: storedLines.map((line) => ({ lineId: line.id })),
      discount: null,
      discountValue: null,
      shippingFee: null,
    });
    expect(clearedQuote.values).toEqual({
      subtotal: 300_000,
      discount_amount: 0,
      total: 300_000,
    });

    const edited = await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        note: 'Ghi chú mới',
        discount: 'amount',
        discountValue: 10_000,
        shippingFee: 30_000,
        contactId,
        channel: 'zalo',
        recipientName: 'Người Nhận B',
        recipientPhone: '0987654321',
        address: 'Địa chỉ B',
      }),
    );
    const snapshotId = (edited.output as { snapshotId: string | null })
      .snapshotId;
    if (!snapshotId) throw new Error('missing snapshot');
    expect(await orderById(id, orderId)).toMatchObject({
      note: 'Ghi chú mới',
      subtotal: 300_000,
      discount: 'amount',
      discount_value: 10_000,
      discount_amount: 10_000,
      shipping_fee: 30_000,
      total: 320_000,
      contact_id: contactId,
      buyer: null,
      channel: 'zalo',
      recipient_name: 'Người Nhận B',
      recipient_phone: '0987654321',
      address: 'Địa chỉ B',
      revision: 2,
    });

    const snapshot = (
      await sql<{
        header: boolean;
        note: string | null;
        contact_id: string | null;
        channel: string | null;
        recipient_name: string | null;
        recipient_phone: string | null;
        address: string | null;
        discount: string | null;
        discount_value: string;
        discount_amount: string;
        shipping_fee: string;
        assignee_member_id: string | null;
        buyer: string | null;
      }>`select header, note, contact_id, channel, recipient_name,
          recipient_phone, address, discount, discount_value, discount_amount,
          shipping_fee, assignee_member_id, buyer
        from orders.order_snapshot
        where workspace_id=${id} and id=${snapshotId}`.execute(admin)
    ).rows[0];
    expect(snapshot).toMatchObject({
      header: true,
      note: 'Ghi chú cũ',
      contact_id: null,
      channel: 'facebook',
      recipient_name: 'Người Nhận A',
      recipient_phone: '0912345678',
      address: 'Địa chỉ A',
      discount: 'percent',
      assignee_member_id: ownerMember,
      buyer: 'walk_in',
    });
    expect(Number(snapshot?.discount_value)).toBe(10);
    expect(Number(snapshot?.discount_amount)).toBe(30_000);
    expect(Number(snapshot?.shipping_fee)).toBe(20_000);

    expect(await undo(id, edited.runId)).toMatchObject({ status: 'applied' });
    expect(await orderById(id, orderId)).toMatchObject({
      note: 'Ghi chú cũ',
      subtotal: 300_000,
      discount: 'percent',
      discount_value: 10,
      discount_amount: 30_000,
      shipping_fee: 20_000,
      total: 290_000,
      contact_id: null,
      buyer: 'walk_in',
      channel: 'facebook',
      recipient_name: 'Người Nhận A',
      recipient_phone: '0912345678',
      address: 'Địa chỉ A',
      assignee_member_id: ownerMember,
      revision: 3,
    });
  });

  it('rejects an edited line list whose subtotal falls under an amount discount', async () => {
    const id = await workspace();
    const product = await createProduct(id, { price: 150_000 });
    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines: [{ variantId: product.variantId, quantity: 2 }],
        discount: 'amount',
        discountValue: 200_000,
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    const [line] = await lineRows(id, orderId);
    if (!line) throw new Error('missing line');

    const shrink = await rejected(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: product.variantId,
            quantity: 1,
          },
        ],
      }),
      ordersRejections.discountOver,
    );
    expect(shrink).toMatchObject({ details: { field: 'discountValue' } });
    expect(await orderById(id, orderId)).toMatchObject({
      subtotal: 300_000,
      discount_amount: 200_000,
      total: 100_000,
      revision: 1,
    });
    expect((await lineRows(id, orderId))[0]?.quantity).toBe(2);

    // Lowering the discount in the same edit is accepted.
    await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        lines: [
          {
            lineId: line.id,
            variantId: product.variantId,
            quantity: 1,
          },
        ],
        discountValue: 100_000,
      }),
    );
    expect(await orderById(id, orderId)).toMatchObject({
      subtotal: 150_000,
      discount: 'amount',
      discount_value: 100_000,
      discount_amount: 100_000,
      total: 50_000,
      revision: 2,
    });
    expect(
      (
        await quoted(id, {
          orderId,
          lines: [
            {
              lineId: line.id,
              variantId: product.variantId,
              quantity: 1,
            },
          ],
        })
      ).values,
    ).toEqual({ subtotal: 150_000, discount_amount: 100_000, total: 50_000 });
  });

  it('keeps customer names, phones and addresses out of the journal, audit, outbox and preview', async () => {
    const id = await workspace();
    const product = await createProduct(id);
    const lines = [{ variantId: product.variantId, quantity: 1 }];
    const secrets = [
      'Nguyễn Thị Lân',
      '0912345678',
      '12 Trần Phú',
      'Trần Văn Bình',
      '0987654321',
      'Khách Nháp',
      '0966666666',
      'Địa chỉ nháp',
      '99 Lê Lợi',
    ];

    const created = await applied(
      run(id, ordersCommandNames.createOrder, {
        lines,
        saveContact: true,
        recipientName: 'Nguyễn Thị Lân',
        recipientPhone: '0912 345 678',
        address: '12 Trần Phú, Hội An',
        note: 'Giao buổi chiều',
      }),
    );
    const orderId = (created.output as { orderId: string }).orderId;
    await applied(
      run(id, ordersCommandNames.updateOrder, {
        orderId,
        recipientName: 'Trần Văn Bình',
        recipientPhone: '0987654321',
        address: '99 Lê Lợi',
      }),
    );
    const draft = await bus.dryRun(
      batch(id, await actor(id), [
        {
          name: ordersCommandNames.createOrder,
          input: {
            lines,
            saveContact: true,
            recipientName: 'Khách Nháp',
            recipientPhone: '0966666666',
            address: 'Địa chỉ nháp',
          },
        },
      ]),
    );
    expect(draft.status).toBe('draft');

    const rows = (
      await sql<{ source: string; text: string }>`select 'journal' as source,
          coalesce(input::text, '') || coalesce(output::text, '') as text
        from platform.command_run_item where workspace_id=${id}
        union all select 'audit',
          coalesce(before::text, '') || coalesce(after::text, '')
        from platform.audit_change where workspace_id=${id}
        union all select 'outbox', payload::text
        from platform.outbox_event where workspace_id=${id}
        union all select 'preview', preview::text
        from platform.changeset where workspace_id=${id}`.execute(admin)
    ).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const secret of secrets)
      expect(
        rows
          .filter((row) => row.text.includes(secret))
          .map((row) => `${row.source}:${secret}`),
      ).toEqual([]);
  });
});
