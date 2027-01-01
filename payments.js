import { randomUUID } from 'node:crypto'
import { db, config, transaction } from './store.js'
import { env, getOrder, verify, record, call, notify } from './integrations.js'

db.exec(`CREATE TABLE IF NOT EXISTS charges (
 id TEXT PRIMARY KEY,orderId INTEGER,mode TEXT,amount INTEGER,status TEXT,request TEXT,
 remote TEXT UNIQUE,redirect TEXT,started INTEGER,refund TEXT UNIQUE,refundKey TEXT,refundStart INTEGER);
 CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON charges(orderId) WHERE status IN ('creating','pending','refunding');`)
const byId = (id) => db.prepare('SELECT * FROM charges WHERE id=?').get(id)
const pending = (id) =>
  db.prepare("SELECT * FROM charges WHERE orderId=? AND status IN ('creating','pending','refunding')").get(id)
export function charged(id) {
  return db
    .prepare(
      "SELECT coalesce(sum(amount),0) as total FROM charges WHERE orderId=? AND status IN ('succeeded','refunding')",
    )
    .get(id).total
}
export function payMode(o) {
  const cfg = config()
  const safe =
    env.YOO_SHOP_ID && env.YOO_SECRET && /^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/?$/i.test(env.PUBLIC_URL || '')
  if (cfg.demo && o.demo)
    return safe && env.YOO_MODE === 'test' && env.YOO_SECRET.startsWith('test_') ? 'test' : 'demo'
  if (
    !cfg.demo &&
    !o.demo &&
    safe &&
    env.YOO_MODE === 'live' &&
    env.YOO_SECRET.startsWith('live_') &&
    env.YOO_RECEIPTS === 'external'
  )
    return 'live'
  return 'off'
}
function due(o) {
  if (
    o.change ||
    !['Подтверждён', 'Готовится', 'Готов'].includes(o.status) ||
    o.quote?.state !== 'accepted' ||
    o.total !== o.quote.total
  )
    return 0
  return (o.quote.deposit > o.paid ? o.quote.deposit : o.total) - o.paid
}
export function payInfo(o, admin = false) {
  const mode = payMode(o)
  const p = pending(o.id)
  const current = p && { status: p.status, amount: p.amount, mode: p.mode }
  return {
    mode,
    current,
    due: mode === 'off' || p ? 0 : due(o),
    ...(admin
      ? {
          charges: db
            .prepare(
              'SELECT id,amount,status,mode,started,remote FROM charges WHERE orderId=? ORDER BY started DESC',
            )
            .all(o.id),
          received: charged(o.id),
        }
      : {}),
  }
}
export function protectCharge(id, paid) {
  verify(!pending(id), 'Есть незавершённый платёж или возврат. Сначала проверьте его статус.', 409)
  verify(paid == null || paid >= charged(id), 'Сначала оформите возврат онлайн-платежа.', 409)
}
const yoo = (path, body, key) =>
  call('https://api.yookassa.ru/v3/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(env.YOO_SHOP_ID + ':' + env.YOO_SECRET).toString('base64'),
      ...(key ? { 'Idempotence-Key': key } : {}),
    },
    body,
  })
const rub = (amount) => ({ value: amount.toFixed(2), currency: 'RUB' })
function openCharge(o, amount) {
  const mode = payMode(o)
  verify(
    mode !== 'off' && amount > 0 && due(o) === amount,
    'Сумма изменилась или оплата недоступна. Обновите заказ.',
    409,
  )
  const id = randomUUID()
  const req = {
    amount: rub(amount),
    capture: true,
    confirmation: {
      type: 'redirect',
      return_url: (env.PUBLIC_URL || '').replace(/\/$/, '') + '/order?return=1',
    },
    description: 'Заказ №' + o.id,
    metadata: { charge: id, order: String(o.id) },
  }
  db.prepare(
    "INSERT INTO charges(id,orderId,mode,amount,status,request,started) VALUES(?,?,?,?,'creating',?,?)",
  ).run(id, o.id, mode, amount, JSON.stringify(req), Date.now())
  return byId(id)
}
function settle(c, refund) {
  const o = getOrder(c.orderId)
  const next = o.paid + (refund ? -c.amount : c.amount)
  verify(next >= 0 && next <= o.total, 'Нужна сверка суммы вручную.', 409)
  db.prepare('UPDATE orders SET paid=? WHERE id=?').run(next, o.id)
  db.prepare('UPDATE charges SET status=?,redirect=NULL WHERE id=?').run(
    refund ? 'refunded' : 'succeeded',
    c.id,
  )
  const title = (c.mode === 'live' ? '' : 'Тест · ') + (refund ? 'Возврат' : 'Оплата')
  record(o.id, title + ' · ' + c.amount + ' ₽', true)
  notify(o.id, title + ' по заказу')
}
function result(id, data, refund = false) {
  return transaction(() => {
    const c = byId(id)
    if (!c || !(refund ? c.status === 'refunding' : ['creating', 'pending'].includes(c.status))) return {}
    const ref = refund ? c.refund : c.remote
    verify(
      typeof data.id === 'string' &&
        /^[\w-]{1,128}$/.test(data.id) &&
        (!ref || data.id === ref) &&
        data.amount?.currency === 'RUB' &&
        Number(data.amount.value) === c.amount,
      'Ответ сервиса не совпал с платежом.',
      502,
    )
    if (!refund)
      verify(
        data.metadata?.charge === c.id &&
          data.metadata.order === String(c.orderId) &&
          data.test === (c.mode === 'test'),
        'Платёж не прошёл сверку с заказом.',
        502,
      )
    else verify(data.payment_id === c.remote, 'Не удалось сверить возврат', 502)
    verify(
      ['pending', 'canceled', 'succeeded'].includes(data.status),
      'Неожиданный статус. Проверьте личный кабинет ЮKassa.',
      502,
    )
    let link = null
    if (!refund && data.status === 'pending') {
      link = data.confirmation?.confirmation_url || c.redirect
      if (link)
        verify(
          /^https:\/\/([a-z0-9-]+\.)*(yoomoney\.ru|yookassa\.ru)\//i.test(link),
          'Ссылка платежа не прошла проверку',
          502,
        )
    }
    if (refund) db.prepare('UPDATE charges SET refund=? WHERE id=?').run(data.id, id)
    else
      db.prepare("UPDATE charges SET remote=?,redirect=?,status='pending' WHERE id=?").run(data.id, link, id)
    if (data.status === 'succeeded') {
      verify(refund || data.paid === true, 'Сервис ещё не подтвердил получение денег', 409)
      settle(c, refund)
    } else if (data.status === 'canceled') {
      db.prepare('UPDATE charges SET status=?,redirect=NULL,refundKey=NULL,refund=NULL WHERE id=?').run(
        refund ? 'succeeded' : 'canceled',
        id,
      )
      record(c.orderId, refund ? 'Возврат отклонён' : 'Платёж отменён')
    }
    return { redirect: link }
  })
}
const jobs = new Map()
export async function sync(id) {
  if (jobs.has(id)) return jobs.get(id)
  const run = async () => {
    const c = byId(id)
    if (!c || !['creating', 'pending', 'refunding'].includes(c.status)) return {}
    verify(c.mode === payMode(getOrder(c.orderId)), 'Проверьте режим ЮKassa.', 409)
    const refund = c.status === 'refunding'
    if (c.mode === 'demo') {
      transaction(() => settle(c, refund))
      return {}
    }
    const remote = refund ? c.refund : c.remote
    const path = refund ? 'refunds' : 'payments'
    if (remote) return result(id, await yoo(path + '/' + encodeURIComponent(remote)), refund)
    verify(
      Date.now() - (refund ? c.refundStart : c.started) < 23 * 3600000,
      'Истёк срок безопасного повтора. Нужна сверка в ЮKassa.',
      409,
    )
    const body = refund ? { payment_id: c.remote, amount: rub(c.amount) } : JSON.parse(c.request)
    let data
    try {
      data = await yoo(path, body, refund ? c.refundKey : c.id)
    } catch (e) {
      if ([400, 401, 403, 404, 422].includes(e.remote))
        db.prepare('UPDATE charges SET status=? WHERE id=?').run(refund ? 'succeeded' : 'canceled', id)
      throw e
    }
    return result(id, data, refund)
  }
  const job = run().finally(() => jobs.delete(id))
  jobs.set(id, job)
  return job
}
export async function charge(id, b) {
  const o = getOrder(id)
  let c = pending(id)
  if (b.action === 'pay') {
    verify(!c && b.confirm === true, 'Проверьте незавершённую оплату', 409)
    verify(
      o.paid === b.paid && o.quote?.seq === b.quoteSeq,
      'Платёж или смета уже изменились. Обновите заказ.',
      409,
    )
    verify(payMode(o) === b.mode, 'Обновите страницу', 409)
    c = transaction(() => openCharge(o, b.amount))
  } else verify(b.action === 'check', 'Неизвестная операция')
  return c ? sync(c.id) : {}
}
export async function refundOrder(id, b) {
  const c = byId(b.charge)
  verify(
    c &&
      c.orderId === id &&
      c.amount === b.amount &&
      c.status === 'succeeded' &&
      b.confirm === true &&
      !pending(id),
    'Проверьте платёж перед возвратом',
    409,
  )
  verify(c.mode === payMode(getOrder(id)), 'Режим оплаты изменён', 409)
  db.prepare("UPDATE charges SET status='refunding',refundKey=?,refundStart=?,refund=NULL WHERE id=?").run(
    randomUUID(),
    Date.now(),
    c.id,
  )
  return sync(c.id)
}
export async function hook(b) {
  const remote = b?.object?.id
  if (typeof remote !== 'string' || remote.length > 128) return
  const c = db.prepare('SELECT id FROM charges WHERE remote=? OR refund=?').get(remote, remote)
  if (c) await sync(c.id)
}
export async function verifyPending() {
  for (const c of db
    .prepare("SELECT id FROM charges WHERE status IN ('pending','refunding','creating') ORDER BY started ASC")
    .all()) {
    try {
      await sync(c.id)
    } catch {
      console.error('Нужна проверка незавершённой операции ЮKassa.')
    }
  }
}
