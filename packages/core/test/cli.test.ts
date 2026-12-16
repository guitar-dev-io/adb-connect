import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { spawnSync } from 'child_process';
import { makeFake } from './helpers';

test('CLI: --verbose before the command does not swallow it', () => {
  const fake = makeFake({ devices: ['ABC device model:Pixel_8'] });
  try {
    const cli = path.join(__dirname, '..', 'src', 'cli.js');
    const r = spawnSync(process.execPath, [cli, '--adb', fake.adbPath, '--verbose', 'devices'], { encoding: 'utf8' });
    assert.equal(JSON.parse(r.stdout).type, 'devices', r.stderr);
  } finally {
    fake.cleanup();
  }
});
