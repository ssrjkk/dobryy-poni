import { db, config, transaction } from './store.js'
import { digestBody } from './public/tasks.js'
import { queue, verify } from './integrations.js'
db.exec(`CREATE TABLE IF NOT EXISTS digest(demo INTEGER PRIMARY KEY, hour INTEGER, lastDay TEXT);
 INSERT OR IGNORE INTO digest(demo) VALUES (1),(0);`)
function clock(now) {
  const local = new Date(now + 10800000)
  return {
    hour: local.getUTCHours(),
    today: local.toISOString().slice(0, 10),
    tomorrow: new Date(+local + 86400000).toISOString().slice(0, 10),
  }
}
function settings(demo) {
  return db.prepare('SELECT hour,lastDay FROM digest WHERE demo=?').get(Number(demo))
}
function body(demo, { today, tomorrow }) {
  const orders = db
    .prepare(
      `SELECT o.id,day,status,paid,
 json_extract(o.json,'$.quote') AS quote,json_extract(o.json,'$.total') AS total,
 json_extract(o.json,'$.change') AS requestChange,json_extract(o.json,'$.needsReply') AS needsReply,json_extract(o.json,'$.delivery') AS delivery,
 json_extract(o.json,'$.time') AS time,json_extract(d.json,'$.status') AS dispatchStatus
 FROM orders o LEFT JOIN dispatch d ON d.orderId=o.id
 WHERE COALESCE(json_extract(o.json,'$.demo'),0)=?`,
    )
    .all(Number(demo))
  return digestBody(
    orders.map((o) => ({ ...o, quote: JSON.parse(o.quote), change: JSON.parse(o.requestChange) })),
    today,
    tomorrow,
  )
}
export function digestPreview(now = Date.now()) {
  const { demo } = config()
  return { ...settings(demo), demo, body: body(demo, clock(now)) }
}
export function configureDigest(b) {
  verify(b.demo === config().demo, 'Режим сайта изменён. Обновите страницу.', 409)
  verify(b.hour === null || (Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23), 'Выберите время')
  db.prepare('UPDATE digest SET hour=? WHERE demo=?').run(b.hour, Number(b.demo))
}
export function sendDigest(now = Date.now()) {
  const time = clock(now)
  const { demo } = config()
  const setting = settings(demo)
  if (setting.hour === null || time.hour < setting.hour || setting.lastDay === time.today) return false
  return transaction(() => {
    const { changes } = db
      .prepare('UPDATE digest SET lastDay=? WHERE demo=? AND hour=? AND (lastDay IS NULL OR lastDay<>?)')
      .run(time.today, Number(demo), setting.hour, time.today)
    if (!changes) return false
    queue(null, body(demo, time), demo)
    return true
  })
}
