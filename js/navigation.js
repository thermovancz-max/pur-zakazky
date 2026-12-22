'use strict';
// Navigation is shared by the calculator and the two sales registers.
(() => {
  const menu = $('uxAccountMenu'), trigger = $('uxPerson');
  function toggle(open) {
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) $('accountStatus').textContent = $('cloudStatus').dataset.fullMessage || $('editorSaveState').dataset.fullMessage || $('saveStatus').textContent;
  }
  if (typeof location.search === 'string' && location.search && new URLSearchParams(location.search).has('settings')) setTimeout(()=> $('settingsBtn').click(), 0);
  trigger.onclick = () => toggle(menu.hidden);
  document.addEventListener('click', event => {
    if (!trigger.contains(event.target) && !menu.contains(event.target)) toggle(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) { toggle(false); trigger.focus(); }
  });
  $('settingsBtn').addEventListener('click', () => toggle(false));
  $('uxCalendar')?.addEventListener('click', () => toggle(false));
  $('uxMobileClient').onclick = $('uxClient').onclick = () => $('clientMode').click();
  $('uxSaveMobile').onclick = () => $('saveJob').click();
  menu.querySelector('form')?.addEventListener('submit', event => {
    const pending = window.purDrafts?.hasPending() || window.purOrders?.hasPending() ||
      ['pending', 'error', 'conflict'].includes($('cloudStatus').dataset.state) ||
      $('saveJob').hasAttribute('aria-busy') || !$('storageWarning').hidden;
    const locallyUnsaved = window.purDrafts?.hasUnsavedLocal?.() || window.purOrders?.hasUnsavedLocal?.();
    // Locally unsaved changes use the same single browser confirmation as reload/close.
    if (pending && !locallyUnsaved && !confirm('Některé změny ještě nemají potvrzené uložení. Přesto se odhlásit?')) event.preventDefault();
  });
})();
