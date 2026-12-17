// Account: sign-in, the encrypted vault in users/{uid} and leaving the device
// clean. Loaded on demand by AccountContext.
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, signInWithPopup, GoogleAuthProvider,
  EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup,
  setPersistence, inMemoryPersistence, indexedDBLocalPersistence, deleteUser, signOut,
} from 'firebase/auth'
import {
  collection, doc, getDocFromServer, getDocsFromServer, writeBatch, runTransaction, serverTimestamp,
  terminate, clearIndexedDbPersistence,
} from 'firebase/firestore'
import { auth, db } from './firebase'
import { createVault, openVault, resealVault, VaultChangedError } from './vault'
import { loadKey, saveKey, deleteKeys } from './keyStore'
import { load, save, remove } from '../utils/storage'

export * from './sync'

// Read by AppContext on the next start.
export const REMOVE_PORTFOLIO_FLAG = 'removePortfolio'

// Set while there is an account on this device, so the next start loads Firebase.
export const ACCOUNT_FLAG = 'hasAccount'
// Set when the cloud cache could not be deleted (another tab was using it).
export const STALE_CACHE_FLAG = 'cloudCacheToClear'

const profileRef = (uid) => doc(db, 'users', uid)
const appUrl = () => ({ url: window.location.origin + import.meta.env.BASE_URL })
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// ── Session ──────────────────────────────────────────────────────────────────

let notify = () => {}
let signingUp = false
let turn = 0 // drops the result of a check that a newer one has overtaken

const describe = async (user) => {
  const account = { uid: user.uid, email: user.email, usesPassword: user.providerData.some(p => p.providerId === 'password') }
  if (!user.emailVerified) return { status: 'unverified', ...account }
  try {
    if (await loadKey(user.uid)) return { status: 'ready', ...account }
    // The rules read email_verified from the token, which may predate the
    // verification by up to an hour.
    const { claims } = await user.getIdTokenResult()
    if (!claims.email_verified) await user.getIdToken(true)
    const profile = await getDocFromServer(profileRef(user.uid))
    return { status: profile.exists() ? 'locked' : 'needsVault', ...account }
  } catch (error) {
    return { status: 'unavailable', error, ...account }
  }
}

const update = async (user) => {
  const mine = ++turn
  const state = await describe(user)
  if (mine === turn) notify(state)
}

export const refresh = async () => {
  const user = auth.currentUser
  if (!user) return
  if (!user.emailVerified) {
    await user.reload()
    if (user.emailVerified) await user.getIdToken(true)
  }
  await update(user)
}

// Firestore only deletes its cache when no tab is using it. Every open tab gets
// here on sign-out, so the last one to let go manages to.
const clearCloudCache = async () => {
  save(STALE_CACHE_FLAG, true)
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await clearIndexedDbPersistence(db)
      remove(STALE_CACHE_FLAG)
      return
    } catch { await wait(200) }
  }
}

const cleanDevice = async () => {
  turn++
  remove(ACCOUNT_FLAG)
  await deleteKeys().catch(() => {})
  await terminate(db)
  await clearCloudCache()
  // A terminated Firestore cannot be used again: start afresh.
  window.location.reload()
}

export const watchSession = async (onChange) => {
  notify = onChange
  if (load(STALE_CACHE_FLAG, false)) await clearCloudCache()
  onAuthStateChanged(auth, (user) => {
    if (signingUp) return
    if (user) {
      save(ACCOUNT_FLAG, true)
      update(user)
    } else if (load(ACCOUNT_FLAG, false)) {
      cleanDevice()
    } else {
      turn++
      notify({ status: 'signedOut' })
    }
  })
}

// ── Getting in and out ───────────────────────────────────────────────────────

export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password)

export const signInWithGoogle = () => {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  return signInWithPopup(auth, provider)
}

// Ends the same way whether or not the email was already registered, so the
// screen cannot be used to find out. That is why it does not leave the new user
// signed in: they come in after verifying.
export const signUp = async (email, password) => {
  signingUp = true
  try {
    await setPersistence(auth, inMemoryPersistence)
    const { user } = await createUserWithEmailAndPassword(auth, email, password)
    // If this one fails, signing in offers to send another.
    await sendEmailVerification(user, appUrl()).catch(() => {})
  } catch (error) {
    if (error.code !== 'auth/email-already-in-use') throw error
  } finally {
    await signOut(auth)
    await setPersistence(auth, indexedDBLocalPersistence)
    signingUp = false
  }
}

export const resendVerification = () => sendEmailVerification(auth.currentUser, appUrl())

export const resetPassword = async (email) => {
  try { await sendPasswordResetEmail(auth, email, appUrl()) }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error }
}

// The observer in watchSession cleans the device, in this tab and in the others.
// The portfolio itself is only removed if asked to (see AppContext).
export const leave = ({ removePortfolio = false } = {}) => {
  if (removePortfolio) save(REMOVE_PORTFOLIO_FLAG, true)
  return signOut(auth)
}

export const deleteAccount = async (password) => {
  const user = auth.currentUser
  if (password !== undefined) {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password))
  } else {
    await reauthenticateWithPopup(user, new GoogleAuthProvider())
  }
  // Data first: once the user is gone nobody could delete it. The profile goes
  // last, so an interrupted deletion can be repeated.
  const items = await getDocsFromServer(collection(profileRef(user.uid), 'items'))
  const refs = [...items.docs.map(item => item.ref), profileRef(user.uid)]
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db)
    refs.slice(i, i + 400).forEach(ref => batch.delete(ref))
    await batch.commit()
  }
  await deleteUser(user)
}

// ── Vault ────────────────────────────────────────────────────────────────────
// Creating or resealing has two steps: prepare it, show the recovery code, and
// store it only once the user confirms having saved the code.

export const prepareVault = async (masterPassword) => {
  const { uid } = auth.currentUser
  const { vault, recoveryCode, key } = await createVault(uid, masterPassword)
  return { recoveryCode, store: () => storeVault(uid, vault, key, null) }
}

export const prepareReseal = async (kind, secret, newMasterPassword) => {
  const { uid } = auth.currentUser
  const current = await readVault(uid)
  const { vault, recoveryCode, key } = await resealVault(uid, current, kind, secret, newMasterPassword)
  return { recoveryCode, store: () => storeVault(uid, vault, key, current) }
}

export const unlock = async (masterPassword) => {
  const user = auth.currentUser
  await saveKey(user.uid, await openVault(user.uid, await readVault(user.uid), 'master', masterPassword))
  await update(user)
}

const readVault = async (uid) => {
  const profile = await getDocFromServer(profileRef(uid))
  if (!profile.exists()) throw new VaultChangedError()
  return profile.data().vault
}

// In a transaction, because overwriting a vault created meanwhile on another
// device would leave that device's data without a key.
const storeVault = async (uid, vault, key, expected) => {
  await runTransaction(db, async (tx) => {
    const profile = await tx.get(profileRef(uid))
    const stored = profile.exists() ? profile.data() : null
    if (stored?.vault.master.key !== expected?.master.key) throw new VaultChangedError()
    tx.set(profileRef(uid), {
      vault,
      createdAt: stored ? stored.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
  await saveKey(uid, key)
  await update(auth.currentUser)
}
