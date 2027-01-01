// Запрос меняет только запись о намерении. Бронь переносит пекарь в транзакции.
import { db } from './store.js'
import { event, guestRoom } from './rooms.js'
import { protectCharge } from './payments.js'
import { protectDelivery } from './courier.js'
import { verify, notify } from './integrations.js'

const readable = (day, time) => day.split('-').reverse().join('.') + (time ? ' · ' + time + ' МСК' : '')
export const changeable = (o) => ['Новый', 'Подтверждён'].includes(o.status) && !o.consumption
function load(id) {
  verify(Number.isSafeInteger(id))
  const row = db.prepare('SELECT id,day,load,status,paid,json FROM orders WHERE id=?').get(id)
  verify(row, 'Заказ не найден', 404)
  return { row, data: JSON.parse(row.json) }
}
function validate(row, data, b) {
  verify(changeable({ ...data, status: row.status }), 'Заказ уже в работе или закрыт. Напишите пекарю.', 409)
  verify((data.version || 0) === b.version, 'Заказ изменился. Обновите страницу и проверьте дату.', 409)
}
function save(row, data) {
  data.version = (data.version || 0) + 1
  db.prepare('UPDATE orders SET day=?,status=?,json=? WHERE id=?').run(
    row.day,
    row.status,
    JSON.stringify(data),
    row.id,
  )
}
function guest(b) {
  const { id } = guestRoom({ key: b.key, action: 'view' })
  const { row, data } = load(id)
  validate(row, data, b)
  return { row, data }
}
function options(row, calendar) {
  return calendar().map((d) => ({ day: d.day, free: Number(d.day === row.day || d.free >= row.load) }))
}
export function changeOptions(b, calendar) {
  const { row } = guest(b)
  return options(row, calendar)
}
export function checkPickup(day, time) {
  verify(typeof time === 'string' && (!time || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)), 'Уточните время')
  if (time) {
    const moscow = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 16)
    verify(day + 'T' + time > moscow, 'Выберите время позже текущего по Москве.')
  }
  return time
}
function available(row, day, time, calendar) {
  const dates = options(row, calendar)
  verify(
    dates.some((d) => d.day === day && d.free),
    'На эту дату уже не хватает мест. Прежняя дата сохранена.',
    409,
  )
  checkPickup(day, time)
}
function note(s = '') {
  verify(typeof s === 'string' && s.length <= 500, 'До 500 символов')
  return s.trim()
}
export function requestChange(b, calendar) {
  const { row, data } = guest(b)
  const id = row.id
  if (b.action === 'withdraw') {
    verify(data.change && data.change.seq === b.seq, 'Запрос уже рассмотрен.', 409)
    event(id, 'customer', 'change', 'Запрос отозван. Условия заказа прежние.')
    data.change = null
    notify(id, 'Отозван запрос по заказу')
  } else {
    verify(!data.change, 'Другой запрос уже на рассмотрении.', 409)
    protectCharge(id)
    protectDelivery(id)
    const move = b.action === 'move'
    verify(move || b.action === 'cancel')
    const text = note(b.text)
    const change = { kind: b.action, text }
    if (move) {
      available(row, b.day, b.time, calendar)
      verify(b.day !== row.day || b.time !== (data.time || ''), 'Выберите другую дату или время')
      Object.assign(change, { day: b.day, time: b.time })
    }
    const message = move ? 'Прошу перенести получение на ' + readable(b.day, b.time) : 'Прошу отменить заказ'
    change.seq = event(id, 'customer', 'change', [message, text].filter(Boolean).join('\n'))
    data.change = change
    data.lastDecision = null
    notify(id, move ? 'Запрос переноса заказа' : 'Запрос отмены заказа')
  }
  save(row, data)
  return guestRoom({ key: b.key, action: 'view' })
}
export function decideChange(b, calendar) {
  const { row, data } = load(b.id)
  validate(row, data, b)
  const c = data.change
  verify(c && c.seq === b.seq, 'Этот запрос уже закрыт или отозван.', 409)
  verify(typeof b.approve === 'boolean')
  const reason = note(b.text)
  verify(b.approve || reason, 'Подскажите клиенту, что можно сделать')
  let label = 'Условия заказа прежние'
  if (b.approve) {
    protectCharge(row.id)
    protectDelivery(row.id)
    if (c.kind === 'move') {
      available(row, c.day, c.time, calendar)
      const prior = readable(row.day, data.time)
      row.day = c.day
      data.time = c.time
      label =
        'Перенос согласован. Было ' +
        prior +
        '. Теперь ' +
        readable(c.day, c.time) +
        '. Состав и стоимость без изменений.'
    } else {
      row.status = 'Отменён'
      label = 'Заказ отменён.' + (row.paid ? ' Возврат внесённой суммы согласуем отдельно.' : '')
      data.quote = null
      db.prepare('DELETE FROM designs WHERE orderId=?').run(row.id)
    }
  }
  const seq = event(row.id, 'baker', 'decision', [label, reason].filter(Boolean).join('\n'))
  if (b.approve && data.quote) {
    // Старая открытая вкладка не может подтвердить смету или оплатить на прежнюю дату.
    const prev = data.quote.seq
    data.quote.seq = seq
    db.prepare('UPDATE designs SET seq=? WHERE orderId=? AND seq=?').run(seq, row.id, prev)
  }
  data.lastDecision = { seq, label, text: reason }
  data.change = null
  save(row, data)
  return { ok: true }
}
