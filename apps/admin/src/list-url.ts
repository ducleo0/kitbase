// C05-S15 · flow C05 T3, ADR-024 §5: view, filters and sort live in the URL.
// Never the search term and never a free-text value (ADR-019 §4): only enum
// values, booleans, whole numbers, UUIDs and the "me" marker are written.
export type UrlCondition = {
  eq?: string | number | boolean;
  me?: true;
  isNull?: boolean;
};
export type UrlSort = { field: string; dir: 'asc' | 'desc' };
export type UrlState = {
  namedFilter: string;
  filter: Record<string, UrlCondition>;
  sort: UrlSort | undefined;
};
export type UrlDefinition = {
  namedFilters: string[];
  filters: { field: string; kind: string; enumValues?: string[] }[];
  sorts: string[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const prefix = 'f.';

export function encodeListUrl(state: UrlState, definition: UrlDefinition) {
  const params = new URLSearchParams();
  if (state.namedFilter && definition.namedFilters.includes(state.namedFilter))
    params.set('view', state.namedFilter);
  for (const [field, condition] of Object.entries(state.filter)) {
    const spec = definition.filters.find((item) => item.field === field);
    if (!spec) continue;
    if (condition.me) params.set(prefix + field, 'me');
    else if (condition.isNull !== undefined)
      params.set(prefix + field, condition.isNull ? 'null' : 'notnull');
    else if (
      condition.eq !== undefined &&
      decodeValue(spec, String(condition.eq)) !== undefined
    )
      params.set(prefix + field, `eq:${String(condition.eq)}`);
  }
  if (state.sort && definition.sorts.includes(state.sort.field))
    params.set('sort', `${state.sort.field}.${state.sort.dir}`);
  return params.toString();
}

function decodeValue(
  spec: UrlDefinition['filters'][number],
  text: string,
): string | number | boolean | undefined {
  if (spec.kind === 'enum')
    return spec.enumValues?.includes(text) ? text : undefined;
  if (spec.kind === 'bool')
    return text === 'true' ? true : text === 'false' ? false : undefined;
  if (spec.kind === 'int' || spec.kind === 'money')
    return /^-?\d{1,15}$/.test(text) ? Number(text) : undefined;
  if (spec.kind === 'member' || spec.kind === 'ref')
    return uuid.test(text) ? text : undefined;
  return undefined;
}

/** Unknown or invalid parts are dropped, never an error. */
export function decodeListUrl(
  search: string,
  definition: UrlDefinition,
): UrlState | undefined {
  const params = new URLSearchParams(search);
  const state: UrlState = { namedFilter: '', filter: {}, sort: undefined };
  let found = false;
  const view = params.get('view');
  if (view && definition.namedFilters.includes(view)) {
    state.namedFilter = view;
    found = true;
  }
  for (const [name, value] of params) {
    if (!name.startsWith(prefix)) continue;
    const spec = definition.filters.find(
      (item) => item.field === name.slice(prefix.length),
    );
    if (!spec) continue;
    if (value === 'me' && spec.kind === 'member')
      state.filter[spec.field] = { me: true };
    else if (
      (value === 'null' || value === 'notnull') &&
      (spec.kind === 'int' || spec.kind === 'money')
    )
      state.filter[spec.field] = { isNull: value === 'null' };
    else if (value.startsWith('eq:')) {
      const eq = decodeValue(spec, value.slice(3));
      if (eq !== undefined) state.filter[spec.field] = { eq };
    }
    if (state.filter[spec.field]) found = true;
  }
  const sort = /^(.+)\.(asc|desc)$/.exec(params.get('sort') ?? '');
  if (sort?.[1] && definition.sorts.includes(sort[1])) {
    state.sort = { field: sort[1], dir: sort[2] === 'desc' ? 'desc' : 'asc' };
    found = true;
  }
  return found ? state : undefined;
}

// C05-S17 · ADR-024 §6: the record open in the quick-view panel is the only
// thing added to the URL, as a UUID. A record of another entity (reached by a
// chip) is written `entity:uuid`; entity names are module keys, never data.
export type OpenRecord = { entity: string | undefined; id: string };
const entityKey = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function decodeOpen(search: string): OpenRecord | undefined {
  const value = new URLSearchParams(search).get('open') ?? '';
  const [first = '', second] = value.split(':');
  if (second === undefined)
    return uuid.test(first) ? { entity: undefined, id: first } : undefined;
  return entityKey.test(first) && uuid.test(second)
    ? { entity: first, id: second }
    : undefined;
}

/** Returns the query string (no `?`) with `open` set or removed. */
export function withOpen(search: string, open: OpenRecord | undefined) {
  const params = new URLSearchParams(search);
  if (open)
    params.set('open', open.entity ? `${open.entity}:${open.id}` : open.id);
  else params.delete('open');
  return params.toString();
}
