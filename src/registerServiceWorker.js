// Production only: in development a cache in between would hide code changes.
// The version in the URL makes each release install a new worker with its own
// cache, which then deletes the previous one.
export const registerServiceWorker = () => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const base = import.meta.env.BASE_URL
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${base}sw.js?v=${__APP_VERSION__}`, { scope: base })
      .catch(err => console.error('Service worker registration failed:', err))
  })
}
