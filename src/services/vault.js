// End-to-end encryption with Web Crypto, no libraries.
//
// - The data key is a random AES-256-GCM key. It encrypts everything the user
//   stores in the cloud and never changes.
// - It is stored in the cloud only wrapped (encrypted), twice: once with a key
//   derived from the master password and once with one derived from a recovery
//   code. Either of them opens it; without both, the data is gone.
// - Neither the master password nor the recovery code is ever stored. A wrong one
//   simply fails to unwrap, because AES-GCM verifies integrity.

const ITERATIONS = 600_000
export const MIN_MASTER_PASSWORD = 12

const encoder = new TextEncoder()
const random = (length) => crypto.getRandomValues(new Uint8Array(length))
const toBase64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), b => String.fromCharCode(b)).join(''))
const fromBase64 = (text) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

export class WrongSecretError extends Error {}
// The stored vault is not the one we were working with: another device changed it.
export class VaultChangedError extends Error {}

// No I, L, O or U, which are easy to misread. 25 characters = 125 bits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const newRecoveryCode = () =>
  Array.from(random(25), byte => ALPHABET[byte & 31]).join('').match(/.{5}/g).join('-')

const normalizeRecoveryCode = (code) =>
  code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '')

// NFKC: the same accented password can reach us as different bytes depending on
// the keyboard and the system.
const secretText = (kind, secret) =>
  kind === 'recovery' ? normalizeRecoveryCode(secret) : secret.normalize('NFKC')

const deriveWrappingKey = async (kind, secret, salt, iterations) => {
  const base = await crypto.subtle.importKey('raw', encoder.encode(secretText(kind, secret)), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  )
}

// Ties each wrapped copy to its user and purpose, so one cannot be passed off as
// another.
const context = (uid, kind) => encoder.encode(`crypto-portfolio/${uid}/${kind}`)

const wrap = async (uid, kind, secret, dataKey) => {
  const salt = random(16)
  const iv = random(12)
  const wrappingKey = await deriveWrappingKey(kind, secret, salt, ITERATIONS)
  const key = await crypto.subtle.wrapKey('raw', dataKey, wrappingKey, { name: 'AES-GCM', iv, additionalData: context(uid, kind) })
  return { salt: toBase64(salt), iv: toBase64(iv), key: toBase64(key), iterations: ITERATIONS }
}

const unwrap = async (uid, kind, secret, wrapped, extractable) => {
  const wrappingKey = await deriveWrappingKey(kind, secret, fromBase64(wrapped.salt), wrapped.iterations)
  try {
    return await crypto.subtle.unwrapKey(
      'raw', fromBase64(wrapped.key), wrappingKey,
      { name: 'AES-GCM', iv: fromBase64(wrapped.iv), additionalData: context(uid, kind) },
      { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt'],
    )
  } catch {
    throw new WrongSecretError()
  }
}

const seal = async (uid, dataKey, masterPassword) => {
  const recoveryCode = newRecoveryCode()
  const [master, recovery] = await Promise.all([
    wrap(uid, 'master', masterPassword, dataKey),
    wrap(uid, 'recovery', recoveryCode, dataKey),
  ])
  // The copy the app works with cannot be exported, not even by our own code.
  const raw = await crypto.subtle.exportKey('raw', dataKey)
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { vault: { master, recovery }, recoveryCode, key }
}

// Each item is bound to its user and its document, so whoever can write to the
// database still cannot swap two of them.
export const encryptItem = async (uid, id, key, value) => {
  const iv = random(12)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: context(uid, `item/${id}`) }, key, encoder.encode(JSON.stringify(value)),
  )
  return { iv: toBase64(iv), data: toBase64(data) }
}

export const decryptItem = async (uid, id, key, { iv, data }) => {
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv), additionalData: context(uid, `item/${id}`) }, key, fromBase64(data),
  )
  return JSON.parse(new TextDecoder().decode(bytes))
}

export const createVault = async (uid, masterPassword) => {
  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  return seal(uid, dataKey, masterPassword)
}

// `kind` is 'master' or 'recovery'.
export const openVault = (uid, vault, kind, secret) => unwrap(uid, kind, secret, vault[kind], false)

// Same data key, new master password and new recovery code. The old ones stop
// working as soon as the result is saved.
export const resealVault = async (uid, vault, kind, secret, newMasterPassword) =>
  seal(uid, await unwrap(uid, kind, secret, vault[kind], true), newMasterPassword)
