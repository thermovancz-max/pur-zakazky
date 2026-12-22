if (document.documentElement.hasAttribute('data-mail-start') && !location.hash && !location.search) {
 document.documentElement.classList.add('purMailLoading');
 location.replace('/mail-client');
} else if (/^#(?:nabidky|zakazky)(?:\/|$)/.test(location.hash)) document.documentElement.classList.add('purRouteLoading');
