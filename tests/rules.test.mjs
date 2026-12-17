// Run with `npm run test:rules`, which starts the Firestore emulator first.
import test, { after, before, beforeEach } from 'node:test'
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc,
  query, where, writeBatch,
} from 'firebase/firestore'

setLogLevel('silent') // the rejections below are expected

let env
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-crypto-portfolio',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8180 },
  })
})
after(() => env.cleanup())
beforeEach(() => env.clearFirestore())

const as = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).firestore()
const anonymous = () => env.unauthenticatedContext().firestore()
const copy = (changes = {}) => ({ salt: 's'.repeat(24), iv: 'i'.repeat(16), key: 'k'.repeat(64), iterations: 600_000, ...changes })
const profile = (changes = {}) => ({
  vault: { master: copy(), recovery: copy() }, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...changes,
})
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key))
const create = (uid) => assertSucceeds(setDoc(doc(as(uid), 'users', uid), profile()))

test('a verified user creates, reads, changes and deletes their own profile', async () => {
  await create('ana')
  const ref = doc(as('ana'), 'users/ana')
  const { createdAt } = (await assertSucceeds(getDoc(ref))).data()
  await assertSucceeds(setDoc(ref, profile({ createdAt, vault: { master: copy({ key: 'z'.repeat(64) }), recovery: copy() } })))
  await assertSucceeds(deleteDoc(ref))
})

test('nobody else gets in', async () => {
  await create('ana')
  for (const db of [anonymous(), as('eva'), as('ana', false)]) {
    const ref = doc(db, 'users/ana')
    await assertFails(getDoc(ref))
    await assertFails(setDoc(ref, profile()))
    await assertFails(updateDoc(ref, { updatedAt: serverTimestamp() }))
    await assertFails(deleteDoc(ref))
    await assertFails(getDocs(collection(db, 'users')))
  }
  await assertFails(getDocs(collection(as('ana'), 'users')))
})

test('without a verified email a profile cannot even be created', async () => {
  await assertFails(setDoc(doc(as('ana', false), 'users/ana'), profile()))
  await assertFails(setDoc(doc(env.authenticatedContext('ana').firestore(), 'users/ana'), profile()))
})

test('malformed profiles are rejected', async () => {
  const bad = {
    'extra field': profile({ admin: true }),
    'no vault': without(profile(), 'vault'),
    'vault is not a map': profile({ vault: 'x' }),
    'no recovery copy': profile({ vault: { master: copy() } }),
    'extra copy': profile({ vault: { master: copy(), recovery: copy(), other: copy() } }),
    'extra field in a copy': profile({ vault: { master: copy({ password: 'x' }), recovery: copy() } }),
    'missing salt': profile({ vault: { master: without(copy(), 'salt'), recovery: copy() } }),
    'oversized key': profile({ vault: { master: copy({ key: 'k'.repeat(5000) }), recovery: copy() } }),
    'wrong type': profile({ vault: { master: copy({ iv: 1234567890123456 }), recovery: copy() } }),
    'weak master': profile({ vault: { master: copy({ iterations: 1000 }), recovery: copy() } }),
    'weak recovery': profile({ vault: { master: copy(), recovery: copy({ iterations: 1000 }) } }),
    'absurd iterations': profile({ vault: { master: copy({ iterations: 1e12 }), recovery: copy() } }),
    'made-up creation date': profile({ createdAt: Timestamp.fromMillis(0) }),
    'made-up update date': profile({ updatedAt: Timestamp.fromMillis(0) }),
  }
  for (const [name, data] of Object.entries(bad)) {
    await assertFails(setDoc(doc(as('ana'), 'users/ana'), data)).catch(() => { throw new Error(`accepted: ${name}`) })
  }
  await create('ana')
  await assertFails(setDoc(doc(as('ana'), 'users/ana'), profile())) // the creation date cannot change
})

const item = (changes = {}) => ({ iv: 'i'.repeat(16), data: 'd'.repeat(200), updatedAt: serverTimestamp(), ...changes })
const mark = (changes = {}) => ({ deleted: true, updatedAt: serverTimestamp(), ...changes })

test('the owner writes, marks as deleted, lists and removes their items', async () => {
  await create('ana')
  const db = as('ana')
  const items = collection(db, 'users/ana/items')
  for (const id of ['tx_m1abc', 'bar_x-Y_9', 'settings']) await assertSucceeds(setDoc(doc(items, id), item()))
  await assertSucceeds(setDoc(doc(items, 'tx_m1abc'), mark()))
  await assertSucceeds(setDoc(doc(items, 'tx_m1abc'), item({ data: 'd'.repeat(50000) })))
  await assertSucceeds(getDocs(query(items, where('updatedAt', '>', Timestamp.fromMillis(0)))))
  await assertSucceeds(deleteDoc(doc(items, 'tx_m1abc')))
  const batch = writeBatch(db)
  for (let i = 0; i < 100; i++) batch.set(doc(items, `tx_${i}`), item())
  await assertSucceeds(batch.commit())
})

test('nobody else reaches the items', async () => {
  await create('ana')
  await create('eva')
  await assertSucceeds(setDoc(doc(as('ana'), 'users/ana/items/tx_1'), item()))
  for (const db of [anonymous(), as('eva'), as('ana', false)]) {
    const ref = doc(db, 'users/ana/items/tx_1')
    await assertFails(getDoc(ref))
    await assertFails(getDocs(collection(db, 'users/ana/items')))
    await assertFails(setDoc(ref, item()))
    await assertFails(setDoc(doc(db, 'users/ana/items/tx_2'), item()))
    await assertFails(setDoc(ref, mark()))
    await assertFails(deleteDoc(ref))
  }
})

test('malformed items are rejected, and so are items without a profile', async () => {
  const at = (id) => doc(as('ana'), 'users/ana/items', id)
  await assertFails(setDoc(at('tx_1'), item()))
  await create('ana')
  const bad = {
    'plain content': { amount: 1, updatedAt: serverTimestamp() },
    'extra field': item({ amount: 1 }),
    'no iv': without(item(), 'iv'),
    'no data': without(item(), 'data'),
    'no date': without(item(), 'updatedAt'),
    'made-up date': item({ updatedAt: Timestamp.fromMillis(0) }),
    'too big': item({ data: 'd'.repeat(50001) }),
    'data is not text': item({ data: 5 }),
    'mark with content': mark({ data: 'd'.repeat(200) }),
    'false mark': mark({ deleted: false }),
  }
  for (const [name, data] of Object.entries(bad)) {
    await assertFails(setDoc(at('tx_1'), data)).catch(() => { throw new Error(`accepted: ${name}`) })
  }
  for (const id of ['other_1', 'tx_', 'tx_a b', 'tx_' + 'a'.repeat(65), 'settings2']) {
    await assertFails(setDoc(at(id), item())).catch(() => { throw new Error(`accepted id: ${id}`) })
  }
})

test('anything outside the profile and its items stays closed, even for its owner', async () => {
  await create('ana')
  for (const path of ['users/ana/other/1', 'users/ana/items/tx_1/more/1', 'other/1']) {
    await assertFails(getDoc(doc(as('ana'), path)))
    await assertFails(setDoc(doc(as('ana'), path), { a: 1 }))
  }
})
