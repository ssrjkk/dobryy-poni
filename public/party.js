import { portions, suggestedWeight } from './cake.js'

// Для закусок используем только наборы, размер которых явно указан в каталоге.
export function packSize(p) {
  return Number(p.unit.match(/^([1-9]\d*)\s*шт\.?$/iu)?.[1] || 0)
}
export function partyMenu(people, cake, snack, perPerson, filling) {
  if (!Number.isInteger(people) || people < 1 || people > 100) throw Error('Укажите от 1 до 100 гостей.')
  if (!cake && !snack) throw Error('Выберите торт или закуски.')
  const lines = []
  function add(p, qty, weight, guests, filling) {
    if (qty > 50) throw Error('Для такого количества оставьте индивидуальную заявку.')
    lines.push({
      id: p.id,
      name: p.name,
      price: p.price,
      unit: p.unit,
      qty,
      weight,
      guests,
      filling,
      ink: '',
      inscription: '',
      text: '',
    })
  }
  if (cake) {
    const qty = Math.ceil(people / (portions(cake) * 10))
    const guests = Math.ceil(people / qty)
    add(cake, qty, suggestedWeight(guests, cake), guests, filling || cake.options.split('|')[0])
  }
  if (snack) {
    if (!packSize(snack) || ![1, 2, 3, 4].includes(perPerson)) throw Error('Проверьте размер набора.')
    add(snack, Math.ceil((people * perPerson) / packSize(snack)), 1, 0, snack.options.split('|')[0])
  }
  return lines
}
