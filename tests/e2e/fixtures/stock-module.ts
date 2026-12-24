// K01-P1: a neutral module with money, whole-number, Có/Không and a derived
// column (ADR-026 §7), added only through this test composition point. The
// admin receives metadata projected by the real platform from this manifest;
// the e2e fakes only the HTTP data plane. Filters and sorts on Postgres are
// covered by tests/contract/collection-number-kinds.test.ts.
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
} from '../../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';

const values = {
  name: z.string().trim().min(1).max(200),
  price: z.number().int().min(0),
  stock: z.number().int().min(0).nullable().optional(),
  tracked: z.boolean().optional(),
};
const unused = () => Promise.reject(new Error('Served by the e2e HTTP fake'));
const write = {
  permission: 'stock_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const createItem = defineCommand({
  ...write,
  name: 'stock_sample.create_item',
  input: z.strictObject(values),
  output: z.object({ itemId: z.uuid() }),
  inverse: { kind: 'command', build: () => [] },
  handler: unused,
});
const updateItem = defineCommand({
  ...write,
  name: 'stock_sample.update_item',
  input: z.strictObject({
    itemId: z.uuid(),
    ...values,
    name: values.name.optional(),
    price: values.price.optional(),
  }),
  output: z.object({ itemId: z.uuid() }),
  inverse: { kind: 'command', build: () => [] },
  handler: unused,
});
const listItems = defineCollectionQuery({
  name: 'stock_sample.items',
  entity: 'stock_sample.item',
  permission: 'stock_sample.view',
  fields: ['name', 'price', 'stock', 'tracked', 'available'],
  filters: ['price', 'stock', 'tracked', 'available'],
  sorts: ['name', 'price', 'stock', 'available'],
  defaultSort: { field: 'name', dir: 'asc' },
});
const bindings = {
  name: 'name',
  price: 'price',
  stock: 'stock',
  tracked: 'tracked',
};
const base = {
  entity: 'stock_sample.item',
  permission: 'stock_sample.view',
} as const;
const view = { ...base, query: 'stock_sample.items' } as const;
export const stockModule = defineModule({
  id: 'stock_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.retail.products',
  dependsOn: {},
  permissions: [
    { key: 'stock_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'stock_sample.edit', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    item: {
      labelKey: 'admin.demo.retail.products',
      titleField: 'name',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        name: { kind: 'text', labelKey: 'admin.demo.retail.products.name' },
        price: {
          kind: 'money',
          labelKey: 'admin.demo.retail.products.price',
        },
        stock: { kind: 'int', labelKey: 'admin.demo.retail.products.stock' },
        tracked: {
          kind: 'bool',
          labelKey: 'admin.demo.retail.products.selling',
        },
        available: {
          kind: 'int',
          labelKey: 'inventory.field.available',
          derived: true,
        },
      },
    },
  },
  commands: [createItem, updateItem],
  queries: [listItems],
  events: [],
  migrations: './migrations',
  admin: {
    views: [
      {
        ...view,
        kind: 'list',
        columns: ['name', 'price', 'stock', 'tracked', 'available'],
        filters: ['price', 'stock', 'tracked', 'available'],
      },
      {
        ...view,
        kind: 'detail',
        columns: ['name', 'price', 'stock', 'tracked', 'available'],
      },
      {
        ...base,
        kind: 'form',
        command: 'stock_sample.create_item',
        fields: Object.keys(bindings),
        form: { mode: 'create', bindings, idOutput: 'itemId' },
      },
      {
        ...view,
        kind: 'form',
        command: 'stock_sample.update_item',
        fields: Object.keys(bindings),
        form: {
          mode: 'edit',
          bindings,
          idInput: 'itemId',
          idOutput: 'itemId',
        },
      },
    ],
  },
});
/** The test composition point: platform modules plus the stock fixture. */
export const stockRegistry = createModuleRegistry([
  ...platformModules,
  stockModule,
]);
