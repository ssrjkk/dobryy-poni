// Личные ссылки и хронология заказа. Вызывается внутри транзакций сервера.
import { createHash, randomBytes } from 'node:crypto'
import { db } from './store.js'

db.exec(`
  CREATE TABLE IF NOT EXISTS receipts(orderId INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS access(orderId INTEGER PRIMARY KEY,digest TEXT UNIQUE);
  CREATE TABLE IF NOT EXISTS designs(orderId INTEGER PRIMARY KEY, seq INTEGER NOT NULL, bytes BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS inspiration(orderId INTEGER PRIMARY KEY, bytes BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY,orderId INTEGER NOT NULL,
   actor TEXT NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS by_order ON history(orderId,seq);
`)
function requireValue(value, message = 'Проверьте данные', status = 400) {
  if (!value) throw Object.assign(Error(message), { status })
}
function message(s, optional = false) {
  requireValue(
    typeof s === 'string' && s.length <= 800 && (optional || s.trim()),
    'Сообщение должно содержать от 1 до 800 символов',
  )
  return s.trim()
}
const digest = (key) => createHash('sha256').update(key).digest('hex')
const date = (d) => d.split('-').reverse().join('.')
const rub = (n) => n.toLocaleString('ru-RU') + ' ₽'
// Вкладка создаёт одноразовый секрет до отправки. В базе нет открытого ключа.
function attemptKey(id, input) {
  requireValue(
    typeof input.attempt === 'string' && /^[a-f0-9]{64}$/.test(input.attempt),
    'Проверьте ключ отправки',
  )
  return digest(['checkout', id, input.nonce, input.attempt].join('/'))
}
function fingerprint(input) {
  const { attempt, ...order } = input
  return digest(JSON.stringify(order))
}
export function keepReceipt(id, input) {
  db.prepare('INSERT INTO receipts VALUES(?,?)').run(id, fingerprint(input))
}
export function recover(input, compare = false) {
  requireValue(
    typeof input.nonce === 'string' &&
      input.nonce.length >= 20 &&
      input.nonce.length <= 70 &&
      !input.nonce.startsWith('manual-'),
  )
  const row = db
    .prepare(
      `SELECT o.id,o.day,a.digest,r.fingerprint,json_extract(o.json,'$.custom') AS custom
 FROM orders o LEFT JOIN access a ON a.orderId=o.id LEFT JOIN receipts r ON r.orderId=o.id WHERE o.nonce=?`,
    )
    .get(input.nonce)
  requireValue(row, 'Заявка пока не найдена', 404)
  const key = attemptKey(row.id, input)
  requireValue(
    row.digest === digest(key),
    'Эта отправка уже обработана или доступ изменён. Проверьте личную ссылку и свяжитесь с пекарней.',
    409,
  )
  if (compare)
    requireValue(
      row.fingerprint === fingerprint(input),
      'Заказ уже оформлен с другим составом. Сначала проверьте прежнюю заявку.',
      409,
    )
  return { id: row.id, day: row.day, custom: !!row.custom, key }
}
export function duplicate(nonce, input) {
  const prior = db.prepare('SELECT id FROM orders WHERE nonce=?').get(nonce)
  if (!prior) return null
  if (input.attempt !== undefined && !nonce.startsWith('manual-')) return recover(input, true)
  const row = db.prepare('SELECT fingerprint FROM receipts WHERE orderId=?').get(prior.id)
  requireValue(
    row?.fingerprint === fingerprint(input),
    'Под этим номером отправки уже сохранена другая заявка.',
    409,
  )
  return prior
}
function issue(id, key = randomBytes(32).toString('hex')) {
  db.prepare('INSERT INTO access VALUES(?,?) ON CONFLICT(orderId) DO UPDATE SET digest=excluded.digest').run(
    id,
    digest(key),
  )
  return key
}
export function event(id, actor, kind, text) {
  return db
    .prepare('INSERT INTO history(orderId,actor,kind,content,at) VALUES(?,?,?,?,?)')
    .run(id, actor, kind, text, new Date().toISOString()).lastInsertRowid
}
function transcript(id) {
  return db.prepare('SELECT seq,actor,kind,content,at FROM history WHERE orderId=? ORDER BY seq').all(id)
}
function picture(encoded) {
  requireValue(typeof encoded === 'string' && encoded.length <= 1280000, 'Слишком большой файл')
  const bytes = Buffer.from(encoded, 'base64')
  requireValue(
    bytes.length > 28 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.readUInt32LE(4) === bytes.length - 8 &&
      bytes.toString('ascii', 8, 12) === 'WEBP' &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16)),
    'Ожидается фотография в формате WebP',
  )
  return bytes
}
function readDesign(id, seq) {
  const row = db.prepare('SELECT bytes FROM designs WHERE orderId=? AND seq=?').get(id, seq)
  requireValue(row, 'Оформление изменилось. Обновите заказ.', 409)
  return Buffer.from(row.bytes).toString('base64')
}
export function guestDesign(b) {
  const o = guestRoom({ key: b.key, action: 'view' })
  requireValue(o.quote?.design && o.quote.seq === b.seq, 'Оформление изменилось. Обновите заказ.', 409)
  return { image: readDesign(o.id, b.seq) }
}
function clearDesign(id) {
  db.prepare('DELETE FROM designs WHERE orderId=?').run(id)
}
export function createRoom(id, b) {
  if (b.reference) db.prepare('INSERT INTO inspiration VALUES(?,?)').run(id, picture(b.reference))
  event(id, 'system', 'status', 'Заявка получена на ' + date(b.day))
  keepReceipt(id, b)
  return issue(id, b.attempt === undefined ? undefined : attemptKey(id, b))
}
export function validateUpdate(row, data, b) {
  if (b.version != null)
    requireValue(
      b.version === (data.version || 0),
      'Заказ изменился. Обновите список и откройте заказ заново.',
      409,
    )
  const changes = []
  if (row.status !== b.status) changes.push('Статус «' + b.status + '»')
  if (b.time !== (data.time || '')) changes.push(b.time ? 'Время выдачи — ' + b.time : 'Время уточняется')
  if (b.day !== row.day) changes.push('Новая дата — ' + date(b.day))
  if (b.total !== data.total) changes.push('Сумма — ' + rub(b.total))
  if (row.paid !== b.paid) changes.push('Оплачено — ' + rub(b.paid))
  if (
    data.quote &&
    (b.time !== (data.time || '') ||
      b.day !== row.day ||
      b.total !== data.total ||
      b.status === 'Отменён' ||
      (data.quote.state === 'waiting' && b.status !== row.status))
  ) {
    clearDesign(row.id)
    data.quote = null
    changes.push('Предыдущая смета отозвана')
  }
  data.version = (data.version || 0) + 1
  if (changes.length) event(row.id, 'system', 'status', changes.join('. '))
}
function readOrder(id) {
  requireValue(Number.isSafeInteger(id))
  const row = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
  requireValue(row, 'Заказ не найден', 404)
  return { ...JSON.parse(row.json), id, day: row.day, paid: row.paid, status: row.status }
}
function update(o) {
  const { id, day, paid, status, ...record } = o
  db.prepare('UPDATE orders SET json=?,status=? WHERE id=?').run(JSON.stringify(record), status, id)
}
const closed = (o) => ['Выдан', 'Отменён'].includes(o.status)
function reply(o, actor, text) {
  requireValue(!closed(o), 'Обсуждение этого заказа завершено', 409)
  event(o.id, actor, 'message', message(text))
  o.needsReply = actor === 'customer'
}
function proposal(o, b) {
  const { base, decor, delivery, deposit } = b
  requireValue(!o.custom || base > 0, 'Укажите стоимость изделий')
  requireValue(
    ['Новый', 'Подтверждён'].includes(o.status),
    'Смету можно отправить до начала приготовления',
    409,
  )
  requireValue(
    [base, decor, delivery, deposit].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000000),
    'Проверьте суммы',
  )
  const total = base + decor + delivery
  requireValue(
    total >= o.paid && total > 0 && deposit <= total,
    'Итог должен покрывать внесённую и запрошенную предоплату',
  )
  requireValue(o.delivery || !delivery, 'Для самовывоза доставка должна быть нулевой')
  const image = b.design ? picture(b.design) : null
  const note = message(b.text, true)
  const seq = event(
    o.id,
    'baker',
    'quote',
    [
      (image ? 'Смета с эскизом на ' : 'Смета на ') + date(o.day) + ' · ' + rub(total),
      'Изделия ' + rub(base) + ', декор ' + rub(decor) + ', доставка ' + rub(delivery),
      deposit ? 'Предоплата ' + rub(deposit) : '',
      note,
    ]
      .filter(Boolean)
      .join('\n'),
  )
  clearDesign(o.id)
  if (image) db.prepare('INSERT INTO designs VALUES(?,?,?)').run(o.id, seq, image)
  o.quote = { seq, base, decor, delivery, deposit, total, note, design: !!image, state: 'waiting' }
  o.needsReply = false
  o.version = (o.version || 0) + 1
}
export function bakeRoom(b) {
  const o = readOrder(b.id)
  if (b.action === 'rotate') return { key: issue(o.id) }
  if (b.action === 'revoke') {
    db.prepare('DELETE FROM access WHERE orderId=?').run(o.id)
    return { ok: true }
  }
  if (b.action === 'forgetPhoto') {
    db.prepare('DELETE FROM inspiration WHERE orderId=?').run(o.id)
    return { ok: true }
  }
  if (b.action === 'view') {
    const im = db.prepare('SELECT bytes FROM inspiration WHERE orderId=?').get(o.id)
    return {
      events: transcript(o.id),
      linked: !!db.prepare('SELECT 1 FROM access WHERE orderId=?').get(o.id),
      design: o.quote?.design ? readDesign(o.id, o.quote.seq) : null,
      reference: im ? Buffer.from(im.bytes).toString('base64') : null,
      version: o.version || 0,
    }
  }
  if (b.action === 'message') reply(o, 'baker', b.text)
  else if (b.action === 'quote') {
    requireValue(!o.change, 'Сначала рассмотрите запрос клиента', 409)
    requireValue(b.version === (o.version || 0), 'Обновите изменившийся заказ', 409)
    requireValue(
      db.prepare('SELECT 1 FROM access WHERE orderId=?').get(o.id),
      'Сначала создайте личную ссылку для клиента',
    )
    proposal(o, b)
  } else if (b.action === 'read') o.needsReply = false
  else requireValue(false)
  update(o)
  return { ok: true }
}
export function guestRoom(b) {
  const key = typeof b.key === 'string' && /^[a-f0-9]{64}$/.test(b.key) && b.key
  const link = key && db.prepare('SELECT orderId FROM access WHERE digest=?').get(digest(key))
  requireValue(link, 'Личная ссылка недействительна. Обратитесь к Анне за новой.', 404)
  const o = readOrder(link.orderId)
  if (b.action !== 'view') {
    requireValue(!closed(o), 'Заказ завершён', 409)
    if (b.action === 'message') reply(o, 'customer', b.text)
    else {
      requireValue(!o.change, 'Дождитесь решения по запросу или отзовите его', 409)
      requireValue(['accept', 'revise'].includes(b.action))
      requireValue(
        o.quote?.state === 'waiting' && b.seq === o.quote.seq,
        'Смета изменилась. Обновите страницу.',
        409,
      )
      if (b.action === 'accept') {
        requireValue(
          o.day >= new Date(Date.now() + 10800000).toISOString().slice(0, 10),
          'Дата получения прошла. Напишите Анне для переноса.',
          409,
        )
        requireValue(
          !o.quote.design || b.acceptDesign === true,
          'Ознакомьтесь с эскизом и подтвердите его вместе со сметой',
          409,
        )
        o.quote.state = 'accepted'
        o.total = o.quote.total
        o.status = 'Подтверждён'
        event(
          o.id,
          'customer',
          'approval',
          (o.quote.design ? 'Смета и эскиз согласованы · ' : 'Смета согласована · ') + rub(o.total),
        )
        o.needsReply = true
      } else {
        o.quote.state = 'revision'
        reply(o, 'customer', 'Нужно изменить смету. ' + message(b.text).slice(0, 767))
      }
      o.version = (o.version || 0) + 1
    }
    update(o)
  }
  // Явно перечисляем разрешённые поля. Персональные данные и рабочие записи остаются в кабинете.
  const { id, day, time, status, paid, quote, items, delivery, total, demo, example } = o
  return {
    id,
    day,
    time,
    status,
    paid,
    quote,
    delivery,
    total,
    demo,
    version: o.version || 0,
    change: o.change,
    lastDecision: o.lastDecision,
    canChange: ['Новый', 'Подтверждён'].includes(status) && !o.consumption,
    example: example?.title,
    events: transcript(id),
    items: items.map(({ name, weight, qty, unit, filling, inscription, ink, cost }) => ({
      name,
      weight,
      qty,
      unit,
      filling,
      inscription,
      ink,
      cost,
    })),
  }
}
