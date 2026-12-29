// Общие правила калькулятора для витрины и сервера.
export const inks = {
  Вишня: '#973445',
  Шоколад: '#543023',
  Фисташка: '#516b3b',
  Лаванда: '#795381',
  Голубика: '#3b5a87',
}
export const portions = (p) => p.portions ?? 6
export const suggestedWeight = (guests, p) => Math.max(1, Math.ceil((guests * 2) / portions(p)) / 2)
export const guestLine = (i) => (i.guests ? 'Гостей на один торт — ' + i.guests : '')
export const messageLine = (i) => (i.inscription ? '«' + i.inscription + '» · ' + i.ink : '')
