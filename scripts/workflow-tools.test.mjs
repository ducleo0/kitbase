import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { artifactsForAttempt, ciResult } from './ci-result.mjs';
import {
  command,
  compareInstructions,
  directoryInstructions,
  loggedCommand,
  referenceInstructions,
} from './lib.mjs';
import { preflight, storyConflicts } from './story-preflight.mjs';
import { adrReferences, storyPack } from './story-pack.mjs';
import { stages, verify } from './verify-story.mjs';

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'kitbase-workflow-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test('instruction hashes match a committed git reference and detect local-only updates', async (t) => {
  const root = await temporary(t);
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-b', 'test');
  await mkdir(join(root, '.claude/agents'), { recursive: true });
  await writeFile(join(root, 'AGENTS.md'), 'instructions\n');
  await writeFile(join(root, '.claude/agents/dev.md'), 'role\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'test',
  );
  const expected = await referenceInstructions(root, 'HEAD');
  assert.deepEqual(
    compareInstructions(await directoryInstructions(root), expected.files),
    [],
  );
  await writeFile(join(root, '.claude/agents/dev.md'), 'new local rule\n');
  assert.deepEqual(
    compareInstructions(await directoryInstructions(root), expected.files),
    ['.claude/agents/dev.md'],
  );
  await symlink(join(root, 'AGENTS.md'), join(root, '.claude/agents/link.md'));
  await assert.rejects(directoryInstructions(root), /symlink/);
});
test('preflight finds same-story PRs and requires explicit continuation for the same branch', () => {
  const issue = { number: 15, title: 'C01-S08 · Allowlist' };
  const prs = [
    {
      number: 26,
      title: 'C01-S08',
      headRefName: 'feature',
      closingIssuesReferences: [],
    },
  ];
  assert.equal(storyConflicts(issue, prs, 'feature', false).length, 1);
  assert.equal(storyConflicts(issue, prs, 'feature', true).length, 0);
  assert.equal(storyConflicts(issue, prs, 'other', true).length, 1);
  assert.equal(
    storyConflicts(
      { number: 281, title: 'K01-P2 · Lớp lệnh' },
      [{ ...prs[0], title: 'feat: K01-P2 command layer' }],
      'other',
      false,
    ).length,
    1,
  );
  assert.equal(
    storyConflicts(
      issue,
      [
        {
          ...prs[0],
          title: 'Other',
          closingIssuesReferences: [{ number: 15 }],
        },
      ],
      'other',
      false,
    ).length,
    1,
  );
});
test('preflight blocks a dirty worktree, instruction drift and duplicate issue PRs', async (t) => {
  const root = await temporary(t);
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-b', 'feature');
  for (const dir of [
    '.claude/agents',
    '.claude/skills/implement',
    '.claude/skills/verify',
  ])
    await mkdir(join(root, dir), { recursive: true });
  for (const file of [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/agents/dev.md',
    '.claude/agents/qa.md',
    '.claude/skills/implement/SKILL.md',
    '.claude/skills/verify/SKILL.md',
  ])
    await writeFile(join(root, file), 'rule\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'rules',
  );
  const run = (program, args, options) => {
    if (program === 'gh')
      return JSON.stringify(
        args[0] === 'issue'
          ? {
              number: 15,
              title: 'C01-S08',
              state: 'OPEN',
              labels: [{ name: 'status:ready' }],
            }
          : [
              {
                number: 26,
                title: 'C01-S08',
                headRefName: 'other',
                closingIssuesReferences: [],
              },
            ],
      );
    return command(program, args, { ...options, cwd: root });
  };
  const options = {
    offline: true,
    'skip-runtime': true,
    'instructions-ref': 'HEAD',
  };
  assert.equal((await preflight(options, run)).ok, true);
  assert.equal(
    (
      await preflight(
        { ...options, offline: false, issue: '15', repo: 'owner/repo' },
        run,
      )
    ).ok,
    false,
  );
  await writeFile(join(root, 'CLAUDE.md'), 'local-only rule\n');
  const dirty = await preflight(options, run);
  assert.equal(dirty.ok, false);
  assert.equal(dirty.dirty, true);
  assert.deepEqual(dirty.instructions.differences, ['CLAUDE.md']);
});
test('artifact selection excludes the earlier rerun, expired artifacts and incorrect attempt suffixes', () => {
  const attempt = {
    id: 42,
    run_attempt: 2,
    run_started_at: '2026-10-25T16:13:17Z',
    updated_at: '2026-10-25T16:18:00Z',
  };
  const artifact = (id, name, created_at, expired = false) => ({
    id,
    name,
    created_at,
    expired,
  });
  const selected = artifactsForAttempt(
    [
      artifact(1, 'e2e-results', '2026-10-25T16:06:57Z'),
      artifact(2, 'e2e-results', '2026-10-25T16:17:40Z'),
      artifact(3, 'e2e-results-attempt-1', '2026-10-25T16:17:40Z'),
      artifact(4, 'e2e-results-attempt-2', '2026-10-25T16:17:40Z', true),
      artifact(5, 'e2e-results', '2026-10-25T17:00:00Z'),
    ],
    attempt,
  );
  assert.deepEqual(
    selected.map((item) => item.id),
    [2],
  );
  assert.throws(() => artifactsForAttempt([], {}), /metadata/);
});
test('CI waits inside the script, checks SHA, and downloads only matching-attempt artifacts', async (t) => {
  const output = await temporary(t);
  let polls = 0;
  let waits = 0;
  const downloads = [];
  const state = {
    id: 42,
    head_sha: 'abc',
    run_attempt: 2,
    status: 'completed',
    conclusion: 'failure',
    html_url: 'https://example.com/run',
  };
  const run = async (program, args) => {
    if (program === 'git') return output;
    if (args[0] === 'run') {
      assert.ok(args.includes('--attempt'));
      return 'Error: replay test failed';
    }
    if (args[1].endsWith('/attempts/2'))
      return JSON.stringify({
        ...state,
        run_started_at: '2026-10-25T16:13:17Z',
        updated_at: '2026-10-25T16:18:00Z',
      });
    if (args[1].endsWith('/artifacts'))
      return JSON.stringify([
        {
          artifacts: [
            { id: 1, name: 'old', created_at: '2026-10-25T16:06:57Z' },
            { id: 2, name: 'new', created_at: '2026-10-25T16:17:40Z' },
          ],
        },
      ]);
    return JSON.stringify(
      polls++ === 0 ? { ...state, status: 'in_progress' } : state,
    );
  };
  const result = await ciResult(
    { repo: 'owner/repo', run: '42', sha: 'abc', output },
    {
      run,
      sleep: () => {
        waits++;
      },
      download: (repo, artifact) => {
        downloads.push(artifact.id);
        return { id: artifact.id };
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(waits, 1);
  assert.deepEqual(downloads, [2]);
  assert.match(await readFile(join(output, 'failed.log'), 'utf8'), /replay/);
  await assert.rejects(
    ciResult({ repo: 'owner/repo', run: '42', sha: 'wrong', output }, { run }),
    /SHA differs/,
  );
});
test('CI pending uses a separate exit state and cannot be mistaken for a pass', async () => {
  const result = await ciResult(
    { repo: 'owner/repo', run: '42', sha: 'abc', 'no-wait': true },
    {
      run: (program) =>
        program === 'git'
          ? '/tmp'
          : JSON.stringify({
              id: 42,
              head_sha: 'abc',
              run_attempt: 1,
              status: 'queued',
            }),
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.pending, true);
});
function fakeGit(root, status = '', changed = false) {
  let revisions = 0;
  return (program, args) => {
    if (program === 'pnpm') return '11.28.8';
    if (args.includes('--show-toplevel')) return root;
    if (args.includes('HEAD'))
      return changed && revisions++ > 0 ? 'new-sha' : 'sha';
    return status;
  };
}
test('verification stops on the first failure and records its log and exact commit', async (t) => {
  const root = await temporary(t);
  const executed = [];
  const result = await verify(
    { output: root },
    {
      run: fakeGit(root),
      progress: () => {},
      execute: async (program, args, cwd, log) => {
        executed.push(program);
        await writeFile(log, 'fixture check failed');
        return { code: executed.length === 2 ? 1 : 0 };
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.sha, 'sha');
  assert.equal(result.stages.length, 2);
  assert.equal(result.evidenceValid, false);
  assert.match(result.stages[1].excerpt, /fixture check failed/);
});
test('verification requires a clean commit, rejects changed SHA, and labels focused/dirty evidence', async (t) => {
  const root = await temporary(t);
  const execute = async () => ({ code: 0 });
  const progress = () => {};
  await assert.rejects(
    verify(
      { output: root },
      { run: fakeGit(root, ' M file'), execute, progress },
    ),
    /Commit/,
  );
  const focused = await verify(
    { output: root, only: 'lint' },
    { run: fakeGit(root), execute, progress },
  );
  assert.equal(focused.ok, true);
  assert.equal(focused.evidenceValid, false);
  const dirty = await verify(
    { output: root, 'allow-dirty': true },
    { run: fakeGit(root, ' M file'), execute, progress },
  );
  assert.equal(dirty.provisional, true);
  assert.equal(dirty.evidenceValid, false);
  const changed = await verify(
    { output: root },
    { run: fakeGit(root, '', true), execute, progress },
  );
  assert.equal(changed.ok, false);
  const full = await verify(
    { output: root },
    { run: fakeGit(root), execute, progress },
  );
  assert.equal(full.evidenceValid, true);
  assert.equal(full.stages.length, stages.length);
});
test('command runner preserves real child exit codes and captures output without a shell', async (t) => {
  const root = await temporary(t);
  const log = join(root, 'child.log');
  const result = await loggedCommand(
    process.execPath,
    ['-e', 'console.log("probe"); process.exitCode = 7'],
    root,
    log,
  );
  assert.equal(result.code, 7);
  assert.equal((await readFile(log, 'utf8')).trim(), 'probe');
});

test('ADR references expand ranges and keep ADRs cited without sections', () => {
  assert.deepEqual(
    adrReferences(
      'ADR-006 §3, §4; ADR-014 §1–§3 | ADR-015; ADR-003 §5, §7 (T1–T7)',
    ),
    [
      { id: '006', parts: [3, 4] },
      { id: '014', parts: [1, 2, 3] },
      { id: '015', parts: [] },
      { id: '003', parts: [5, 7] },
    ],
  );
});

test('story pack extracts only the story, cited ADR sections, its screens, copy and exports', async (t) => {
  const root = await temporary(t);
  const write = async (path, text) => {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  };
  await write(
    'docs/product/epics/X01-demo/stories.md',
    '# X01\n\n### X01-S01 · Khác\n\nkhông lấy\n\n### X01-S02 · Nhận\n\n1. Given A, Then B.\n\n---\n\n### X01-S03 · Sau\n\nkhông lấy\n\n### X01-P2 · Nền\n\n1. Given nền, Then đúng.\n',
  );
  await write(
    'docs/architecture/epics/X01.md',
    '# X01\n\n| Story | Size | ADR có sẵn | ADR mới | Hở |\n|---|---|---|---|---|\n| S02 Nhận | core | ADR-009 §2 | — | — |\n\n## 6. Task\n\n### S02 · Nhận\n\n- **Chạm:** `packages/demo` (lệnh), dùng `demo.page.ok`.\n\n### S03 · Sau\n\nkhông lấy\n',
  );
  await write(
    'docs/architecture/adr/ADR-009-demo.md',
    '# ADR-009\n\n## Các phương án\n\n### 2. Phương án bị loại\n\nkhông lấy\n\n## Quyết định\n\n### 1. Một\n\nkhông lấy\n\n### 2. Hai\n\nluật hai\n\n### 3. Ba\n\nkhông lấy\n',
  );
  await write(
    'docs/design/screens/src/X01-demo.tpl.html',
    "const SCREENS = [\n  { id: 'A1', g: 'x', t: 'Khác', c: ['S01-1'], r: () => `${t('other.key')}` },\n  { id: 'D4', g: 'x', t: 'Lỗi', c: ['S02-1'], r: () => bad('expired') },\n];\nfunction bad(kind) {\n  return t('demo.bad.' + kind);\n}\n",
  );
  await write(
    'docs/design/flows/X01.md',
    '| Tiêu chí | Màn |\n|---|---|\n| S01-1 | A1 |\n| S02-1 | D4 |\n',
  );
  await write(
    'docs/design/copy/vi.md',
    '| Khoá | Chữ |\n|---|---|\n| `demo.page.ok` | Được |\n| `demo.bad.expired` | Hết hạn |\n| `other.key` | Không lấy |\n',
  );
  await write(
    'packages/demo/index.ts',
    'export function accept() {}\nexport const schema = 1;\nconst hidden = 2;\n',
  );
  const run = async (_program, args) =>
    args[0] === 'rev-parse' ? 'abc123' : '';
  const result = await storyPack({ story: 'X01-S02', root }, run);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.warnings, []);
  const pack = await readFile(result.path, 'utf8');
  assert.match(pack, /Given A, Then B/);
  assert.match(pack, /### ADR-009 §2\. Hai\n\nluật hai/);
  assert.match(pack, /\| S02-1 \| D4 \|/);
  assert.doesNotMatch(pack, /\| S01-1/);
  assert.match(pack, /\*\*D4\*\* Lỗi/);
  assert.match(pack, /`demo\.bad\.expired` \| Hết hạn/);
  assert.match(pack, /`demo\.page\.ok` \| Được/);
  assert.match(pack, /`packages\/demo\/index\.ts` \(4 dòng\): accept, schema/);
  assert.doesNotMatch(pack, /không lấy|Không lấy|hidden/);

  const missing = await storyPack({ story: 'X01-S09', root }, run);
  assert.equal(missing.ok, false);
  assert.equal(missing.path, null);
  await assert.rejects(storyPack({ story: 'S02', root }, run), /--story/);
  await assert.rejects(storyPack({ story: 'X01-P', root }, run), /--story/);

  const platform = await storyPack({ story: 'X01-P2', root }, run);
  assert.equal(platform.ok, true, JSON.stringify(platform.errors));
  assert.match(await readFile(platform.path, 'utf8'), /Given nền, Then đúng/);
});
