// Only warm a destination the visitor is about to open.
(() => {
  if (location.protocol === 'file:' || navigator.connection?.saveData) return;
  const warmed = new Set();
  function warm(event) {
    const link = event.target.closest('.site-nav a, .school-mark, .tutorial-actions a:not([download])');
    if (!link || link.origin !== location.origin || link.pathname === location.pathname || warmed.has(link.href)) return;
    warmed.add(link.href);
    const hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.as = 'document';
    hint.href = link.href;
    hint.fetchPriority = 'low';
    document.head.append(hint);
  }
  for (const event of ['pointerover','focusin','touchstart']) {
    document.addEventListener(event,warm,{passive:true});
  }
})();
