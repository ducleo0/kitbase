// SemVer precedence and the range grammar accepted by moduleVersionRangeSchema.
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => (v.split('+')[0] ?? '').split(/-(.*)/s);
  const [ac = '', ap] = split(a),
    [bc = '', bp] = split(b);
  const an = ac.split('.').map(Number),
    bn = bc.split('.').map(Number);
  for (let i = 0; i < 3; i++)
    if (an[i] !== bn[i]) return (an[i] ?? 0) - (bn[i] ?? 0);
  if (ap === bp) return 0;
  if (ap === undefined) return 1;
  if (bp === undefined) return -1;
  const ai = ap.split('.'),
    bi = bp.split('.');
  for (let i = 0; i < Math.max(ai.length, bi.length); i++) {
    const x = ai[i],
      y = bi[i];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x),
      yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) - Number(y);
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

function partial(value: string) {
  const [core = '', pre] = (value.split('+')[0] ?? '').split(/-(.*)/s);
  const parts = core.split('.');
  const count = parts.findIndex((p) => /^[xX*]$/.test(p));
  const length = count === -1 ? parts.length : count;
  const nums = [0, 1, 2].map((i) => (i < length ? Number(parts[i]) : 0));
  return { nums, length, version: nums.join('.') + (pre ? `-${pre}` : '') };
}
function next(nums: number[], position: number): string {
  return nums
    .map((n, i) => (i < position ? n : i === position ? n + 1 : 0))
    .join('.');
}

export function satisfies(version: string, range: string): boolean {
  return range.split('||').some((branch) => {
    const tokens = branch.trim().split(/\s+/);
    const prerelease = (version.split('+')[0] ?? '').includes('-');
    if (
      prerelease &&
      !tokens.some(
        (t) =>
          t.includes('-') &&
          partial(t.replace(/^[<>=~^]+/, '')).nums.join('.') ===
            partial(version).nums.join('.'),
      )
    )
      return false;
    const hyphen = branch.trim().split(/\s+-\s+/);
    if (hyphen.length === 2) {
      const lo = partial(hyphen[0] ?? ''),
        hi = partial(hyphen[1] ?? '');
      return (
        compareVersions(version, lo.version) >= 0 &&
        (hi.length < 3
          ? compareVersions(
              version,
              next(hi.nums, Math.max(0, hi.length - 1)),
            ) < 0
          : compareVersions(version, hi.version) <= 0)
      );
    }
    return tokens.every((token) => {
      const op = /^(<=|>=|<|>|=|~|\^)/.exec(token)?.[0] ?? '';
      const p = partial(token.slice(op.length));
      // Exclusive comparisons against an all-version wildcard have no matches.
      if (!p.length) return op !== '<' && op !== '>';
      const c = compareVersions(version, p.version);
      const upper = next(p.nums, p.length - 1);
      if (op === '^') {
        const first = p.nums.findIndex((n) => n !== 0);
        return (
          c >= 0 &&
          compareVersions(
            version,
            next(
              p.nums,
              first === -1 ? p.length - 1 : Math.min(first, p.length - 1),
            ),
          ) < 0
        );
      }
      if (op === '~')
        return (
          c >= 0 &&
          compareVersions(version, next(p.nums, p.length === 1 ? 0 : 1)) < 0
        );
      if (op === '>=') return c >= 0;
      if (op === '>')
        return p.length < 3 ? compareVersions(version, upper) >= 0 : c > 0;
      if (op === '<') return c < 0;
      if (op === '<=')
        return p.length < 3 ? compareVersions(version, upper) < 0 : c <= 0;
      return p.length < 3
        ? c >= 0 && compareVersions(version, upper) < 0
        : c === 0;
    });
  });
}
