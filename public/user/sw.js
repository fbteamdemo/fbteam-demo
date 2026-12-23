/* F&B Operation Team Suite: kerangka aplikasi tahan putus.
 * Hanya menangani (1) halaman /user/ dan (2) pustaka CDN (Font Awesome, Chart.js). Permintaan lain, termasuk /api.php (POST), lewat ke jaringan apa adanya.
 * Halaman: jaringan dulu (selalu versi terbaru); bila server error (5xx), tidak menjawab dalam 6 detik, atau offline, dipakai salinan terakhir yang tersimpan.
 * Tidak menyentuh viewport, zoom, atau sentuhan. Matikan: localStorage.swOff = '1' lalu muat ulang. */
var SHELL = 'fbshell-v1', CDN = 'fbcdn-v1', KEY = '/user/', WAIT = 6000;

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) { return fetch(new Request(KEY, { cache: 'reload' })).then(function (r) { if (r && r.ok) return c.put(KEY, r); }); }).catch(function () { /* dicoba lagi pada kunjungan berikutnya */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return (k.indexOf('fbshell-') === 0 && k !== SHELL) || (k.indexOf('fbcdn-') === 0 && k !== CDN); }).map(function (k) { return caches.delete(k); })); })
      .then(function () { return self.clients.claim(); })
  );
});

function isShell(u) { return u.origin === self.location.origin && (u.pathname === '/user/' || u.pathname === '/user/index.html'); }
function isCdn(u) { return /(^|\.)cdnjs\.cloudflare\.com$|(^|\.)cdn\.jsdelivr\.net$/.test(u.hostname); }

function shellHandler(req) {
  return caches.open(SHELL).then(function (cache) {
    var bad = null;
    var net = fetch(req).then(function (res) {
      if (res && res.status === 200 && res.type !== 'opaque') { cache.put(KEY, res.clone()); return res; }
      bad = res; throw new Error('HTTP ' + (res && res.status));
    });
    var timer;
    var wait = new Promise(function (_, rej) { timer = setTimeout(function () { rej(new Error('timeout')); }, WAIT); });
    return Promise.race([net, wait]).then(function (r) { clearTimeout(timer); return r; }, function () {
      clearTimeout(timer);
      return cache.match(KEY).then(function (hit) {
        if (hit) { net.catch(function () { /* salinan baru disimpan bila akhirnya berhasil */ }); return hit; }
        return net.catch(function () { return bad || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain;charset=utf-8' } }); });
      });
    });
  });
}

function cdnHandler(req) {
  return caches.open(CDN).then(function (cache) {
    return cache.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; });
      if (hit) { net.catch(function () { /* senyap */ }); return hit; }
      return net;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET') return;
  var u; try { u = new URL(r.url); } catch (x) { return; }
  if (r.mode === 'navigate' && isShell(u)) { e.respondWith(shellHandler(r)); return; }
  if (isCdn(u)) e.respondWith(cdnHandler(r));
});
