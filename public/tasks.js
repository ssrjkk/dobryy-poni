// Одинаковые правила для списка в кабинете и сводки для пекаря.
const failed = [
  'cancelled',
  'cancelled_by_taxi',
  'cancelled_with_payment',
  'failed',
  'estimating_failed',
  'performer_not_found',
  'returned_finish',
  'returning',
]
export function tasksFor(orders, today, tomorrow) {
  const tasks = []
  for (const o of orders) {
    const task = (type, title, where = 'order', amount = 0, priority = 2) =>
      tasks.push({
        type,
        title,
        where,
        amount,
        priority,
        id: o.id,
        day: o.day,
        time: o.time || '',
      })
    if (o.status === 'Отменён') {
      if (o.paid > 0) task('money', 'Проверить возврат', 'operations', o.paid, 0)
      continue
    }
    if (o.status === 'Выдан') {
      if (o.total > o.paid) task('money', 'Проверить остаток после выдачи', 'operations', o.total - o.paid, 0)
      continue
    }
    if (o.change) {
      task('schedule', o.change.kind === 'move' ? 'Рассмотреть перенос' : 'Рассмотреть отмену', 'order', 0, 0)
      continue
    }
    const due = o.day <= today
    const soon = o.day <= tomorrow
    if (o.day < today) task('schedule', 'Дата выдачи прошла', 'order', 0, 0)
    if (o.quote?.state === 'revision') task('chat', 'Обновить смету', 'room', 0, 1)
    else if (o.quote?.state === 'waiting' && soon) task('chat', 'Уточнить согласование', 'room', 0, 1)
    else if (o.needsReply) task('chat', 'Прочитать ответ клиента', 'room', 0, 1)
    else if (o.status === 'Новый' && !o.quote) task('chat', 'Разобрать заявку', 'order', 0, 1)
    if (o.status === 'Новый') continue
    if (soon && !o.time) task('schedule', 'Уточнить время выдачи', 'order', 0, due ? 1 : 2)
    if (o.quote?.state === 'accepted' && o.quote.deposit > o.paid)
      task('money', 'Не внесена предоплата', 'operations', o.quote.deposit - o.paid, due ? 0 : 2)
    else if ((due || o.status === 'Готов') && o.total > o.paid && (!o.quote || o.quote.state === 'accepted'))
      task('money', 'Получить остаток', 'operations', o.total - o.paid, 1)
    if (!o.delivery) continue
    if (failed.includes(o.dispatchStatus)) task('shipping', 'Проверить сбой доставки', 'operations', 0, 0)
    else if (o.dispatchStatus === 'ready_for_approval')
      task('shipping', 'Подтвердить тариф курьера', 'operations', 0, 0)
    else if (['delivered', 'delivered_finish'].includes(o.dispatchStatus))
      task('shipping', 'Отметить выдачу после доставки', 'order', 0, 1)
    else if (!o.dispatchStatus || o.dispatchStatus === 'quoted') {
      if (o.status === 'Готов') task('shipping', 'Организовать доставку', 'operations', 0, 1)
      else if (soon) task('shipping', 'Проверить условия доставки', 'operations', 0, 2)
    }
  }
  return tasks.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.day.localeCompare(b.day) ||
      (a.time || '99:99').localeCompare(b.time || '99:99') ||
      a.id - b.id,
  )
}

export function digestBody(orders, today, tomorrow) {
  const active = orders.filter((o) => !['Отменён', 'Выдан'].includes(o.status))
  const tasks = tasksFor(orders, today, tomorrow)
  const counts = (day) => active.filter((o) => o.day === day).length
  const lines = tasks.slice(0, 10).map((t) => '№' + t.id + ' · ' + t.title)
  return [
    'Пекарня · ' + today.split('-').reverse().join('.'),
    'Заказы на сегодня — ' + counts(today) + ', на завтра — ' + counts(tomorrow) + '.',
    tasks.length ? 'Требуют внимания · ' + tasks.length : 'Срочных дел нет.',
    ...lines,
    tasks.length > 10 ? 'Остальные дела — в кабинете.' : '',
  ]
    .filter(Boolean)
    .join('\n')
}
