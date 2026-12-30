import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync, readdirSync, unlinkSync, renameSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { products, settings, reviewDefaults, examples } from './seed.js'
process.umask(0o077)
export const dir = resolve(process.env.DATA_DIR || 'data')
mkdirSync(dir, { recursive: true })
export const db = new DatabaseSync(dir + '/shop.sqlite')
db.exec(`PRAGMA journal_mode=WAL;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,json TEXT);
 CREATE TABLE IF NOT EXISTS gallery(id INTEGER PRIMARY KEY,json TEXT);
 CREATE TABLE IF NOT EXISTS product(id INTEGER PRIMARY KEY,json TEXT);
 CREATE TABLE IF NOT EXISTS capacity(day TEXT PRIMARY KEY,limitNum INTEGER);
 CREATE TABLE IF NOT EXISTS photo(id TEXT PRIMARY KEY,body BLOB);
 CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, day TEXT, load INTEGER, status TEXT, paid INTEGER, json TEXT, nonce TEXT UNIQUE);
 CREATE INDEX IF NOT EXISTS by_day ON orders(day,status);`)
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
transaction(() => {
  if (!db.prepare('SELECT id FROM gallery').get()) {
    for (const example of examples)
      db.prepare('INSERT INTO gallery(json) VALUES(?)').run(JSON.stringify(example))
  }
  if (!db.prepare('SELECT id FROM config').get()) {
    db.prepare('INSERT INTO config VALUES(1,?)').run(JSON.stringify(settings))
    for (const item of products) db.prepare('INSERT INTO product(json) VALUES(?)').run(JSON.stringify(item))
  }
})
export const config = () => ({
  ...reviewDefaults,
  slices: [],
  portrait: '',
  featured: [0, 0, 0],
  ...JSON.parse(db.prepare('SELECT json FROM config').get().json),
})
export function gallery(admin = false) {
  const demo = config().demo
  return db
    .prepare('SELECT * FROM gallery')
    .all()
    .map((row) => ({ id: row.id, ...JSON.parse(row.json) }))
    .filter((g) => admin || (g.active && (demo || g.image.startsWith('/photo/'))))
    .sort((a, b) => a.position - b.position || a.id - b.id)
}
export const catalog = () =>
  db
    .prepare('SELECT * FROM product ORDER BY id')
    .all()
    .map((row) => ({ id: row.id, ...JSON.parse(row.json) }))
const folder = resolve(process.env.BACKUP_DIR || dir + '/backups')
let pending
export function snapshot() {
  if (!pending)
    pending = save().finally(() => {
      pending = null
    })
  return pending
}
function snapshots() {
  mkdirSync(folder, { recursive: true })
  return readdirSync(folder)
    .filter((n) => /^shop-\d{4}-[\dTZ.-]+\.sqlite$/.test(n))
    .sort()
}

export async function backupIfDue() {
  const latest = snapshots().at(-1)
  if (latest && Date.now() - statSync(folder + '/' + latest).mtimeMs < 86400000) return
  return snapshot()
}

async function save() {
  mkdirSync(folder, { recursive: true })
  const tmp = folder + '/' + randomUUID() + '.tmp'
  await backup(db, tmp)
  // Проверяем новую копию перед ротацией предыдущих.
  const copy = new DatabaseSync(tmp)
  try {
    copy.exec('PRAGMA journal_mode=DELETE')
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw Error('Копия SQLite не прошла проверку целостности')
  } finally {
    copy.close()
  }
  const name = 'shop-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite'
  renameSync(tmp, folder + '/' + name)
  for (const old of snapshots().slice(0, -30)) unlinkSync(folder + '/' + old)
  return name
}
