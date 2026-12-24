import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gate, holders, overloaded, tryAcquire } from './resource-gate.mjs';

const fresh = () => mkdtempSync(join(tmpdir(), 'gate-'));

test('one slot is taken once, then refused while its owner lives', () => {
  const root = fresh();
  const first = tryAcquire('e2e', 1, { root, pid: 111, isAlive: () => true });
  assert.ok(first);
  assert.equal(JSON.parse(readFileSync(join(first, 'owner.json'))).pid, 111);
  assert.equal(
    tryAcquire('e2e', 1, { root, pid: 222, isAlive: () => true }),
    null,
  );
  assert.equal(holders('e2e', { root }).length, 1);
});

test('a slot whose owner died is reclaimed', () => {
  const root = fresh();
  tryAcquire('e2e', 1, { root, pid: 111, isAlive: () => true });
  const slot = tryAcquire('e2e', 1, {
    root,
    pid: 222,
    isAlive: (pid) => pid !== 111,
  });
  assert.ok(slot);
  assert.equal(JSON.parse(readFileSync(join(slot, 'owner.json'))).pid, 222);
});

test('several slots let that many runs in', () => {
  const root = fresh();
  const opts = { root, isAlive: () => true };
  assert.ok(tryAcquire('test', 2, { ...opts, pid: 1 }));
  assert.ok(tryAcquire('test', 2, { ...opts, pid: 2 }));
  assert.equal(tryAcquire('test', 2, { ...opts, pid: 3 }), null);
});

test('overloaded reports high load and low free memory, else null', () => {
  assert.match(overloaded({ load: 41, cpus: 8, freeMiB: 4000 }), /load 41/);
  assert.match(overloaded({ load: 2, cpus: 8, freeMiB: 500 }), /free 500 MiB/);
  assert.equal(overloaded({ load: 2, cpus: 8, freeMiB: 4000 }), null);
  assert.equal(overloaded({ load: 2, cpus: 8, freeMiB: null }), null);
});

test('gate waits for a slot, then for load, then proceeds', async () => {
  let clock = 0;
  let tries = 0;
  let checks = 0;
  const slot = await gate('e2e', 1, {
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    pollMs: 1000,
    tryAcquire: () => (++tries < 3 ? null : '/slot'),
    overloaded: () => (++checks < 3 ? 'busy' : null),
  });
  assert.equal(slot, '/slot');
  assert.equal(tries, 3);
  assert.equal(checks, 3);
});

test('gate gives up on load after the limit but still runs', async () => {
  let clock = 0;
  const slot = await gate('e2e', 1, {
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    pollMs: 60_000,
    tryAcquire: () => '/slot',
    overloaded: () => 'busy',
  });
  assert.equal(slot, '/slot');
});

test('an ownerless slot is held while fresh and reclaimed once old', () => {
  const root = fresh();
  const dir = join(root, 'e2e-0');
  mkdirSync(dir);
  assert.equal(
    tryAcquire('e2e', 1, { root, pid: 1, isAlive: () => true }),
    null,
  );
  const old = new Date(Date.now() - 60_000);
  utimesSync(dir, old, old);
  assert.ok(tryAcquire('e2e', 1, { root, pid: 1, isAlive: () => true }));
});
