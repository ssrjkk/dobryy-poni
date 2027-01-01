import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync, statSync, utimesSync, renameSync, truncateSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

let serial = 0
async function fixture(t) {
  const parent = tmpdir()
  const directory = mkdtempSync(join(parent, 'poni-backup-check-'))
  assert.equal(dirname(directory), parent)
  const folder = join(directory, 'backups')
  mkdirSync(folder)
  const previous = { data: process.env.DATA_DIR, backup: process.env.BACKUP_DIR }
  process.env.DATA_DIR = directory
  process.env.BACKUP_DIR = folder
  const store = await import('../store.js?backup-test=' + ++serial)
  t.after(() => {
    store.db.close()
    // Only the fresh synthetic directory created above is removed.
    assert.equal(dirname(directory), parent)
    rmSync(directory, { recursive: true })
    for (const [key, value] of [['DATA_DIR', previous.data], ['BACKUP_DIR', previous.backup]]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  return { ...store, folder }
}
const filename = (date = new Date()) => 'shop-' + date.toISOString().replaceAll(':', '-') + '.sqlite'

function verifyCopy(folder, name, expected) {
  assert.ok(name, 'must create an actual backup')
  const file = new DatabaseSync(join(folder, name), { readOnly: true })
  try {
    assert.equal(file.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.deepEqual(file.prepare('SELECT limitNum FROM capacity').all().map(row => row.limitNum), [expected])
  } finally { file.close() }
}

test('recent malformed, empty, unrelated SQLite and directory names do not suppress a valid backup', async t => {
  const { db, backupIfDue, folder } = await fixture(t)
  const now = Date.now()
  const directory = join(folder, filename(new Date(now - 3000)))
  const empty = join(folder, filename(new Date(now - 2000)))
  const broken = join(folder, filename(new Date(now - 1000)))
  const unrelated = join(folder, filename(new Date(now)))
  mkdirSync(directory)
  writeFileSync(empty, '')
  writeFileSync(broken, 'not a SQLite backup')
  const wrongDb = new DatabaseSync(unrelated)
  for (const table of ['config', 'gallery', 'product', 'capacity', 'photo', 'orders'])
    wrongDb.exec(`CREATE TABLE ${table}(n INTEGER)`)
  wrongDb.close()
  db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-01-01', 42)
  const fresh = await backupIfDue()
  verifyCopy(folder, fresh, 42)
  assert.equal(await backupIfDue(), undefined, 'a real recent snapshot should still suppress another')
  assert.ok(statSync(directory).isDirectory())
  assert.equal(statSync(empty).size, 0)
  assert.equal(readFileSync(broken, 'utf8'), 'not a SQLite backup')
})

test('old or future timestamp entries cannot suppress a current backup', async t => {
  const { db, backupIfDue, snapshot, folder } = await fixture(t)
  const first = await snapshot()
  const future = new Date(Date.now() + 86400000 * 2)
  utimesSync(join(folder, first), future, future)
  db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-01-01', 43)
  const next = await backupIfDue()
  verifyCopy(folder, next, 43)
  assert.equal(await backupIfDue(), undefined)

  // A freshly copied old snapshot and a future-named valid SQLite file
  // are not fresh, regardless of filesystem timestamps.
  renameSync(join(folder, first), join(folder, filename(future)))
  renameSync(join(folder, next), join(folder, filename(new Date(Date.now() - 2 * 86400000))))
  const latest = await backupIfDue()
  verifyCopy(folder, latest, 43)
  assert.equal(await backupIfDue(), undefined)

  // A previously validated snapshot truncated in place must be rechecked.
  truncateSync(join(folder, latest), 0)
  db.prepare('UPDATE capacity SET limitNum=45').run()
  const repaired = await backupIfDue()
  verifyCopy(folder, repaired, 45)
  assert.equal(await backupIfDue(), undefined)
})

test('timestamp collision does not replace an earlier file and unrelated entries survive retention', async t => {
  const { db, snapshot, folder } = await fixture(t)
  const realDate = globalThis.Date
  const fixed = new realDate('2030-01-01T12:00:00.000Z')
  const occupied = join(folder, filename(fixed))
  const unrelated = join(folder, 'shop-2030-.sqlite')
  const invalidDate = join(folder, 'shop-2030-02-31T12-00-00.000Z.sqlite')
  const directory = join(folder, filename(new realDate(fixed.getTime() - 60000)))
  const wrongDbPath = join(folder, filename(new realDate(fixed.getTime() - 70000)))
  const sourceBackup = join(folder, await snapshot())
  const bytes = readFileSync(sourceBackup)
  unlinkSync(sourceBackup)
  writeFileSync(occupied, bytes)
  writeFileSync(unrelated, 'keep unrelated')
  writeFileSync(invalidDate, 'not a valid snapshot name')
  mkdirSync(directory)
  const wrongDb = new DatabaseSync(wrongDbPath)
  for (const table of ['config', 'gallery', 'product', 'capacity', 'photo', 'orders'])
    wrongDb.exec(`CREATE TABLE ${table}(n INTEGER)`)
  wrongDb.close()
  const wrongDbBytes = readFileSync(wrongDbPath)
  for (let i = 0; i < 30; i++) {
    writeFileSync(join(folder, filename(new realDate(fixed.getTime() - (i + 1) * 1000))), bytes)
  }
  globalThis.Date = class extends realDate {
    constructor(...args) { super(...(args.length ? args : [fixed.getTime()])) }
  }
  let fresh
  // Simulate a competing process removing an eligible old file after listing.
  const realUnlink = fs.unlinkSync
  let competingPrune = false
  fs.unlinkSync = function(path) {
    if (!competingPrune && String(path).endsWith('.sqlite')) {
      competingPrune = true
      realUnlink(path)
      throw Object.assign(new Error('simulated competing prune'), { code: 'ENOENT' })
    }
    return realUnlink(path)
  }
  syncBuiltinESMExports()
  try {
    db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-01-01', 44)
    fresh = await snapshot()
  } finally {
    globalThis.Date = realDate
    fs.unlinkSync = realUnlink
    syncBuiltinESMExports()
  }
  assert.ok(competingPrune)
  verifyCopy(folder, fresh, 44)
  assert.notEqual(fresh, filename(fixed))
  assert.deepEqual(readFileSync(occupied), bytes)
  assert.equal(readFileSync(unrelated, 'utf8'), 'keep unrelated')
  assert.equal(readFileSync(invalidDate, 'utf8'), 'not a valid snapshot name')
  assert.ok(statSync(directory).isDirectory())
  assert.deepEqual(readFileSync(wrongDbPath), wrongDbBytes)
  assert.equal(readdirSync(folder).length, 34) // 30 backups plus 4 unrelated entries
  assert.ok(!readdirSync(folder).some(name => name.endsWith('.tmp')))
})
test('a directory occupying the exact destination name is preserved', async t => {
  const { db, snapshot, folder } = await fixture(t)
  const realDate = globalThis.Date
  const fixed = new realDate('2030-01-02T12:00:00.000Z')
  const occupied = join(folder, filename(fixed))
  mkdirSync(occupied)
  globalThis.Date = class extends realDate {
    constructor(...args) { super(...(args.length ? args : [fixed.getTime()])) }
  }
  let fresh
  try {
    db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-01-01', 46)
    fresh = await snapshot()
  } finally { globalThis.Date = realDate }
  verifyCopy(folder, fresh, 46)
  assert.ok(statSync(occupied).isDirectory())
  assert.ok(!readdirSync(folder).some(name => name.endsWith('.tmp')))
})

test('failed verification or publication removes temporary files and preserves the verified original', async t => {
  const { db, snapshot, folder } = await fixture(t)
  db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-01-01', 47)
  const original = await snapshot()
  const originalBytes = readFileSync(join(folder, original))
  const previousLink = fs.linkSync
  const previousPrepare = DatabaseSync.prototype.prepare
  const failure = (code) => Object.assign(new Error('simulated ' + code), { code })
  const preserved = () => {
    assert.deepEqual(readdirSync(folder), [original])
    assert.deepEqual(readFileSync(join(folder, original)), originalBytes)
  }
  try {
    for (const code of ['ENOSPC', 'EACCES']) {
      fs.linkSync = (source) => {
        assert.ok(statSync(source).size >= 512)
        throw failure(code)
      }
      syncBuiltinESMExports()
      await assert.rejects(snapshot(), { code })
      preserved()
      fs.linkSync = previousLink
      syncBuiltinESMExports()
    }

    DatabaseSync.prototype.prepare = function(sql, ...args) {
      if (sql === 'PRAGMA integrity_check') throw Error('simulated validation failure')
      return previousPrepare.call(this, sql, ...args)
    }
    await assert.rejects(snapshot(), /simulated validation failure/)
    preserved()
  } finally {
    fs.linkSync = previousLink
    DatabaseSync.prototype.prepare = previousPrepare
    syncBuiltinESMExports()
  }
  db.prepare('UPDATE capacity SET limitNum=48').run()
  const repaired = await snapshot()
  verifyCopy(folder, repaired, 48)
  verifyCopy(folder, original, 47)
  assert.ok(!readdirSync(folder).some(name => name.endsWith('.tmp')))
})
