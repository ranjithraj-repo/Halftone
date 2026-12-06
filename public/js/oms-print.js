(() => {
  'use strict';

  const printBtn = document.getElementById('btn-doc-print');
  const closeBtn = document.getElementById('btn-doc-close');

  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }
  if (closeBtn) {
    closeBtn.addEventListener('click', () => window.close());
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('autoprint') === '1') {
    window.addEventListener('load', () => window.print(), { once: true });
  }
})();
