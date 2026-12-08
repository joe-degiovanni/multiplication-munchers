// Cheap static checks for the site in src/: every local file referenced from
// index.html exists, and every element id the game script looks up is present.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = 'src';
const html = readFileSync(join(root, 'index.html'), 'utf8');
const js = readFileSync(join(root, 'js', 'game.js'), 'utf8');
const problems = [];

for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
  if (!existsSync(join(root, ref))) problems.push(`index.html references missing file: ${ref}`);
}
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
for (const [, id] of js.matchAll(/\$\('([^']+)'\)/g)) {
  if (!ids.has(id)) problems.push(`game.js uses #${id} but index.html has no such element`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Site OK (${ids.size} element ids checked).`);
