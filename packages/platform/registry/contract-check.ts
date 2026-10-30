import { canonical, type ManifestSnapshot, type Json } from './snapshot.js';
import { compareVersions } from './semver.js';

type Change = 'none' | 'minor' | 'major';
const collections = [
  'commands',
  'queries',
  'events',
  'permissions',
  'operationAdapters',
] as const;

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
          if (!entry || typeof entry !== 'object' || Array.isArray(entry))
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
    if (
      change === 'none' &&
      [...after.keys()].some((name) => !before.has(name))
    )
      change = 'minor';
    for (const [name, declaration] of before) {
      const replacement = after.get(name);
      // Labels are presentation metadata, not permission policy.
      const publicValue = (value: Record<string, Json>) =>
        Object.fromEntries(
          Object.entries(value).filter(([field]) => field !== 'labelKey'),
        );
      if (
        !replacement ||
        canonical(publicValue(declaration)) !==
          canonical(publicValue(replacement))
      )
        change = 'major';
    }
  }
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
