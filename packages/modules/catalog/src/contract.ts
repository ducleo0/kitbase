// Public contract of the catalog module: names and schemas only (ADR-005 §6).
import { z } from 'zod';
import {
  characterCount,
  CODE_MAX,
  MONEY_MAX,
  NAME_MAX,
  normalizeCode,
  normalizeText,
  productStatuses,
} from './fields.js';
import {
  duplicateIndex,
  OPTIONS_MAX,
  optionKey,
  VARIANTS_MAX,
  variantTotal,
} from './options.js';

export const catalogPermissions = {
  view: 'catalog.view_products',
  // ADR-026 §1: cost is read only through queries guarded by this key.
  viewCost: 'catalog.view_cost',
  edit: 'catalog.edit_products',
} as const;

export const catalogCommandNames = {
  createCategory: 'catalog.create_category',
  updateCategory: 'catalog.update_category',
  restoreCategory: 'catalog.restore_category',
  revertCategoryCreation: 'catalog.revert_category_creation',
  createProduct: 'catalog.create_product',
  updateProduct: 'catalog.update_product',
  restoreProduct: 'catalog.restore_product',
  revertProductCreation: 'catalog.revert_product_creation',
  setProductOptions: 'catalog.set_product_options',
  restoreProductOptions: 'catalog.restore_product_options',
  updateVariant: 'catalog.update_variant',
  removeVariant: 'catalog.remove_variant',
  restoreVariant: 'catalog.restore_variant',
} as const;

export const catalogQueryNames = {
  searchProducts: 'catalog.search_products',
  searchProductsWithCost: 'catalog.search_products_with_cost',
  searchCategories: 'catalog.search_categories',
  searchVariants: 'catalog.search_variants',
  searchVariantsWithCost: 'catalog.search_variants_with_cost',
  getProductOptions: 'catalog.get_product_options',
  quoteProductOptions: 'catalog.quote_product_options',
  resolveVariants: 'catalog.resolve_variants',
  pickVariants: 'catalog.pick_variants',
} as const;

export const catalogEventNames = {
  categoryCreated: 'catalog.category_created',
  categoryUpdated: 'catalog.category_updated',
  categoryRemoved: 'catalog.category_removed',
  productCreated: 'catalog.product_created',
  productUpdated: 'catalog.product_updated',
  productRemoved: 'catalog.product_removed',
  variantCreated: 'catalog.variant_created',
  variantUpdated: 'catalog.variant_updated',
  variantRemoved: 'catalog.variant_removed',
  variantTrackingChanged: 'catalog.variant_tracking_changed',
} as const;

export const catalogRejections = {
  categoryTaken: 'catalog.category_taken',
  categoryNotFound: 'catalog.category_not_found',
  categoryInUse: 'catalog.category_in_use',
  skuTaken: 'catalog.sku_taken',
  barcodeTaken: 'catalog.barcode_taken',
  productNotFound: 'catalog.product_not_found',
  productInUse: 'catalog.product_in_use',
  snapshotNotFound: 'catalog.snapshot_not_found',
  variantNotFound: 'catalog.variant_not_found',
  // The copy key itself (copy/vi.md): a variant with orders, receipts or
  // stock rows is not removed; the owner sets it to stopped instead (AC4).
  variantInUse: 'catalog.variant.in_use',
  lastVariant: 'catalog.last_variant',
} as const;

export const categoryAggregateType = 'category';
export const productAggregateType = 'product';

// Every schema transforms through a pipe so that JSON Schema (io: input) still
// describes the accepted wire format for the contract hash.
const productName = z
  .string()
  .transform(normalizeText)
  .refine((value) => value.length > 0, 'catalog.name_required')
  .refine(
    (value) => characterCount(value) <= NAME_MAX,
    'catalog.name_too_long',
  );

const categoryName = z
  .string()
  .transform(normalizeText)
  .refine((value) => value.length > 0, 'catalog.category_required')
  .refine(
    (value) => characterCount(value) <= NAME_MAX,
    'catalog.category_too_long',
  );

// A missing or empty price says "enter the price"; a fraction or a value past
// a safe integer is not whole đồng and gets the form's number sentence.
const price = z
  .number({
    error: (issue) =>
      issue.input === undefined || issue.input === null
        ? 'catalog.price_required'
        : undefined,
  })
  .int()
  .min(0, 'catalog.price_negative')
  .max(MONEY_MAX);

const cost = z.number().int().min(0, 'catalog.cost_negative').max(MONEY_MAX);

const code = z
  .string()
  .max(CODE_MAX)
  .transform(normalizeCode)
  .nullable()
  .transform((value) => value ?? null);

const status = z.enum(productStatuses);

export const createCategoryInput = z.strictObject({ name: categoryName });
export type CreateCategoryInput = z.output<typeof createCategoryInput>;
export const createCategoryOutput = z.strictObject({ categoryId: z.uuid() });
export type CreateCategoryOutput = z.output<typeof createCategoryOutput>;

// Edit forms send only changed inputs (ADR-019 §3); a rename needs the name.
export const updateCategoryInput = z
  .strictObject({ categoryId: z.uuid(), name: categoryName.optional() })
  .refine((input) => input.name !== undefined, {
    message: 'catalog.nothing_to_update',
  });
export type UpdateCategoryInput = z.output<typeof updateCategoryInput>;
// The previous name is not personal data; undo restores it from the journal.
export const updateCategoryOutput = z.strictObject({
  categoryId: z.uuid(),
  previousName: z.string(),
  createdAt: z.iso.datetime(),
});
export type UpdateCategoryOutput = z.output<typeof updateCategoryOutput>;

export const restoreCategoryInput = z.strictObject({
  categoryId: z.uuid(),
  name: categoryName,
  createdAt: z.iso.datetime(),
});
export type RestoreCategoryInput = z.output<typeof restoreCategoryInput>;
export const restoreCategoryOutput = z.strictObject({
  categoryId: z.uuid(),
  previousName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  recreated: z.boolean(),
});
export type RestoreCategoryOutput = z.output<typeof restoreCategoryOutput>;

export const revertCategoryCreationInput = z.strictObject({
  categoryId: z.uuid(),
});
export type RevertCategoryCreationInput = z.output<
  typeof revertCategoryCreationInput
>;
export const revertCategoryCreationOutput = z.strictObject({
  categoryId: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
});
export type RevertCategoryCreationOutput = z.output<
  typeof revertCategoryCreationOutput
>;

export const createProductInput = z.strictObject({
  name: productName,
  categoryId: z
    .uuid()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  price,
  cost: cost
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  sku: code.optional().transform((value) => value ?? null),
  barcode: code.optional().transform((value) => value ?? null),
  // Brief K01 §3: stock is tracked by default; selling when out is off (Q3).
  trackStock: z
    .boolean()
    .optional()
    .transform((value) => value ?? true),
  allowBackorder: z
    .boolean()
    .optional()
    .transform((value) => value ?? false),
});
export type CreateProductInput = z.output<typeof createProductInput>;
export const createProductOutput = z.strictObject({
  productId: z.uuid(),
  variantId: z.uuid(),
});
export type CreateProductOutput = z.output<typeof createProductOutput>;

const updatable = [
  'name',
  'categoryId',
  'status',
  'price',
  'cost',
  'sku',
  'barcode',
  'trackStock',
  'allowBackorder',
] as const;
export const updateProductInput = z
  .strictObject({
    productId: z.uuid(),
    name: productName.optional(),
    categoryId: z.uuid().nullable().optional(),
    status: status.optional(),
    price: price.optional(),
    cost: cost.nullable().optional(),
    sku: code.optional(),
    barcode: code.optional(),
    trackStock: z.boolean().optional(),
    allowBackorder: z.boolean().optional(),
  })
  .refine((input) => updatable.some((field) => input[field] !== undefined), {
    message: 'catalog.nothing_to_update',
  });
export type UpdateProductInput = z.output<typeof updateProductInput>;
export const updateProductOutput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
});
export type UpdateProductOutput = z.output<typeof updateProductOutput>;

// Internal undo-only operations. Their inputs carry identifiers, never values.
export const restoreProductInput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RestoreProductInput = z.output<typeof restoreProductInput>;
export const restoreProductOutput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid().nullable(),
  recreated: z.boolean(),
});
export type RestoreProductOutput = z.output<typeof restoreProductOutput>;
export const revertProductCreationInput = z.strictObject({
  productId: z.uuid(),
});
export type RevertProductCreationInput = z.output<
  typeof revertProductCreationInput
>;
export const revertProductCreationOutput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RevertProductCreationOutput = z.output<
  typeof revertProductCreationOutput
>;

// K01-S02: options and variants.
const optionName = z
  .string()
  .transform(normalizeText)
  .refine((value) => value.length > 0, 'catalog.option_name')
  .refine(
    (value) => characterCount(value) <= NAME_MAX,
    'catalog.option_name_too_long',
  );
const optionValue = z
  .string()
  .transform(normalizeText)
  .refine((value) => value.length > 0, 'catalog.values_required')
  .refine(
    (value) => characterCount(value) <= NAME_MAX,
    'catalog.value_too_long',
  );
const productOption = z.strictObject({
  name: optionName,
  values: z.array(optionValue).min(1, 'catalog.values_required'),
});
export const setProductOptionsInput = z.strictObject({
  productId: z.uuid(),
  // The whole list of options after the change; empty = one hidden variant.
  options: z
    .array(productOption)
    .max(OPTIONS_MAX, 'catalog.option_third')
    .superRefine((options, ctx) => {
      const names = new Set<string>();
      options.forEach((option, index) => {
        const key = optionKey(option.name);
        if (names.has(key))
          ctx.addIssue({
            code: 'custom',
            path: [index, 'name'],
            message: 'catalog.option_dup',
          });
        names.add(key);
        // The second of two equal values (AC5).
        const repeated = duplicateIndex(option.values);
        if (repeated >= 0)
          ctx.addIssue({
            code: 'custom',
            path: [index, 'values', repeated],
            message: 'catalog.value_dup',
          });
      });
      // Relative to the array: the issue lands on `options` itself.
      if (variantTotal(options) > VARIANTS_MAX)
        ctx.addIssue({
          code: 'custom',
          path: [],
          message: 'catalog.variants_max',
        });
    }),
});
export type SetProductOptionsInput = z.output<typeof setProductOptionsInput>;
export const setProductOptionsOutput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
  // Variants after the change, in position order.
  variantIds: z.array(z.uuid()),
});
export type SetProductOptionsOutput = z.output<typeof setProductOptionsOutput>;

/**
 * ADR-026 §6.7: the options of a product as `set_product_options` takes them,
 * the first data of the Thuộc tính form and an agent read.
 */
export const getProductOptionsInput = z.strictObject({ productId: z.uuid() });
export type GetProductOptionsInput = z.output<typeof getProductOptionsInput>;
export const getProductOptionsOutput = z.strictObject({
  options: z.array(
    z.strictObject({ name: z.string(), values: z.array(z.string()) }),
  ),
});
export type GetProductOptionsOutput = z.output<typeof getProductOptionsOutput>;

/**
 * ADR-026 §6.2, §6.7: the preview of `set_product_options`. Same shape as the
 * command input, without its checks: what the command would refuse comes
 * back in `issues` so a form being typed still gets its sentence.
 */
const QUOTE_TEXT_MAX = 1000;
export const quoteProductOptionsInput = z.strictObject({
  productId: z.uuid(),
  options: z
    .array(
      z.strictObject({
        name: z.string().max(QUOTE_TEXT_MAX),
        values: z.array(z.string().max(QUOTE_TEXT_MAX)).max(QUOTE_TEXT_MAX),
      }),
    )
    .max(10),
});
export type QuoteProductOptionsInput = z.output<
  typeof quoteProductOptionsInput
>;
export const quoteProductOptionsOutput = z.strictObject({
  // No header or line column: the form only shows sentences.
  values: z.strictObject({}),
  lines: z.array(z.strictObject({ values: z.strictObject({}) })),
  issues: z.array(z.strictObject({ code: z.string(), field: z.string() })),
  notices: z
    .array(
      z.strictObject({
        key: z.string(),
        params: z
          .record(z.string(), z.union([z.string(), z.number()]))
          .optional(),
      }),
    )
    .max(3),
});
export type QuoteProductOptionsOutput = z.output<
  typeof quoteProductOptionsOutput
>;

/**
 * ADR-026 §2.6: identifiers, sale flags and sale price of variants, plus their
 * copied text for inventory. Not a list query: never carries cost.
 */
export const resolveVariantsInput = z.strictObject({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'catalog.resolve_variants.duplicate_ids',
    }),
});
export type ResolveVariantsInput = z.output<typeof resolveVariantsInput>;
export const resolveVariantsOutput = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      productId: z.uuid(),
      status: z.enum(['active', 'stopped']),
      trackStock: z.boolean(),
      allowBackorder: z.boolean(),
      displayName: z.string(),
      // Sale price in đồng; never cost. Optional in the schema so adding it is
      // a minor contract change (ADR-016 §5); the handler always returns it.
      price: z.number().int().optional(),
      sku: z.string().nullable(),
      barcode: z.string().nullable(),
    }),
  ),
});
export type ResolveVariantsOutput = z.output<typeof resolveVariantsOutput>;

/**
 * K01-S06: sellable variants for the order line picker. Filters by product
 * name, SKU or barcode on the folded search text; keyset order by display name
 * then id.
 */
export const pickVariantsInput = z.strictObject({
  q: z.string().max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export type PickVariantsInput = z.output<typeof pickVariantsInput>;
export const pickVariantsOutput = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      displayName: z.string(),
      sku: z.string().nullable(),
      price: z.number().int(),
      trackStock: z.boolean(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type PickVariantsOutput = z.output<typeof pickVariantsOutput>;

export const restoreProductOptionsInput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RestoreProductOptionsInput = z.output<
  typeof restoreProductOptionsInput
>;
export const restoreProductOptionsOutput = z.strictObject({
  productId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RestoreProductOptionsOutput = z.output<
  typeof restoreProductOptionsOutput
>;

const variantUpdatable = [
  'status',
  'price',
  'cost',
  'sku',
  'barcode',
  'trackStock',
  'allowBackorder',
] as const;
export const updateVariantInput = z
  .strictObject({
    variantId: z.uuid(),
    status: status.optional(),
    price: price.optional(),
    cost: cost.nullable().optional(),
    sku: code.optional(),
    barcode: code.optional(),
    trackStock: z.boolean().optional(),
    allowBackorder: z.boolean().optional(),
  })
  .refine(
    (input) => variantUpdatable.some((field) => input[field] !== undefined),
    { message: 'catalog.nothing_to_update' },
  );
export type UpdateVariantInput = z.output<typeof updateVariantInput>;
export const updateVariantOutput = z.strictObject({
  productId: z.uuid(),
  variantId: z.uuid(),
  snapshotId: z.uuid(),
});
export type UpdateVariantOutput = z.output<typeof updateVariantOutput>;

export const removeVariantInput = z.strictObject({ variantId: z.uuid() });
export type RemoveVariantInput = z.output<typeof removeVariantInput>;
export const removeVariantOutput = updateVariantOutput;
export type RemoveVariantOutput = z.output<typeof removeVariantOutput>;

export const restoreVariantInput = z.strictObject({
  variantId: z.uuid(),
  snapshotId: z.uuid(),
});
export type RestoreVariantInput = z.output<typeof restoreVariantInput>;
export const restoreVariantOutput = z.strictObject({
  productId: z.uuid(),
  variantId: z.uuid(),
  snapshotId: z.uuid().nullable(),
  recreated: z.boolean(),
});
export type RestoreVariantOutput = z.output<typeof restoreVariantOutput>;

// Event payloads carry identifiers and flags only (ADR-026 §10).
export const categoryEventPayload = z.strictObject({ categoryId: z.uuid() });
export const productEventPayload = z.strictObject({ productId: z.uuid() });
export const variantEventPayload = z.strictObject({
  productId: z.uuid(),
  variantId: z.uuid(),
});
export const variantTrackingEventPayload = z.strictObject({
  productId: z.uuid(),
  variantId: z.uuid(),
  trackStock: z.boolean(),
});
