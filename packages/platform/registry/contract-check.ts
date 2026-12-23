import { canonical, type ManifestSnapshot, type Json } from './snapshot.js';
import { compareVersions } from './semver.js';

type Change = 'none' | 'minor' | 'major';
type JsonObject = { [key: string]: Json };
const collections = [
  'commands',
  'queries',
  'events',
  'permissions',
  'operationAdapters',
] as const;
// Only callable declarations get schema-aware comparison (ADR-016 §5,
// ADR-019 §6). Events, permissions and adapters stay exact: any difference
// other than a top-level labelKey is breaking.
const operations = new Set<string>(['commands', 'queries']);
const rank: Record<Change, number> = { none: 0, minor: 1, major: 2 };
const highest = (a: Change, b: Change): Change => (rank[b] > rank[a] ? b : a);
const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (a: Json | undefined, b: Json | undefined) =>
  canonical(a) === canonical(b);
const without = (value: JsonObject, ...fields: string[]) =>
  Object.fromEntries(
    Object.entries(value).filter(([field]) => !fields.includes(field)),
  );
const stringSet = (value: Json | undefined) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? new Set(value)
    : undefined;
const equalSets = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((item) => b.has(item));
// `z.never().optional()`: a property that accepts no value yet.
const neverSchema = canonical({ not: {} });
// Schema positions generated from `collection.namedFilters`, mapped to the
// enum values the current named filter additions may add there.
type EnumAllowance = ReadonlyMap<string, ReadonlySet<string>>;
const namedFilterInput = '/properties/namedFilter';
const matchesOutput = '/properties/items/items/properties/matches/items';

/** Compare JSON Schema nodes: only optional additions are compatible. */
function schemaChange(
  before: Json | undefined,
  after: Json | undefined,
  allowance: EnumAllowance,
  path = '',
): Change {
  if (same(before, after)) return 'none';
  if (!isObject(before) || !isObject(after)) return 'major';
  let change: Change = 'none';
  const keywords = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const keyword of keywords) {
    if (keyword === 'properties' || keyword === 'items') continue;
    const previous = before[keyword],
      current = after[keyword];
    if (same(previous, current)) continue;
    if (keyword === 'required') {
      const a = stringSet(previous),
        b = stringSet(current);
      if (a && b && equalSets(a, b)) continue;
      return 'major';
    }
    const allowed = keyword === 'enum' ? allowance.get(path) : undefined;
    const a = stringSet(previous),
      b = stringSet(current);
    if (!allowed || !a || !b || [...a].some((value) => !b.has(value)))
      return 'major';
    const added = new Set([...b].filter((value) => !a.has(value)));
    if (!equalSets(added, allowed)) return 'major';
    if (added.size) change = 'minor';
  }
  if (
    Object.hasOwn(before, 'properties') !== Object.hasOwn(after, 'properties')
  )
    return 'major';
  if (isObject(before.properties) && isObject(after.properties)) {
    const required = stringSet(after.required) ?? new Set<string>();
    const previousRequired = stringSet(before.required) ?? new Set<string>();
    for (const [name, schema] of Object.entries(before.properties)) {
      const replacement = after.properties[name];
      if (replacement === undefined) return 'major';
      if (canonical(schema) === neverSchema && !previousRequired.has(name)) {
        if (!same(schema, replacement)) change = highest(change, 'minor');
        continue;
      }
      change = highest(
        change,
        schemaChange(
          schema,
          replacement,
          allowance,
          `${path}/properties/${name}`,
        ),
      );
      if (change === 'major') return change;
    }
    for (const name of Object.keys(after.properties)) {
      if (Object.hasOwn(before.properties, name)) continue;
      if (required.has(name)) return 'major';
      change = highest(change, 'minor');
    }
  } else if (!same(before.properties, after.properties)) return 'major';
  if (Object.hasOwn(before, 'items') !== Object.hasOwn(after, 'items'))
    return 'major';
  if (isObject(before.items) && isObject(after.items))
    change = highest(
      change,
      schemaChange(before.items, after.items, allowance, `${path}/items`),
    );
  else if (!same(before.items, after.items)) return 'major';
  return change;
}

/** Command/query declaration: exact policy, additive collection and schemas. */
function operationChange(before: JsonObject, after: JsonObject): Change {
  const policy = ['input', 'output', 'collection', 'labelKey'];
  if (!same(without(before, ...policy), without(after, ...policy)))
    return 'major';
  let change: Change = 'none';
  let filters: { input: Set<string>; output: Set<string> } = {
    input: new Set(),
    output: new Set(),
  };
  if (before.collection !== undefined || after.collection !== undefined) {
    const previous = before.collection,
      current = after.collection;
    if (!isObject(previous) || !isObject(current)) return 'major';
    if (
      !same(without(previous, 'namedFilters'), without(current, 'namedFilters'))
    )
      return 'major';
    const previousFilters = previous.namedFilters ?? {},
      currentFilters = current.namedFilters ?? {};
    if (!isObject(previousFilters) || !isObject(currentFilters)) return 'major';
    for (const [key, filter] of Object.entries(previousFilters)) {
      const replacement = currentFilters[key];
      if (
        !isObject(filter) ||
        !isObject(replacement) ||
        !same(without(filter, 'labelKey'), without(replacement, 'labelKey'))
      )
        return 'major';
    }
    const added = Object.entries(currentFilters).filter(
      ([key]) => !Object.hasOwn(previousFilters, key),
    );
    if (added.length) change = 'minor';
    filters = {
      input: new Set(added.map(([key]) => key)),
      output: new Set(
        added
          .filter(([, filter]) => isObject(filter) && filter.markRows === true)
          .map(([key]) => key),
      ),
    };
  }
  change = highest(
    change,
    schemaChange(
      before.input,
      after.input,
      new Map([[namedFilterInput, filters.input]]),
    ),
  );
  if (change === 'major') return change;
  return highest(
    change,
    schemaChange(
      before.output,
      after.output,
      new Map([[matchesOutput, filters.output]]),
    ),
  );
}

/** Compare named declarations, not array positions or executable source code. */
export function contractChange(
  previous: ManifestSnapshot,
  current: ManifestSnapshot,
): Change {
  // Installed workspaces retain their dependency set. A new requirement can
  // disable them even when the callable contract hash is unchanged. Treat a
  // changed range conservatively: compatibility has not been proven for the
  // versions accepted by the installed snapshot. Dropping a requirement is safe.
  const dependencies = (snapshot: ManifestSnapshot) => {
    const value = snapshot.manifest.dependsOn;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};
  };
  const beforeDependencies = dependencies(previous);
  if (
    Object.entries(dependencies(current)).some(
      ([id, range]) => beforeDependencies[id] !== range,
    )
  )
    return 'major';
  if (previous.contractHash === current.contractHash) return 'none';
  let change: Change = 'none';
  for (const key of collections) {
    const entries = (snapshot: ManifestSnapshot) => {
      const value = snapshot.manifest[key];
      return new Map(
        (Array.isArray(value) ? value : []).map((entry) => {
          if (!isObject(entry))
            throw new Error(`Invalid contract collection ${key}`);
          const name = entry.name ?? entry.type ?? entry.key ?? entry.id;
          if (typeof name !== 'string')
            throw new Error(`Unnamed contract ${key}`);
          return [name, entry] as const;
        }),
      );
    };
    const before = entries(previous),
      after = entries(current);
    if ([...after.keys()].some((name) => !before.has(name)))
      change = highest(change, 'minor');
    for (const [name, declaration] of before) {
      const replacement = after.get(name);
      if (!replacement) return 'major';
      change = highest(
        change,
        operations.has(key)
          ? operationChange(declaration, replacement)
          : // Labels are presentation metadata, not permission policy.
            same(
                without(declaration, 'labelKey'),
                without(replacement, 'labelKey'),
              )
            ? 'none'
            : 'major',
      );
      if (change === 'major') return change;
    }
  }
  // The admin projection (forms, moveWith machines, reference queries, icon)
  // is hashed but not compared yet: any change there is at least minor. The
  // hash is derived from `admin` and `stateMachines`, so when both are
  // unchanged the hash difference came from ignored labels only.
  if (
    change === 'none' &&
    !['admin', 'stateMachines'].every((field) =>
      same(previous.manifest[field], current.manifest[field]),
    )
  )
    change = 'minor';
  return change;
}

export function checkContractRelease(
  previous: ManifestSnapshot,
  current: ManifestSnapshot | undefined,
  changelog: string,
): string[] {
  const edge = `${previous.kind}/${previous.id}@${previous.version}`;
  if (!current) return [`${edge}: removed manifest`];
  if (previous.manifestHash === current.manifestHash) return [];
  const errors: string[] = [];
  const [oldMajor = 0, oldMinor = 0] = previous.version.split('.').map(Number);
  const [major = 0, minor = 0] = current.version.split('.').map(Number);
  const change = contractChange(previous, current);
  if (compareVersions(current.version, previous.version) <= 0)
    errors.push(`${edge}: snapshot changed without version increase`);
  if (change === 'major' && major <= oldMajor)
    errors.push(`${edge}: breaking contract requires major`);
  if (
    change === 'minor' &&
    !(major > oldMajor || (major === oldMajor && minor > oldMinor))
  )
    errors.push(`${edge}: added contract requires minor`);
  // Require a version section with an actual release note, not a bare version string.
  const section = changelog
    .split(/^##\s+/m)
    .find((part) =>
      new RegExp(
        `^\\[?${current.version.replaceAll('.', '\\.')}\\]?(?:\\s|$)`,
      ).test(part),
    );
  if (
    !section ||
    !section
      .split('\n')
      .slice(1)
      .some((line) => line.trim() && !line.startsWith('#'))
  )
    errors.push(`${edge}: missing CHANGELOG.md notes for ${current.version}`);
  return errors;
}
