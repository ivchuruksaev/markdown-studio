(function productPage() {
  'use strict';

  const tabs = [...document.querySelectorAll('[data-demo-mode]')];
  const studio = document.querySelector('.studio-body');
  let automaticTimer;
  let current = 1;

  function selectMode(button, userInitiated) {
    tabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
    studio.dataset.activeMode = button.dataset.demoMode;
    current = tabs.indexOf(button);
    if (userInitiated) {
      clearInterval(automaticTimer);
      automaticTimer = undefined;
    }
  }

  tabs.forEach((tab) => tab.addEventListener('click', () => selectMode(tab, true)));

  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    automaticTimer = setInterval(() => {
      current = (current + 1) % tabs.length;
      selectMode(tabs[current], false);
    }, 4200);
  }
})();
