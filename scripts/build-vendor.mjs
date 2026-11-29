import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const packages = [
  ['codemirror', 'node_modules/codemirror/dist/index.js', 'codemirror.js'],
  ['crelt', 'node_modules/crelt/index.js', 'crelt.js'],
  ['style-mod', 'node_modules/style-mod/src/style-mod.js', 'style-mod.js'],
  ['w3c-keyname', 'node_modules/w3c-keyname/index.js', 'w3c-keyname.js'],
  ['@marijn/find-cluster-break', 'node_modules/@marijn/find-cluster-break/src/index.js', 'marijn-find-cluster-break.js'],
  ['@codemirror/autocomplete', 'node_modules/@codemirror/autocomplete/dist/index.js', 'codemirror-autocomplete.js'],
  ['@codemirror/commands', 'node_modules/@codemirror/commands/dist/index.js', 'codemirror-commands.js'],
  ['@codemirror/lang-sql', 'node_modules/@codemirror/lang-sql/dist/index.js', 'codemirror-lang-sql.js'],
  ['@codemirror/language', 'node_modules/@codemirror/language/dist/index.js', 'codemirror-language.js'],
  ['@codemirror/lint', 'node_modules/@codemirror/lint/dist/index.js', 'codemirror-lint.js'],
  ['@codemirror/search', 'node_modules/@codemirror/search/dist/index.js', 'codemirror-search.js'],
  ['@codemirror/state', 'node_modules/@codemirror/state/dist/index.js', 'codemirror-state.js'],
  ['@codemirror/streamparser', 'node_modules/@codemirror/streamparser/dist/index.js', 'codemirror-streamparser.js'],
  ['@codemirror/view', 'node_modules/@codemirror/view/dist/index.js', 'codemirror-view.js'],
  ['@lezer/common', 'node_modules/@lezer/common/dist/index.js', 'lezer-common.js'],
  ['@lezer/highlight', 'node_modules/@lezer/highlight/dist/index.js', 'lezer-highlight.js'],
  ['@lezer/lr', 'node_modules/@lezer/lr/dist/index.js', 'lezer-lr.js']
];

const map = new Map(packages.map(([name, , out]) => [name, `./${out}`]));

await mkdir('vendor/codemirror', { recursive: true });
await mkdir('vendor/sqljs', { recursive: true });

for (const [name, src, out] of packages) {
  let code = await readFile(src, 'utf8');
  code = code.replace(/^(import(?:\s+[^'"]*?\s+from)?\s*|export(?:\s+[^'"]*?\s+from)\s*)(['"])([^'"]+)\2/gm, (full, prefix, quote, spec) => {
    if (map.has(spec)) return `${prefix}${quote}${map.get(spec)}${quote}`;
    if (!spec.startsWith('.') && !spec.startsWith('/')) {
      throw new Error(`Unmapped import "${spec}" in ${name} (${src})`);
    }
    return full;
  });
  await writeFile(join('vendor/codemirror', out), code);
}

await copyFile('node_modules/sql.js/dist/sql-wasm.js', 'vendor/sqljs/sql-wasm.cjs');
await copyFile('node_modules/sql.js/dist/sql-wasm.wasm', 'vendor/sqljs/sql-wasm.wasm');
await copyFile('node_modules/sql.js/dist/sql-wasm-browser.wasm', 'vendor/sqljs/sql-wasm-browser.wasm');
const sqlBrowserRaw = await readFile('node_modules/sql.js/dist/sql-wasm-browser.js', 'utf8');
const sqlBrowserEsm = `let module;\nlet exports;\n${sqlBrowserRaw}\nexport default initSqlJs;\n`;
await writeFile('vendor/sqljs/sql-wasm-browser-esm.js', sqlBrowserEsm);

const licenseNotices = [];
for (const [pkg, file] of [
  ['sql.js', 'node_modules/sql.js/LICENSE'],
  ['codemirror', 'node_modules/codemirror/LICENSE'],
  ['@codemirror/lang-sql', 'node_modules/@codemirror/lang-sql/LICENSE'],
  ['@lezer/common', 'node_modules/@lezer/common/LICENSE'],
  ['crelt', 'node_modules/crelt/LICENSE'],
  ['style-mod', 'node_modules/style-mod/LICENSE'],
  ['w3c-keyname', 'node_modules/w3c-keyname/LICENSE']
]) {
  try {
    const text = await readFile(file, 'utf8');
    const pj = JSON.parse(await readFile(join(dirname(file), 'package.json'), 'utf8'));
    licenseNotices.push(`=== ${pkg} (${pj.version}) ===\n${text.trim()}\n`);
  } catch {}
}

await writeFile('vendor/LICENSES.txt', licenseNotices.join('\n'));
console.log(`Built ${packages.length} CodeMirror ES modules, sql-wasm.{js,wasm}, and vendor/LICENSES.txt`);
