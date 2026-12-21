(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PURContractTemplate = factory();
})(globalThis, function () {
  'use strict';

  const maxLength = 40000;
  const fields = {
    zakazka: 'Číslo zakázky',
    cislo_smlouvy: 'Číslo smlouvy',
    cislo_nabidky: 'Číslo nabídky',
    datum_nabidky: 'Datum vystavení nabídky',
    datum_prijeti: 'Datum přijetí nabídky',
    objednatel: 'Jméno objednatele',
    adresa_objednatele: 'Adresa objednatele',
    ico_objednatele: 'IČO objednatele',
    kontakt_objednatele: 'Kontakt objednatele',
    zhotovitel: 'Jméno zhotovitele',
    adresa_zhotovitele: 'Adresa zhotovitele',
    ico_zhotovitele: 'IČO zhotovitele',
    kontakt_zhotovitele: 'Kontakt zhotovitele',
    misto_realizace: 'Místo realizace',
    predmet_dila: 'Předmět díla',
    rozsah: 'Množství a jednotka',
    tloustka: 'Tloušťka',
    lhuta: 'Sjednaná lhůta',
    termin_vyjezdu: 'Termín výjezdu',
    cena_bez_dph: 'Cena bez DPH',
    sazba_dph: 'Režim DPH',
    dph: 'Částka DPH',
    cena_s_dph: 'Celkem včetně DPH',
    zaloha: 'Sjednaná záloha',
    doplatek: 'Doplatek po záloze',
    podminky: 'Dohodnuté podmínky zakázky',
    podminky_nabidky: 'Podmínky uvedené v nabídce',
  };
  const sample = [
    '1. Předmět smlouvy',
    'Zhotovitel {{zhotovitel}} provede pro objednatele {{objednatel}} dílo v místě {{misto_realizace}}.',
    'Rozsah a skladba díla jsou uvedené v přijaté nabídce č. {{cislo_nabidky}}.',
    '',
    '2. Cena a dohodnuté podmínky',
    'Sjednaná cena díla včetně DPH činí {{cena_s_dph}}. Sjednaná záloha činí {{zaloha}}, doplatek {{doplatek}}.',
    '{{podminky}}',
    '',
    '3. Předání díla',
    'Strany zaznamenají provedené práce a případné výhrady v předávacím protokolu.',
  ].join('\n');
  const token = /{{\s*([a-z0-9_]+)\s*}}/gi;

  function validate(value) {
    if (typeof value !== 'string') throw Error('Vzor smlouvy musí být text.');
    const text = value.replace(/\r\n?/g, '\n').trim();
    if (text.length > maxLength) throw Error('Vzor smlouvy smí mít nejvýše 40 000 znaků.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
      throw Error('Vzor smlouvy obsahuje nepovolené znaky.');
    const remainder = text.replace(token, (match, key) => {
      if (!Object.hasOwn(fields, key.toLowerCase())) throw Error('Neznámé pole ' + match + '.');
      return '';
    });
    if (remainder.includes('{{') || remainder.includes('}}'))
      throw Error('Zkontrolujte zápis dynamického pole, například {{cislo_smlouvy}}.');
    return text;
  }

  function capture(value) {
    return typeof value === 'string' && value.trim() ? validate(value) : '';
  }

  function expand(value, data) {
    return validate(value).replace(token, (_, key) => {
      const field = key.toLowerCase();
      const replacement = Object.hasOwn(data, field) ? data[field] : '';
      return replacement == null || replacement === '' ? '—' : String(replacement);
    });
  }

  function settingsMarkup() {
    const choices = Object.entries(fields).map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('');
    return `<details class="section" id="contractTemplateSettings"><summary>Vzor smlouvy o dílo</summary>
    <div class="contractTemplatePanel">
      <p>Vzor platí pro vybraného dodavatele a uloží se do nově založených zakázek. Cena v PDF vychází z přijaté nabídky.</p>
      <label for="contractTemplateText">Vlastní text smlouvy</label>
      <textarea id="contractTemplateText" rows="11" maxlength="${maxLength}" placeholder="Prázdný text použije výchozí vzor."></textarea>
      <div class="contractTemplateTools">
        <label for="contractTemplateField">Dynamické pole</label>
        <select id="contractTemplateField">${choices}</select>
        <button id="contractTemplateInsert" class="btn" type="button">Vložit pole</button>
        <button id="contractTemplateSample" class="btn" type="button">Vložit ukázkový text</button>
      </div>
      <p>Pole se v PDF doplní z konkrétní zakázky. Odstavce oddělte prázdným řádkem.</p>
      <label for="contractTemplateFile">Načíst text ze souboru TXT nebo DOCX</label>
      <input id="contractTemplateFile" type="file" accept=".txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document">
      <p>Z Wordu se přenese text hlavní části dokumentu včetně odstavců. Před uložením zkontrolujte pořadí textu z tabulek.</p>
      <div class="contractTemplateTools">
        <button id="contractTemplateSave" class="btn primary" type="button">Uložit vzor</button>
        <button id="contractTemplateReset" class="btn" type="button">Použít výchozí vzor</button>
      </div>
      <p id="contractTemplateStatus" role="status" aria-live="polite"></p>
    </div></details>`;
  }

  function bind(panel, current, store) {
    const by = (id) => panel.querySelector('#contractTemplate' + id);
    const text = by('Text');
    const status = by('Status');
    const input = by('File');
    let revision = 0;
    function say(message, error = false) {
      status.textContent = message;
      status.classList.toggle('contractTemplateError', error);
    }
    function reload() {
      revision++;
      text.value = current() || '';
      input.value = '';
      say(text.value ? 'Uložen vlastní vzor.' : 'Používá se výchozí vzor.');
    }
    function save(value) {
      try {
        const content = validate(value);
        if (!store(content)) return say('Vzor se nepodařilo uložit. Zkuste to znovu.', true);
        reload();
      } catch (error) {
        say(error.message, true);
      }
    }
    text.oninput = () => { revision++; say('Změny vzoru čekají na uložení.'); };
    by('Save').onclick = () => save(text.value);
    by('Reset').onclick = () => {
      if ((text.value || current()) && !globalThis.confirm('Použít výchozí vzor u budoucích zakázek? Vlastní text bude z nastavení odebrán.'))
        return;
      save('');
    };
    by('Insert').onclick = () => {
      const value = '{{' + by('Field').value + '}}';
      const start = text.selectionStart ?? text.value.length;
      const end = text.selectionEnd ?? start;
      if (text.value.length - (end - start) + value.length > maxLength) {
        say('Vzor smlouvy smí mít nejvýše 40 000 znaků.', true);
        return;
      }
      text.setRangeText(value, start, end, 'end');
      text.oninput();
      text.focus();
    };
    by('Sample').onclick = () => {
      if (text.value && !globalThis.confirm('Nahradit text v editoru ukázkou? Uložený vzor se změní až po uložení.'))
        return;
      text.value = sample;
      text.oninput();
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      if (text.value && !globalThis.confirm('Načíst soubor místo textu v editoru? Uložený vzor se změní až po uložení.'))
        return;
      const requested = ++revision;
      say('Načítám text…');
      try {
        const content = await readFile(file);
        if (requested !== revision || !panel.isConnected) return;
        text.value = content;
        say('Soubor je načtený. Zkontrolujte text a uložte vzor.');
      } catch (error) {
        if (requested === revision && panel.isConnected) say(error.message, true);
      }
    };
    reload();
    return reload;
  }

  const fileLimit = 6 * 1024 * 1024;
  const xmlLimit = 512 * 1024;
  const wordNamespaces = [
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'http://purl.oclc.org/ooxml/wordprocessingml/main',
  ];

  function wordEntry(bytes) {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (offset) => data.getUint16(offset, true);
    const u32 = (offset) => data.getUint32(offset, true);
    const invalid = () => Error('Soubor DOCX nemá podporovanou strukturu.');
    let end = bytes.length - 22;
    for (; end >= Math.max(0, bytes.length - 65557); end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    if (end < Math.max(0, bytes.length - 65557) || u16(end + 4) || u16(end + 6)) throw invalid();
    const count = u16(end + 10);
    const directoryStart = u32(end + 16);
    const directoryEnd = directoryStart + u32(end + 12);
    if (count > 2048 || count !== u16(end + 8) || directoryEnd > end) throw invalid();
    for (let cursor = directoryStart, i = 0; i < count; i++) {
      if (cursor + 46 > directoryEnd || u32(cursor) !== 0x02014b50) throw invalid();
      const nameStart = cursor + 46;
      const nameEnd = nameStart + u16(cursor + 28);
      const next = nameEnd + u16(cursor + 30) + u16(cursor + 32);
      if (next > directoryEnd) throw invalid();
      const name = new TextDecoder().decode(bytes.subarray(nameStart, nameEnd));
      if (name === 'word/document.xml') {
        const method = u16(cursor + 10);
        const compressed = u32(cursor + 20);
        const size = u32(cursor + 24);
        const local = u32(cursor + 42);
        if (u16(cursor + 8) & 1 || ![0, 8].includes(method) || local + 30 > directoryStart ||
            u32(local) !== 0x04034b50 || u16(local + 8) !== method) throw invalid();
        if (size > xmlLimit) throw Error('Textová část dokumentu DOCX je příliš velká.');
        const start = local + 30 + u16(local + 26) + u16(local + 28);
        if (start + compressed > directoryStart || (method === 0 && compressed !== size)) throw invalid();
        return { method, size, bytes: bytes.subarray(start, start + compressed) };
      }
      cursor = next;
    }
    throw Error('V souboru DOCX se nepodařilo najít hlavní text dokumentu.');
  }

  async function unpackWord(bytes) {
    const entry = wordEntry(bytes);
    if (entry.method === 0) return entry.bytes;
    let inflater;
    try { inflater = new DecompressionStream('deflate-raw'); }
    catch { throw Error('Tento prohlížeč nepodporuje načtení DOCX. Ve Wordu uložte kopii jako prostý text UTF-8.'); }
    const reader = new Blob([entry.bytes]).stream().pipeThrough(inflater).getReader();
    const output = new Uint8Array(entry.size);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > output.length) {
          await reader.cancel();
          throw Error();
        }
        output.set(value, offset);
        offset += value.length;
      }
    } catch { throw Error('Text dokumentu DOCX se nepodařilo rozbalit.'); }
    if (offset !== output.length) throw Error('Text dokumentu DOCX je neúplný.');
    return output;
  }

  function wordText(xml, Parser) {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Soubor DOCX obsahuje nepodporované XML.');
    if (!Parser) throw Error('Tento prohlížeč nepodporuje načtení DOCX.');
    const doc = new Parser().parseFromString(xml, 'application/xml');
    const namespace = doc.documentElement?.namespaceURI;
    if (!wordNamespaces.includes(namespace) || doc.documentElement.localName !== 'document')
      throw Error('Text dokumentu DOCX se nepodařilo přečíst.');
    const body = doc.getElementsByTagNameNS(namespace, 'body')[0];
    if (!body) throw Error('V dokumentu DOCX chybí hlavní text.');
    function behindRevision(node, stop) {
      for (let ancestor = node; ancestor && ancestor !== stop; ancestor = ancestor.parentElement) {
        if (ancestor.namespaceURI === namespace && ['del', 'moveFrom', 'txbxContent'].includes(ancestor.localName))
          return true;
      }
      return false;
    }
    function paragraphText(paragraph) {
      let text = '';
      for (const child of paragraph.getElementsByTagName('*')) {
        if (child.namespaceURI !== namespace || behindRevision(child, paragraph)) continue;
        if (child.localName === 't') text += child.textContent;
        else if (child.localName === 'br' || child.localName === 'cr') text += '\n';
        else if (child.localName === 'tab') text += '\t';
      }
      return text;
    }
    return Array.from(body.getElementsByTagNameNS(namespace, 'p'))
      .filter((paragraph) => !behindRevision(paragraph, body))
      .map(paragraphText)
      .join('\n\n');
  }

  function decode(bytes, fallbackMessage) {
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
    catch { throw Error(fallbackMessage); }
  }

  async function readFile(file, Parser = globalThis.DOMParser) {
    const ext = /\.(txt|docx)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!ext) throw Error('Vyberte soubor TXT nebo DOCX.');
    if (!file.size || file.size > fileLimit) throw Error('Vyberte neprázdný soubor do 6 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = ext === 'txt'
      ? decode(bytes, 'Textový soubor uložte v kódování UTF-8.')
      : wordText(decode(await unpackWord(bytes), 'Text dokumentu DOCX se nepodařilo dekódovat.'), Parser);
    if (!text.trim()) throw Error('V souboru nebyl nalezen žádný text.');
    return validate(text);
  }

  return { maxLength, validate, capture, expand, settingsMarkup, bind, readFile };
});
