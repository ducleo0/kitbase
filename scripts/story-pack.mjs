import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { cli, command, isMain } from './lib.mjs';

const MAX_FILES = 30;
const MAX_EXPORTS = 12;

// Lines from a heading until the next heading of the same or higher level.
export function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return null;
  const level = /^#+/.exec(lines[start])[0].length;
  let end = start + 1;
  while (
    end < lines.length &&
    !(/^#+ /.test(lines[end]) && /^#+/.exec(lines[end])[0].length <= level)
  )
    end++;
  return {
    from: start + 1,
    to: end,
    text: lines
      .slice(start, end)
      .join('\n')
      .replace(/\n+(---\n*)?$/, ''),
  };
}

// "ADR-006 §3, §4; ADR-014 §1–§4; ADR-015" -> [{ id: '006', parts: [3, 4] }, ...]
export function adrReferences(text) {
  const found = new Map();
  for (const [, id, rest] of text.matchAll(/ADR-(\d{3})([^;|]*)/g)) {
    const parts = found.get(id) ?? new Set();
    for (const [, a, b] of rest.matchAll(/§(\d+)(?:\s*[–-]\s*§?(\d+))?/g))
      for (let n = Number(a); n <= Number(b ?? a); n++) parts.add(n);
    found.set(id, parts);
  }
  return [...found].map(([id, parts]) => ({
    id,
    parts: [...parts].sort((x, y) => x - y),
  }));
}

export function adrSection(text, part) {
  const decision = text.search(/^## Quyết định/m);
  const scope = decision < 0 ? text : text.slice(decision);
  return section(scope, new RegExp(`^### ${part}\\. `))?.text ?? null;
}

// Screens in the demo registry whose criteria list mentions the story, with the
// copy keys each one renders (directly or through a one-call helper).
export function screens(template, story) {
  const entries = [
    ...template.matchAll(
      /\{ id: '([^']+)', g: '[^']*', t: '([^']*)', c: \[([^\]]*)\]([\s\S]*?)(?=\n {2}\{ id: '|\n\];)/g,
    ),
  ];
  return entries
    .filter(([, , , criteria]) => criteria.includes(`'${story}-`))
    .map(([, id, title, criteria, body]) => {
      let source = body;
      const helper = /r: \(\) => (\w+)\([^)]*\) \}/.exec(body)?.[1];
      if (helper) {
        const fn = section(
          template.replace(/^function /gm, '# function '),
          new RegExp(`^# function ${helper}\\(`),
        );
        if (fn) source += fn.text;
      }
      return {
        id,
        title,
        criteria: criteria.replace(/'/g, ''),
        keys: copyKeys(source),
      };
    });
}

export function copyKeys(text) {
  const keys = new Set();
  for (const [, key, dynamic] of text.matchAll(
    /t\('([a-z_]+(?:\.[a-z0-9_]+)*)(\.)?' ?(\+)?/g,
  ))
    keys.add(dynamic ? `${key}.*` : key);
  for (const [, key] of text.matchAll(/`([a-z_]+(?:\.[a-z0-9_]+)+(?:\.\*)?)`/g))
    keys.add(key);
  return [...keys];
}

export function copyRows(copy, keys) {
  const wanted = keys.map((key) =>
    key.endsWith('.*') ? { prefix: key.slice(0, -1) } : { exact: key },
  );
  return copy.split('\n').filter((line) => {
    const key = /^\| `([^`]+)` \|/.exec(line)?.[1];
    return (
      key &&
      wanted.some((w) =>
        w.prefix ? key.startsWith(w.prefix) : key === w.exact,
      )
    );
  });
}

async function exists(path) {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

async function sourceFiles(root, path) {
  const info = await exists(join(root, path));
  if (!info) return [];
  if (info.isFile()) return [path];
  const files = [];
  for (const entry of (await readdir(join(root, path))).sort()) {
    if (['node_modules', 'dist', 'test-results'].includes(entry)) continue;
    const child = `${path}/${entry}`;
    const childInfo = await stat(join(root, child));
    if (childInfo.isDirectory())
      files.push(...(await sourceFiles(root, child)));
    else if (/\.(ts|tsx|mjs|sql)$/.test(entry) && !/\.d\.ts$/.test(entry))
      files.push(child);
  }
  return files;
}

async function fileMap(root, paths) {
  const rows = [];
  for (const path of paths) {
    for (const file of await sourceFiles(root, path)) {
      if (rows.length >= MAX_FILES)
        return [...rows, '- …(cắt bớt; tra thêm bằng rg)'];
      const text = await readFile(join(root, file), 'utf8');
      const names = [
        ...text.matchAll(
          /^export (?:async )?(?:function|const|class|type|interface|enum) (\w+)/gm,
        ),
      ].map((match) => match[1]);
      const shown = names.slice(0, MAX_EXPORTS).join(', ');
      const more = names.length > MAX_EXPORTS ? ', …' : '';
      rows.push(
        `- \`${file}\` (${text.split('\n').length} dòng)${shown ? `: ${shown}${more}` : ''}`,
      );
    }
  }
  return rows;
}

async function findEpicFile(root, dir, epic, name) {
  const base = join(root, dir);
  if (!(await exists(base))) return null;
  const match = (await readdir(base)).find((entry) =>
    entry.startsWith(`${epic}-`),
  );
  return match ? join(dir, match, name) : null;
}

export async function storyPack(options, run = command) {
  const code = options.story ?? '';
  const parsed = /^([A-Z]\d{2})-(S\d{2}|P\d+)$/.exec(code);
  if (!parsed)
    throw new Error(
      'Use --story EPIC-SNN or EPIC-PN, for example C01-S05 or K01-P2.',
    );
  const [, epic, story] = parsed;
  const root =
    options.root ?? (await run('git', ['rev-parse', '--show-toplevel']));
  const sha = await run('git', ['rev-parse', 'HEAD'], { cwd: root });
  const read = async (path) =>
    path && (await exists(join(root, path)))
      ? readFile(join(root, path), 'utf8')
      : null;
  const errors = [];
  const warnings = [];
  const parts = [];
  const sources = [];

  const storiesPath = await findEpicFile(
    root,
    'docs/product/epics',
    epic,
    'stories.md',
  );
  const stories = await read(storiesPath);
  const storyText = stories && section(stories, new RegExp(`^#+ ${code}\\b`));
  if (!storyText)
    errors.push(
      `Story ${code} not found in ${storiesPath ?? 'docs/product/epics'}.`,
    );
  else {
    parts.push(
      `## 1. Story và tiêu chí chấp nhận\n\n${storyText.text.replace(/^#+ /, '### ')}`,
    );
    sources.push(`${storiesPath}:${storyText.from}-${storyText.to}`);
  }

  const archPath = `docs/architecture/epics/${epic}.md`;
  const arch = await read(archPath);
  let adrs = [];
  let touched = [];
  if (!arch)
    warnings.push(`${archPath} not found; no technical tasks or ADR excerpts.`);
  else {
    const row = arch.split('\n').find((line) => line.startsWith(`| ${story} `));
    const task = section(arch, new RegExp(`^#+ ${story}\\b`));
    if (row) {
      parts.push(`## 2. ADR áp dụng\n\n${row}`);
      adrs = adrReferences(row.split('|').slice(3, 5).join(';'));
    } else warnings.push(`No ${story} row in ${archPath} ADR table.`);
    if (task) {
      parts.push(`## 3. Task kỹ thuật\n\n${task.text.replace(/^#+ /, '### ')}`);
      sources.push(`${archPath}:${task.from}-${task.to}`);
      const touch = /\*\*Chạm:\*\*(.*)/.exec(task.text)?.[1] ?? '';
      touched = [
        ...touch.matchAll(/`((?:apps|packages|infra|tests)\/[^`]+)`/g),
      ].map((match) => match[1].replace(/\/$/, ''));
    } else warnings.push(`No ${story} task section in ${archPath}.`);
  }

  const excerpts = [];
  const adrDir = 'docs/architecture/adr';
  const adrFiles = (await exists(join(root, adrDir)))
    ? await readdir(join(root, adrDir))
    : [];
  for (const { id, parts: numbers } of adrs) {
    const file = adrFiles.find((name) => name.startsWith(`ADR-${id}-`));
    if (!file) {
      warnings.push(`ADR-${id} file not found.`);
      continue;
    }
    const text = await readFile(join(root, adrDir, file), 'utf8');
    if (!numbers.length) {
      excerpts.push(
        `### ADR-${id}: cả ADR, tra mục cần dùng bằng rg trong \`${adrDir}/${file}\``,
      );
      continue;
    }
    for (const n of numbers) {
      const body = adrSection(text, n);
      if (body) excerpts.push(body.replace(/^### /, `### ADR-${id} §`));
      else warnings.push(`ADR-${id} §${n} not found.`);
    }
    sources.push(`${adrDir}/${file}`);
  }
  if (excerpts.length)
    parts.push(`## 4. Trích ADR\n\n${excerpts.join('\n\n')}`);

  const templatePath = `docs/design/screens/src/${epic}-demo.tpl.html`;
  const template = await read(templatePath);
  const keys = new Set(copyKeys(parts.join('\n')));
  const flowsPath = `docs/design/flows/${epic}.md`;
  const flows = await read(flowsPath);
  // Criterion → screen table rows ("| S05-3 | D4x, D4r, D4u |"): works for every epic.
  const criteriaRows = (flows ?? '')
    .split('\n')
    .filter((line) => new RegExp(`^\\| [^|]*\\b${story}-\\d`).test(line));
  const list = template ? screens(template, story) : [];
  if (criteriaRows.length || list.length) {
    const screenLines = list.map(
      (s) =>
        `- **${s.id}** ${s.title} (${s.criteria})${s.keys.length ? `: ${s.keys.map((k) => `\`${k}\``).join(', ')}` : ''}`,
    );
    parts.push(
      [
        `## 5. Màn đã duyệt\n\nMở bản demo: \`docs/design/screens/${epic}-demo.html\`. Luồng: \`${flowsPath}\`.`,
        criteriaRows.length ? criteriaRows.join('\n') : '',
        screenLines.join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
    for (const s of list) for (const key of s.keys) keys.add(key);
    if (criteriaRows.length) sources.push(flowsPath);
    if (list.length) sources.push(templatePath);
    if (criteriaRows.length && !list.length)
      warnings.push(
        `Screens for ${story} not found in ${templatePath}; copy keys of those screens are not extracted (look them up in docs/design/copy/vi.md).`,
      );
  }
  const copy = await read('docs/design/copy/vi.md');
  const rows = copy ? copyRows(copy, [...keys]) : [];
  if (rows.length)
    parts.push(
      `## 6. Chữ giao diện (từ \`docs/design/copy/vi.md\`)\n\n| Khoá | Chữ |\n|---|---|\n${rows.join('\n')}`,
    );

  const map = await fileMap(root, touched);
  if (map.length)
    parts.push(
      `## 7. File trong vùng chạm (chữ ký export, chưa có thân hàm)\n\n${map.join('\n')}`,
    );

  const body = [
    `# Gói story ${code}`,
    `Sinh bởi \`pnpm story:pack --story ${code}\` trên \`${sha.slice(0, 12)}\`. Chỉ trích tài liệu đã duyệt; chỗ nào cần chi tiết hơn thì đọc đúng đoạn trong nguồn.`,
    `Nguồn: ${sources.map((s) => `\`${s}\``).join(', ')}`,
    ...parts,
  ].join('\n\n');
  const out = options.out ?? join(root, '.workflow-results', `pack-${code}.md`);
  if (!errors.length) {
    await mkdir(join(out, '..'), { recursive: true, mode: 0o700 });
    await writeFile(out, `${body}\n`, { mode: 0o600 });
  }
  return {
    ok: errors.length === 0,
    story: code,
    sha,
    path: errors.length ? null : out,
    relative: errors.length ? null : relative(root, out),
    chars: body.length,
    approxTokens: Math.round(body.length / 3),
    adr: adrs.map(
      (a) => `ADR-${a.id}${a.parts.length ? ` §${a.parts.join(',')}` : ''}`,
    ),
    copyRows: rows.length,
    files: map.length,
    warnings,
    errors,
  };
}

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      story: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help)
    console.log(
      'pnpm story:pack --story C01-S05 [--out PATH]\nWrites .workflow-results/pack-<story>.md: acceptance criteria, technical tasks, cited ADR sections, approved screens, copy rows and export map of touched files. Read-only on docs; prints a JSON summary.',
    );
  else await cli(() => storyPack(values));
}
