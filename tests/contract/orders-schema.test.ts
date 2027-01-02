// K01-S06-T04: orders admin screens (list, detail, forms with lines and item
// picker), contract metadata and approved copy (ADR-019, ADR-026 §6, §6.8).
import { describe, expect, it } from 'vitest';
import { salesKit } from '../../packages/kits/sales/manifest.js';
import { formCopyProblems } from '../../packages/platform/i18n/form-copy.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import {
  adminContract,
  snapshotModule,
} from '../../packages/platform/registry/snapshot.js';
import { vi } from '../../packages/platform/i18n/vi.js';
import {
  createProductRegistry,
  productModules,
} from '../../apps/api/src/composition.js';
import { validateModuleManifest } from '../../packages/sdk/src/module.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { ordersManifest } from '../../packages/modules/orders/src/manifest.js';
import { ordersPermissions } from '../../packages/modules/orders/src/contract.js';

const staff = {
  kind: 'user' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'staff' as const,
  permissions: new Set(salesKit.roles.staff),
};

const picker = {
  input: 'variantId',
  quantityInput: 'quantity',
  query: 'orders.pick_variants',
  columns: [
    { field: 'sku', kind: 'code' },
    { field: 'price', kind: 'money' },
    {
      field: 'available',
      kind: 'int',
      labelKey: 'inventory.available_short',
    },
  ],
  status: {
    field: 'stock',
    values: {
      low: { key: 'inventory.low', tone: 'warning' },
      out: { key: 'inventory.out', tone: 'danger' },
    },
  },
  keys: {
    title: 'orders.pick_items',
    hint: 'orders.pick_none',
    picked: 'orders.picked',
    submit: 'orders.pick_submit',
    empty: 'catalog.empty',
    emptyBody: 'catalog.empty_body',
  },
};

describe('orders manifest (K01-S06-T04)', () => {
  it('passes the validator and registry with its catalog, contacts and inventory dependencies', () => {
    const tableReferences = new Set(
      productModules.flatMap((module) =>
        Object.keys(module.tables).map((table) => `${module.id}.${table}`),
      ),
    );
    expect(validateModuleManifest(ordersManifest, { tableReferences })).toEqual(
      ordersManifest,
    );
    const registry = createProductRegistry();
    expect(registry.get('orders', '1.1.0')).toEqual(ordersManifest);
    expect(ordersManifest.dependsOn).toEqual({
      catalog: '^1.3.0',
      contacts: '^1.10.0',
      inventory: '^1.0.0',
    });
    expect(
      ordersManifest.permissions.map((permission) => permission.key),
    ).toEqual([ordersPermissions.view, ordersPermissions.edit]);
    expect(ordersManifest.configDefaults).toEqual({ codePrefix: 'DH' });
    expect(ordersManifest.admin.icon).toBe('receipt');
  });

  it('carries the form picker, doneKey and availableWhen in the contract', () => {
    const snapshot = snapshotModule(ordersManifest);
    expect(snapshot.contractHash).toMatch(/^[0-9a-f]{64}$/);
    const admin = adminContract(snapshot.manifest);
    expect(admin.icon).toBe('receipt');
    expect(admin.forms).toHaveLength(2);
    const forms = admin.forms as unknown as Record<string, unknown>[];
    const create = forms.find((form) => form.command === 'orders.create_order');
    expect(create).toMatchObject({
      entity: 'orders.sales_order',
      command: 'orders.create_order',
      fields: ['note'],
      mode: 'create',
      bindings: { note: 'note' },
      idOutput: 'orderId',
      labelKey: 'orders.create',
      doneKey: 'orders.done.created',
      quote: 'orders.quote_order',
      lines: {
        input: 'lines',
        entity: 'orders.order_line',
        parentColumn: 'order_id',
        query: 'orders.list_lines',
        lineIdInput: 'lineId',
        fields: ['variantId', 'quantity', 'unitPrice'],
        bindings: {
          variantId: 'variant_id',
          quantity: 'quantity',
          unitPrice: 'unit_price',
        },
        min: 1,
        max: 100,
        picker,
      },
    });
    const edit = forms.find((form) => form.command === 'orders.update_order');
    expect(edit).toMatchObject({
      entity: 'orders.sales_order',
      query: 'orders.search_orders',
      fields: ['note'],
      mode: 'edit',
      idInput: 'orderId',
      idOutput: 'orderId',
      labelKey: 'orders.cmd.edit',
      doneKey: 'orders.done.saved',
      quote: 'orders.quote_order',
      availableWhen: { field: 'status', in: ['new'] },
      lines: { picker },
    });
  });

  it('has clean form copy against the approved copy/vi.md', () => {
    const copy = vi as Readonly<Record<string, string>>;
    expect(formCopyProblems(ordersManifest, copy)).toEqual([]);
  });

  it('shows the staff the order screens without any cost column', () => {
    const schema = workspaceSchemaOutput.parse(
      workspaceSchema([ordersManifest], staff),
    );
    const module = schema.modules.find((entry) => entry.id === 'orders');
    expect(
      module?.views.map(
        (view) => `${view.entity}:${view.kind}:${view.formMode ?? ''}`,
      ),
    ).toEqual([
      'orders.sales_order:list:',
      'orders.sales_order:detail:',
      'orders.order_line:list:',
      'orders.order_line:detail:',
      'orders.sales_order:form:create',
      'orders.sales_order:form:edit',
    ]);
    const create = module?.views.find((view) => view.formMode === 'create');
    expect(create?.form).toMatchObject({
      doneKey: 'orders.done.created',
      labelKey: 'orders.create',
      idOutput: 'orderId',
      lines: {
        input: 'lines',
        entity: 'orders.order_line',
        min: 1,
        max: 100,
        picker,
      },
    });
    const edit = module?.views.find((view) => view.formMode === 'edit');
    expect(edit?.form).toMatchObject({
      doneKey: 'orders.done.saved',
      labelKey: 'orders.cmd.edit',
      idInput: 'orderId',
      availableWhen: { field: 'status', in: ['new'] },
    });
    expect(JSON.stringify(module)).not.toMatch(/cost/i);
    // A viewer without edit sees the list and detail screens only.
    const viewer = {
      ...staff,
      permissions: new Set([ordersPermissions.view]),
    };
    const readOnly = workspaceSchemaOutput.parse(
      workspaceSchema([ordersManifest], viewer),
    );
    expect(
      readOnly.modules
        .find((entry) => entry.id === 'orders')
        ?.views.map((view) => view.kind),
    ).toEqual(['list', 'detail', 'list', 'detail']);
  });
});
