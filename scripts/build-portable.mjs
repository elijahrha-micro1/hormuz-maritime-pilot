import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFile(resolve(root, 'public', path), 'utf8');
const [
  template, leaflet, license, leafletStyles, styles, replay, chart, app, snapshot, geography
] = await Promise.all([
  'index.html', 'vendor/leaflet.js', 'vendor/leaflet.LICENSE.txt', 'vendor/leaflet.css', 'styles.css',
  'replay.js', 'chart.js', 'app.js', 'data/snapshot.json', 'data/gulf.geojson'
].map(read));

const scripts = [replay, chart, app].join('\n')
  .replace(/^import .*;\r?$/gm, '')
  .replace(/^export /gm, '');
new Script(scripts, { filename: 'portable-app.js' });
const inlineData = (url, json) =>
  `<script type="application/json" id="${url}">${json.replaceAll('<', '\\u003c')}</script>`;
const source = template
  .replace('<link rel="stylesheet" href="/vendor/leaflet.css">', () => `<style>\n${leafletStyles}</style>`)
  .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>\n${styles}</style>`)
  .replace('<script defer src="/vendor/leaflet.js"></script>', () =>
    `<!--\n${license.replaceAll('--', '—')}-->\n<script>\n${leaflet.replace(/^\/\/# sourceMappingURL=.*$/gm, '')}\n</script>`)
  .replace('<script type="module" src="/app.js"></script>', () => [
    inlineData('/data/snapshot.json', snapshot),
    inlineData('/data/gulf.geojson', geography)
  ].join('\n'))
  .replace('</body>', () => `<script>\n(() => {\n'use strict';\n${scripts}\n})();\n</script>\n</body>`);

await writeFile(resolve(root, 'replay.html'), source);
console.log('Built replay.html');
