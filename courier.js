import { randomUUID } from 'node:crypto'
import { db, config, transaction } from './store.js'
import { env, getOrder, verify, record, call, notify } from './integrations.js'
db.exec('CREATE TABLE IF NOT EXISTS dispatch(orderId INTEGER PRIMARY KEY, json TEXT NOT NULL)')
export function shipMode(o) {
  const demo = config().demo
  if (demo && o.demo) return 'demo'
  return !demo &&
    !o.demo &&
    env.YANDEX_DELIVERY === 'live' &&
    env.YANDEX_TOKEN &&
    env.YANDEX_FROM_ADDRESS &&
    /^\+7\d{10}$/.test(env.YANDEX_FROM_PHONE || '')
    ? 'live'
    : 'off'
}
const labels = {
  quoted: 'Предварительный расчёт',
  creating: 'Создаётся заявка',
  new: 'Создана заявка',
  estimating: 'Расчёт тарифа',
  estimating_failed: 'Тариф не найден',
  ready_for_approval: 'Ожидает подтверждения пекаря',
  accepted: 'Заявка принята',
  performer_lookup: 'Поиск курьера',
  performer_found: 'Курьер найден',
  pickup_arrived: 'Курьер у пекаря',
  pickuped: 'Заказ в пути',
  delivery_arrived: 'Курьер у получателя',
  delivered: 'Доставлено',
  delivered_finish: 'Доставлено',
  cancelled: 'Доставка отменена',
  failed: 'Ошибка доставки',
  performer_not_found: 'Нет свободных курьеров',
  returned_finish: 'Заказ возвращён',
  cancelled_by_taxi: 'Отменено службой доставки',
  cancelled_with_payment: 'Платная отмена',
  ready_for_pickup_confirmation: 'Ожидается передача',
  ready_for_delivery_confirmation: 'Ожидается вручение',
  returning: 'Возвращается пекарю',
}
const closed = [
  'cancelled',
  'cancelled_by_taxi',
  'cancelled_with_payment',
  'failed',
  'estimating_failed',
  'performer_not_found',
  'returned_finish',
]
const done = ['delivered', 'delivered_finish']
const finished = (s) => closed.includes(s) || done.includes(s)
const read = (id) => JSON.parse(db.prepare('SELECT json FROM dispatch WHERE orderId=?').get(id)?.json || '{}')
const locks = new Set()
export function protectDelivery(id) {
  const s = read(id)
  verify(
    !locks.has(id) && (!s.status || s.status === 'quoted' || finished(s.status)),
    'Сначала завершите или отмените доставку.',
    409,
  )
}
export function shipInfo(o, admin = false) {
  if (!o.delivery) return null
  const s = read(o.id)
  const mode = shipMode(o)
  if (!admin)
    return s.status && s.status !== 'quoted'
      ? { status: labels[s.status] || 'Уточняется', demo: s.mode === 'demo' }
      : null
  return {
    mode,
    status: s.status,
    label: labels[s.status] || s.status,
    estimate: s.estimate,
    price: s.price,
    weight: s.weight,
    claim: s.claim,
    version: s.version,
    allowNew: !s.status || s.status === 'quoted' || closed.includes(s.status),
    complete: finished(s.status),
    consent: o.dispatchConsent === true,
  }
}
function store(id, s) {
  const old = read(id)
  transaction(() => {
    db.prepare('INSERT OR REPLACE INTO dispatch VALUES(?,?)').run(id, JSON.stringify(s))
    if (s.status !== old.status && s.status !== 'quoted') {
      record(
        id,
        (s.mode === 'demo' ? 'Тест доставки · ' : 'Доставка · ') + (labels[s.status] || 'Статус изменился'),
      )
      if (['pickuped', 'failed', 'performer_not_found', 'delivered_finish'].includes(s.status))
        notify(id, 'Доставка по заказу')
    }
  })
}
const yandex = (action, body) =>
  call('https://b2b.taxi.yandex.net/b2b/cargo/integration/v2/' + action, {
    headers: { Authorization: 'Bearer ' + env.YANDEX_TOKEN, 'Accept-Language': 'ru' },
    body,
  })
function route(o, s) {
  const items = [{ weight: s.weight, quantity: 1, pickup_point: 1, dropoff_point: 2 }]
  const route_points = [env.YANDEX_FROM_ADDRESS, o.address].map((fullname, i) => ({ fullname, id: i + 1 }))
  return { items, route_points, requirements: { taxi_class: 'express' } }
}
function claimData(o, s) {
  const { route_points, items, requirements } = route(o, s)
  return {
    items: [
      {
        ...items[0],
        title: 'Выпечка, не переворачивать',
        cost_currency: 'RUB',
        cost_value: Math.max(o.total - (o.quote?.delivery || 0), 1).toFixed(2),
      },
    ],
    route_points: route_points.map(({ id, fullname }, i) => ({
      point_id: id,
      visit_order: id,
      type: i ? 'destination' : 'source',
      contact: i
        ? { name: o.name, phone: o.phone }
        : { name: env.YANDEX_FROM_NAME || 'Пекарня', phone: env.YANDEX_FROM_PHONE },
      address: { fullname },
    })),
    client_requirements: requirements,
    comment: 'Хрупкая выпечка. Перевозить горизонтально.',
  }
}
function info(s, data) {
  verify(
    typeof data.id === 'string' && data.status && (!s.claim || data.id === s.claim),
    'Не удалось сверить заявку доставки',
    502,
  )
  const price = data.pricing?.final_price ?? data.pricing?.offer?.price_with_vat ?? data.pricing?.offer?.price
  if (price != null && Number.isFinite(+price)) s.price = +price
  return { ...s, claim: data.id, version: data.version, status: data.status }
}
const nextDemo = { accepted: 'performer_found', performer_found: 'pickuped', pickuped: 'delivered_finish' }
export async function courier(id, b) {
  verify(!locks.has(id), 'Дождитесь ответа Яндекса', 409)
  locks.add(id)
  try {
    const o = getOrder(id),
      mode = shipMode(o)
    verify(mode !== 'off' && o.delivery, 'Доставка не настроена или выбран самовывоз')
    let s = read(id)
    verify(!s.status || mode === s.mode, 'Сменился режим доставки', 409)
    const mock = mode === 'demo'
    const path = (k) => 'claims/' + k + '?claim_id=' + encodeURIComponent(s.claim)
    if (b.action === 'estimate') {
      verify(o.dispatchConsent && o.address && o.phone, 'Проверьте согласие на передачу адреса и телефона')
      verify(
        !['Отменён', 'Выдан'].includes(o.status) && shipInfo(o, true).allowNew,
        'Заказ уже передан или закрыт',
      )
      verify(
        Number.isFinite(b.weight) && b.weight > 0 && b.weight <= 20,
        'Укажите вес упакованного заказа до 20 кг',
      )
      s = { mode, status: 'quoted', weight: b.weight }
      const reply = mock
        ? { price: 350 + Math.ceil(b.weight) * 35 }
        : await yandex('check-price', route(o, s))
      verify(
        reply.price != null &&
          Number.isFinite(+reply.price) &&
          +reply.price >= 0 &&
          (!reply.currency_rules?.code || reply.currency_rules.code === 'RUB'),
        'Нет расчёта в рублях',
        502,
      )
      s.estimate = +reply.price
    } else if (b.action === 'create') {
      verify(
        b.confirm &&
          o.dispatchConsent &&
          ['quoted', 'creating'].includes(s.status) &&
          o.status === 'Готов' &&
          o.total > 0 &&
          o.quote?.state !== 'waiting',
        'Для вызова отметьте согласованный заказ готовым',
        409,
      )
      verify(
        mock || o.day === new Date(Date.now() + 10800000).toISOString().slice(0, 10),
        'Экспресс-доставку можно вызвать в день выдачи',
      )
      if (!s.request) {
        s.request = randomUUID()
        s.status = 'creating'
        store(id, s)
      }
      if (mock)
        s = { ...s, status: 'ready_for_approval', version: 1, claim: 'demo-' + s.request, price: s.estimate }
      else {
        try {
          s = info(s, await yandex('claims/create?request_id=' + s.request, claimData(o, s)))
        } catch (e) {
          if ([400, 401, 403, 422].includes(e.remote)) store(id, { ...s, status: 'failed' })
          throw e
        }
      }
    } else {
      verify(s.claim && !finished(s.status), 'Нет активной заявки доставки')
      if (b.action === 'sync') {
        if (!mock) s = info(s, await yandex(path('info'), {}))
        else s.status = nextDemo[s.status] || s.status
      } else if (b.action === 'accept') {
        verify(
          o.status === 'Готов' &&
            s.status === 'ready_for_approval' &&
            Number.isFinite(s.price) &&
            s.price === b.price &&
            Number.isInteger(s.version) &&
            b.version === s.version &&
            b.confirm === true,
          'Перепроверьте цену и версию заявки',
          409,
        )
        if (!mock) await yandex(path('accept'), { version: s.version })
        s.status = 'accepted'
      } else if (b.action === 'cancel') {
        verify(b.confirm === true, 'Подтвердите отмену')
        if (!mock) {
          s = info(s, await yandex(path('info'), {}))
          const terms = await yandex(path('cancel-info'), {})
          verify(
            terms.cancel_state === 'free',
            'Нет бесплатной отмены. Проверьте условия в кабинете Яндекса.',
            409,
          )
          await yandex(path('cancel'), { version: s.version, cancel_state: 'free' })
        }
        s.status = 'cancelled'
      } else verify(false)
    }
    store(id, s)
    return shipInfo(o, true)
  } finally {
    locks.delete(id)
  }
}
export async function trackLive() {
  for (const { orderId, json } of db.prepare('SELECT orderId,json FROM dispatch').all()) {
    const s = JSON.parse(json)
    if (s.mode === 'live' && s.claim && !finished(s.status)) {
      try {
        await courier(orderId, { action: 'sync' })
      } catch {
        console.error('Проверьте доставку №' + orderId)
      }
    }
  }
}
