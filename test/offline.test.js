import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readSw, stamp } from '../tools/stamp.js';

const root = new URL('../', import.meta.url);
const { files, version } = readSw();

test('офлайн-набор содержит всё, что нужно страницам', () => {
  const need = new Set();
  const visit = (path) => {
    if (need.has(path)) return;
    need.add(path);
    assert.ok(existsSync(new URL(path, root)), `нет файла ${path}`);
    if (!/\.(html|js|webmanifest)$/.test(path)) return;
    const code = readFileSync(new URL(path, root), 'utf8');
    const re = path.endsWith('.js') ? /(?:from |import\(|new URL\()'(\.[^']+)'/g
      : path.endsWith('.html') ? /(?:href|src)="([^"#:]+)"/g : /"src": "([^"]+)"/g;
    for (const [, ref] of code.matchAll(re)) {
      const url = new URL(ref, new URL(path, root));
      visit(url.pathname.slice(root.pathname.length) || 'index.html');
    }
  };
  ['index.html', 'chess.html'].forEach(visit);
  assert.deepEqual([...files].sort(), [...need].sort());
});

test('версия офлайн-набора обновлена (npm run stamp)', () => {
  assert.equal(version, stamp());
});
