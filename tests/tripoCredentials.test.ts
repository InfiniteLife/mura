import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, expect, test } from 'vitest'
import { TripoCredentials } from '../src/main/tripo/credentials'

const profiles: string[] = []
afterEach(async () => { for (const path of profiles.splice(0)) await rm(path, { recursive: true, force: true }) })
async function fixture() {
  const profile = await mkdtemp(join(tmpdir(), 'mura-tripo-credentials-'))
  profiles.push(profile)
  const vault = new Map<string, string>()
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async (plain: string) => {
      const encrypted = randomBytes(32)
      vault.set(encrypted.toString('hex'), plain)
      return encrypted
    },
    decryptStringAsync: async (data: Buffer) => {
      const result = vault.get(data.toString('hex'))
      if (!result) throw new Error('unrecognized storage bytes')
      return { result, shouldReEncrypt: false }
    },
  }
  const env: { TRIPO_API_KEY?: string } = {}
  const credentials = new TripoCredentials(profile, storage, env)
  return { profile, storage, env, credentials, file: join(profile, 'tripo-credentials', 'api-key.bin') }
}

test('stores only an encrypted key on this profile and can reopen, replace and remove it', async () => {
  const { profile, storage, env, credentials, file } = await fixture()
  expect(await credentials.status()).toEqual({ configured: false, source: 'none' })
  await expect(credentials.get()).rejects.toThrow(/configure|API key/i)
  const key = 'not-a-real-credential'
  await credentials.save(key)
  const ciphertext = await readFile(file)
  expect(ciphertext.length).toBeGreaterThan(0)
  expect(ciphertext.includes(key)).toBe(false)
  const reopened = new TripoCredentials(profile, storage, env)
  expect(await reopened.status()).toEqual({ configured: true, source: 'stored' })
  expect(await reopened.get()).toBe(key)
  await reopened.save('replacement-fixture')
  expect(await credentials.get()).toBe('replacement-fixture')
  await reopened.clear()
  await reopened.clear()
  expect(await credentials.status()).toEqual({ configured: false, source: 'none' })
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
})

test('uses only the explicit environment key ahead of a stored key, even after clearing the saved key', async () => {
  const { credentials, env, profile } = await fixture()
  env.TRIPO_API_KEY = 'env-fixture'
  expect(await credentials.get()).toBe('env-fixture')
  expect(await readdir(profile)).toEqual([])
  await credentials.save('stored-fixture')
  expect(await credentials.status()).toEqual({ configured: true, source: 'environment' })
  expect(await credentials.get()).toBe('env-fixture')
  delete env.TRIPO_API_KEY
  expect(await credentials.get()).toBe('stored-fixture')
  env.TRIPO_API_KEY = 'env-fixture'
  await credentials.clear()
  expect(await credentials.status()).toEqual({ configured: true, source: 'environment' })
})

test('never falls back to plaintext or overwrites an existing key when encryption fails', async () => {
  const { profile, storage, credentials, env, file } = await fixture()
  for (const backend of ['basic_text', 'unknown']) {
    const keychain = { ...storage, getSelectedStorageBackend: () => backend }
    await expect(new TripoCredentials(profile, keychain, env, 'linux').save('secret-fixture')).rejects.toThrow(/secure storage|keyring|keychain/i)
  }
  const unavailable = { ...storage, isAsyncEncryptionAvailable: async () => false }
  await expect(new TripoCredentials(profile, unavailable, env).save('secret-fixture')).rejects.toThrow(/secure storage|keyring|keychain/i)
  expect(await readdir(profile)).toEqual([])
  await credentials.save('previous-fixture')
  const encrypted = await readFile(file)
  const failing = { ...storage, encryptStringAsync: async (key: string): Promise<Buffer> => { throw new Error('unexpected backend error: ' + key) } }
  await expect(new TripoCredentials(profile, failing, env).save('secret-fixture')).rejects.not.toThrow(/secret-fixture/)
  expect(await readFile(file)).toEqual(encrypted)
  expect(await credentials.get()).toBe('previous-fixture')
})

test('rejects malformed credentials without echoing them or damaging the stored one', async () => {
  const { credentials, env } = await fixture()
  await credentials.save('  fixture-key\n')
  for (const key of ['', 'bad key', 'bad\nkey', 'a'.repeat(8192)]) {
    await expect(credentials.save(key)).rejects.toThrow(/API key/i)
  }
  env.TRIPO_API_KEY = 'bad key'
  await expect(credentials.get()).rejects.toThrow(/API key/i)
  delete env.TRIPO_API_KEY
  expect(await credentials.get()).toBe('fixture-key')
})

test('reports corrupt ciphertext without treating it as a key or deleting it', async () => {
  const { credentials, file } = await fixture()
  await credentials.save('key-fixture')
  await writeFile(file, 'unreadable-secret-fixture')
  await expect(credentials.get()).rejects.toThrow(/decrypt|secure storage|could not read/i)
  expect(await readFile(file, 'utf8')).toBe('unreadable-secret-fixture')
})

test('does not follow a linked credential directory on save, read or clear', async () => {
  const { profile, credentials } = await fixture()
  const other = await fixture()
  await writeFile(join(other.profile, 'api-key.bin'), 'untouched')
  await symlink(other.profile, join(profile, 'tripo-credentials'), 'junction')
  await expect(credentials.save('fixture')).rejects.toThrow(/directory|link/i)
  await expect(credentials.get()).rejects.toThrow(/directory|link/i)
  await expect(credentials.clear()).rejects.toThrow(/directory|link/i)
  expect(await readFile(join(other.profile, 'api-key.bin'), 'utf8')).toBe('untouched')
})

test('a clear requested while saving takes effect after the outstanding save', async () => {
  const { profile, storage, env } = await fixture()
  const encrypt = storage.encryptStringAsync
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  storage.encryptStringAsync = async key => { await pending; return encrypt(key) }
  const credentials = new TripoCredentials(profile, storage, env)
  const save = credentials.save('fixture')
  const clear = credentials.clear()
  release()
  await Promise.all([save, clear])
  expect(await credentials.status()).toEqual({ configured: false, source: 'none' })
})
