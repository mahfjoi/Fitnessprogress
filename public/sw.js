// Offline-Cache für die App-Dateien: immer zuerst das Netz (aktuelle Version), Cache nur als Fallback ohne Verbindung.
const CACHE = 'fitnessprogress-v4'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  // API (PocketBase) und Admin-Dashboard nie cachen
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_/')) return

  const key = req.mode === 'navigate' ? './' : req
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(key, copy))
        }
        return res
      })
      .catch(() => caches.match(key).then((cached) => cached || Response.error())),
  )
})
