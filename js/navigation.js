'use strict';
// Navigation is shared by the calculator and the two sales registers.
(() => {
  const menu = $('uxAccountMenu'), trigger = $('uxPerson');
  function toggle(open) {
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) $('accountStatus').textContent = $('cloudStatus').textContent || $('saveStatus').textContent;
  }
  trigger.onclick = () => toggle(menu.hidden);
  document.addEventListener('click', event => {
    if (!trigger.contains(event.target) && !menu.contains(event.target)) toggle(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) { toggle(false); trigger.focus(); }
  });
  $('settingsBtn').addEventListener('click', () => toggle(false));
  $('uxMobileClient').onclick = $('uxClient').onclick = () => $('clientMode').click();
  $('uxSaveMobile').onclick = () => $('saveJob').click();
  menu.querySelector('form')?.addEventListener('submit', event => {
    const pending = $('cloudStatus').classList.contains('syncError') ||
      (!$('cloudStatus').hidden && $('cloudStatus').textContent !== 'Uloženo v evidenci') ||
      $('saveJob').hasAttribute('aria-busy') || !$('storageWarning').hidden ||
      document.querySelector('#ordersRoot').shadowRoot?.getElementById('local')?.textContent?.match(/Čeká|Ukládám|nepodařilo/i);
    if (pending && !confirm('Některé změny ještě nemají potvrzené uložení. Přesto se odhlásit?')) event.preventDefault();
  });
})();
