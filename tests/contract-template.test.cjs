'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const template = require('../js/contract-template.js');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT } = require('../js/calculator.js');
const { KEYS, load } = require('../js/storage.js');
const { create: workspaceSync } = require('../js/workspace-sync.js');

test('Šablona doplní schválenou částku a zpracuje vložené hodnoty jako prostý text', () => {
  const content = 'Cena {{cena_s_dph}}\r\n\r\nObjednatel {{ OBJEDNATEL }} · žádost {{podminky}}';
  assert.equal(template.capture(content), content.replaceAll('\r\n', '\n'));
  assert.equal(
    template.expand(content, { cena_s_dph: '23 989 Kč', objednatel: 'A < B {{cena_s_dph}}' }),
    'Cena 23 989 Kč\n\nObjednatel A < B {{cena_s_dph}} · žádost —'
  );
  assert.throws(() => template.validate('{{cena__dph}}'), /Neznámé pole/);
  assert.throws(() => template.validate('{{ cena_s_dph'), /Zkontrolujte zápis/);
  assert.throws(() => template.validate('A\u0000B'), /nepovolené znaky/);
  assert.throws(() => template.validate('x'.repeat(40001)), /40 000 znaků/);
  assert.equal(template.capture(), '');
});

test('Nastavení uloží vlastní vzor odděleně podle dodavatele a výchozí lze bezpečně obnovit', () => {
  let confirmed = false;
  const app = appHarness({}, { confirm: () => confirmed });
  const by = (id) => app.document.getElementById('contractTemplate' + id);
  const patch = (text) => {
    by('Text').value = text;
    by('Save').click();
  };
  const settings = () => JSON.parse(app.stored.get(KEYS.settings)).rates;
  assert.equal(by('Text').value, '');
  patch('PedroPur pro {{objednatel}}.');
  assert.equal(settings().contractTemplate, 'PedroPur pro {{objednatel}}.');
  assert.equal(settings().chpb.contractTemplate, '');
  patch('Chyba {{neznama_polozka}}');
  assert.match(by('Status').textContent, /Neznámé pole/);
  assert.equal(settings().contractTemplate, 'PedroPur pro {{objednatel}}.');
  app.input('job_supplierProfile', 'CHPB');
  assert.equal(by('Text').value, '');
  patch('CHPB · {{cena_s_dph}}');
  assert.equal(settings().chpb.contractTemplate, 'CHPB · {{cena_s_dph}}');
  const restored = load(app.localStorage, DEFAULT, '2026-03-16').state;
  assert.equal(restored.rates.contractTemplate, 'PedroPur pro {{objednatel}}.');
  assert.equal(restored.rates.chpb.contractTemplate, 'CHPB · {{cena_s_dph}}');
  by('Reset').click();
  assert.equal(settings().chpb.contractTemplate, 'CHPB · {{cena_s_dph}}');
  confirmed = true;
  by('Reset').click();
  assert.equal(settings().chpb.contractTemplate, '');
  assert.equal(settings().contractTemplate, 'PedroPur pro {{objednatel}}.');
  app.input('job_supplierProfile', 'PP');
  assert.equal(by('Text').value, 'PedroPur pro {{objednatel}}.');
});

function file(name, bytes) {
  return new File([bytes], name);
}
test('Import TXT zachová český text a odmítne nepodporované nebo poškozené soubory', async () => {
  const text = 'Rozsah {{rozsah}}\r\nŽluťoučký kůň';
  assert.equal(await template.readFile(file('nabidka.TXT', text)), text.replaceAll('\r\n', '\n'));
  assert.equal(await template.readFile(file('nabidka.txt', Buffer.from('\uFEFFŠablona', 'utf16le'))), 'Šablona');
  await assert.rejects(template.readFile(file('napodobenina.docx', Buffer.from('<template>'))), /strukturu/);
  await assert.rejects(template.readFile(file('nepovoleny.html', '<b>HTML</b>')), /TXT nebo DOCX/);
  await assert.rejects(template.readFile(file('chyba.txt', Buffer.from([255]))), /UTF-8/);
  await assert.rejects(template.readFile(file('prazdny.txt', '   ')), /žádný text/);
});

test('Firemní synchronizace přenese vzory obou dodavatelů v existujícím záznamu nastavení', async () => {
  const first = appHarness();
  first.document.getElementById('contractTemplateText').value = 'Znění PedroPur {{cena_s_dph}}';
  first.document.getElementById('contractTemplateSave').click();
  first.input('job_supplierProfile', 'CHPB');
  first.document.getElementById('contractTemplateText').value = 'Znění CHPB {{cislo_smlouvy}}';
  first.document.getElementById('contractTemplateSave').click();
  const company = new Map();
  const fetchImpl = async (path, request) => {
    assert.equal(path, '/api/workspace');
    if (request.method !== 'POST') return Response.json({ items: [...company.values()] });
    const versions = {};
    for (const { key, value, expectedVersion } of JSON.parse(request.body).changes) {
      assert.equal(expectedVersion, company.get(key)?.version || 0);
      versions[key] = expectedVersion + 1;
      company.set(key, { key, version: versions[key], value });
    }
    return Response.json({ versions });
  };
  await workspaceSync({ storage: first.localStorage, fetchImpl }).start();
  assert.equal(company.get('settings').value.rates.contractTemplate, 'Znění PedroPur {{cena_s_dph}}');
  const second = new Map();
  const secondStorage = {
    getItem: (key) => second.get(key) ?? null,
    setItem: (key, value) => second.set(key, value),
    removeItem: (key) => second.delete(key),
  };
  await workspaceSync({ storage: secondStorage, fetchImpl }).start();
  const restored = load(secondStorage, DEFAULT, '2026-03-16').state;
  assert.equal(restored.rates.contractTemplate, 'Znění PedroPur {{cena_s_dph}}');
  assert.equal(restored.rates.chpb.contractTemplate, 'Znění CHPB {{cislo_smlouvy}}');
});
