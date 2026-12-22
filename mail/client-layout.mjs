const v30Styles = `
body.pur-mail {
  --dark: #102f1d;
  --green: #c1eb68;
  --ink: #1d3024;
  --muted: #526457;
  --line: #d7dfd4;
  --soft: #f5f6f0;
  background: var(--soft);
  font-family: Arial, system-ui, sans-serif;
}

body.pur-mail > header {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 56px;
  padding: 0 12px;
  background: var(--dark);
  color: #fff;
}

body.pur-mail .brandbox {
  display: flex;
  flex: 0 0 var(--brand-slot, max(240px, calc((100vw - 10px) * .22)));
  align-items: center;
  justify-content: center;
  height: 56px;
  min-width: 0;
  overflow: hidden;
}

body.pur-mail .brandbox img {
  display: block;
  width: 100%;
  max-height: 48px;
  object-fit: contain;
  filter: grayscale(1) invert(1);
  mix-blend-mode: screen;
}

body.pur-mail .mainnav {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: auto hidden;
  scrollbar-width: none;
}

body.pur-mail .mainnav::-webkit-scrollbar { display: none; }

body.pur-mail .mainnav a,
body.pur-mail .mainnav #customers-open {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  margin: 0;
  padding: 7px 10px;
  border: 1px solid #45614d;
  border-radius: 6px;
  background: #ffffff08;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}

body.pur-mail .mainnav a:hover,
body.pur-mail .mainnav #customers-open:hover {
  background: #ffffff18;
}

body.pur-mail .mainnav a[aria-current] {
  border-color: #bce681;
  border-bottom-width: 3px;
  background: #1d4b31;
}

body.pur-mail > header .header-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
}

body.pur-mail > header .header-actions > button,
body.pur-mail > header .header-actions > a,
body.pur-mail > header .header-settings > summary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 6px 9px;
  border: 1px solid #45614d;
  border-radius: 6px;
  background: #ffffff08;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

body.pur-mail > header .header-actions > button:hover,
body.pur-mail > header .header-actions > a:hover,
body.pur-mail > header .header-settings > summary:hover {
  background: #ffffff18;
}

body.pur-mail > header .workspace-launch {
  width: 34px;
  padding: 6px;
}

body.pur-mail > header .workspace-launch svg {
  width: 17px;
  height: 17px;
}

body.pur-mail .header-settings {
  position: relative;
}

body.pur-mail .header-settings > summary {
  width: 34px;
  padding: 4px;
  list-style: none;
  font-size: 17px;
}

body.pur-mail .header-settings > summary::-webkit-details-marker { display: none; }

body.pur-mail .header-menu-content {
  position: absolute;
  top: calc(100% + 7px);
  right: 0;
  z-index: 100;
  width: min(340px, 88vw);
  max-height: calc(100dvh - 70px);
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid #b9c9b8;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 24px #102f1d30;
  color: #203327;
}

body.pur-mail .header-menu-content a,
body.pur-mail .header-menu-content button {
  display: block;
  margin: 6px 0;
  color: #1b4930;
  text-align: left;
}

body.pur-mail .header-menu-content #extra-folders {
  display: grid;
  gap: 2px;
}

body.pur-mail .header-menu-content #extra-folders button {
  width: 100%;
  border: 0;
  background: transparent;
}

body.pur-mail .shell {
  gap: 0;
  height: calc(100dvh - 56px);
}

body.pur-mail .shell:not(.docs-open) {
  grid-template-columns: var(--message-size, minmax(240px, 30fr)) 5px minmax(320px, 70fr);
  min-width: 565px;
}

body.pur-mail .shell.docs-open {
  grid-template-columns: var(--message-size, minmax(240px, 22fr)) 5px minmax(320px, 33fr) 5px minmax(400px, var(--doc-size, 45fr));
  min-width: 970px;
}

body.pur-mail .shell > aside[hidden],
body.pur-mail #mail-divider[hidden] {
  display: none !important;
}

body.pur-mail .splitter {
  min-width: 5px;
  background: #d4dfd3;
}

body.pur-mail #doc-divider { display: none; }
body.pur-mail .shell.docs-open #doc-divider { display: block; }

body.pur-mail aside,
body.pur-mail .messages,
body.pur-mail .reader,
body.pur-mail #doc-panel {
  min-width: 0;
  min-height: 0;
  background: #fff;
  color: var(--ink);
}

body.pur-mail .messages {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

body.pur-mail .list-head {
  padding: 8px 9px 5px;
  border-bottom: 1px solid var(--line);
}

body.pur-mail .folder-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 34px auto;
  gap: 5px;
  align-items: center;
}

body.pur-mail #folder-mobile {
  display: block;
  min-width: 0;
}

body.pur-mail #folder-mobile select {
  width: 100%;
  height: 36px;
  padding: 6px 8px;
}

body.pur-mail #new-mail {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 36px;
  padding: 6px 9px;
  background: var(--green);
  color: #133421;
}

body.pur-mail #refresh {
  width: 34px;
  min-height: 36px;
  padding: 5px;
}

body.pur-mail #page-count {
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
}

body.pur-mail .folder-nav-menu {
  margin: 6px 0 2px;
}

body.pur-mail .folder-nav-menu > summary {
  padding: 3px 2px;
  color: #42604a;
  font-size: 11px;
  cursor: pointer;
}

body.pur-mail #folder-nav {
  display: grid;
  gap: 2px;
  max-height: 180px;
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 6px;
}

body.pur-mail #folder-nav button {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
}

body.pur-mail #folder-nav button[aria-current="true"] {
  background: #e4efd9;
  box-shadow: inset 3px 0 #286044;
}

body.pur-mail .search-box {
  position: relative;
  margin: 6px 0 0;
}

body.pur-mail .search-box #query {
  width: 100%;
  min-height: 36px;
  padding-right: 36px;
}

body.pur-mail .search-box #search {
  position: absolute;
  top: 50%;
  right: 3px;
  transform: translateY(-50%);
  border: 0;
  background: transparent;
}

body.pur-mail #bulk {
  margin-top: 6px;
}

body.pur-mail #items {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 8px;
}

body.pur-mail .message {
  grid-template-columns: 19px minmax(0, 1fr);
  padding: 5px 1px;
  border-bottom: 1px solid #e3e9df;
}

body.pur-mail .message button[aria-current="true"] {
  background: #e3f1d4;
}

body.pur-mail .paging {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: 44px;
  padding: 5px 8px;
  border-top: 1px solid var(--line);
  background: var(--soft);
}

body.pur-mail .paging .selection-footer {
  display: flex;
  flex: 1;
  justify-content: center;
}

body.pur-mail .paging .selection {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  margin: 0;
  font-size: 11px;
  white-space: nowrap;
}

body.pur-mail .mail-status {
  min-height: 0;
  margin: 4px 8px;
  color: var(--muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}

body.pur-mail .paging button {
  flex: 0 0 auto;
  padding: 5px 7px;
  font-size: 11px;
}

body.pur-mail .reader {
  display: flex;
  flex-direction: column;
  overflow: auto;
  padding: 0 12px 0;
}

body.pur-mail .reader #reading,
body.pur-mail .reader #editor {
  min-width: 0;
}

body.pur-mail .reader .actions {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -12px 8px;
  padding: 5px 9px;
  border-bottom: 1px solid var(--line);
  background: #f5f7f2;
}

body.pur-mail .reader .business-footer {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  margin: auto -12px 0;
  padding: 6px 8px;
  border-top: 1px solid var(--line);
  background: #f5f7f2;
}

body.pur-mail .reader .business-footer button {
  display: inline-flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  padding: 6px 4px;
  font-size: 12px;
  white-space: nowrap;
}

body.pur-mail #doc-panel {
  overflow: auto;
  background: #f1f5ed;
}

body.pur-mail #doc-tabs {
  flex-wrap: nowrap;
  overflow-x: auto;
}

body.pur-mail .visually-hidden {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  padding: 0 !important;
  margin: -1px !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0) !important;
  white-space: nowrap !important;
  border: 0 !important;
}

body.pur-mail.dark {
  --dark: #10291c;
  --ink: #e6eee6;
  --muted: #aebdae;
  --line: #3a5040;
  --soft: #17231a;
  color: var(--ink);
  background: var(--soft);
}

body.pur-mail.dark .messages,
body.pur-mail.dark .reader,
body.pur-mail.dark #doc-panel {
  background: #1d2c21;
  color: var(--ink);
}

body.pur-mail.dark .list-head,
body.pur-mail.dark .reader .actions,
body.pur-mail.dark .reader .business-footer {
  background: #233629;
}

body.pur-mail.dark .reader .business,
body.pur-mail.dark .header-menu-content {
  background: #233629;
  color: var(--ink);
}

body.pur-mail.dark .message button[aria-current="true"],
body.pur-mail.dark #folder-nav button[aria-current="true"] {
  background: #36553a;
}

@media (min-width: 761px) and (max-width: 1000px) {
  body.pur-mail .shell,
  body.pur-mail .shell.docs-open {
    grid-template-columns: var(--message-size, minmax(240px, 30fr)) 5px minmax(320px, 70fr);
  }
}

@media (max-width: 760px) {
  body.pur-mail > header {
    gap: 6px;
    flex-wrap: nowrap;
    height: 56px !important;
    overflow: hidden;
    padding: 0 8px;
  }

  body.pur-mail .brandbox {
    flex-basis: 110px;
  }

  body.pur-mail .brandbox img { width: 100%; }

  body.pur-mail .mainnav { gap: 3px; }

  body.pur-mail .mainnav a,
  body.pur-mail .mainnav #customers-open {
    min-height: 32px;
    padding: 5px 7px;
    font-size: 11px;
  }

  body.pur-mail > header .header-actions { gap: 3px; }

  body.pur-mail > header .header-actions > button {
    width: 32px;
    padding: 5px;
    overflow: hidden;
    font-size: 0;
  }

  body.pur-mail > header .header-actions > button svg { flex: 0 0 16px; }

  body.pur-mail > header .header-actions > a { width: 32px; }

  body.pur-mail .shell {
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: calc(100dvh - 56px);
  }

  body.pur-mail .shell:not(.docs-open),
  body.pur-mail .shell.docs-open {
    min-width: 0;
  }

  body.pur-mail .shell > .messages {
    flex: 1;
  }

  body.pur-mail .shell > .reader {
    display: none;
    flex: 1;
    padding: 13px;
  }

  body.pur-mail .shell.show-reader > .messages {
    display: none;
  }

  body.pur-mail .shell.show-reader > .reader {
    display: flex;
  }

  body.pur-mail .shell > #doc-panel {
    inset: 56px 0 0;
  }

  body.pur-mail .folder-heading {
    grid-template-columns: minmax(0, 1fr) auto 34px;
  }

  body.pur-mail #page-count { display: none; }

  body.pur-mail .paging { gap: 4px; }
}
`;

function replaceOnce(source, pattern, replacement, name) {
  if (typeof pattern === 'string') {
    const first = source.indexOf(pattern);
    if (first < 0 || source.indexOf(pattern, first + pattern.length) >= 0)
      throw new Error(`Expected one ${name}.`);
    return source.slice(0, first) + replacement + source.slice(first + pattern.length);
  }
  const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  const matches = [...source.matchAll(globalPattern)];
  if (matches.length !== 1) throw new Error(`Expected one ${name}; found ${matches.length}.`);
  const match = matches[0];
  return source.slice(0, match.index) + replacement + source.slice(match.index + match[0].length);
}

function takeOnce(source, pattern, name) {
  const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  const matches = [...source.matchAll(globalPattern)];
  if (matches.length !== 1) throw new Error(`Expected one ${name}; found ${matches.length}.`);
  const match = matches[0];
  return {
    source: source.slice(0, match.index) + source.slice(match.index + match[0].length),
    value: match[0],
  };
}

export function applyV30MailLayout(page) {
  let sidebar = page.match(/<aside>([\s\S]*?)<\/aside>/);
  if (!sidebar) throw new Error('Mail client sidebar was not found.');
  let sidebarContent = sidebar[1];
  const take = (pattern, name) => {
    const result = takeOnce(sidebarContent, pattern, name);
    sidebarContent = result.source;
    return result.value;
  };

  let newMail = take(/<button class="primary" id="new-mail"[\s\S]*?<\/button>/, 'new mail button');
  newMail = newMail
    .replace('type="button">+ Nový e-mail', 'type="button" aria-label="Nový e-mail" title="Nový e-mail"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 5H3v14h18v-7M3 5l9 7 3-2M19 2v8m-4-4h8"></path></svg><span>Nový</span>');
  const folderSelect = take(/<label id="folder-mobile">[\s\S]*?<\/label>/, 'folder selector');
  const folderNav = take(/<nav id="folder-nav"[\s\S]*?<\/nav>/, 'folder navigation');
  let settings = take(/<details id="extra-tools">[\s\S]*?<\/details>/, 'mail settings menu');
  const customers = take(/<button id="customers-open"[\s\S]*?<\/button>/, 'customers button');
  if (sidebarContent.trim()) throw new Error('Unexpected content remains in the mail sidebar.');

  const header = page.match(/<header>[\s\S]*?<\/header>/);
  if (!header) throw new Error('Mail client header was not found.');
  const nav = header[0].match(/<nav class="mainnav"[\s\S]*?<\/nav>/);
  if (!nav) throw new Error('Mail navigation was not found.');

  settings = settings
    .replace('<details id="extra-tools">', '<details id="extra-tools" class="header-settings">')
    .replace('<summary>Další nástroje</summary>', '<summary aria-label="Nastavení" title="Nastavení">⚙</summary>')
    .replace('</summary>', '</summary><div class="header-menu-content">')
    .replace('</details>', '</div></details>');
  settings = settings.replace(
    '</div></details>',
    `<details class="folder-nav-menu"><summary>Další složky a štítky</summary>${folderNav}</details><a href="/?settings=1#nabidky">Nastavení firmy</a><form method="post" action="/logout" style="margin:0"><button type="submit">Odhlásit</button></form></div></details>`,
  );

  const mailLink = nav[0].match(/<a href="\/mail-client"[\s\S]*?<\/a>/);
  if (!mailLink) throw new Error('Mail navigation link was not found.');
  const customersInNav = nav[0].replace(mailLink[0], `${mailLink[0]}${customers}`);
  const nextHeader = `<header><div class="brandbox"><img src="/public/chytra-pena-logo.png" alt="Chytrá pěna"></div>${customersInNav}<div class="header-actions"><button id="theme-toggle" type="button" aria-pressed="false" title="Tmavý režim"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5a8.5 8.5 0 1 0 12 12z"></path></svg><span class="header-action-label">Tmavý režim</span></button><button id="reset-widths" type="button" title="Obnovit šířky panelů"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-5 3v4"></path></svg><span>Výchozí šířky</span></button>${settings}<a class="workspace-launch" href="/?editor=panel" aria-label="Otevřít pracovní prostor" title="Otevřít pracovní prostor"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M8 4v16M3 9h5"></path></svg></a></div></header><span id="layout-status" class="visually-hidden" role="status" aria-live="polite"></span>`;
  page = replaceOnce(page, /<header>[\s\S]*?<\/header>/, nextHeader, 'mail client header');
  page = replaceOnce(page, /<aside>[\s\S]*?<\/aside>/, '<aside hidden aria-hidden="true"></aside>', 'mail client sidebar');
  page = replaceOnce(
    page,
    /<div id="mail-divider" class="splitter" role="separator" aria-label="Šířka složek" tabindex="0"><\/div>/,
    '<div id="mail-divider" class="splitter" role="separator" aria-label="Šířka složek" tabindex="0" hidden></div>',
    'mail sidebar divider',
  );

  let refresh;
  ({ source: page, value: refresh } = takeOnce(page, /<button\b(?=[^>]*\bid="refresh")[^>]*>[\s\S]*?<\/button>/, 'refresh button'));
  let pageCount;
  ({ source: page, value: pageCount } = takeOnce(page, /<span id="page-count"[\s\S]*?<\/span>/, 'message count'));
  pageCount = pageCount.replace('<span id="page-count"', '<span id="page-count" class="visually-hidden"');
  let selection;
  ({ source: page, value: selection } = takeOnce(page, /<div class="selection">[\s\S]*?<\/div>/, 'message selection'));
  selection = selection
    .replace('title="Vybrat stránku" aria-label="Vybrat stránku"', 'title="Vybrat vše na stránce" aria-label="Vybrat vše na stránce"')
    .replace('> Vybrat</label>', '> Vybrat vše</label>');
  let previous;
  ({ source: page, value: previous } = takeOnce(page, /<button\b(?=[^>]*\bid="prev")[^>]*>[\s\S]*?<\/button>/, 'previous page button'));
  previous = previous.replace(
    '>Předchozí</button>',
    '><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg>Předchozí</button>',
  );
  let next;
  ({ source: page, value: next } = takeOnce(page, /<button\b(?=[^>]*\bid="next")[^>]*>[\s\S]*?<\/button>/, 'next page button'));
  next = next.replace(
    '>Další</button>',
    '><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 5l7 7-7 7"></path></svg>Další</button>',
  );
  let statusMessage;
  ({ source: page, value: statusMessage } = takeOnce(page, /<p id="status"[\s\S]*?<\/p>/, 'mail status'));
  statusMessage = statusMessage.replace('<p id="status"', '<p id="status" class="mail-status"');

  const headingStart = page.indexOf('<div class="folder-heading">');
  const searchStart = page.indexOf('<nav class="toolbar search-box">', headingStart);
  if (headingStart < 0 || searchStart < 0) throw new Error('Mail list heading was not found.');
  const nextListHeading = `<div class="folder-heading"><h2 id="folder-title" class="visually-hidden">Doručená</h2>${folderSelect}${newMail}${refresh}${pageCount}</div>`;
  page = page.slice(0, headingStart) + nextListHeading + page.slice(searchStart);
  page = replaceOnce(
    page,
    '<div class="paging"></div>',
    `<div class="paging unified-paging">${previous}<div class="selection-footer">${selection}</div>${next}</div>${statusMessage}`,
    'message paging footer',
  );

  const bodyMarker = '<body class="pur-mail">';
  if (!page.includes(bodyMarker)) throw new Error('Mail client body marker was not found.');
  page = page.replace(bodyMarker, `<style>${v30Styles}</style>${bodyMarker}`);
  return page;
}

export function applyV30MailScript(script) {
  const oldDivider = "divider('doc-divider','--doc-size',-1)";
  if (!script.includes(oldDivider)) throw new Error('Document width control was not found.');
  return `${script}
;(()=> {
  const theme = document.getElementById('theme-toggle');
  const themeLabel = theme?.querySelector('.header-action-label');
  theme?.addEventListener('click', () => {
    const dark = document.body.classList.toggle('dark');
    theme.setAttribute('aria-pressed', String(dark));
    if (themeLabel) themeLabel.textContent = dark ? 'Světlý režim' : 'Tmavý režim';
  });

  const reset = document.getElementById('reset-widths');
  const shell = document.querySelector('.shell');
  const status = document.getElementById('layout-status');
  reset?.addEventListener('click', () => {
    if (!shell) throw new Error('Mail workspace is not available.');
    let storageUnavailable = false;
    for (const key of ['--mail-side', '--message-size', '--doc-size']) {
      shell.style.removeProperty(key);
      try {
        localStorage.removeItem(key);
      } catch {
        storageUnavailable = true;
      }
    }
    status.textContent = storageUnavailable
      ? 'Šířky panelů jsou obnoveny jen dočasně; nastavení nelze uložit.'
      : 'Šířky panelů byly obnoveny.';
  });
})();`;
}
