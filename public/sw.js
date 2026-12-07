// Guarda o app no celular pra abrir sem internet (e as capas já vistas).
// Ao mudar qualquer arquivo do app, aumente a VERSAO pra todo mundo receber a novidade.
const VERSAO = "mark-2";
const CAPAS = "mark-capas";
const MAX_CAPAS = 300;
const ARQUIVOS = [
  "/", "/app.css", "/app.js", "/vendor/qrcode.js", "/manifest.webmanifest",
  "/icons/icone.svg", "/icons/icone-192.png",
  "/fonts/big-shoulders-display-latin-700-normal.woff2", "/fonts/big-shoulders-display-latin-800-normal.woff2",
  "/fonts/figtree-latin-400-normal.woff2", "/fonts/figtree-latin-700-normal.woff2",
  "/fonts/bungee-latin-400-normal.woff2", "/fonts/courier-prime-latin-400-normal.woff2", "/fonts/courier-prime-latin-700-normal.woff2",
  "/fonts/outfit-latin-300-normal.woff2", "/fonts/outfit-latin-500-normal.woff2", "/fonts/outfit-latin-700-normal.woff2",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO && n !== CAPAS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

async function guardarCapa(req, resp) {
  const cache = await caches.open(CAPAS);
  await cache.put(req, resp);
  const chaves = await cache.keys();
  for (const velha of chaves.slice(0, Math.max(0, chaves.length - MAX_CAPAS))) await cache.delete(velha);
}

self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET") return;

  // Capas do TMDB: usa a guardada; se não tiver, baixa e guarda.
  if (url.hostname === "image.tmdb.org") {
    ev.respondWith(
      caches.match(ev.request).then((guardada) => guardada || fetch(ev.request).then((r) => {
        ev.waitUntil(guardarCapa(ev.request, r.clone()));
        return r;
      }))
    );
    return;
  }

  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  // Página: tenta a rede (pra pegar versão nova), cai pro guardado sem sinal.
  if (ev.request.mode === "navigate") {
    ev.respondWith(fetch(ev.request).catch(() => caches.match("/", { ignoreSearch: true })));
    return;
  }
  // Resto: usa o guardado e atualiza por trás.
  ev.respondWith(
    caches.open(VERSAO).then(async (cache) => {
      const guardado = await cache.match(ev.request);
      const daRede = fetch(ev.request).then((r) => {
        if (r.ok) cache.put(ev.request, r.clone());
        return r;
      }).catch(() => guardado);
      return guardado || daRede;
    })
  );
});
