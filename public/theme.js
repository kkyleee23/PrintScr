'use strict';

window.setTheme = theme => {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0e0f11' : '#f4f1ea';
};

(() => {
  let saved = null;
  try { saved = localStorage.getItem('ps_theme'); } catch {}
  const dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  window.setTheme(dark ? 'dark' : 'light');
})();
