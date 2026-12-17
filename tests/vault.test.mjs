import test from 'node:test'
import assert from 'node:assert/strict'
import { createVault, decryptItem, encryptItem, openVault, resealVault, WrongSecretError } from '../src/services/vault.js'

const PASSWORD = 'correct horse battery'
const iv = new Uint8Array(12)
const encrypt = (key) => crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode('hola'))
const decrypt = async (key, data) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data))

test('master password and recovery code both open the same key', async () => {
  const { vault, recoveryCode, key } = await createVault('u1', PASSWORD)
  const data = await encrypt(key)
  assert.equal(await decrypt(await openVault('u1', vault, 'master', PASSWORD), data), 'hola')
  assert.match(recoveryCode, /^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/)
  assert.equal(await decrypt(await openVault('u1', vault, 'recovery', recoveryCode), data), 'hola')
  const sloppy = ` ${recoveryCode.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')} `
  assert.equal(await decrypt(await openVault('u1', vault, 'recovery', sloppy), data), 'hola')
})

test('wrong secrets, another user and swapped copies are rejected', async () => {
  const { vault, recoveryCode } = await createVault('u1', PASSWORD)
  await assert.rejects(openVault('u1', vault, 'master', PASSWORD + 'x'), WrongSecretError)
  await assert.rejects(openVault('u1', vault, 'recovery', 'AAAAA-AAAAA-AAAAA-AAAAA-AAAAA'), WrongSecretError)
  await assert.rejects(openVault('u2', vault, 'master', PASSWORD), WrongSecretError)
  await assert.rejects(openVault('u1', { recovery: vault.master }, 'recovery', PASSWORD), WrongSecretError)
  await assert.rejects(openVault('u1', { master: vault.recovery }, 'master', recoveryCode), WrongSecretError)
})

test('resealing keeps the data key and retires the old secrets', async () => {
  const first = await createVault('u1', PASSWORD)
  const data = await encrypt(first.key)
  const next = await resealVault('u1', first.vault, 'recovery', first.recoveryCode, 'another long password')
  assert.equal(await decrypt(next.key, data), 'hola')
  assert.equal(await decrypt(await openVault('u1', next.vault, 'master', 'another long password'), data), 'hola')
  await assert.rejects(openVault('u1', next.vault, 'master', PASSWORD), WrongSecretError)
  await assert.rejects(openVault('u1', next.vault, 'recovery', first.recoveryCode), WrongSecretError)
})

test('the same accented password works however the keyboard composes it', async () => {
  const { vault } = await createVault('u1', 'contraseña maestra')
  await openVault('u1', vault, 'master', 'contraseña maestra')
})

test('the stored vault has the agreed strength and no secrets; the working key cannot be exported', async () => {
  const { vault, recoveryCode, key } = await createVault('u1', PASSWORD)
  for (const copy of [vault.master, vault.recovery]) {
    assert.equal(copy.iterations, 600_000)
    assert.deepEqual([copy.salt.length, copy.iv.length, copy.key.length], [24, 16, 64])
  }
  assert.ok(!JSON.stringify(vault).includes(PASSWORD) && !JSON.stringify(vault).includes(recoveryCode))
  assert.equal(key.extractable, false)
  assert.equal((await openVault('u1', vault, 'master', PASSWORD)).extractable, false)
})

test('items only open for their user and their document', async () => {
  const { key } = await createVault('u1', PASSWORD)
  const item = { id: 'a', notes: 'ñ€'.repeat(20000), amount: 0.1 }
  const sealed = await encryptItem('u1', 'tx_a', key, item)
  assert.deepEqual(await decryptItem('u1', 'tx_a', key, sealed), item)
  await assert.rejects(decryptItem('u1', 'tx_b', key, sealed))
  await assert.rejects(decryptItem('u2', 'tx_a', key, sealed))
  assert.notEqual((await encryptItem('u1', 'tx_a', key, item)).iv, sealed.iv)
})
