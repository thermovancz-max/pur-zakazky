'use strict';
// Self-contained build; --clean creates the local app without example records or a map key.
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const inline = (s) => '<script>' + s.replace(/<\/script/gi, '<\\/script') + '</script>';
const args = process.argv.slice(2);
const clean = args.includes('--clean');
if (clean && (args.includes('--applicator') || args.includes('--sales-calendar'))) throw Error('--clean nelze kombinovat s ukázkovou rolí.');
const applicator = args.includes('--applicator');
const sales = args.includes('--sales-calendar');
const example = applicator ? 'applicator' : sales ? 'sales' : '';
const heading = clean ? 'Thermovan UX 1.1.0' : applicator ? 'Ukázka pro aplikátora' : sales ? 'Kalendář obchodníka' : 'Ukázka zakázky';
const demoPrefix = applicator ? 'pur-vzor-aplikator-' : sales ? 'pur-vzor-obchod-' : 'pur-vzor-';
const setup =
  "// Only seed a fresh example profile, never change the user's working quote.\ntry {\n if(storage && !storage.getItem(PURStorage.KEYS.draft) && !loaded.warning) Object.assign(j,{\n  distance:50,heatingPrice:4.8,strategy:1,number:'N-2026-024',customer:'Adam Vzorový',customerAddress:'Ukázková 12, 790 01 Jeseník',\n  address:'Ukázková 12, Jeseník',contact:'ukazka@example.invalid',advance:true,advancePercent:30\n });\n} catch {}\n";
const vendor = ['pdfmake.min.js', 'vfs_fonts.js', 'offer-model-pdf.js']
  .map((x) => inline(read('public/pdf/' + x)))
  .join('\n');
const html = read('index.html')
  .replace('<html lang="cs">', clean ? '<html lang="cs" data-standalone>' : example ? '<html lang="cs" data-example="' + example + '">' : '<html lang="cs" data-example>')
  .replace('<title>PUR | Kalkulačka</title>', '<title>PUR | ' + heading + '</title>')
  .replace(/<link rel="(?:manifest|apple-touch-icon|icon)"[^>]*>/g, '')
  .replace(
    /<link rel="stylesheet" href="\.\/([^"]+)"[^>]*>/g,
    (_, name) => '<style>' + read(name) + '</style>'
  )
  .replace(
    './public/mapy/logo.svg',
    'data:image/svg+xml;base64,' + Buffer.from(read('public/mapy/logo.svg')).toString('base64')
  )
  .replace(/<script src="\.\/([^"]+)">\s*<\/script>/g, (_, file) => {
    if (file === 'js/mapy-config.js') return inline('globalThis.PUR_MAPY_CONFIG=null;');
    let source = read(file);
    if (!clean) source = source.replaceAll('pur-kalkulacka-', demoPrefix + 'kalkulacka-');
    if (file === 'js/app.js') {
      source = source
        .replace(/\r?\nbuildForm\(\);/, () => '\n' + (clean ? '' : setup) + 'buildForm();')
        .replace(
          "if ('serviceWorker' in navigator",
          "if (!document.documentElement.hasAttribute('data-example') && !document.documentElement.hasAttribute('data-standalone') && 'serviceWorker' in navigator"
        );
      return vendor + inline(source);
    }
    if (file === 'js/orders.js')
      return '<script type="text/plain" id="orderTheme">' + read('jobs.css') + '</script>' + inline(source);
    return inline(source);
  })
  .replace(
    '</body>',
    () =>
      ['pdfmake-LICENSE.txt', 'roboto-LICENSE.txt']
        .map(
          (f) =>
            '<template>' +
            read('public/pdf/' + f)
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;') +
            '</template>'
        )
        .join('') + '</body>'
  );
if ((!clean && !html.includes('N-2026-024')) || html.includes('<script src='))
  throw Error('Zkontrolujte samostatné sestavení.');
fs.writeFileSync(args.find((arg) => !arg.startsWith('--')) ||
  (clean ? 'PUR-Thermovan-UX-1.1.0.html' : applicator ? 'PUR-aplikator.html' : sales ? 'PUR-kalendar-obchodnik.html' : 'PUR-zakazky-ukazka.html'), html);
