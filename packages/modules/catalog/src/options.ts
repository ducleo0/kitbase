// Pure rules for product options and their variants (K01-S02). No I/O.

/** Brief K01 §3: at most two options (Haravan allows three, N73). */
export const OPTIONS_MAX = 2;
/** At most this many variants per product (K01-S02 AC5). */
export const VARIANTS_MAX = 100;

/** An option as the user sees it: a name and its values, in order. */
export interface ProductOption {
  name: string;
  values: string[];
}

/** Values of one variant, one per option position (null = no option). */
export type OptionValues = readonly [string | null, string | null];

export interface ExistingVariant {
  id: string;
  values: OptionValues;
  position: number;
}

/**
 * Comparison key for option names and values: "M" and "m" are the same value
 * of an option (AC5). Diacritics still count, like SKUs (#240).
 */
export function optionKey(value: string): string {
  return value.toLowerCase();
}

/**
 * Display name of a variant, the copy `catalog.variant_name`
 * "{product} ({values})" with values joined by " / " (AC6; never a middle
 * dot). A variant without option values is shown as its product.
 */
export function variantName(product: string, values: OptionValues): string {
  const shown = values.filter((value): value is string => value !== null);
  return shown.length ? `${product} (${shown.join(' / ')})` : product;
}

/** Number of variants the options make (one when there is no option). */
export function variantTotal(options: readonly ProductOption[]): number {
  return options.reduce((total, option) => total * option.values.length, 1);
}

/** Index of the first value repeating an earlier one (by key), if any. */
export function duplicateIndex(values: readonly string[]): number {
  const seen = new Set<string>();
  for (const [index, value] of values.entries()) {
    const key = optionKey(value);
    if (seen.has(key)) return index;
    seen.add(key);
  }
  return -1;
}

/**
 * The options a product has now: its option names, each with the values its
 * variants carry, ordered by the first variant (by position) holding them.
 */
export function currentOptions(
  names: readonly (string | null)[],
  variants: readonly ExistingVariant[],
): ProductOption[] {
  const ordered = [...variants].sort((a, b) => a.position - b.position);
  return names.flatMap((name, index) => {
    if (name === null) return [];
    const values: string[] = [];
    const seen = new Set<string>();
    for (const variant of ordered) {
      const value = variant.values[index] ?? null;
      if (value === null || seen.has(optionKey(value))) continue;
      seen.add(optionKey(value));
      values.push(value);
    }
    return [{ name, values }];
  });
}

/** Every value combination of the options, first option slowest. */
export function combinations(
  options: readonly ProductOption[],
): OptionValues[] {
  let result: (string | null)[][] = [[]];
  for (const option of options)
    result = result.flatMap((prefix) =>
      option.values.map((value) => [...prefix, value]),
    );
  return result.map((values) => [values[0] ?? null, values[1] ?? null]);
}

const tupleKey = (values: OptionValues) =>
  JSON.stringify(
    values.map((value) => (value === null ? null : optionKey(value))),
  );

export interface OptionPlan {
  /** Variants that stay, with their (possibly re-cased) values and position. */
  keep: { id: string; values: OptionValues; position: number }[];
  /** New variants; `template` is the existing variant whose price they copy. */
  create: { values: OptionValues; position: number; template: string }[];
  /** Variants that are no longer a combination of the options. */
  remove: string[];
}

/**
 * How the variants follow a change of options (AC1, AC3, AC4):
 *
 * - An option keeps its values by name, else by position (a renamed option).
 * - A variant keeps its values; a new option gives it that option's first
 *   value, so the hidden variant becomes the first combination and keeps its ID.
 * - A variant holding a value that was taken out is removed. Dropping an
 *   option merges the variants that now coincide into the first by position.
 * - Only combinations with a value that was not there before are created, so a
 *   variant removed on purpose does not come back when another value is added.
 * - New variants copy the price of the existing variant sharing most values
 *   and come after the existing ones; existing variants keep their position.
 */
export function planOptions(
  current: readonly ProductOption[],
  variants: readonly ExistingVariant[],
  next: readonly ProductOption[],
): OptionPlan {
  const match: (number | undefined)[] = next.map(() => undefined);
  const used = new Set<number>();
  next.forEach((option, j) => {
    const i = current.findIndex(
      (old, index) =>
        !used.has(index) && optionKey(old.name) === optionKey(option.name),
    );
    if (i >= 0) {
      match[j] = i;
      used.add(i);
    }
  });
  next.forEach((_, j) => {
    if (match[j] === undefined && j < current.length && !used.has(j)) {
      match[j] = j;
      used.add(j);
    }
  });
  const nextValue = (j: number, key: string) =>
    next[j]?.values.find((value) => optionKey(value) === key);
  const isNew = (j: number, value: string) => {
    const i = match[j];
    return (
      i === undefined ||
      !current[i]?.values.some((old) => optionKey(old) === optionKey(value))
    );
  };

  const ordered = [...variants].sort((a, b) => a.position - b.position);
  const kept = new Map<
    string,
    { id: string; values: OptionValues; position: number }
  >();
  const remove: string[] = [];
  for (const variant of ordered) {
    const values: (string | null)[] = [];
    let dropped = false;
    for (const [j, option] of next.entries()) {
      const i = match[j];
      if (i === undefined) {
        values.push(option.values[0] ?? null);
        continue;
      }
      const old = variant.values[i] ?? null;
      const value = old === null ? undefined : nextValue(j, optionKey(old));
      if (value === undefined) dropped = true;
      else values.push(value);
    }
    const tuple: OptionValues = [values[0] ?? null, values[1] ?? null];
    if (dropped || kept.has(tupleKey(tuple))) {
      remove.push(variant.id);
      continue;
    }
    kept.set(tupleKey(tuple), {
      id: variant.id,
      values: tuple,
      position: variant.position,
    });
  }

  const all = combinations(next);
  const missing = all.filter((tuple) => !kept.has(tupleKey(tuple)));
  let added = missing.filter((tuple) =>
    tuple.some((value, j) => value !== null && isNew(j, value)),
  );
  // Never leave a product without a variant.
  if (!kept.size && !added.length) added = missing;
  const addedKeys = new Set(added.map(tupleKey));

  const template = (tuple: OptionValues) => {
    let best = ordered[0]?.id ?? '';
    let score = -1;
    for (const variant of ordered) {
      let shared = 0;
      next.forEach((_, j) => {
        const i = match[j];
        const old = i === undefined ? null : (variant.values[i] ?? null);
        const value = tuple[j] ?? null;
        if (
          old !== null &&
          value !== null &&
          optionKey(old) === optionKey(value)
        )
          shared++;
      });
      if (shared > score) {
        score = shared;
        best = variant.id;
      }
    }
    return best;
  };

  const plan: OptionPlan = { keep: [], create: [], remove };
  let position = Math.max(0, ...variants.map((variant) => variant.position));
  for (const tuple of all) {
    const key = tupleKey(tuple);
    const keep = kept.get(key);
    if (keep) plan.keep.push(keep);
    else if (addedKeys.has(key))
      plan.create.push({
        values: tuple,
        position: ++position,
        template: template(tuple),
      });
  }
  return plan;
}

/** A problem the preview reports instead of rejecting (ADR-026 §6.2, §6.7). */
export interface OptionIssue {
  code: string;
  /** Path in the options as sent: `options`, `options.0.name`, `options.0.values.2`. */
  field: string;
}
/** A preview sentence: a copy key of this module and its placeholders. */
export interface OptionNotice {
  key: string;
  params?: Record<string, string | number>;
}

/**
 * The preview of a change of options (K01-S02, flows/K01.md Luồng 10 step 6):
 * what the command would refuse, as issues on the sent paths, and the
 * sentences "Sẽ có {total} biến thể…" computed with `planOptions`, the same
 * rule the command applies. Options with a problem on their name or without
 * values stay out of the sentence. `values_required` and `variant.in_use`
 * are left to the command on save, so a block being typed is not marked.
 */
export function quoteOptions(
  product: string,
  current: readonly ProductOption[],
  variants: readonly ExistingVariant[],
  next: readonly ProductOption[],
  limits: {
    clean: (raw: string) => string;
    tooLong: (value: string) => boolean;
  },
): { issues: OptionIssue[]; notices: OptionNotice[] } {
  const issues: OptionIssue[] = [];
  if (next.length > OPTIONS_MAX)
    issues.push({ code: 'catalog.option_third', field: 'options' });
  const names = new Set<string>();
  const live: ProductOption[] = [];
  for (const [i, option] of next.entries()) {
    const name = limits.clean(option.name);
    const path = `options.${String(i)}`;
    let usable = true;
    if (!name) {
      issues.push({ code: 'catalog.option_name', field: `${path}.name` });
      usable = false;
    } else if (limits.tooLong(name)) {
      issues.push({
        code: 'catalog.option_name_too_long',
        field: `${path}.name`,
      });
      usable = false;
    } else if (names.has(optionKey(name))) {
      issues.push({ code: 'catalog.option_dup', field: `${path}.name` });
      usable = false;
    }
    if (name) names.add(optionKey(name));
    const values: string[] = [];
    const seen = new Set<string>();
    for (const [k, raw] of option.values.entries()) {
      const value = limits.clean(raw);
      const field = `${path}.values.${String(k)}`;
      if (!value) issues.push({ code: 'catalog.values_required', field });
      else if (limits.tooLong(value))
        issues.push({ code: 'catalog.value_too_long', field });
      else if (seen.has(optionKey(value)))
        issues.push({ code: 'catalog.value_dup', field });
      else {
        seen.add(optionKey(value));
        values.push(value);
      }
    }
    if (usable && values.length) live.push({ name, values });
  }
  if (variantTotal(live) > VARIANTS_MAX)
    issues.push({ code: 'catalog.variants_max', field: 'options' });
  // A problem with the whole list replaces the preview (components/K01 §8).
  if (issues.some((issue) => issue.field === 'options'))
    return { issues, notices: [] };
  if (!live.length && !current.length) return { issues, notices: [] };
  const plan = planOptions(current, variants, live.slice(0, OPTIONS_MAX));
  const removed = plan.remove.length;
  if (!live.length)
    return {
      issues,
      notices: [{ key: 'catalog.option.preview_single', params: { removed } }],
    };
  const counts = {
    total: plan.keep.length + plan.create.length,
    added: plan.create.length,
    kept: plan.keep.length,
  };
  const notices: OptionNotice[] = [
    removed
      ? {
          key: 'catalog.option.preview_removed',
          params: { ...counts, removed },
        }
      : { key: 'catalog.option.preview', params: counts },
  ];
  // AC1: the single hidden variant becomes the first combination.
  const first = current.length ? undefined : plan.keep[0];
  if (first)
    notices.push({
      key: 'catalog.option.first_variant',
      params: { name: variantName(product, first.values) },
    });
  return { issues, notices };
}
