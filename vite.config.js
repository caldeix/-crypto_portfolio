import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, readdirSync } from 'node:fs'

// Single source of truth for the version: package.json. The header and the
// README badge both quote this, so they cannot drift apart.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// Writes dist/sw.js from src/sw.js with the list of files to keep offline: every
// hashed file of this build, plus the manifest and the icons from public/.
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = [
      ...Object.keys(bundle).filter(f => f.startsWith('assets/')),
      'manifest.webmanifest',
      ...readdirSync(new URL('./public/icons', import.meta.url)).map(f => `icons/${f}`),
    ]
    const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
      .replace('self.__PRECACHE__', JSON.stringify(files))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
  },
})

// Content Security Policy: the browser refuses to load or contact anything that is
// not listed here. In a <meta> because GitHub Pages cannot send headers. Builds
// only: the dev server needs inline scripts.
const securityPolicy = (authDomain) => ({
  name: 'security-policy',
  apply: 'build',
  transformIndexHtml(html) {
    const recaptcha = ['https://www.google.com/recaptcha/', 'https://www.gstatic.com/recaptcha/', 'https://recaptcha.google.com/recaptcha/']
    const cloud = authDomain && {
      script: ['https://apis.google.com', ...recaptcha], // apis.google.com: Google sign-in
      frame: [`https://${authDomain}`, ...recaptcha],
      connect: [
        'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com',
        'https://firestore.googleapis.com', 'https://content-firebaseappcheck.googleapis.com', ...recaptcha,
      ],
    }
    const policy = {
      'default-src': ["'self'"],
      'script-src': ["'self'", ...(cloud?.script || [])],
      'style-src': ["'self'", "'unsafe-inline'"], // reCAPTCHA injects a <style>
      'img-src': ["'self'", 'data:', 'https://*.coingecko.com'],
      'connect-src': ["'self'", 'https://api.coingecko.com', ...(cloud?.connect || [])],
      'frame-src': cloud?.frame || ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'self'"],
    }
    const content = Object.entries(policy).map(([name, sources]) => [name, ...sources].join(' ')).join('; ')
    // Before anything that loads, but after the charset, which browsers only look
    // for in the first 1024 bytes.
    const charset = '<meta charset="UTF-8" />'
    if (!html.includes(charset)) throw new Error('index.html: charset meta not found')
    return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${content}" />`)
  },
})

export default defineConfig(({ mode }) => ({
  plugins: [react(), serviceWorker(), securityPolicy(loadEnv(mode, process.cwd()).VITE_FIREBASE_AUTH_DOMAIN)],
  // Fixed so the local origin is always the same one Firebase allows.
  server: { port: 5173, strictPort: true },
  base: process.env.NODE_ENV === 'production' ? '/-crypto_portfolio/' : '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
}))
