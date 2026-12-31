// Рабочие режимы включаются только на сервере. Платежи и заявки демозаказов изолированы.
import { db, config } from './store.js'
import { event } from './rooms.js'
db.exec(`
 CREATE TABLE IF NOT EXISTS outbox (
   id INTEGER PRIMARY KEY,orderId INTEGER,channel TEXT,body TEXT,status TEXT,
   attempts INTEGER DEFAULT 0,next INTEGER,created TEXT);
 CREATE INDEX IF NOT EXISTS notifications ON outbox(status,next);
`)
export const env = process.env
export function verify(ok, message = 'Проверьте настройки сервиса', status = 400) {
  if (!ok) throw Object.assign(Error(message), { status })
}
export function getOrder(id) {
  verify(Number.isSafeInteger(id), 'Укажите заказ')
  const row = db.prepare('SELECT id,day,paid,status,json FROM orders WHERE id=?').get(id)
  verify(row, 'Заказ не найден', 404)
  const { json, ...main } = row
  return { ...JSON.parse(json), ...main }
}
export function record(id, text, version = false) {
  event(id, 'system', 'service', text)
  if (version)
    db.prepare(
      "UPDATE orders SET json=json_set(json,'$.version',coalesce(json_extract(json,'$.version'),0)+1) WHERE id=?",
    ).run(id)
}
export async function call(url, { method = 'POST', headers = {}, body } = {}) {
  let r
  try {
    r = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
  } catch {
    verify(false, 'Сервис не ответил. Повторите проверку позже.', 502)
  }
  if (!r.ok)
    throw Object.assign(
      Error('Внешний сервис отклонил запрос (HTTP ' + r.status + '). Проверьте настройки и данные.'),
      { status: 502, remote: r.status },
    )
  try {
    return await r.json()
  } catch {
    verify(false, 'Не удалось прочитать ответ сервиса.', 502)
  }
}
export function demo(o) {
  return !!o.demo || config().demo
}
export function on(channel) {
  return channel === 'Telegram'
    ? !!(env.TELEGRAM_TOKEN && env.TELEGRAM_CHAT)
    : !!(env.MAX_TOKEN && env.MAX_CHAT)
}
export function notify(id, label = 'Новая заявка') {
  const o = getOrder(id)
  const body = label + ' №' + id + '. Откройте раздел «Заказы» в панели пекарни.'
  queue(id, body, demo(o))
}
export function queue(id, body, test) {
  for (const channel of ['Telegram', 'MAX']) {
    const status = test ? 'demo' : on(channel) ? 'queued' : 'disabled'
    db.prepare('INSERT INTO outbox(orderId,channel,body,status,next,created) VALUES(?,?,?,?,?,?)').run(
      id,
      channel,
      body,
      status,
      Date.now(),
      new Date().toISOString(),
    )
  }
}
export function outbox() {
  return db
    .prepare('SELECT id,orderId,channel,body,status,attempts,created FROM outbox ORDER BY id DESC LIMIT 80')
    .all()
}
export function retry(id) {
  verify(Number.isSafeInteger(id) && !config().demo)
  const msg = db.prepare("SELECT * FROM outbox WHERE id=? AND status IN ('disabled','failed')").get(id)
  verify(
    msg && on(msg.channel) && (msg.orderId == null || !demo(getOrder(msg.orderId))),
    'Канал отключён или сообщение уже отправлено.',
    409,
  )
  db.prepare("UPDATE outbox SET attempts=0,status='queued',next=? WHERE id=?").run(Date.now(), id)
}
let sending = false
export async function deliver() {
  if (sending || config().demo) return
  sending = true
  try {
    const messages = db
      .prepare("SELECT * FROM outbox WHERE status='queued' AND next<=? ORDER BY id LIMIT 10")
      .all(Date.now())
    for (const m of messages) {
      if (!on(m.channel) || (m.orderId != null && demo(getOrder(m.orderId)))) {
        db.prepare("UPDATE outbox SET status='disabled' WHERE id=?").run(m.id)
        continue
      }
      let sent = false
      try {
        if (m.channel === 'Telegram') {
          const data = await call('https://api.telegram.org/bot' + env.TELEGRAM_TOKEN + '/sendMessage', {
            body: { chat_id: env.TELEGRAM_CHAT, text: m.body },
          })
          sent = data.ok === true
        } else {
          const data = await call(
            'https://platform-api2.max.ru/messages?chat_id=' + encodeURIComponent(env.MAX_CHAT),
            { headers: { Authorization: env.MAX_TOKEN }, body: { text: m.body } },
          )
          sent = !!data.message
        }
      } catch {}
      db.prepare('UPDATE outbox SET status=?,attempts=attempts+1,next=? WHERE id=?').run(
        sent ? 'sent' : m.attempts >= 4 ? 'failed' : 'queued',
        Date.now() + 30000 * 3 ** m.attempts,
        m.id,
      )
    }
  } finally {
    sending = false
  }
}
