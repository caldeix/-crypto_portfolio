// The only place Firebase is initialized. Loaded on demand (see AccountContext),
// so using the app without an account never starts the SDK.
import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import {
  initializeAuth, connectAuthEmulator, browserPopupRedirectResolver,
  indexedDBLocalPersistence, browserLocalPersistence,
} from 'firebase/auth'
import {
  initializeFirestore, connectFirestoreEmulator,
  persistentLocalCache, persistentMultipleTabManager,
} from 'firebase/firestore'
import { firebaseConfig, recaptchaSiteKey, useEmulators } from './cloudConfig'

export const app = initializeApp(firebaseConfig)

// Before Auth and Firestore, so that all their requests carry the token.
if (recaptchaSiteKey && !useEmulators) {
  // reCAPTCHA only accepts the published domain. In development the SDK prints a
  // debug token in the console instead; it has to be added in Firebase console >
  // App Check > Manage debug tokens. Builds do not contain this line.
  if (import.meta.env.DEV) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  })
}

// The session survives closing the app. Without the resolver, signing in with
// Google fails with auth/argument-error.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
})
auth.languageCode = 'es'

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  ignoreUndefinedProperties: true,
})

// Ports from firebase.json.
if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8180)
}
