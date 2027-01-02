// K01-S06-T03 (ADR-026 §3.3, §4, §6.1, §6.2): create an order, edit it,
// undo the edit and undo the creation. No stock is touched in this story.
import { sql } from 'kysely';
import {
  defineCommand,
  planLineChanges,
  type CommandContext,
} from '@kitbase/sdk';
import {
  contactsCommandNames,
  contactsPermissions,
  contactsQueryNames,
  ensureContactOutput,
  resolveContactsOutput,
} from '@kitbase/mod-contacts/contract';
import {
  ORDERS_LINES_INPUT,
  createOrderInput,
  createOrderOutput,
  DEFAULT_CODE_PREFIX,
  orderCreatedPayload,
  ordersCommandNames,
  ordersConfigKeys,
  ordersEventNames,
  ordersPermissions,
  ordersRejections,
  restoreOrderInput,
  restoreOrderOutput,
  revertOrderCreationInput,
  revertOrderCreationOutput,
  salesOrderAggregateType,
  updateOrderInput,
  updateOrderOutput,
  type CreateOrderInput,
  type CreateOrderOutput,
  type OrderDiscount,
  type RestoreOrderInput,
  type RestoreOrderOutput,
  type RevertOrderCreationInput,
  type RevertOrderCreationOutput,
  type UpdateOrderInput,
  type UpdateOrderOutput,
} from './contract.js';
import {
  computeOrder,
  computeOrderAmounts,
  type StoredOrderLine,
} from './compute.js';
import type { DB } from './database.js';
import { money, resolveVariants } from './shared.js';

export type OrdersContext = CommandContext<DB>;

const codePrefixFrom = (config: Readonly<Record<string, unknown>>): string => {
  const value = config[ordersConfigKeys.codePrefix];
  return typeof value === 'string' && /^[A-Z]{1,5}$/.test(value)
    ? value
    : DEFAULT_CODE_PREFIX;
};

const CURRENT_MEMBER_QUERY = 'identity.current_member';
const RESOLVE_MEMBERS_QUERY = 'identity.resolve_members';

async function currentMemberId(ctx: OrdersContext): Promise<string | null> {
  const result = (await ctx.query(CURRENT_MEMBER_QUERY, {})) as {
    id: string | null;
  };
  return result.id;
}

async function assertAssigneeActive(
  ctx: OrdersContext,
  memberId: string,
): Promise<void> {
  const result = (await ctx.query(RESOLVE_MEMBERS_QUERY, {
    ids: [memberId],
  })) as { items: { id: string; active: boolean }[] };
  if (!result.items.some((member) => member.id === memberId && member.active))
    ctx.reject(ordersRejections.assigneeUnavailable, ['assigneeMemberId']);
}

async function assertContactExists(
  ctx: OrdersContext,
  contactId: string,
): Promise<void> {
  const result = resolveContactsOutput.parse(
    await ctx.query(contactsQueryNames.resolve, { ids: [contactId] }),
  );
  if (!result.items.some((contact) => contact.id === contactId))
    ctx.reject(ordersRejections.contactNotFound, ['contactId']);
}

async function latestCreatorChannel(
  ctx: OrdersContext,
  memberId: string,
): Promise<string | null> {
  const result = await sql<{ channel: string | null }>`
    select channel from orders.sales_order
    where workspace_id = ${ctx.workspaceId} and created_by_member_id = ${memberId}
    order by placed_at desc, id desc
    limit 1`.execute(ctx.db);
  return result.rows[0]?.channel ?? null;
}

export const createOrder = defineCommand<
  CreateOrderInput,
  CreateOrderOutput,
  DB
>({
  name: ordersCommandNames.createOrder,
  permission: ordersPermissions.edit,
  input: createOrderInput,
  output: createOrderOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [ordersEventNames.orderCreated],
  audit: { output: ['orderId', 'code', 'createdContactId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: ordersCommandNames.revertOrderCreation,
        input: {
          orderId: output.orderId,
          createdContactId: output.createdContactId,
        },
      },
    ],
  },
  async handler(ctx: OrdersContext, input: CreateOrderInput) {
    // A new document never carries line ids; edit sends them (ADR-026 §6.1).
    for (const [index, line] of input.lines.entries())
      if (line.lineId !== undefined)
        ctx.reject('command.invalid_input', [`lines.${String(index)}.lineId`]);

    // One resolve read for the whole order (ADR-026 §2.6).
    const variants = await resolveVariants(
      (name, value) => ctx.query(name, value),
      input.lines.map((line) => line.variantId),
    );
    const computed = computeOrder(
      {
        lines: input.lines,
        discount: input.discount,
        discountValue: input.discountValue,
        shippingFee: input.shippingFee,
      },
      variants,
    );
    const issue = computed.issues[0];
    if (issue)
      return ctx.reject(issue.code, [issue.field], { field: issue.field });

    const createdBy = await currentMemberId(ctx);
    if (input.assigneeMemberId)
      await assertAssigneeActive(ctx, input.assigneeMemberId);
    const assignee = input.assigneeMemberId ?? createdBy;

    let contactId = input.contactId ?? null;
    if (contactId) await assertContactExists(ctx, contactId);

    const recipientName = input.recipientName ?? null;
    const recipientPhone = input.recipientPhone ?? null;
    const address = input.address ?? null;
    const discount = input.discount ?? null;
    const discountValue = input.discountValue ?? 0;
    const shippingFee = input.shippingFee ?? 0;
    const saveContact = input.saveContact ?? false;
    const channel =
      input.channel === undefined
        ? createdBy
          ? await latestCreatorChannel(ctx, createdBy)
          : null
        : input.channel;

    let pendingContact: { name: string; phone: string } | null = null;
    if (saveContact && !contactId) {
      if (!(
        ctx.actor.kind === 'user' &&
        ctx.actor.permissions.has(contactsPermissions.edit)
      ))
        return ctx.reject(ordersRejections.contactDenied, ['saveContact']);
      if (!recipientName)
        return ctx.reject(ordersRejections.nameRequired, ['recipientName']);
      if (!recipientPhone)
        return ctx.reject(ordersRejections.invalidPhone, ['recipientPhone']);
      pendingContact = { name: recipientName, phone: recipientPhone };
    }

    const config = await ctx.config();
    const code = await ctx.nextNumber('orders.sales_order', {
      prefix: codePrefixFrom(config),
    });
    const orderId = ctx.newId();
    let createdContactId: string | null = null;
    if (pendingContact) {
      const ensured = ensureContactOutput.parse(
        await ctx.execute(
          {
            name: contactsCommandNames.ensure,
            input: pendingContact,
          },
          { checkPermission: true },
        ),
      );
      contactId = ensured.contactId;
      if (ensured.created) createdContactId = ensured.contactId;
    }
    const now = ctx.now();
    await ctx.db
      .insertInto('orders.sales_order')
      .values({
        workspace_id: ctx.workspaceId,
        id: orderId,
        code,
        status: 'new',
        payment: 'unpaid',
        buyer: contactId ? null : 'walk_in',
        contact_id: contactId,
        channel,
        recipient_name: recipientName,
        recipient_phone: recipientPhone,
        address,
        save_contact: saveContact,
        discount,
        discount_value: discountValue,
        discount_amount: computed.discountAmount,
        shipping_fee: shippingFee,
        assignee_member_id: assignee,
        created_by_member_id: createdBy,
        note: input.note ?? null,
        subtotal: computed.subtotal,
        total: computed.total,
        placed_at: now,
        revision: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
    await ctx.db
      .insertInto('orders.order_line')
      .values(
        computed.lines.map((line, position) => {
          const entry = input.lines[position];
          if (!entry) throw new Error('Order line missing');
          return {
            workspace_id: ctx.workspaceId,
            id: ctx.newId(),
            order_id: orderId,
            variant_id: entry.variantId,
            item_name: line.itemName ?? '',
            sku: line.sku,
            quantity: entry.quantity,
            unit_price: line.unitPrice,
            amount: line.amount,
            position,
            created_at: now,
            updated_at: now,
          };
        }),
      )
      .execute();
    ctx.emit(
      ordersEventNames.orderCreated,
      orderCreatedPayload.parse({ orderId }),
      { type: salesOrderAggregateType, id: orderId },
    );
    return { orderId, code, createdContactId };
  },
});

interface LockedOrder {
  id: string;
  status: string;
  note: string | null;
  subtotal: string | number;
  total: string | number;
  revision: number;
  contact_id: string | null;
  channel: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  address: string | null;
  discount: string | null;
  discount_value: string | number;
  discount_amount: string | number;
  shipping_fee: string | number;
  assignee_member_id: string | null;
  buyer: string | null;
}

interface StoredLineRow {
  id: string;
  variant_id: string;
  item_name: string;
  sku: string | null;
  quantity: number;
  unit_price: string | number;
  amount: string | number;
  position: number;
}

interface LinePatch {
  variant_id?: string;
  item_name?: string;
  sku?: string | null;
  quantity?: number;
  unit_price?: number;
  amount?: number;
  position?: number;
  updated_at?: Date;
}

type RowChange = {
  table: string;
  rowId: string;
  op: 'insert' | 'update' | 'delete';
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

/**
 * ADR-026 §3.3: the edit's inverse restores the lines it touched and the
 * before values the journal holds. The note comes from the snapshot by id, so
 * no note ever enters the command input.
 */
function restoreInputFromChanges(
  orderId: string,
  snapshotId: string | null,
  changes: readonly RowChange[],
) {
  const deleteLineIds: string[] = [];
  const insertLines: Record<string, unknown>[] = [];
  const restoreLines: Record<string, unknown>[] = [];
  for (const change of changes) {
    if (change.table !== 'orders.order_line') continue;
    if (change.op === 'insert') {
      deleteLineIds.push(change.rowId);
      continue;
    }
    const before = change.before ?? {};
    if (change.op === 'delete') {
      insertLines.push({
        id: change.rowId,
        variantId: before.variant_id,
        itemName: before.item_name,
        sku: before.sku ?? null,
        quantity: before.quantity,
        unitPrice: Number(before.unit_price),
        amount: Number(before.amount),
        position: before.position,
      });
      continue;
    }
    const line: Record<string, unknown> = { id: change.rowId };
    if ('variant_id' in before) line.variantId = before.variant_id;
    if ('item_name' in before) line.itemName = before.item_name;
    if ('sku' in before) line.sku = before.sku;
    if ('quantity' in before) line.quantity = before.quantity;
    if ('unit_price' in before) line.unitPrice = Number(before.unit_price);
    if ('amount' in before) line.amount = Number(before.amount);
    if ('position' in before) line.position = before.position;
    restoreLines.push(line);
  }
  return { orderId, snapshotId, deleteLineIds, insertLines, restoreLines };
}

const ORDER_HEADER_COLUMNS = `
  id, status, note, subtotal, total, revision,
  contact_id, channel, recipient_name, recipient_phone, address,
  discount, discount_value, discount_amount, shipping_fee,
  assignee_member_id, buyer`;

// ADR-026 §6.1: an edit is a patch on the header and the whole line list when
// any line changes; absent fields keep their value. Only rows that differ are
// written, so the journal shows one entry per touched row.
export const updateOrder = defineCommand<
  UpdateOrderInput,
  UpdateOrderOutput,
  DB
>({
  name: ordersCommandNames.updateOrder,
  permission: ordersPermissions.edit,
  input: updateOrderInput,
  output: updateOrderOutput,
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  audit: { input: ['orderId'], output: ['orderId', 'snapshotId'] },
  inverse: {
    kind: 'command',
    build: ({ input, output, changes }) => [
      {
        name: ordersCommandNames.restoreOrder,
        input: restoreInputFromChanges(
          input.orderId,
          output.snapshotId,
          changes,
        ),
      },
    ],
  },
  async handler(ctx: OrdersContext, input: UpdateOrderInput) {
    const locked = await sql<LockedOrder>`
      select ${sql.raw(ORDER_HEADER_COLUMNS)}
      from orders.sales_order
      where workspace_id = ${ctx.workspaceId} and id = ${input.orderId}
      for update`.execute(ctx.db);
    const order = locked.rows[0];
    if (!order) return ctx.reject(ordersRejections.notFound, ['orderId']);
    if (order.status !== 'new')
      return ctx.reject(ordersRejections.statusLocked, ['orderId']);

    const storedRows = (
      await sql<StoredLineRow>`
        select id, variant_id, item_name, sku, quantity, unit_price, amount, position
        from orders.order_line
        where workspace_id = ${ctx.workspaceId} and order_id = ${input.orderId}
        order by position, id`.execute(ctx.db)
    ).rows;
    const stored: StoredOrderLine[] = storedRows.map((row) => ({
      id: row.id,
      variant_id: row.variant_id,
      item_name: row.item_name,
      sku: row.sku,
      quantity: row.quantity,
      unit_price: money(row.unit_price),
    }));

    const oldSubtotal = money(order.subtotal);
    const oldDiscountAmount = money(order.discount_amount);
    const oldTotal = money(order.total);
    const oldDiscountValue = money(order.discount_value);
    const oldShippingFee = money(order.shipping_fee);

    const nextContactId =
      input.contactId === undefined ? order.contact_id : input.contactId;
    const nextRecipientName =
      input.recipientName === undefined
        ? order.recipient_name
        : input.recipientName;
    const nextRecipientPhone =
      input.recipientPhone === undefined
        ? order.recipient_phone
        : input.recipientPhone;
    const nextAddress =
      input.address === undefined ? order.address : input.address;
    const nextChannel =
      input.channel === undefined ? order.channel : input.channel;
    const nextDiscount =
      input.discount === undefined
        ? (order.discount as OrderDiscount | null)
        : input.discount;
    const nextDiscountValue =
      input.discountValue === undefined
        ? oldDiscountValue
        : (input.discountValue ?? 0);
    const nextShippingFee =
      input.shippingFee === undefined
        ? oldShippingFee
        : (input.shippingFee ?? 0);
    const nextAssignee =
      input.assigneeMemberId === undefined
        ? order.assignee_member_id
        : input.assigneeMemberId;

    if (nextContactId !== order.contact_id && nextContactId !== null)
      await assertContactExists(ctx, nextContactId);
    if (nextAssignee !== order.assignee_member_id && nextAssignee !== null)
      await assertAssigneeActive(ctx, nextAssignee);
    const nextBuyer = nextContactId ? null : 'walk_in';

    const noteChanged = input.note !== undefined && input.note !== order.note;
    const nextNote = input.note === undefined ? order.note : input.note;
    let nextSubtotal = oldSubtotal;
    let nextDiscountAmount: number;
    let nextTotal: number;
    let linesChanged = false;
    const now = ctx.now();

    if (input.lines !== undefined) {
      const planned = planLineChanges(
        storedRows.map((row) => row.id),
        input.lines,
        { input: ORDERS_LINES_INPUT, lineIdInput: 'lineId' },
      );
      if (!planned.ok)
        return ctx.reject(ordersRejections.lineInvalid, [planned.path]);
      const { plan } = planned;
      const variants = await resolveVariants(
        (name, value) => ctx.query(name, value),
        input.lines.map((line) => line.variantId),
      );
      const computed = computeOrder(
        {
          lines: input.lines,
          discount: nextDiscount,
          discountValue: nextDiscountValue,
          shippingFee: nextShippingFee,
        },
        variants,
        stored,
      );
      const issue = computed.issues[0];
      if (issue)
        return ctx.reject(issue.code, [issue.field], { field: issue.field });
      nextSubtotal = computed.subtotal;
      nextDiscountAmount = computed.discountAmount;
      nextTotal = computed.total;
      const storedById = new Map(storedRows.map((row) => [row.id, row]));

      for (const id of plan.remove) {
        await ctx.db
          .deleteFrom('orders.order_line')
          .where('workspace_id', '=', ctx.workspaceId)
          .where('order_id', '=', input.orderId)
          .where('id', '=', id)
          .execute();
        linesChanged = true;
      }
      for (const kept of plan.keep) {
        const old = storedById.get(kept.id);
        const line = computed.lines[kept.index];
        if (!old || !line) throw new Error('Order line missing');
        const patch: LinePatch = {};
        if (kept.line.variantId !== old.variant_id)
          patch.variant_id = kept.line.variantId;
        if ((line.itemName ?? '') !== old.item_name)
          patch.item_name = line.itemName ?? '';
        if (line.sku !== old.sku) patch.sku = line.sku;
        if (kept.line.quantity !== old.quantity)
          patch.quantity = kept.line.quantity;
        if (line.unitPrice !== money(old.unit_price))
          patch.unit_price = line.unitPrice;
        if (line.amount !== money(old.amount)) patch.amount = line.amount;
        if (kept.index !== old.position) patch.position = kept.index;
        if (!Object.keys(patch).length) continue;
        patch.updated_at = now;
        await ctx.db
          .updateTable('orders.order_line')
          .set(patch)
          .where('workspace_id', '=', ctx.workspaceId)
          .where('order_id', '=', input.orderId)
          .where('id', '=', kept.id)
          .execute();
        linesChanged = true;
      }
      for (const added of plan.insert) {
        const line = computed.lines[added.index];
        if (!line) throw new Error('Order line missing');
        await ctx.db
          .insertInto('orders.order_line')
          .values({
            workspace_id: ctx.workspaceId,
            id: ctx.newId(),
            order_id: input.orderId,
            variant_id: added.line.variantId,
            item_name: line.itemName ?? '',
            sku: line.sku,
            quantity: added.line.quantity,
            unit_price: line.unitPrice,
            amount: line.amount,
            position: added.index,
            created_at: now,
            updated_at: now,
          })
          .execute();
        linesChanged = true;
      }
    } else {
      const amounts = computeOrderAmounts(oldSubtotal, {
        discount: nextDiscount,
        discountValue: nextDiscountValue,
        shippingFee: nextShippingFee,
      });
      const issue = amounts.issues[0];
      if (issue)
        return ctx.reject(issue.code, [issue.field], { field: issue.field });
      nextDiscountAmount = amounts.discountAmount;
      nextTotal = amounts.total;
    }

    const headerChanged =
      nextContactId !== order.contact_id ||
      nextChannel !== order.channel ||
      nextRecipientName !== order.recipient_name ||
      nextRecipientPhone !== order.recipient_phone ||
      nextAddress !== order.address ||
      nextDiscount !== order.discount ||
      nextDiscountValue !== oldDiscountValue ||
      nextShippingFee !== oldShippingFee ||
      nextAssignee !== order.assignee_member_id ||
      nextBuyer !== order.buyer;
    const amountsChanged =
      nextSubtotal !== oldSubtotal ||
      nextDiscountAmount !== oldDiscountAmount ||
      nextTotal !== oldTotal;

    let snapshotId: string | null = null;
    if (noteChanged || headerChanged) {
      snapshotId = ctx.newId();
      await ctx.db
        .insertInto('orders.order_snapshot')
        .values({
          workspace_id: ctx.workspaceId,
          id: snapshotId,
          order_id: input.orderId,
          note: order.note,
          header: headerChanged,
          contact_id: headerChanged ? order.contact_id : null,
          channel: headerChanged ? order.channel : null,
          recipient_name: headerChanged ? order.recipient_name : null,
          recipient_phone: headerChanged ? order.recipient_phone : null,
          address: headerChanged ? order.address : null,
          discount: headerChanged ? order.discount : null,
          discount_value: headerChanged ? oldDiscountValue : null,
          discount_amount: headerChanged ? oldDiscountAmount : null,
          shipping_fee: headerChanged ? oldShippingFee : null,
          assignee_member_id: headerChanged ? order.assignee_member_id : null,
          buyer: headerChanged ? order.buyer : null,
          created_at: now,
        })
        .execute();
    }
    if (noteChanged || headerChanged || linesChanged || amountsChanged)
      await ctx.db
        .updateTable('orders.sales_order')
        .set({
          ...(noteChanged ? { note: nextNote } : {}),
          ...(nextContactId !== order.contact_id
            ? { contact_id: nextContactId }
            : {}),
          ...(nextChannel !== order.channel ? { channel: nextChannel } : {}),
          ...(nextRecipientName !== order.recipient_name
            ? { recipient_name: nextRecipientName }
            : {}),
          ...(nextRecipientPhone !== order.recipient_phone
            ? { recipient_phone: nextRecipientPhone }
            : {}),
          ...(nextAddress !== order.address ? { address: nextAddress } : {}),
          ...(nextDiscount !== order.discount
            ? { discount: nextDiscount }
            : {}),
          ...(nextDiscountValue !== oldDiscountValue
            ? { discount_value: nextDiscountValue }
            : {}),
          ...(nextDiscountAmount !== oldDiscountAmount
            ? { discount_amount: nextDiscountAmount }
            : {}),
          ...(nextShippingFee !== oldShippingFee
            ? { shipping_fee: nextShippingFee }
            : {}),
          ...(nextAssignee !== order.assignee_member_id
            ? { assignee_member_id: nextAssignee }
            : {}),
          ...(nextBuyer !== order.buyer ? { buyer: nextBuyer } : {}),
          ...(nextSubtotal !== oldSubtotal ? { subtotal: nextSubtotal } : {}),
          ...(nextTotal !== oldTotal ? { total: nextTotal } : {}),
          revision: order.revision + 1,
          updated_at: now,
        })
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', '=', input.orderId)
        .execute();
    return { orderId: input.orderId, snapshotId };
  },
});

// ADR-026 §3.3: undo of an edit. Internal, only reachable from an undo batch;
// derived totals are recalculated from the restored lines, never copied from
// the journal, and the note is read from the snapshot table.
export const restoreOrder = defineCommand<
  RestoreOrderInput,
  RestoreOrderOutput,
  DB
>({
  name: ordersCommandNames.restoreOrder,
  permission: ordersPermissions.edit,
  input: restoreOrderInput,
  output: restoreOrderOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  audit: { input: ['orderId', 'snapshotId'], output: ['orderId'] },
  inverse: { kind: 'none', reason: 'orders.restore_order' },
  async handler(ctx: OrdersContext, input: RestoreOrderInput) {
    const locked = await sql<LockedOrder>`
      select ${sql.raw(ORDER_HEADER_COLUMNS)}
      from orders.sales_order
      where workspace_id = ${ctx.workspaceId} and id = ${input.orderId}
      for update`.execute(ctx.db);
    const current = locked.rows[0];
    if (!current) return ctx.reject(ordersRejections.notFound, ['orderId']);

    let note: string | null | undefined;
    let savedHeader: {
      contact_id: string | null;
      channel: string | null;
      recipient_name: string | null;
      recipient_phone: string | null;
      address: string | null;
      discount: string | null;
      discount_value: string | number | null;
      shipping_fee: string | number | null;
      assignee_member_id: string | null;
      buyer: string | null;
    } | null = null;
    if (input.snapshotId !== null) {
      const saved = await ctx.db
        .selectFrom('orders.order_snapshot')
        .select([
          'note',
          'header',
          'contact_id',
          'channel',
          'recipient_name',
          'recipient_phone',
          'address',
          'discount',
          'discount_value',
          'shipping_fee',
          'assignee_member_id',
          'buyer',
        ])
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', '=', input.snapshotId)
        .where('order_id', '=', input.orderId)
        .executeTakeFirst();
      if (!saved) return ctx.reject(ordersRejections.notFound, ['snapshotId']);
      note = saved.note;
      if (saved.header) savedHeader = saved;
    }

    const now = ctx.now();
    if (input.deleteLineIds.length)
      await ctx.db
        .deleteFrom('orders.order_line')
        .where('workspace_id', '=', ctx.workspaceId)
        .where('order_id', '=', input.orderId)
        .where('id', 'in', input.deleteLineIds)
        .execute();
    if (input.insertLines.length)
      await ctx.db
        .insertInto('orders.order_line')
        .values(
          input.insertLines.map((line) => ({
            workspace_id: ctx.workspaceId,
            id: line.id,
            order_id: input.orderId,
            variant_id: line.variantId,
            item_name: line.itemName,
            sku: line.sku,
            quantity: line.quantity,
            unit_price: line.unitPrice,
            amount: line.amount,
            position: line.position,
            created_at: now,
            updated_at: now,
          })),
        )
        .execute();
    for (const line of input.restoreLines) {
      const patch: LinePatch = {};
      if (line.variantId !== undefined) patch.variant_id = line.variantId;
      if (line.itemName !== undefined) patch.item_name = line.itemName;
      if (line.sku !== undefined) patch.sku = line.sku;
      if (line.quantity !== undefined) patch.quantity = line.quantity;
      if (line.unitPrice !== undefined) patch.unit_price = line.unitPrice;
      if (line.amount !== undefined) patch.amount = line.amount;
      if (line.position !== undefined) patch.position = line.position;
      if (!Object.keys(patch).length) continue;
      patch.updated_at = now;
      await ctx.db
        .updateTable('orders.order_line')
        .set(patch)
        .where('workspace_id', '=', ctx.workspaceId)
        .where('order_id', '=', input.orderId)
        .where('id', '=', line.id)
        .execute();
    }

    const totals = await sql<{ subtotal: string | number }>`
      select coalesce(sum(amount), 0) as subtotal
      from orders.order_line
      where workspace_id = ${ctx.workspaceId} and order_id = ${input.orderId}`.execute(
      ctx.db,
    );
    const subtotal = money(totals.rows[0]?.subtotal ?? 0);
    const discount = (
      savedHeader ? savedHeader.discount : current.discount
    ) as OrderDiscount | null;
    const discountValue =
      savedHeader && savedHeader.discount_value !== null
        ? money(savedHeader.discount_value)
        : savedHeader
          ? 0
          : money(current.discount_value);
    const shippingFee =
      savedHeader && savedHeader.shipping_fee !== null
        ? money(savedHeader.shipping_fee)
        : savedHeader
          ? 0
          : money(current.shipping_fee);
    const amounts = computeOrderAmounts(subtotal, {
      discount,
      discountValue,
      shippingFee,
    });
    const issue = amounts.issues[0];
    if (issue)
      return ctx.reject(issue.code, [issue.field], { field: issue.field });
    await ctx.db
      .updateTable('orders.sales_order')
      .set({
        subtotal,
        discount_amount: amounts.discountAmount,
        total: amounts.total,
        ...(note !== undefined ? { note } : {}),
        ...(savedHeader
          ? {
              contact_id: savedHeader.contact_id,
              channel: savedHeader.channel,
              recipient_name: savedHeader.recipient_name,
              recipient_phone: savedHeader.recipient_phone,
              address: savedHeader.address,
              discount: savedHeader.discount,
              discount_value: discountValue,
              shipping_fee: shippingFee,
              assignee_member_id: savedHeader.assignee_member_id,
              buyer: savedHeader.buyer,
            }
          : {}),
        revision: current.revision + 1,
        updated_at: now,
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.orderId)
      .execute();
    return { orderId: input.orderId };
  },
});

// ADR-026 §3.3: undoing the creation removes the document and its note
// snapshots; the issued number stays unused. Redo is not offered in this story.
export const revertOrderCreation = defineCommand<
  RevertOrderCreationInput,
  RevertOrderCreationOutput,
  DB
>({
  name: ordersCommandNames.revertOrderCreation,
  permission: ordersPermissions.edit,
  input: revertOrderCreationInput,
  output: revertOrderCreationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [],
  audit: { input: ['orderId'], output: ['orderId'] },
  inverse: { kind: 'none', reason: 'orders.revert_order_creation' },
  async handler(ctx: OrdersContext, input: RevertOrderCreationInput) {
    const locked = await sql<{ id: string }>`
      select id from orders.sales_order
      where workspace_id = ${ctx.workspaceId} and id = ${input.orderId}
      for update`.execute(ctx.db);
    if (!locked.rows.length)
      return ctx.reject(ordersRejections.notFound, ['orderId']);
    await ctx.db
      .deleteFrom('orders.order_snapshot')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('order_id', '=', input.orderId)
      .execute();
    await ctx.db
      .deleteFrom('orders.order_line')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('order_id', '=', input.orderId)
      .execute();
    await ctx.db
      .deleteFrom('orders.sales_order')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.orderId)
      .execute();
    // K01-S07 AC9 (ADR-026 §3.4): remove the contact created with this order
    // only after the order is gone; contacts.contact_in_use rejects the whole
    // undo if another order still points at it, keeping both sides intact.
    if (input.createdContactId)
      await ctx.execute({
        name: contactsCommandNames.revertCreation,
        input: { contactId: input.createdContactId },
      });
    return { orderId: input.orderId };
  },
});
