import { sql } from 'kysely';
import { z } from 'zod';
import { CommandError, defineCommand, defineModule, defineQuery } from '@kitbase/platform';

const money = z.number().int().min(0).describe('Số tiền VND, số nguyên');

export interface Product {
  id: string;
  sku: string | null;
  name: string;
  category: string | null;
  price: number;
  compare_at_price: number | null;
  stock: number;
  status: 'active' | 'hidden';
  description: string | null;
  image: string | null;
}

const createProduct = defineCommand({
  name: 'catalog.create_product',
  title: 'Thêm sản phẩm',
  description: 'Thêm một sản phẩm mới.',
  input: z.object({
    name: z.string().min(1),
    price: money,
    category: z.string().optional(),
    sku: z.string().optional(),
    stock: z.number().int().min(0).default(0),
    description: z.string().optional(),
    image: z.string().optional(),
  }),
  async handler(ctx, i) {
    const id = ctx.newId();
    await ctx.tx
      .insertInto('product')
      .values({ id, workspace_id: ctx.workspaceId, name: i.name, price: i.price, category: i.category, sku: i.sku, stock: i.stock, description: i.description, image: i.image })
      .execute();
    return { id };
  },
});

const updateProduct = defineCommand({
  name: 'catalog.update_product',
  title: 'Sửa sản phẩm',
  description: 'Sửa thông tin một sản phẩm (tên, giá, giá gốc, nhóm, tồn kho, ẩn/hiện, mô tả).',
  input: z.object({
    productId: z.uuid(),
    patch: z
      .object({
        name: z.string().min(1),
        price: money,
        compare_at_price: money.nullable(),
        category: z.string().nullable(),
        stock: z.number().int().min(0),
        status: z.enum(['active', 'hidden']),
        description: z.string().nullable(),
        image: z.string().nullable(),
      })
      .partial(),
  }),
  async handler(ctx, i) {
    const r = await ctx.tx
      .updateTable('product')
      .set({ ...i.patch, updated_at: sql`now()` })
      .where('id', '=', i.productId)
      .executeTakeFirst();
    if (!r.numUpdatedRows) throw new CommandError('not_found', 'Không tìm thấy sản phẩm');
    return { id: i.productId };
  },
});

const adjustPrices = defineCommand({
  name: 'catalog.adjust_prices',
  title: 'Đổi giá hàng loạt',
  description:
    'Tăng/giảm giá theo phần trăm cho một nhóm hàng hoặc danh sách sản phẩm. percent âm là giảm giá. Khi giảm, giá cũ được giữ làm giá gốc để website hiện giá gạch. Làm tròn tới roundTo đồng.',
  input: z
    .object({
      percent: z.number().min(-90).max(500),
      category: z.string().optional(),
      productIds: z.array(z.uuid()).optional(),
      roundTo: z.number().int().positive().default(1000),
    })
    .refine((i) => i.category || i.productIds?.length, 'Cần category hoặc productIds'),
  async handler(ctx, i) {
    let q = ctx.tx.selectFrom('product').select(['id', 'price', 'compare_at_price']).where('status', '=', 'active');
    if (i.category) q = q.where(sql`lower(category)`, '=', i.category.toLowerCase());
    if (i.productIds?.length) q = q.where('id', 'in', i.productIds);
    const rows = await q.execute();
    if (!rows.length) throw new CommandError('not_found', 'Không có sản phẩm nào khớp');
    for (const p of rows) {
      const price = Math.max(0, Math.round((p.price * (1 + i.percent / 100)) / i.roundTo) * i.roundTo);
      const compareAt = i.percent < 0 ? (p.compare_at_price ?? p.price) : null;
      await ctx.tx.updateTable('product').set({ price, compare_at_price: compareAt, updated_at: sql`now()` }).where('id', '=', p.id).execute();
    }
    return { count: rows.length };
  },
});

const adjustStock = defineCommand({
  name: 'catalog.adjust_stock',
  title: 'Điều chỉnh tồn kho',
  description: 'Cộng/trừ tồn kho một sản phẩm. delta âm là trừ.',
  input: z.object({ productId: z.uuid(), delta: z.number().int() }),
  async handler(ctx, i) {
    const r = await ctx.tx
      .updateTable('product')
      .set({ stock: sql`stock + ${i.delta}`, updated_at: sql`now()` })
      .where('id', '=', i.productId)
      .returning(['stock', 'name'])
      .executeTakeFirst();
    if (!r) throw new CommandError('not_found', 'Không tìm thấy sản phẩm');
    if (r.stock < 0) throw new CommandError('out_of_stock', `${r.name} không đủ hàng`);
    return { stock: r.stock };
  },
});

const listProducts = defineQuery({
  name: 'catalog.list_products',
  description: 'Danh sách sản phẩm, lọc theo từ khoá (tên/SKU) hoặc nhóm hàng.',
  input: z.object({ search: z.string().optional(), category: z.string().optional(), includeHidden: z.boolean().default(true) }),
  async handler(tx, i) {
    let q = tx.selectFrom('product').selectAll().orderBy('category').orderBy('name');
    if (i.search) {
      const s = `%${i.search.toLowerCase()}%`;
      q = q.where((eb) => eb.or([eb(sql`lower(name)`, 'like', s), eb(sql`lower(sku)`, 'like', s)]));
    }
    if (i.category) q = q.where(sql`lower(category)`, '=', i.category.toLowerCase());
    if (!i.includeHidden) q = q.where('status', '=', 'active');
    return (await q.execute()) as Product[];
  },
});

const getProduct = defineQuery({
  name: 'catalog.get_product',
  description: 'Chi tiết một sản phẩm theo id.',
  input: z.object({ id: z.uuid() }),
  async handler(tx, i) {
    return ((await tx.selectFrom('product').selectAll().where('id', '=', i.id).executeTakeFirst()) ?? null) as Product | null;
  },
});

export const catalogModule = defineModule({
  id: 'catalog',
  title: 'Sản phẩm',
  migrationsDir: new URL('../migrations', import.meta.url).pathname,
  commands: [createProduct, updateProduct, adjustPrices, adjustStock],
  queries: [listProducts, getProduct],
});
