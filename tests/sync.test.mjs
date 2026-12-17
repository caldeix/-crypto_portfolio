import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyRemote, compareWithCloud, hashOf, itemsOf, linkToCloud, packSync, unpackSync, unsyncedChanges, withValidIds,
} from '../src/utils/syncModel.js'

const tx = (id, amount = 1) => ({ id, symbol: 'BTC', category: 'BUY', amount })
const state = (changes = {}) => ({ transactions: [], customBars: [], archivedSymbols: [], customCategories: [], prices: {}, sync: null, ...changes })
const synced = (changes = {}) => {
  const s = state(changes)
  return { ...s, sync: { uid: 'u', base: Object.fromEntries([...itemsOf(s)].map(([id, v]) => [id, hashOf(v)])), cursor: 10 } }
}
const ids = (s) => s.transactions.map(t => t.id)
const unsynced = (s, flight) => unsyncedChanges(s, flight).map(c => [c.id, c.value === null ? 'delete' : 'set'])

test('only differences are uploaded', () => {
  const s = synced({ transactions: [tx('a'), tx('b'), tx('c')], archivedSymbols: ['X'] })
  assert.deepEqual(unsynced(s), [])
  const edited = { ...s, transactions: [tx('a'), tx('b', 2), tx('d')], archivedSymbols: [] }
  assert.deepEqual(unsynced(edited).sort(), [['settings', 'delete'], ['tx_b', 'set'], ['tx_c', 'delete'], ['tx_d', 'set']])
  assert.deepEqual(unsynced(edited, new Map([['tx_b', hashOf(tx('b', 2))], ['tx_c', '']])).map(c => c[0]).sort(), ['settings', 'tx_d'])
})

test('key order does not count as a change', () => {
  assert.equal(hashOf({ a: 1, b: { c: 1, d: 2 } }), hashOf({ b: { d: 2, c: 1 }, a: 1 }))
})

test('an undone edit is still uploaded if the first one was already on its way', () => {
  const s = synced({ transactions: [tx('a', 1)] })
  assert.deepEqual(unsynced(s, new Map([['tx_a', hashOf(tx('a', 2))]])), [['tx_a', 'set']])
})

test('remote changes are applied and leave nothing to upload', () => {
  const s = synced({ transactions: [tx('a'), tx('b')] })
  const next = applyRemote(s, [
    { id: 'tx_a', value: tx('a', 5), at: 20 }, { id: 'tx_b', value: null, at: 30 }, { id: 'tx_c', value: tx('c'), at: 25 },
    { id: 'settings', value: { archived: ['X'], categories: ['Y'] }, at: 26 },
  ])
  assert.deepEqual(next.transactions, [tx('a', 5), tx('c')])
  assert.deepEqual([next.archivedSymbols, next.customCategories, next.sync.cursor], [['X'], ['Y'], 30])
  assert.deepEqual(unsynced(next), [])
})

test('a local edit survives a remote change of the same item', () => {
  const s = { ...synced({ transactions: [tx('a'), tx('b')] }), transactions: [tx('a', 9)] } // edited a, deleted b
  const next = applyRemote(s, [{ id: 'tx_a', value: tx('a', 5), at: 20 }, { id: 'tx_b', value: tx('b', 5), at: 20 }])
  assert.deepEqual(next.transactions, [tx('a', 9)])
  assert.deepEqual(unsynced(next), [['tx_a', 'set'], ['tx_b', 'delete']])
  assert.deepEqual(applyRemote(s, [{ id: 'tx_a', value: null, at: 20 }]).transactions, [tx('a', 9)])
})

test('an older confirmation does not undo a newer edit that is on its way', () => {
  // a went 1 -> 2 -> 1; the confirmation of 2 arrives while the last 1 is uploading.
  const s = synced({ transactions: [tx('a', 1)] })
  const next = applyRemote(s, [{ id: 'tx_a', value: tx('a', 2), at: 20, uploading: true }])
  assert.deepEqual(next.transactions, [tx('a', 1)])
  assert.deepEqual(unsynced(next), [['tx_a', 'set']])
})

test('what the server has not confirmed never counts as saved', () => {
  const s = synced({ transactions: [tx('a')] })
  const next = applyRemote(s, [{ id: 'tx_b', value: tx('b'), at: 0, pending: true }])
  assert.deepEqual(ids(next), ['a', 'b'])
  assert.deepEqual(unsynced(next), [['tx_b', 'set']])
})

test('confirming an upload keeps the same list, so prices are not refetched', () => {
  const s = { ...synced(), transactions: [tx('a')] }
  const next = applyRemote(s, [{ id: 'tx_a', value: tx('a'), at: 20 }])
  assert.equal(next.transactions, s.transactions)
  assert.deepEqual(unsynced(next), [])
})

test('items of a newer version are ignored, not deleted', () => {
  const next = applyRemote(synced(), [{ id: 'goal_1', value: { a: 1 }, at: 20 }])
  assert.deepEqual(unsynced(next), [])
})

test('first contact: asks only when there is something to decide', () => {
  const local = state({ transactions: [tx('a')] })
  assert.equal(compareWithCloud(state(), new Map([['tx_a', tx('a')]])).needsChoice, false)
  assert.equal(compareWithCloud(local, itemsOf(local)).needsChoice, false)
  assert.deepEqual(compareWithCloud(local, new Map()), { needsChoice: true, cloudIsEmpty: true })
  assert.equal(compareWithCloud(local, new Map([['tx_b', tx('b')]])).needsChoice, true)
})

test('joining keeps both sides; taking the cloud discards this device', () => {
  const local = state({ transactions: [tx('a'), tx('b', 1)], archivedSymbols: ['X'] })
  const remote = new Map([['tx_b', tx('b', 2)], ['tx_c', tx('c')], ['settings', { archived: ['Z'], categories: [] }]])
  const link = (mode) => linkToCloud(local, { uid: 'u', remote, cursor: 7, mode })
  const joined = link('join')
  assert.deepEqual(joined.transactions, [tx('a'), tx('b', 2), tx('c')])
  assert.deepEqual(joined.archivedSymbols.toSorted(), ['X', 'Z'])
  assert.deepEqual(unsynced(joined).sort(), [['settings', 'set'], ['tx_a', 'set']])
  const cloud = link('cloud')
  assert.deepEqual([ids(cloud), cloud.archivedSymbols, unsynced(cloud)], [['b', 'c'], ['Z'], []])
})

test('a half-failed save is not mistaken for deletions', () => {
  const s = synced({ transactions: [tx('a'), tx('b')] })
  const stored = JSON.parse(JSON.stringify(packSync(s)))
  assert.deepEqual(unpackSync(stored, s), s.sync)
  assert.equal(unpackSync(stored, { ...s, transactions: [tx('a')] }), null)
  assert.equal(unpackSync(stored, state()), null)
})

test('missing, repeated and odd ids are replaced; good lists are left alone', () => {
  let n = 0
  const fixed = withValidIds([tx('a'), tx('a'), tx(undefined), tx('x/y'), tx(7)], () => `new${n++}`)
  assert.deepEqual(fixed.map(t => t.id), ['a', 'new0', 'new1', 'new2', 'new3'])
  const good = [tx('a'), tx('b')]
  assert.equal(withValidIds(good), good)
})
