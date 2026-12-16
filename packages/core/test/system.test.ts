import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { mergeServices, SystemMdns } from '../src/discovery/system';
import { MdnsService, serviceKey } from '../src/discovery/parse';
import { until } from './helpers';

const svc = (over: Partial<MdnsService> & Pick<MdnsService, 'name' | 'endpoint'>): MdnsService => {
  const [host, port] = over.endpoint.split(':');
  return { type: 'connect', host, port: Number(port), ...over };
};

test('mergeServices: adb wins on conflicts, system-only entries are added, sorted by serviceKey', () => {
  const fromAdb = [
    svc({ name: 'adb-A-1', endpoint: '192.168.1.10:5555' }),
    svc({ name: 'adb-B-2', endpoint: '192.168.1.20:5555' }),
  ];
  const fromSystem = [
    // Same type+name as an adb entry but a different endpoint: adb must win.
    svc({ name: 'adb-A-1', endpoint: '10.0.0.1:9999' }),
    // System-only entry: added.
    svc({ name: 'adb-C-3', endpoint: '192.168.1.30:5555' }),
  ];

  const merged = mergeServices(fromAdb, fromSystem);

  assert.equal(merged.length, 3);
  const a = merged.find(s => s.name === 'adb-A-1')!;
  assert.equal(a.endpoint, '192.168.1.10:5555', 'adb endpoint wins on conflict');
  assert.ok(merged.some(s => s.name === 'adb-C-3'), 'system-only entry added');

  const keys = merged.map(serviceKey);
  assert.deepEqual(keys, [...keys].sort((x, y) => x.localeCompare(y)), 'sorted by serviceKey');
});

test('mergeServices: a pairing and a connect service with the same name are distinct keys', () => {
  const merged = mergeServices(
    [svc({ name: 'adb-A-1', type: 'connect', endpoint: '192.168.1.10:5555' })],
    [svc({ name: 'adb-A-1', type: 'pairing', endpoint: '192.168.1.10:43210' })],
  );
  assert.equal(merged.length, 2, 'type is part of the identity');
});

test('SystemMdns: supported only on darwin/linux, reports an empty list before start', () => {
  const noop = () => undefined;
  assert.equal(new SystemMdns(noop, { platform: 'darwin' }).supported, true);
  assert.equal(new SystemMdns(noop, { platform: 'linux' }).supported, true);
  assert.equal(new SystemMdns(noop, { platform: 'win32' }).supported, false);
  assert.deepEqual(new SystemMdns(noop, { platform: 'darwin' }).list, []);
});

test('SystemMdns: start is a no-op on an unsupported platform', () => {
  let changes = 0;
  const sys = new SystemMdns(() => changes++, { platform: 'win32' });
  sys.start();
  assert.equal(changes, 0);
  assert.deepEqual(sys.list, []);
  sys.stop();
});

/** Put a scripted mDNS tool first on PATH; `events` is a file it follows for browse output. */
async function withTool(name: string, script: (events: string) => string, run: (push: (line: string) => void) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-mdns-'));
  const events = path.join(dir, 'events');
  fs.writeFileSync(events, '');
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${script(events)}\n`, { mode: 0o755 });
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}:${oldPath}`;
  try {
    await run(line => fs.appendFileSync(events, line + '\n'));
  } finally {
    process.env.PATH = oldPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('SystemMdns (dns-sd): renamed instance wins, and removing one keeps the other', async () => {
  const script = (events: string) => `case "$1" in
-B) [ "$2" = _adb-tls-connect._tcp ] && exec tail -n +1 -f "${events}"; exec sleep 5;;
-L) case "$2" in *"(2)") p=2222;; *) p=1111;; esac; echo "x can be reached at Android.local.:$p (interface 14)"; exec sleep 5;;
-G) echo "0:00 Add 2 14 Android.local. 192.168.1.10 120"; exec sleep 5;;
esac`;
  await withTool('dns-sd', script, async push => {
    const sys = new SystemMdns(() => undefined, { platform: 'darwin' });
    const ports = () => sys.list.map(s => `${s.name}:${s.port}`).join();
    const ev = (kind: string, name: string) => push(`18:10:19.983  ${kind}        3  14 local.               _adb-tls-connect._tcp. ${name}`);
    try {
      sys.start();
      ev('Add', 'adb-A-1');
      await until(() => ports() === 'adb-A-1:1111', 3000, 'base name');
      ev('Add', 'adb-A-1 (2)');
      await until(() => ports() === 'adb-A-1:2222', 3000, 'renamed instance');
      ev('Rmv', 'adb-A-1 (2)');
      await until(() => ports() === 'adb-A-1:1111', 3000, 'fallback to base name');
      ev('Rmv', 'adb-A-1');
      await until(() => ports() === '', 3000, 'empty list');
    } finally {
      sys.stop();
    }
  });
});

test('SystemMdns (avahi): escaped names are normalised and can be removed', async () => {
  const script = (events: string) => `[ "$4" = _adb-tls-connect._tcp ] && exec tail -n +1 -f "${events}"; exec sleep 5`;
  await withTool('avahi-browse', script, async push => {
    const sys = new SystemMdns(() => undefined, { platform: 'linux' });
    const name = 'adb-A-1\\032\\0402\\041';
    try {
      sys.start();
      push(`=;wlan0;IPv4;${name};_adb-tls-connect._tcp;local;Android.local;192.168.1.10;37123;`);
      await until(() => sys.list[0]?.endpoint === '192.168.1.10:37123', 3000, 'resolved');
      assert.equal(sys.list[0].name, 'adb-A-1');
      push(`-;wlan0;IPv4;${name};_adb-tls-connect._tcp;local`);
      await until(() => sys.list.length === 0, 3000, 'removed');
    } finally {
      sys.stop();
    }
  });
});
