// 앱 전체를 기기에 저장해 인터넷 없이 열리게 하고, CPU 코어를 여러 개 쓰는 데 필요한 헤더를 붙인다
const CACHE = 'onigiri-v18', CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const FILES = ['./', 'style.css', 'js/app.js', 'js/post.js', 'js/worker.js', 'js/image.js', 'js/face.js', 'js/model.js', 'js/fallback.js', 'js/ort.wasm.min.js', 'manifest.webmanifest', 'assets/icon-192.png', 'assets/sky.svg', 'assets/grass.svg', 'assets/cafe.jpg', 'assets/cafe-anime.jpg', 'models/face.bin', 'models/anime.part0.bin', 'models/anime.part1.bin', CDN + 'ort-wasm-simd-threaded.mjs', CDN + 'ort-wasm-simd-threaded.wasm'];
const key = r => { const u = new URL(r.url || r); u.search = ''; u.hash = ''; return u.href; };
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin;
  if (e.request.method !== 'GET' || !(own || u.host === 'cdn.jsdelivr.net' || u.host.startsWith('fonts.g'))) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), k = own ? key(e.request) : e.request.url;
    // 화면과 코드는 새 버전을 먼저 찾고, 큰 파일은 저장해 둔 것을 쓴다
    const fresh = own && (e.request.mode === 'navigate' || /\.(js|css|webmanifest)$/.test(u.pathname));
    let r = fresh ? null : await c.match(k);
    if (!r) try {
      r = await fetch(fresh ? new Request(e.request.url, { cache: 'no-cache' }) : e.request);
      if (r.ok) c.put(k, r.clone()).catch(() => {});
    } catch (x) { r = await c.match(k); if (!r) throw x; }
    if (!own || !r.status) return r;
    const h = new Headers(r.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'credentialless');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
