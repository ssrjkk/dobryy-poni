// Расход материалов считается по норме на единицу продажи (кг, штука либо набор).
export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100
export const qty = (n) => round(n).toLocaleString('ru-RU')
export function unitCost(recipe, ingredients) {
  return round(
    recipe.extra +
      recipe.lines.reduce((n, line) => {
        const i = ingredients.find((i) => i.id === line.id)
        return n + (line.amount * i.price) / i.pack
      }, 0),
  )
}
export function orderParts(o, book) {
  if (o.custom) {
    const recipe = book.recipes.find((r) => r.id === o.production?.recipe)
    return [{ recipe, amount: o.production?.amount || 1, label: 'Индивидуальный заказ' }]
  }
  return o.items.map((i) => {
    const matches = book.recipes.filter((r) => r.product === i.id && r.unit === i.unit)
    const recipe = matches.find((r) => r.filling === i.filling) || matches.find((r) => !r.filling)
    return {
      recipe,
      amount: i.qty * (i.unit === 'кг' ? i.weight : 1),
      label: [i.name, i.filling].filter(Boolean).join(' · '),
    }
  })
}
export function recipeCost(o, book) {
  const parts = orderParts(o, book)
  return parts.length && parts.every((p) => p.recipe)
    ? round(parts.reduce((n, p) => n + unitCost(p.recipe, book.ingredients) * p.amount, 0))
    : null
}

export function requirements(orders, book) {
  const totals = new Map(),
    missing = []
  for (const order of orders) {
    if (order.consumption || !['Подтверждён', 'Готовится'].includes(order.status)) continue
    for (const part of orderParts(order, book)) {
      if (!part.recipe) {
        missing.push('№' + order.id + ' · ' + part.label)
        continue
      }
      for (const line of part.recipe.lines)
        totals.set(line.id, (totals.get(line.id) || 0) + part.amount * line.amount)
    }
  }
  const list = book.ingredients
    .filter((i) => totals.has(i.id))
    .map((i) => {
      const need = round(totals.get(i.id))
      const deficit = Math.max(0, round(need - i.stock))
      const buy = Math.ceil(Math.round(deficit * 100) / Math.round(i.pack * 100))
      return { ...i, need, deficit, buy, cost: round(buy * i.price) }
    })
  return { list, missing, sum: round(list.reduce((n, i) => n + i.cost, 0)) }
}
export function accounts(orders, book) {
  const rows = orders
    .filter((o) => !['Новый', 'Отменён'].includes(o.status))
    .map((o) => {
      const calculated = o.consumption?.cost ?? recipeCost(o, book)
      const cost = o.actualCost ?? (calculated == null ? null : round(calculated + (o.carrierCost || 0)))
      return {
        id: o.id,
        day: o.day,
        status: o.status,
        paid: o.paid,
        total: o.total,
        owed: o.total - o.paid,
        cost,
        actual: o.actualCost != null,
        frozen: !!o.consumption,
        carrierCost: o.carrierCost,
        margin: cost == null ? null : round(o.total - cost),
      }
    })
  const totals = { total: 0, paid: 0, owed: 0, cost: 0, margin: 0 }
  for (const row of rows)
    for (const key of Object.keys(totals)) totals[key] = round(totals[key] + (row[key] || 0))
  const missing = rows.filter((r) => r.cost == null).length
  const unconfirmed = orders.filter((o) => o.status === 'Новый')
  const refunds = orders.filter((o) => o.status === 'Отменён' && o.paid)
  return { rows, totals, missing, unconfirmed, refunds }
}
