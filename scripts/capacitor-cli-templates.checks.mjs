import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const cli = resolve('node_modules/@capacitor/cli');
const { extractTemplate } = createRequire(import.meta.url)(join(cli, 'dist/util/template.js'));

test('Capacitor CLI extracts its Android, iOS and Cordova templates', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'kirana-cap-templates-'));
  try {
    const assets = join(cli, 'assets');
    const templates = (await readdir(assets)).filter((name) => name.endsWith('.tar.gz'));
    assert.ok(templates.includes('android-template.tar.gz') && templates.includes('ios-template.tar.gz'));
    for (const name of templates) {
      const dir = join(tmp, name);
      await extractTemplate(join(assets, name), dir);
      assert.ok((await readdir(dir)).length, `${name} extracted no files`);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
