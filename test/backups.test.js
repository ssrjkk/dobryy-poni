import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

test('Пропущенные копии создаются при запуске, свежие не дублируются', async (t) => {
  mkdirSync('data', { recursive: true })
  const dir = mkdtempSync('data/backup-test-')
  process.env.DATA_DIR = dir
  process.env.BACKUP_DIR = dir + '/backups'
  const { db, backupIfDue } = await import('../store.js')
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true })
  })
  const first = await backupIfDue()
  assert.ok(first)
  assert.equal(await backupIfDue(), undefined)
  const old = new Date(Date.now() - 25 * 3600000)
  utimesSync(dir + '/backups/' + first, old, old)
  db.prepare('INSERT INTO capacity VALUES(?,?)').run('2030-05-01', 3)
  const second = await backupIfDue()
  assert.notEqual(first, second)
  const copy = new DatabaseSync(dir + '/backups/' + second, { readOnly: true })
  assert.equal(copy.prepare('SELECT limitNum FROM capacity').get().limitNum, 3)
  copy.close()
  assert.equal(readdirSync(dir + '/backups').length, 2)
})
