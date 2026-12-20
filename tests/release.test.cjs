'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const root = path.join(__dirname, '..');

test('static entry references existing local assets and no duplicate element IDs', () => {
  const { document } = parseHTML(fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
  const ids = [...document.querySelectorAll('[id]')].map(element => element.id);
  assert.equal(ids.length, new Set(ids).size);
  for (const element of document.querySelectorAll('script[src],link[href]')) {
    const value = element.getAttribute('src') || element.getAttribute('href');
    assert.ok(value.startsWith('./'), 'Static assets stay local: ' + value);
    assert.ok(fs.existsSync(path.join(root, value)), 'Missing deployable asset: ' + value);
  }
  assert.equal(document.querySelectorAll('script:not([src])').length, 0);
  const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"]')].map(element => element.getAttribute('href'));
  assert.ok(stylesheets.includes('./styles.css'));
  assert.ok(stylesheets.indexOf('./workspace.css') > stylesheets.indexOf('./styles.css'),
    'Workspace styles must load after the base stylesheet');
});
