import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const cliDirectory = resolve('node_modules/@capacitor/cli');
// Production-only installs omit the native build tools.
if (existsSync(cliDirectory)) {
  const file = resolve(cliDirectory, 'dist/util/template.js');
  const source = await readFile(file, 'utf8');
  // Capacitor 5 calls .default.extract. tar 8 exposes extract directly to CommonJS.
  const original = 'tslib_1.__importDefault(require("tar"))';
  const compatible = '{ default: require("tar") }';
  if (!source.includes('tar_1.default.extract(') || (!source.includes(original) && !source.includes(compatible))) {
    throw new Error('Capacitor CLI template loader changed. Review the tar compatibility patch.');
  }
  if (source.includes(original)) await writeFile(file, source.replace(original, compatible));
}
