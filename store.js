import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync, readdirSync, unlinkSync, linkSync, lstatSync } from 'node:fs'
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
const snapshotName = /^shop-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.(\d{3})Z(?:-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})?\.sqlite$/
const maxAge = 86400000
const checked = new Map()
function snapshotTime(name) {
  const match = snapshotName.exec(name)
  if (!match) return NaN
  const stamp = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`
  const made = Date.parse(stamp)
  return Number.isFinite(made) && new Date(made).toISOString() === stamp ? made : NaN
}
function snapshots() {
  mkdirSync(folder, { recursive: true })
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && Number.isFinite(snapshotTime(entry.name)))
    .map((entry) => entry.name)
    .sort()
  const present = new Set(names)
  for (const name of checked.keys()) if (!present.has(name)) checked.delete(name)
  return names
}

function hasShopSchema(copy) {
  const columns = copy.prepare('SELECT name FROM pragma_table_info(?)')
  const schema = {
    config: ['id', 'json'],
    gallery: ['id', 'json'],
    product: ['id', 'json'],
    capacity: ['day', 'limitNum'],
    photo: ['id', 'body'],
    orders: ['id', 'day', 'load', 'status', 'paid', 'json', 'nonce'],
  }
  return Object.entries(schema).every(([table, required]) => {
    const found = new Set(columns.all(table).map((column) => column.name))
    return required.every((column) => found.has(column))
  })
}
function isShopSnapshot(name, knownStat) {
  const path = folder + '/' + name
  let copy
  try {
    const stat = knownStat || lstatSync(path)
    if (!stat.isFile() || stat.size < 512) return false
    const signature = JSON.stringify([stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs])
    if (signature === checked.get(name)) return true
    copy = new DatabaseSync(path, { readOnly: true })
    if (!hasShopSchema(copy) || copy.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') return false
    // Recheck only when filesystem metadata changes. This also keeps daily
    // retention from scanning every unchanged backup again.
    checked.set(name, signature)
    return true
  } catch {
    return false
  } finally {
    copy?.close()
  }
}
function recentSnapshot(name, now) {
  const made = snapshotTime(name)
  // Neither copying an old file today nor a future-dated file makes it fresh.
  if (!Number.isFinite(made) || now - made < 0 || now - made >= maxAge) return false
  try {
    const stat = lstatSync(folder + '/' + name)
    const age = now - stat.mtimeMs
    if (age < 0 || age >= maxAge) return false
    return isShopSnapshot(name, stat)
  } catch {
    return false
  }
}
export async function backupIfDue() {
  const now = Date.now()
  if (snapshots().reverse().some((name) => recentSnapshot(name, now))) return
  return snapshot()
}

async function save() {
  mkdirSync(folder, { recursive: true })
  const tmp = folder + '/' + randomUUID() + '.tmp'
  try {
    await backup(db, tmp)
    const copy = new DatabaseSync(tmp)
    try {
      copy.exec('PRAGMA journal_mode=DELETE')
      if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
        throw Error('Копия SQLite не прошла проверку целостности')
    } finally {
      copy.close()
    }
    const prefix = 'shop-' + new Date().toISOString().replaceAll(':', '-')
    let name = prefix + '.sqlite'
    // Publish the verified file atomically without overwriting an existing
    // timestamp, including when a second process makes a snapshot concurrently.
    for (let attempt = 0; ; attempt++) {
      try {
        linkSync(tmp, folder + '/' + name)
        break
      } catch (e) {
        if (e.code !== 'EEXIST' || attempt >= 4) throw e
        name = prefix + '-' + randomUUID() + '.sqlite'
      }
    }
    // Always retain the snapshot just published, even if the clock moved back.
    // Do not prune an unrelated file merely because its name looks like a backup.
    const others = snapshots().filter((entry) => entry !== name)
    if (others.length > 29) {
      for (const old of others.filter((entry) => isShopSnapshot(entry)).slice(0, -29)) {
        try {
          unlinkSync(folder + '/' + old)
        } catch (e) {
          if (e.code !== 'ENOENT') throw e // Another process may already have pruned it.
        }
      }
    }
    return name
  } finally {
    try {
      unlinkSync(tmp)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
}
