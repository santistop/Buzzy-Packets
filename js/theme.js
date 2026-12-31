/* Runs before the first paint, so the loading screen is already light or dark. */
(()=>{
  let t = 'system';
  try { const p = JSON.parse(localStorage.getItem('scibowlReaderPrefs') || '{}'); if (p.look === 2 && p.theme) t = p.theme; } catch(e){}
  document.documentElement.dataset.theme = t !== 'system' ? t : matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
})();
