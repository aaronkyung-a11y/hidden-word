const APP = 'hw-app-/*@VER*/-5001';
const DATA = 'hw-data-v2';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const DATAF = ['./data/meta.json?v=2', './data/words.txt?v=2', './data/vec.bin?v=2', './data/anch.bin?v=2'];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(APP); await c.addAll(CORE.map(u => new Request(u, {cache:'reload'}))).catch(() => {});
    const d = await caches.open(DATA);
    for (const u of DATAF) { if (!(await d.match(u))) { try { await d.add(u); } catch (x) {} } }
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('hw-') && k !== APP && k !== DATA) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  if (url.pathname.includes('/data/')) {
    e.respondWith((async () => { const d = await caches.open(DATA); const hit = await d.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok) d.put(req, r.clone()); return r; })());
    return;
  }
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
    e.respondWith((async () => { try { const r = await fetch(req); if (r.ok) { const c = await caches.open(APP); c.put('./index.html', r.clone()); } return r; } catch (x) { const c = await caches.open(APP); return (await c.match('./index.html')) || (await c.match('./')) || Response.error(); } })());
    return;
  }
  e.respondWith((async () => { const c = await caches.open(APP); const hit = await c.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; })());
});
