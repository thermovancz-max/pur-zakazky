// Dependency-free ESM Worker. Only files on this explicit list are published.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const output = path.resolve(process.argv[3] || 'dist/server/index.js');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};
const runtime = [
  'js/route-start.js', 'navigation.css', 'contract-template.css', 'js/contract-template.js', 'js/navigation.js',
  'jobs.css', 'js/order-store.js', 'js/orders.js', 'js/workspace-sync.js', 'js/backup.js', 'js/offer-numbers.js',
  'index.html', 'robots.txt', 'manifest.webmanifest', 'sw.js',
  'styles.css', 'workspace.css', 'client.css', 'offer.css',
  'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png',
  'js/app.js', 'js/calculator.js', 'js/customer-contact.js', 'js/storage.js', 'js/offers.js', 'js/maps.js', 'js/routing.js',
  'public/mapy/logo.svg', 'public/chytra-pena-logo.png', 'public/pdf/offer-model-pdf.js', 'public/pdf/offer-pdf.js',
  'public/pdf/pdfmake.min.js', 'public/pdf/pdfmake-LICENSE.txt',
  'public/pdf/vfs_fonts.js', 'public/pdf/roboto-LICENSE.txt',
];

const files = {};
for (const name of runtime) {
  const ext = path.extname(name);
  const binary = ext === '.png';
  files['/' + name] = [types[ext], fs.readFileSync(path.join(root, name), binary ? 'base64' : 'utf8'), binary];
}
// Ignore even a locally configured key. The only shared key is a Sites runtime secret.
files['/js/mapy-config.js'] = [types['.js'], 'globalThis.PUR_MAPY_CONFIG = {server: true};\n', false];
const app = fs.readFileSync(new URL('./worker.mjs', import.meta.url), 'utf8');
const client = files['/js/maps.js'][1];
const bundle = [
  app, 'const maps = (() => { const module = {exports:{}};', client, 'return module.exports; })();',
  'const files = ' + JSON.stringify(files) + ';',
  'export default createWorker(files, maps);', '',
].join('\n');

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, bundle);
console.log('PUR Worker:', Object.keys(files).length, 'assets,', Buffer.byteLength(bundle), 'bytes');
