import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'node_modules', 'modern-screenshot');
const target = join(root, 'web', 'vendor', 'modern-screenshot');
const { version, license, repository } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));

mkdirSync(target, { recursive: true });
copyFileSync(join(source, 'dist', 'index.mjs'), join(target, 'index.mjs'));
copyFileSync(join(source, 'LICENSE'), join(target, 'LICENSE'));
writeFileSync(join(target, 'manifest.json'), `${JSON.stringify({ name: 'modern-screenshot', version, license, repository: repository.url }, null, 2)}\n`);
console.log(`modern-screenshot ${version} vendored`);
