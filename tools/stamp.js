// Версия офлайн-набора — хеш его файлов. Запуск: npm run stamp

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (f) => new URL(`../${f}`, import.meta.url);

export function readSw() {
  const code = readFileSync(at('sw.js'), 'utf8');
  const version = code.match(/const VERSION = '(.*)';/)[1];
  const files = [...code.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return { code, version, files };
}

export function stamp() {
  const { code, files } = readSw();
  const h = createHash('sha256').update(code.replace(/const VERSION = '.*';/, ''));
  for (const f of files) h.update(`\0${f}\0`).update(readFileSync(at(f)));
  return h.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = stamp();
  writeFileSync(at('sw.js'), readSw().code.replace(/const VERSION = '.*';/, `const VERSION = '${v}';`));
  console.log(v);
}
