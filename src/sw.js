// Service worker. Not bundled: the `service-worker` plugin in vite.config.js
// fills in PRECACHE and writes it to dist/sw.js.
//
// - Only same-origin GETs inside this app's scope. CoinGecko, Firebase and
//   reCAPTCHA never go through here.
// - Hashed build files never change, so they are served cache first.
// - The page, the manifest and the icons are network first; the cached copy is
//   only used when the network fails.

const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev'
const BASE = new URL(self.registration.scope).pathname

// caldeix.github.io hosts several apps and Cache Storage is shared by the whole
// origin, so every cache of ours carries this prefix and cleanup only touches
// caches that have it.
const PREFIX = 'crypto-portfolio-'
const CACHE = PREFIX + VERSION

// Paths relative to BASE.
const PRECACHE = self.__PRECACHE__

const isHashed = (file) => file.startsWith('assets/')
const isAppFile = (file) => file === 'manifest.webmanifest' || file.startsWith('icons/')

self.addEventListener('install', (event) => {
  // If anything fails to download the install fails as a whole: the previous
  // version stays in charge with its cache intact, and the browser retries.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(
      ['', ...PRECACHE].map(file => new Request(BASE + file, { cache: isHashed(file) ? 'default' : 'no-cache' })),
    )
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE)
    await Promise.all(old.map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

const fromCache = async (key) => (await caches.open(CACHE)).match(key, { ignoreVary: true })

const store = async (key, response) => {
  const cache = await caches.open(CACHE)
  await cache.put(key, response)
}

const cacheFirst = async (event, key) => {
  const cached = await fromCache(key)
  if (cached) return cached
  const response = await fetch(event.request)
  if (response.ok) event.waitUntil(store(key, response.clone()))
  return response
}

// `key` is what to read when offline; `save` is false for navigations that are
// not the app page itself, so they can never overwrite it.
const networkFirst = async (event, key, save = true) => {
  try {
    const response = await fetch(event.request, { cache: 'no-cache' })
    if (save && response.ok) event.waitUntil(store(key, response.clone()))
    return response
  } catch (error) {
    const cached = await fromCache(key)
    if (cached) return cached
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return

  const file = url.pathname.slice(BASE.length)
  if (request.mode === 'navigate') event.respondWith(networkFirst(event, BASE, file === ''))
  else if (isHashed(file)) event.respondWith(cacheFirst(event, url.pathname))
  else if (isAppFile(file)) event.respondWith(networkFirst(event, url.pathname))
})
