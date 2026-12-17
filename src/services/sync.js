// Moves encrypted items between this device and users/{uid}/items. What to send
// and how to merge what arrives is decided in utils/syncModel.js.
//
// Deleting an item leaves a mark instead of removing the document. That way every
// change has an `updatedAt`, and opening the app reads only what changed since
// last time: Firestore bills per document read.
import {
  collection, doc, getDocsFromServer, onSnapshot, query, serverTimestamp, Timestamp, where, writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'
import { decryptItem, encryptItem } from './vault'
import { loadKey } from './keyStore'

const itemsRef = (uid) => collection(db, 'users', uid, 'items')

// Server times of nearly simultaneous writes may arrive slightly out of order.
// Re-reading a couple of minutes is harmless: applying a change twice is a no-op.
const OVERLAP_MS = 2 * 60 * 1000
const BATCH = 100

const decode = async (uid, key, snapshot) => {
  const data = snapshot.data()
  const pending = snapshot.metadata.hasPendingWrites
  try {
    return {
      id: snapshot.id,
      value: data.deleted ? null : await decryptItem(uid, snapshot.id, key, data),
      at: pending ? 0 : data.updatedAt.toMillis(),
      pending,
    }
  } catch (error) {
    console.error('Item could not be decrypted:', snapshot.id, error)
    return null // left alone, here and in the cloud
  }
}

export const fetchCloud = async (uid) => {
  const key = await loadKey(uid)
  const { docs } = await getDocsFromServer(itemsRef(uid))
  const items = (await Promise.all(docs.map(d => decode(uid, key, d)))).filter(Boolean)
  return {
    remote: new Map(items.filter(item => item.value).map(item => [item.id, item.value])),
    cursor: Math.max(0, ...items.map(item => item.at)),
  }
}

// onChanges(changes, channel) runs for every batch, in order; the first one may
// be empty.
export const openChannel = async (uid, { since, onChanges, onError, onRejected }) => {
  const key = await loadKey(uid)
  let closed = false
  let incoming = Promise.resolve()
  let outgoing = Promise.resolve()

  const channel = {
    send: (changes) => send(changes),
    close: () => { closed = true; stop() },
  }

  const stop = onSnapshot(
    query(itemsRef(uid), where('updatedAt', '>', Timestamp.fromMillis(Math.max(0, since - OVERLAP_MS)))),
    { includeMetadataChanges: true },
    (snapshot) => {
      // 'removed' only happens when the account is being deleted, and that never
      // touches what devices have stored.
      const changed = snapshot.docChanges({ includeMetadataChanges: true }).filter(c => c.type !== 'removed')
      incoming = incoming.then(async () => {
        const changes = (await Promise.all(changed.map(c => decode(uid, key, c.doc)))).filter(Boolean)
        if (!closed) onChanges(changes, channel)
      })
    },
    (error) => { if (!closed) onError(error) },
  )

  // Without connection this stays in Firestore's queue, which survives closing
  // the app. The promise only fails when the server rejects the write.
  const commit = (writes) => {
    const batch = writeBatch(db)
    for (const { id, data } of writes) batch.set(doc(itemsRef(uid), id), data)
    batch.commit().catch((error) => {
      if (closed) return
      // One bad item rejects its whole batch: find out which.
      if (writes.length > 1) writes.forEach(write => commit([write]))
      else onRejected(writes[0], error)
    })
  }

  // Encrypting takes time: queued, so two edits of one item keep their order.
  const send = (changes) => {
    outgoing = outgoing.then(async () => {
      const writes = await Promise.all(changes.map(async ({ id, value, hash }) => ({
        id, hash,
        data: {
          ...(value ? await encryptItem(uid, id, key, value) : { deleted: true }),
          updatedAt: serverTimestamp(),
        },
      })))
      if (closed) return
      for (let i = 0; i < writes.length; i += BATCH) commit(writes.slice(i, i + BATCH))
    })
  }

  return channel
}
