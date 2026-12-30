import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// C14 #377: commands that stop Kitbase (upgrade, rollback, restore) run in a
// session of their own (setsid), so losing the SSH session does not stop them
// half way, while Ctrl+C still stops them. The script is copied with a stub
// around `upgrade`, so this test needs neither Docker nor a built install.
const script = fileURLToPath(
  new URL('../../infra/selfhost/kitbase', import.meta.url),
);

const stub = `require_docker() { :; }
cmd_upgrade() {
  trap 'echo interrupted >>"$HERE/marker"; exit 1' INT TERM
  echo started
  : >"$HERE/started"
  sleep 3
  echo still-writing
  printf 'finished\\n' >>"$HERE/marker"
}
`;

const driver = `import os, pty, select, sys, time

mode = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
marker = os.path.join(here, 'marker')
started = os.path.join(here, 'started')

pid, fd = pty.fork()
if pid == 0:
    os.chdir(here)
    os.execvp('bash', ['bash', '--norc', '--noprofile', '-i'])

def drain(seconds):
    end = time.time() + seconds
    while time.time() < end:
        left = max(0.0, end - time.time())
        ready, _, _ = select.select([fd], [], [], min(0.1, left))
        if not ready:
            continue
        try:
            data = os.read(fd, 4096)
        except OSError:
            return
        if not data:
            return

drain(1.0)
os.write(fd, b'bash ./kitbase upgrade\\n')
deadline = time.time() + 10
while time.time() < deadline and not os.path.exists(started):
    drain(0.1)
if mode == 'hangup':
    os.close(fd)
    time.sleep(6)
else:
    os.write(fd, b'\\x03')
    drain(6.0)
if os.path.exists(marker):
    with open(marker) as f:
        sys.stdout.write(f.read())
`;

const directories: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kb-hangup-'));
  directories.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function run(mode: 'hangup' | 'ctrlc'): string {
  const dir = tempDir();
  const source = readFileSync(script, 'utf8');
  const anchor = 'case "${KITBASE_DETACHED:-}:';
  const at = source.indexOf(anchor);
  expect(at).toBeGreaterThan(-1);
  writeFileSync(
    join(dir, 'kitbase'),
    `${source.slice(0, at)}${stub}\n${source.slice(at)}`,
  );
  const driverFile = join(dir, 'drive.py');
  writeFileSync(driverFile, driver);
  const result = spawnSync('python3', [driverFile, mode], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30000,
  });
  expect(result.error).toBeUndefined();
  const markerFile = join(dir, 'marker');
  return existsSync(markerFile) ? readFileSync(markerFile, 'utf8') : '';
}

describe.skipIf(
  spawnSync('sh', ['-c', 'command -v setsid && command -v python3']).status !==
    0,
)('self-host hang-up', () => {
  it(
    'finishes an upgrade when the SSH session drops',
    { timeout: 40_000 },
    () => {
      expect(run('hangup')).toBe('finished\n');
    },
  );

  it('stops an upgrade on Ctrl+C', { timeout: 40_000 }, () => {
    const marker = run('ctrlc');
    expect(marker).toContain('interrupted');
    expect(marker).not.toContain('finished');
  });
});
