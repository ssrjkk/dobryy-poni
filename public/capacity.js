// Понедельник — первый день. Разовая настройка важнее недели, отпуск закрывает все дни.
export const weekday = (day) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7

export function limits(day, daily, special, rules) {
  const weekly = rules.week[weekday(day)]
  const paused = rules.breaks.some((b) => b.from <= day && b.to >= day)
  const base = weekly ?? daily
  return { paused, base, limit: paused ? 0 : (special ?? base) }
}

// Округление выполняется для каждого изделия отдельно, даже если в строке несколько тортов.
export function workload(product, item) {
  if (!product) return 0
  const batches =
    product.unit === 'кг' && product.kgPerBatch ? Math.ceil(item.weight / product.kgPerBatch) : 1
  return batches * product.load * item.qty
}
