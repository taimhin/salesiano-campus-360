// Share the last good public route across pages. Local drafts never go into this cache.
const endpoint = new URL('./campus.json', import.meta.url);
const publicSite = location.hostname === 'taimhin.github.io';
const key = 'campus-v1:' + endpoint.pathname;

// Begin the first request as soon as this small module arrives.
function fetchCampus(priority) {
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(), 12000);
  return fetch(endpoint,{cache:'no-cache', priority, signal:controller.signal})
    .then(res => {
      if (!res.ok) throw Error('Campus HTTP ' + res.status);
      return res.text();
    })
    .finally(()=>clearTimeout(timeout));
}
let initial = fetchCampus('high');
initial.catch(()=>{});

export function watchCampus(render, onError) {
  let active = false, previous, last = 0;
  function apply(text) {
    if (!text || text === previous) return;
    const data = JSON.parse(text);
    if (!Array.isArray(data.stations) || !data.stations.length || !Array.isArray(data.photos)) {
      throw Error('Invalid campus data');
    }
    render(data);
    previous = text;
  }
  if (publicSite) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && Date.now() - saved.time < 10 * 60_000) apply(saved.text);
    } catch { /* No usable local copy. */ }
  }
  async function refresh() {
    if (active || (last && document.hidden) || Date.now() - last < 2500) return;
    active = true;
    last = Date.now();
    try {
      const next = initial || fetchCampus(previous ? 'low' : 'high');
      initial = null;
      const text = await next;
      apply(text);
      if (publicSite) {
        try { localStorage.setItem(key,JSON.stringify({text,time:Date.now()})); } catch {}
      }
    } catch (error) {
      if (!previous) onError(error);
    } finally {
      active = false;
    }
  }
  refresh();
  window.addEventListener('pageshow',e=>{ if (e.persisted) refresh(); });
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('focus',refresh);
  // No full-page reload, even when a tab is left open during a publish.
  setInterval(refresh,publicSite ? 30000 : 10000);
  if (!publicSite) window.addEventListener('storage',e=>{
    if (e.key === key) { last = 0; refresh(); }
  });
}
