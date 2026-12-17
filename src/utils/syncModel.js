// What gets synced and how two versions of it are reconciled. Pure functions: no
// Firebase, no encryption, no storage.
//
// Each transaction and each stats bar is one item; archived coins and custom
// categories share the item 'settings'. Prices and the CoinGecko cache are not
// synced (every device fetches them), and neither is the API key.
//
// `state.sync` is what this device knows of the cloud:
//   uid     whose account it is
//   base    item id -> hash of the content the server last confirmed
//   cursor  server time of the newest change seen, to ask only for later ones
//
// An item whose hash differs from its base has local changes still to upload. So
// "everything saved" always means confirmed by the server, never just sent.

// 53-bit string hash (cyrb53). Only compares versions, it protects nothing.
const hashText = (text) => {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

// Same content, same text, whatever the order of its keys.
const canonical = (value) => JSON.stringify(value, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
    : v)

const hashes = new WeakMap()
export const NONE = '' // hash of an item that does not exist
export const hashOf = (value) => {
  if (!value) return NONE
  if (!hashes.has(value)) hashes.set(value, hashText(canonical(value)))
  return hashes.get(value)
}

// ── State <-> items ──────────────────────────────────────────────────────────

const LISTS = { tx_: 'transactions', bar_: 'customBars' }
const VALID_ID = /^[A-Za-z0-9_-]{1,64}$/ // also enforced by firestore.rules

// Imported files may carry missing, repeated or odd ids, which cannot name a
// document. Returns the same array when there is nothing to fix.
export const withValidIds = (list, newId) => {
  const seen = new Set()
  let changed = false
  const out = list.map((entry) => {
    if (typeof entry.id === 'string' && VALID_ID.test(entry.id) && !seen.has(entry.id)) {
      seen.add(entry.id)
      return entry
    }
    changed = true
    const id = newId()
    seen.add(id)
    return { ...entry, id }
  })
  return changed ? out : list
}

const settingsOf = ({ archivedSymbols, customCategories }) =>
  archivedSymbols.length || customCategories.length
    ? { archived: [...archivedSymbols].sort(), categories: customCategories }
    : null

export const itemsOf = (state) => {
  const items = new Map()
  for (const [prefix, list] of Object.entries(LISTS)) {
    for (const entry of state[list]) items.set(prefix + entry.id, entry)
  }
  const settings = settingsOf(state)
  if (settings) items.set('settings', settings)
  return items
}

// `changes`: item id -> value, or null to remove it. Untouched lists keep their
// identity, so confirming an upload does not trigger a price refresh.
const putItems = (state, changes) => {
  const next = { ...state }
  for (const [prefix, list] of Object.entries(LISTS)) {
    const mine = new Map([...changes].filter(([id]) => id.startsWith(prefix)).map(([id, v]) => [id.slice(prefix.length), v]))
    if (!mine.size) continue
    const kept = state[list]
      .map(entry => (mine.has(entry.id) ? mine.get(entry.id) : entry))
      .filter(Boolean)
    const present = new Set(state[list].map(entry => entry.id))
    const added = [...mine].filter(([id, v]) => v && !present.has(id)).map(([, v]) => v)
    // Ids start with their creation time, and transactions with the same date are
    // read in list order.
    added.sort((a, b) => (a.id < b.id ? -1 : 1))
    next[list] = [...kept, ...added]
  }
  if (changes.has('settings')) {
    const settings = changes.get('settings')
    next.archivedSymbols = settings?.archived || []
    next.customCategories = settings?.categories || []
  }
  return next
}

const isKnown = (id) => id === 'settings' || Object.keys(LISTS).some(prefix => id.startsWith(prefix))

// ── Reconciling ──────────────────────────────────────────────────────────────

// Local changes the server has not confirmed. `inFlight` (id -> hash) holds the
// ones already handed to Firestore, which must not be sent twice.
export const unsyncedChanges = (state, inFlight = new Map()) => {
  if (!state.sync) return []
  const items = itemsOf(state)
  const { base } = state.sync
  const out = []
  for (const id of new Set([...items.keys(), ...Object.keys(base), ...inFlight.keys()])) {
    const value = items.get(id) || null
    const hash = hashOf(value)
    if (hash !== (inFlight.get(id) ?? base[id] ?? NONE)) out.push({ id, value, hash })
  }
  return out
}

// Applies what came from the cloud. An item edited here since its last known
// version keeps the local edit, which is uploaded next: the last one to write
// wins, and nothing typed on this device disappears.
//
// Each change: { id, value (null if deleted), at, pending, uploading }. `pending`
// means another tab wrote it and the server has not confirmed it yet;
// `uploading`, that this tab has an edit of the item on its way.
export const applyRemote = (state, changes) => {
  if (!state.sync) return state
  const items = itemsOf(state)
  const base = { ...state.sync.base }
  let { cursor } = state.sync
  const apply = new Map()
  for (const { id, value, at, pending, uploading } of changes) {
    if (!isKnown(id)) continue // written by a newer version of the app
    const local = hashOf(items.get(id))
    const remote = hashOf(value)
    const untouched = !uploading && local === (base[id] ?? NONE)
    if (untouched && local !== remote) apply.set(id, value)
    if (pending) continue
    if (value) base[id] = remote
    else delete base[id]
    if (at > cursor) cursor = at
  }
  return { ...(apply.size ? putItems(state, apply) : state), sync: { ...state.sync, base, cursor } }
}

// ── First time this device meets the account ─────────────────────────────────

// `remote`: what is in the cloud, as item id -> value.
export const compareWithCloud = (state, remote) => {
  const items = itemsOf(state)
  const same = items.size === remote.size && [...items].every(([id, v]) => hashOf(v) === hashOf(remote.get(id)))
  return { needsChoice: items.size > 0 && !same, cloudIsEmpty: remote.size === 0 }
}

// mode 'join' keeps both sides (the cloud wins when the same item differs);
// 'cloud' discards what this device had.
export const linkToCloud = (state, { uid, remote, cursor, mode }) => {
  const changes = new Map([...remote].filter(([id]) => isKnown(id)))
  const base = Object.fromEntries([...changes].map(([id, v]) => [id, hashOf(v)]))
  if (mode === 'cloud') {
    for (const id of itemsOf(state).keys()) if (!changes.has(id)) changes.set(id, null)
  }
  const next = putItems(state, changes)
  if (mode === 'join' && changes.has('settings')) {
    next.archivedSymbols = [...new Set([...next.archivedSymbols, ...state.archivedSymbols])]
    next.customCategories = [...new Set([...next.customCategories, ...state.customCategories])]
  }
  return { ...next, sync: { uid, base, cursor } }
}

// ── Storage ──────────────────────────────────────────────────────────────────

// `sync` is stored with the fingerprint of the data it describes. If a write
// failed half way (storage full), they no longer match and the device links
// again from scratch, instead of taking the missing items for deletions.
const fingerprint = (data) =>
  hashText(JSON.stringify([data.transactions, data.customBars, data.archivedSymbols, data.customCategories]))

export const packSync = (state) => state.sync && { ...state.sync, of: fingerprint(state) }
export const unpackSync = (stored, data) => {
  if (!stored || stored.of !== fingerprint(data)) return null
  const { uid, base, cursor } = stored
  return { uid, base, cursor }
}
