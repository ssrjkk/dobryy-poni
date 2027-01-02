import test from 'node:test'
import assert from 'node:assert/strict'
import { packSize, partyMenu } from '../public/party.js'
const cake = { id: 1, unit: 'кг', name: 'Торт', price: 2000, options: 'Вишня|Малина', portions: 6 }
const bites = { id: 2, unit: '12 шт.', name: 'Тарталетки', price: 1800, options: '' }
test('Меню — вес, начинка и округление до целых наборов', () => {
  const [sweet, snack] = partyMenu(13, cake, bites, 2, 'Малина')
  assert.equal(sweet.weight, 2.5)
  assert.equal(sweet.filling, 'Малина')
  assert.equal(snack.qty, 3)
  assert.equal(snack.qty * packSize(snack), 36)
  assert.equal(packSize({ ...bites, unit: '10шт' }), 10)
  assert.equal(packSize(cake), 0)
})
test('Большая компания — раздельные торты не тяжелее 10 кг', () => {
  const [item] = partyMenu(95, cake)
  assert.equal(item.weight, 8)
  assert.equal(item.qty, 2)
  assert.equal(item.guests, 48)
  assert.equal(item.filling, 'Вишня')
})
test('Отдельное блюдо и ошибки ввода', () => {
  assert.equal(partyMenu(1, cake)[0].weight, 1)
  assert.equal(partyMenu(13, null, bites, 1)[0].qty, 2)
  assert.throws(() => partyMenu(12))
  assert.throws(() => partyMenu(0, cake))
  assert.throws(() => partyMenu(2.5, cake))
  assert.throws(() => partyMenu(101, cake))
  assert.throws(() => partyMenu(12, null, bites, 0))
})
import { cheaper } from '../public/party.js'
test('Свадьба — сохраняются каравай и количество порций, учитывается лимит даты', () => {
  const loaf = { id: 4, unit: 'шт.', price: 2000, options: '', load: 1 }
  const premium = { ...cake, load: 1 },
    classic = { ...cake, id: 5, price: 1800, load: 1 }
  const event = {
    people: 12,
    loaf,
    perPerson: 2,
    cakes: [premium, classic],
    snacks: [{ ...bites, load: 1 }],
    capacity: 4,
  }
  const best = cheaper(event)
  assert.equal(best.sum, 9200)
  assert.equal(best.cake.id, 5)
  assert.equal(cheaper({ ...event, capacity: 3 }), undefined)
  assert.equal(partyMenu(13, null, null, 2, '', loaf, bites)[1].qty, 2)
})

test('Подбор по бюджету учитывает трудоёмкость тяжёлого торта', () => {
  const cakes = [{ ...cake, load: 1, kgPerBatch: 2 }]
  const options = { cakes, snacks: [null], capacity: 1 }
  assert.equal(cheaper({ ...options, people: 12 }).sum, 4000)
  assert.equal(cheaper({ ...options, people: 13 }), undefined)
  assert.equal(cheaper({ ...options, people: 13, capacity: 2 }).sum, 5000)
})
