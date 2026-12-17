// Firebase web config. These values identify the project, they are not secrets:
// access is controlled by the Firestore rules. Kept apart from firebase.js so the
// app can tell whether the cloud is available without downloading the SDK.
export const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
}

// reCAPTCHA Enterprise SITE key, public by design. App Check uses it to prove that
// requests come from this app. Its secret counterpart never belongs here.
export const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY

export const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === 'true'

// Without config (a clone of the repo, for instance) the app runs local-only.
export const isCloudConfigured = Object.values(firebaseConfig).every(Boolean)
