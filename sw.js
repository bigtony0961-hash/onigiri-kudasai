// 여러 CPU 코어를 쓰려면 필요한 보안 헤더를 붙이고, AI 파일을 기기에 저장해 둔다
const CACHE = 'grim-v2';
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || (u.origin !== location.origin && u.host !== 'cdn.jsdelivr.net')) return;
  const keep = u.pathname.endsWith('.bin') || u.host === 'cdn.jsdelivr.net';
  e.respondWith((async () => {
    const cache = keep && await caches.open(CACHE).catch(() => null);
    let r = cache && await cache.match(e.request.url);
    if (!r) {
      r = await fetch(e.request);
      if (cache && r.status === 200) cache.put(e.request.url, r.clone()).catch(() => {});
    }
    if (u.origin !== location.origin || !r.status || r.type === 'opaque') return r;
    const h = new Headers(r.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'credentialless');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
