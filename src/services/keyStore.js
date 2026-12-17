// Keeps the unlocked data key on this device, so the master password is asked
// once per device and not every time the app opens. IndexedDB stores the
// CryptoKey object itself: it is not extractable, so its bytes cannot be read.
// It is deleted on sign-out.

const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

const withStore = async (mode, run) => {
  const open = indexedDB.open('crypto-portfolio-keys', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('keys')
  const db = await request(open)
  try { return await request(run(db.transaction('keys', mode).objectStore('keys'))) }
  finally { db.close() }
}

export const loadKey = (uid) => withStore('readonly', store => store.get(uid))
export const saveKey = (uid, key) => withStore('readwrite', store => store.put(key, uid))
export const deleteKeys = () => withStore('readwrite', store => store.clear())
