import { workload } from './capacity.js'
import { portions, suggestedWeight } from './cake.js'

// Для закусок используем только наборы, размер которых явно указан в каталоге.
export function packSize(p) {
  return Number(p.unit.match(/^([1-9]\d*)\s*шт\.?$/iu)?.[1] || 0)
}
export function partyMenu(people, cake, snack, perPerson, filling, loaf, dessert) {
  if (!Number.isInteger(people) || people < 1 || people > 100) throw Error('Укажите от 1 до 100 гостей.')
  if (!cake && !snack && !loaf && !dessert) throw Error('Выберите хотя бы одно угощение.')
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
  if (loaf) add(loaf, 1, 1, 0, loaf.options.split('|')[0])
  if (dessert && packSize(dessert))
    add(dessert, Math.ceil(people / packSize(dessert)), 1, 0, dessert.options.split('|')[0])
  return lines
}

// Сохраняем число порций и категории. Менять ассортимент можно только с согласия покупателя.
export function cheaper({ people, cakes, snacks, perPerson, loaf, dessert, capacity }) {
  let best
  for (const cake of cakes)
    for (const snack of snacks) {
      let items
      try {
        items = partyMenu(people, cake, snack, perPerson, '', loaf, dessert)
      } catch {
        continue
      }
      const load = items.reduce(
        (n, i) =>
          n +
          workload(
            [cake, snack, loaf, dessert].find((p) => p?.id === i.id),
            i,
          ),
        0,
      )
      const sum = items.reduce((n, i) => n + Math.round(i.weight * i.price) * i.qty, 0)
      if (load <= capacity && (!best || sum < best.sum)) best = { sum, cake, snack }
    }
  return best
}
