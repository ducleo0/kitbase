// Machine-wide gate for heavy local test runs (issue: parallel agents ran
// several e2e suites at once and pushed the laptop into swap).
//
//   node scripts/resource-gate.mjs <name> [--slots N] -- <command> [args...]
//
// Before running <command> it waits for a free slot of <name> (a lock shared
// by every worktree and session on this machine), then while the machine is
// overloaded (load or swap). Skipped on CI or with KITBASE_GATE=off.
import { spawn, execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  readdirSync,
  renameSync,
  statSync,
} from 'node:fs';
import {
  homedir,
  loadavg,
  availableParallelism,
  platform,
  constants,
} from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const lockRoot = () =>
  process.env.KITBASE_GATE_DIR ?? join(homedir(), '.cache', 'kitbase', 'locks');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const orphaned = (dir) => {
  try {
    return Date.now() - statSync(dir).mtimeMs > 30_000;
  } catch {
    return false;
  }
};

function readOwner(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Try once to take one of `slots` slots for `name`. Returns the slot dir or
// null. A slot whose owner process is gone is reclaimed.
export function tryAcquire(
  name,
  slots,
  { root = lockRoot(), pid = process.pid, isAlive = alive } = {},
) {
  mkdirSync(root, { recursive: true });
  for (let i = 0; i < slots; i += 1) {
    const dir = join(root, `${name}-${i}`);
    try {
      mkdirSync(dir);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = readOwner(dir);
      // owner.json is written right after mkdir: a missing one is a racing
      // writer, unless the dir is old enough to mean a crash in between.
      if (owner ? isAlive(owner.pid) : !orphaned(dir)) continue;
      // Rename first: only one waiter wins it, so two waiters reclaiming the
      // same stale slot cannot delete each other's fresh lock.
      const trash = `${dir}.stale-${pid}-${Date.now()}`;
      try {
        renameSync(dir, trash);
      } catch {
        continue;
      }
      rmSync(trash, { recursive: true, force: true });
      try {
        mkdirSync(dir);
      } catch {
        continue;
      }
    }
    writeFileSync(
      join(dir, 'owner.json'),
      JSON.stringify({
        pid,
        cwd: process.cwd(),
        started: new Date().toISOString(),
      }),
    );
    return dir;
  }
  return null;
}

export function holders(name, { root = lockRoot() } = {}) {
  let entries = [];
  try {
    entries = readdirSync(root);
  } catch {
    return [];
  }
  return entries
    .filter(
      (entry) => entry.startsWith(`${name}-`) && !entry.includes('.stale-'),
    )
    .map((entry) => readOwner(join(root, entry)))
    .filter(Boolean);
}

function swapFreeMiB() {
  try {
    if (platform() === 'darwin') {
      const out = execFileSync('sysctl', ['-n', 'vm.swapusage'], {
        encoding: 'utf8',
      });
      const total = Number(/total = ([\d.]+)M/.exec(out)?.[1]);
      const free = Number(/free = ([\d.]+)M/.exec(out)?.[1]);
      return total > 0 ? free : null;
    }
    if (platform() === 'linux') {
      const info = readFileSync('/proc/meminfo', 'utf8');
      const kb = Number(/MemAvailable:\s+(\d+)/.exec(info)?.[1]);
      return kb ? kb / 1024 : null;
    }
  } catch {
    // Unknown: do not block on it.
  }
  return null;
}

// Returns a reason string when the machine is too busy to start, else null.
export function overloaded({
  load = loadavg()[0],
  cpus = availableParallelism(),
  freeMiB = swapFreeMiB(),
  maxLoadPerCpu = Number(process.env.KITBASE_GATE_MAX_LOAD) || 1.5,
  minFreeMiB = Number(process.env.KITBASE_GATE_MIN_FREE_MIB) || 1536,
} = {}) {
  if (load > cpus * maxLoadPerCpu)
    return `load ${load.toFixed(1)} > ${(cpus * maxLoadPerCpu).toFixed(0)} (${cpus} CPU)`;
  if (freeMiB !== null && freeMiB < minFreeMiB)
    return `memory/swap free ${Math.round(freeMiB)} MiB < ${minFreeMiB} MiB`;
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.error(`[resource-gate] ${message}`);

export async function gate(name, slots, deps = {}) {
  const now = deps.now ?? Date.now;
  const wait = deps.sleep ?? sleep;
  const poll = deps.pollMs ?? 15_000;
  const lockWaitMs =
    (Number(process.env.KITBASE_GATE_LOCK_WAIT_MIN) || 60) * 60_000;
  const loadWaitMs =
    (Number(process.env.KITBASE_GATE_LOAD_WAIT_MIN) || 15) * 60_000;
  const check = deps.overloaded ?? overloaded;

  const start = now();
  let lastLog = 0;
  let slot = null;
  while (!(slot = (deps.tryAcquire ?? tryAcquire)(name, slots))) {
    if (now() - start > lockWaitMs)
      throw new Error(
        `waited ${lockWaitMs / 60_000} min for a free "${name}" slot; giving up`,
      );
    if (now() - lastLog >= 60_000) {
      const busy = holders(name)
        .map((o) => `pid ${o.pid} in ${o.cwd}`)
        .join('; ');
      log(`"${name}" busy (${slots} slot(s)): ${busy || 'held'}. Waiting...`);
      lastLog = now();
    }
    await wait(poll);
  }

  const loadStart = now();
  lastLog = 0;
  for (let reason = check(); reason; reason = check()) {
    if (now() - loadStart > loadWaitMs) {
      log(
        `still overloaded after ${loadWaitMs / 60_000} min (${reason}); starting anyway`,
      );
      break;
    }
    if (now() - lastLog >= 60_000) {
      log(`machine overloaded: ${reason}. Waiting before "${name}"...`);
      lastLog = now();
    }
    await wait(poll);
  }
  return slot;
}

async function main(argv) {
  const sep = argv.indexOf('--');
  const head = sep === -1 ? argv : argv.slice(0, sep);
  const cmd = sep === -1 ? [] : argv.slice(sep + 1);
  const name = head[0];
  const slotsAt = head.indexOf('--slots');
  const slots = slotsAt === -1 ? 1 : Number(head[slotsAt + 1]);
  if (!name || !cmd.length || !(slots >= 1)) {
    log('usage: resource-gate.mjs <name> [--slots N] -- <command> [args...]');
    process.exit(2);
  }

  const skip = process.env.CI || process.env.KITBASE_GATE === 'off';
  let slot = null;
  if (!skip) {
    try {
      slot = await gate(name, slots);
    } catch (error) {
      log(error.message);
      process.exit(75);
    }
  }
  const release = () => slot && rmSync(slot, { recursive: true, force: true });

  const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => child.kill(signal));
  child.on('error', (error) => {
    release();
    log(error.message);
    process.exit(127);
  });
  child.on('exit', (code, signal) => {
    release();
    process.exit(code ?? 128 + (constants.signals[signal] ?? 1));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2));
