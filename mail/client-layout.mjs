const v30Styles = `
body.pur-mail {
  --dark: #133421;
  --green: #c1eb68;
  --ink: #1e3528;
  --muted: #526957;
  --line: #dce5d9;
  --soft: #f4f7f1;
  background: #f7f7f0;
  font-family: "Segoe UI", Arial, sans-serif;
}

body.pur-mail > header {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 56px;
  padding: 10px 18px 10px 0;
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
  padding: 4px 12px;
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
  min-height: 37px;
  margin: 0;
  padding: 7px 9px;
  border: 1px solid #ffffff35;
  border-radius: 6px;
  background: transparent;
  color: #fff;
  font-size: 14px;
  font-weight: 400;
  text-decoration: none;
  white-space: nowrap;
  position: static;
  width: auto;
}

body.pur-mail .mainnav a:hover,
body.pur-mail .mainnav #customers-open:hover {
  background: #ffffff18;
}

body.pur-mail .mainnav a[aria-current] {
  border-color: #ffffff35;
  border-bottom-width: 3px;
  background: transparent;
}

body.pur-mail .mainnav #customers-open {
  position: static;
  width: auto;
  min-width: 0;
  flex: 0 0 auto;
}

body.pur-mail > header .header-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

body.pur-mail > header .header-actions > button,
body.pur-mail > header .header-actions > a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 37px;
  padding: 7px 9px;
  border: 1px solid #ffffff35;
  border-radius: 6px;
  background: transparent;
  color: #fff;
  font-size: 14px;
  font-weight: 400;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

body.pur-mail > header .header-actions > button:hover,
body.pur-mail > header .header-actions > a:hover {
  background: #ffffff18;
}

body.pur-mail > header .workspace-launch {
  width: 32px;
  padding: 7px 9px;
  font-size: 16px;
}

body.pur-mail > header .header-actions > #mail-settings-open {
  width: 32px;
  padding: 7px 9px;
  font-size: 16px;
}

body.pur-mail #mail-settings-dialog {
  width: min(480px, calc(100vw - 32px));
  max-height: 85dvh;
  overflow: auto;
  margin: auto;
  padding: 20px;
  border: 1px solid #d7dfd7;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 24px #102f1d30;
  color: var(--ink);
}

body.pur-mail #mail-settings-dialog::backdrop {
  background: #102f1d55;
}

body.pur-mail #mail-settings-dialog .settings-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

body.pur-mail #mail-settings-dialog .settings-title h2 {
  margin: 0;
  font-size: 20px;
}

body.pur-mail #mail-settings-dialog .settings-title button {
  min-width: 30px;
  min-height: 32px;
  padding: 4px 7px;
}

body.pur-mail #mail-settings-dialog section {
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}

body.pur-mail #mail-settings-dialog h3 {
  margin: 0 0 8px;
  font-size: 14px;
}

body.pur-mail #mail-settings-dialog section > a,
body.pur-mail #mail-settings-dialog section > button,
body.pur-mail #mail-settings-dialog #extra-tools > a,
body.pur-mail #mail-settings-dialog #extra-tools > p > a,
body.pur-mail #mail-settings-dialog #extra-tools form > button {
  display: inline-flex;
  align-items: center;
  margin: 3px 4px 3px 0;
  color: #1b4930;
  text-align: left;
}

body.pur-mail #mail-settings-dialog a {
  min-height: 32px;
  padding: 5px 7px;
  border: 1px solid #b6c6b5;
  border-radius: 5px;
  background: #eaf0e6;
  text-decoration: none;
}

body.pur-mail #mail-settings-dialog #extra-tools {
  margin: 0;
  font-size: 14px;
}

body.pur-mail #mail-settings-dialog .settings-more > summary {
  padding: 8px 0;
  font-size: 12px;
  cursor: pointer;
}

body.pur-mail #mail-settings-dialog #extra-folders {
  display: grid;
  gap: 2px;
}

body.pur-mail #mail-settings-dialog #extra-folders button {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
}

body.pur-mail #mail-settings-dialog .folder-nav-menu {
  margin: 6px 0;
}

body.pur-mail #mail-settings-dialog .folder-nav-menu > summary {
  padding: 3px 2px;
  font-size: 12px;
  cursor: pointer;
}

body.pur-mail #mail-settings-dialog #folder-nav {
  display: grid;
  gap: 2px;
  max-height: 180px;
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 6px;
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
  background: var(--line);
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
  background: #f7f5ed;
}

body.pur-mail .list-head {
  padding: 12px 12px 6px;
  border-bottom: 1px solid var(--line);
}

body.pur-mail .folder-heading {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: nowrap;
  height: 34px;
  min-height: 34px;
}

body.pur-mail #folder-mobile {
  display: block;
  flex: 1 1 0;
  min-width: 0;
}

body.pur-mail #folder-mobile select {
  width: 100%;
  height: 34px;
  min-height: 34px;
  padding: 7px 9px;
  font-weight: 700;
}

body.pur-mail #new-mail {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 76px;
  height: 34px;
  min-height: 34px;
  padding: 0 9px;
  background: var(--green);
  color: #133421;
  font-size: 13px;
}

body.pur-mail #refresh {
  width: 28px;
  height: 34px;
  min-height: 34px;
  padding: 4px;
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
  margin: 5px 0;
}

body.pur-mail .search-box #query {
  width: 100%;
  height: 35px;
  min-height: 35px;
  padding-right: 34px;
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
  position: relative;
  grid-template-columns: 18px minmax(0, 1fr) 28px;
  align-items: center;
  gap: 4px;
  padding: 8px 4px;
  border-bottom: 1px solid #d7dfd7;
}

body.pur-mail .message .message-open {
  width: 100%;
  padding: 4px 6px;
  text-align: left;
}

body.pur-mail .message .message-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  color: var(--ink);
}

body.pur-mail .message-top strong {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

body.pur-mail .message-top time {
  flex: none;
  color: var(--muted);
  font-size: 11px;
}

body.pur-mail .message .message-subject {
  display: block;
  color: var(--ink);
  font-size: 13px;
}

body.pur-mail .message.unread .message-subject,
body.pur-mail .message.unread .message-top strong {
  font-weight: 700;
}

body.pur-mail .message.unread {
  background: #f3f8ef;
}

body.pur-mail .message .message-snippet {
  color: var(--muted);
  font-size: 12px;
}

body.pur-mail .message-quick {
  position: absolute;
  top: 3px;
  right: 29px;
  z-index: 1;
  display: flex;
  gap: 2px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: #f7faf5;
  opacity: 0;
  pointer-events: none;
}

body.pur-mail .message:hover .message-quick,
body.pur-mail .message:focus-within .message-quick {
  opacity: 1;
  pointer-events: auto;
}

body.pur-mail .message > button[aria-pressed="true"] {
  color: #896100;
}

body.pur-mail .message button[aria-current="true"] {
  background: #e8f2db;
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
  padding: 5px 6px;
  font-size: 11px;
}

body.pur-mail .reader {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

body.pur-mail .reader .mail-tabs {
  position: static;
  flex: 0 0 46px;
  align-items: flex-start;
  height: 46px;
  min-height: 46px;
  max-height: 46px;
  margin: 0;
  padding: 12px 6px 0;
  gap: 4px;
  background: #ecf0e8;
}

body.pur-mail .reader .mail-tabs > .mail-tab,
body.pur-mail .reader .mail-tabs > button {
  height: 34px;
  min-height: 34px;
  margin: 0;
  box-sizing: border-box;
}

body.pur-mail .reader .mail-tabs > .mail-tab > button {
  display: flex;
  align-items: center;
  height: 32px;
  min-height: 32px;
  box-sizing: border-box;
}

body.pur-mail .reader #reading {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0;
}

body.pur-mail .reader #reading,
body.pur-mail .reader #editor {
  min-width: 0;
}

body.pur-mail .reader .actions {
  position: static;
  min-height: 36px;
  margin: 0 0 4px;
  padding: 4px 6px;
  border: 0;
  background: #ecf0e8;
  gap: 4px;
}

body.pur-mail .reader .actions button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 4px;
  font-size: 12px;
}

body.pur-mail .reader #reading h2 {
  position: static;
  display: block;
  margin: 4px 12px 5px;
  font-size: 16px;
  line-height: 1.3;
}

body.pur-mail .reader #reading .meta,
body.pur-mail .reader #reading pre,
body.pur-mail .reader #reading hr,
body.pur-mail .reader #reading .received-attachments,
body.pur-mail .reader #reading .empty,
body.pur-mail .reader #reading .mail-content {
  margin-right: 12px;
  margin-left: 12px;
}

body.pur-mail .reader #reading .meta {
  margin: 0 12px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
}

body.pur-mail .reader #reading .meta p {
  margin: 0 0 3px;
}

body.pur-mail .reader #reading .meta button,
body.pur-mail .reader #reading .business {
  display: none;
}

body.pur-mail .reader #editor:not([hidden]) {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  flex-direction: column;
  padding: 0 12px;
}

body.pur-mail .reader #editor > .mail-compose {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  flex-direction: column;
}

body.pur-mail .reader .business-footer {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  position: relative;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  margin: 0;
  padding: 5px 8px;
  border-top: 1px solid var(--line);
  background: var(--soft);
}

body.pur-mail .reader .business-footer button {
  display: inline-flex;
  flex: none;
  width: 100%;
  max-width: none;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  padding: 5px 6px;
  font-size: 11px;
  white-space: nowrap;
}

body.pur-mail .reader .business-footer svg {
  flex: none;
}

body.pur-mail .reader .business-footer details.business {
  position: static;
  display: flex;
  flex: none;
  width: 100%;
  align-items: center;
  min-width: 0;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
}

body.pur-mail .reader .business-footer details.business > summary {
  display: inline-flex;
  flex: 1;
  width: 100%;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 28px;
  padding: 5px 6px;
  border: 1px solid #b6c6b5;
  border-radius: 5px;
  background: #f0f5eb;
  color: #173a2b;
  font-size: 11px;
  text-align: center;
  white-space: nowrap;
  list-style: none;
  cursor: pointer;
}

body.pur-mail .reader .business-footer details.business > summary::-webkit-details-marker {
  display: none;
}

body.pur-mail .reader .business-footer details.business > summary::marker {
  content: "";
}

body.pur-mail .reader .business-footer .business-options {
  position: absolute;
  top: auto;
  left: auto;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 20;
  display: grid;
  gap: 7px;
  width: min(420px, calc(100vw - 24px));
  max-height: min(65vh, 560px);
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 24px #102f1d30;
  color: var(--ink);
}

body.pur-mail .reader .business-footer details.business:not([open]) > .business-options {
  display: none;
}

body.pur-mail .reader .business-footer .business-options > * {
  margin: 0;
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
body.pur-mail.dark #mail-settings-dialog {
  background: #233629;
  color: var(--ink);
}

body.pur-mail.dark .reader .business-footer .business-options {
  background: #233629;
  color: var(--ink);
}

body.pur-mail.dark .reader .business-footer details.business > summary {
  background: #36553a;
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

  body.pur-mail > header .header-actions > #theme-toggle::before {
    content: "☾";
    font-size: 16px;
  }

  body.pur-mail > header .header-actions > #reset-widths::before {
    content: "↔";
    font-size: 16px;
  }

  body.pur-mail > header .header-actions > #mail-settings-open::before {
    content: "⚙";
    font-size: 16px;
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

  const takeSetting = (pattern, name) => {
    const result = takeOnce(settings, pattern, name);
    settings = result.source;
    return result.value;
  };
  const extraFolders = takeSetting(/<nav id="extra-folders"[\s\S]*?<\/nav>/, 'extra folders');
  const mailSettings = takeSetting(/<p><a href="\/mail-settings">[\s\S]*?<\/a><\/p>/, 'Gmail settings link').replace(/^<p>|<\/p>$/g, '');
  const microsoftSettings = takeSetting(/<p><a href="\/mail-microsoft">[\s\S]*?<\/a><\/p>/, 'Microsoft settings link').replace(/^<p>|<\/p>$/g, '');
  const microsoftView = takeSetting(/<button id="ms-view">[\s\S]*?<\/button>/, 'Microsoft folder button');
  const alerts = takeSetting(/<label><input type="checkbox" id="alerts">[\s\S]*?<\/label>/, 'mail alerts setting');
  const alertStatus = takeSetting(/<p id="alert-status"[\s\S]*?<\/p>/, 'mail alerts status');
  const importLink = takeSetting(/<a href="\/mail-tools">[\s\S]*?<\/a>/, 'mail import link');
  const businessLink = takeSetting(/<p><a href="\/mail-business">[\s\S]*?<\/a><\/p>/, 'business history link').replace(/^<p>|<\/p>$/g, '');
  const settingsButton = '<button id="mail-settings-open" type="button" aria-label="Nastavení" title="Nastavení">⚙</button>';
  const settingsDialog = `<dialog id="mail-settings-dialog" aria-labelledby="mail-settings-title"><div class="settings-title"><h2 id="mail-settings-title">Nastavení</h2><button id="mail-settings-close" type="button" aria-label="Zavřít">×</button></div><div class="mail-settings-content"><section><h3>E-mailové účty</h3>${mailSettings}${microsoftSettings}${microsoftView}</section><section><h3>Synchronizace pošty</h3>${alerts}${alertStatus}</section><section><h3>Import dat</h3>${importLink}</section><section><h3>Obchodní agenda</h3>${businessLink}</section><details id="extra-tools" class="settings-more"><summary>Další složky a nastavení</summary>${extraFolders}<details class="folder-nav-menu"><summary>Další složky a štítky</summary>${folderNav}</details><a href="/?settings=1#nabidky">Nastavení firmy</a><form method="post" action="/logout"><button type="submit">Odhlásit</button></form></details><p id="settings-msg" role="status"></p></div></dialog>`;

  const mailLink = nav[0].match(/<a href="\/mail-client"[\s\S]*?<\/a>/);
  if (!mailLink) throw new Error('Mail navigation link was not found.');
  const customersInNav = nav[0].replace(mailLink[0], `${mailLink[0]}${customers}`);
  const nextHeader = `<header><div class="brandbox"><img src="/public/chytra-pena-logo.png" alt="Chytrá pěna"></div>${customersInNav}<div class="header-actions"><button id="theme-toggle" type="button" aria-pressed="false" title="Tmavý režim"><span class="header-action-label">Tmavý režim</span></button><button id="reset-widths" type="button" title="Obnovit šířky panelů"><span>Výchozí šířky</span></button>${settingsButton}<a class="workspace-launch" href="/?editor=panel" aria-label="Otevřít pracovní prostor" title="Otevřít pracovní prostor">▣</a></div></header>${settingsDialog}<span id="layout-status" class="visually-hidden" role="status" aria-live="polite"></span>`;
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
  statusMessage = statusMessage.replace('<p id="status"', '<p id="status" class="mail-status visually-hidden"');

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

  const businessFooter = `<div class="business-footer"><button type="button" data-biz="customer" title="Nový nebo existující zákazník"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-3a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v3M13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 8v6m-3-3h6"/></svg><span>Zákazník</span></button><button type="button" data-biz="calc" title="Vytvořit kalkulaci"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18H5zM8 6h8v4H8zM8 14h1m3 0h1m3 0h1M8 17h1m3 0h1m3 0h1"/></svg><span>Kalkulace</span></button><button type="button" data-biz="offer" title="Přiřadit nabídku"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8"/></svg><span>Nabídka</span></button><button type="button" data-biz="templates" title="Vybrat e-mailovou šablonu"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18H5zM8 7h8M8 11h8M8 15h5"/></svg><span>Šablony</span></button></div>`;
  page = replaceOnce(
    page,
    '<div id="editor" hidden></div></section>',
    `<div id="editor" hidden></div>${businessFooter}</section>`,
    'business action footer',
  );

  const bodyMarker = '<body class="pur-mail">';
  if (!page.includes(bodyMarker)) throw new Error('Mail client body marker was not found.');
  page = page.replace(bodyMarker, `<style>${v30Styles}</style>${bodyMarker}`);
  return page;
}

export function applyV30MailScript(script) {
  const oldDivider = "divider('doc-divider','--doc-size',-1)";
  if (!script.includes(oldDivider)) throw new Error('Document width control was not found.');
  script = replaceOnce(
    script,
    'function activateTab(id){const t=tabs.get(id);if(!t)return;selectedTab=id;editorOpen=t.editor;active=t.message||null;reader.hidden=t.editor;editorSlot.hidden=!t.editor;for(const [key,item] of tabs)item.root.hidden=key!==id;mobile(true);drawTabs();}',
    `function activateTab(id){
  const t=tabs.get(id);if(!t)return;
  const footer=document.querySelector('.business-footer');
  const previous=tabs.get(selectedTab);
  const previousBusiness=footer?.querySelector('details.business');
  if(previousBusiness&&previous?.business===previousBusiness){
    const offer=previousBusiness.footerOffer;
    if(offer)previousBusiness.replaceWith(offer);
    previous.root.append(previousBusiness);
    previousBusiness.open=false;
    const summary=previousBusiness.querySelector('summary');
    summary.textContent='⋯';
    summary.setAttribute('aria-label','Obchodní akce a přiřazení zprávy');
  }
  selectedTab=id;editorOpen=t.editor;active=t.message||null;reader.hidden=t.editor;editorSlot.hidden=!t.editor;
  for(const [key,item] of tabs)item.root.hidden=key!==id;
  if(t.business){
    const offer=footer?.querySelector('[data-biz="offer"]');
    if(offer){t.business.footerOffer=offer;const summary=t.business.querySelector('summary');summary.textContent='Nabídka';summary.setAttribute('aria-label','Přiřadit nabídku');offer.replaceWith(t.business);}
  }
  mobile(true);drawTabs();
}`,
    'mail tab activation',
  );
  script = replaceOnce(
    script,
    'function removeTab(id){const t=tabs.get(id);if(!t)return;t.root.purDispose?.();',
    `function removeTab(id){const t=tabs.get(id);if(!t)return;if(t.business?.parentElement?.classList.contains('business-footer')){const offer=t.business.footerOffer;if(offer)t.business.replaceWith(offer);t.root.append(t.business);}t.root.purDispose?.();`,
    'mail tab removal',
  );
  script = replaceOnce(
    script,
    'actions.append(business);pane.prepend(actions);',
    'tabs.get(id).business=business;activateTab(id);pane.prepend(actions);',
    'business action placement',
  );
  script = replaceOnce(
    script,
    'actions.insertBefore(b,business);',
    'actions.append(b);',
    'responsive message actions',
  );
  script = replaceOnce(
    script,
    'drawTabs();\nfunction removeTab(id)',
    `drawTabs();
document.querySelector('.business-footer')?.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button[data-biz]') : null;
  if (!button) return;
  const activeRoot=tabs.get(selectedTab)?.root;
  if (button.dataset.biz === 'customer') {
    const contact = active && activeRoot?.querySelector('.meta button');
    (contact || $('customers-open')).click();
  } else if (button.dataset.biz === 'calc') {
    const createOffer = active && [...(activeRoot?.querySelectorAll('button') || [])].find(item => item.textContent.trim() === 'Vytvořit nabídku');
    if (createOffer) createOffer.click();
    else if (typeof window.purOpenCalculator === 'function') window.purOpenCalculator(active ? {key:'gmail:'+active.providerId,from:active.from,subject:active.subject,text:active.text} : {});
    else throw new Error('Kalkulačka není dostupná.');
  } else if (button.dataset.biz === 'offer') {
    const business = active && activeRoot?.querySelector('.business');
    if (!business) {
      [...document.querySelectorAll('.mainnav a')].find(item => item.textContent.trim() === 'Nabídky')?.click();
      return;
    }
    business.open = true;
    const select = business.querySelector('select');
    if (select) select.value = 'quote';
    business.querySelector('input')?.focus();
  } else if (button.dataset.biz === 'templates') {
    if (!editorOpen) $('new-mail').click();
    const template = tabs.get(selectedTab)?.root.querySelector('#template');
    if (template) {
      const details = template.closest('details');
      if (details) details.open = true;
      template.focus();
    }
  }
});
function removeTab(id)`,
    'business action handlers',
  );
  return `${script}
;(()=> {
  const settingsDialog = document.getElementById('mail-settings-dialog');
  document.getElementById('mail-settings-open')?.addEventListener('click', () => settingsDialog?.showModal());
  document.getElementById('mail-settings-close')?.addEventListener('click', () => settingsDialog?.close());
  settingsDialog?.addEventListener('click', event => {
    if (event.target === settingsDialog) settingsDialog.close();
  });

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
