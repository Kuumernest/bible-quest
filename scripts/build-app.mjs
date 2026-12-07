#!/usr/bin/env node
// Builds the offline app files into app/www for the Android (Capacitor) and
// Windows (Electron) apps:
//   - a copy of public/ with every Bible, dictionary and commentary file
//   - <html data-offline="1">, which makes the game run on the device
//   - js/offline/engine.js: server/ bundled with sql.js (app/engine/local-api.js)
//
//   node scripts/build-app.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const WWW = path.join(ROOT, 'app', 'www');

fs.rmSync(WWW, { recursive: true, force: true });
// Not needed in the apps: the service worker (files are already local) and the
// web install manifest.
const SKIP = new Set(['sw.js']);
fs.cpSync(PUBLIC, WWW, { recursive: true, filter: (src) => !SKIP.has(path.relative(PUBLIC, src)) });

const indexPath = path.join(WWW, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
if (!html.includes('<html lang="en">')) throw new Error('index.html: <html lang="en"> not found');
html = html.replace('<html lang="en">', '<html lang="en" data-offline="1">');
fs.writeFileSync(indexPath, html);

const OUT = path.join(WWW, 'js', 'offline');
await build({
  entryPoints: [path.join(ROOT, 'app', 'engine', 'local-api.js')],
  outfile: path.join(OUT, 'engine.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome110'],
  minify: true,
  legalComments: 'inline',
  loader: { '.json': 'json' },
  // Keep the session cookie the server sets (app/engine/local-response.js).
  inject: [path.join(ROOT, 'app', 'engine', 'local-response.js')],
  define: { Response: 'LocalResponse' },
  logLevel: 'warning',
});
fs.copyFileSync(path.join(ROOT, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm'), path.join(OUT, 'sql-wasm-browser.wasm'));

let files = 0;
let bytes = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
})(WWW);
console.log(`app/www: ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
