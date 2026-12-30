import test from 'node:test'
import assert from 'node:assert/strict'
import { requirements, accounts, unitCost } from '../public/costs.js'
const book = {
  ingredients: [
    { id: 1, pack: 500, price: 350, stock: 200 },
    { id: 2, pack: 300, price: 220, stock: 50 },
  ],
  recipes: [
    { id: 3, product: 1, unit: 'кг', filling: '', extra: 400, lines: [{ id: 1, amount: 200 }] },
    {
      id: 4,
      product: 1,
      unit: 'кг',
      filling: 'Вишня',
      extra: 500,
      lines: [
        { id: 1, amount: 350 },
        { id: 2, amount: 180 },
      ],
    },
  ],
}
const order = {
  id: 1,
  status: 'Подтверждён',
  items: [{ id: 1, filling: 'Вишня', unit: 'кг', qty: 1, weight: 2 }],
  total: 5800,
  paid: 2500,
}
test('План закупок вычитает остатки один раз и округляет итог по всем заказам', () => {
  const r = requirements(
    [
      order,
      { ...order, id: 2, custom: true, production: { recipe: 3, amount: 1 } },
      { ...order, id: 3, status: 'Готов' },
      { ...order, status: 'Новый' },
    ],
    book,
  )
  assert.deepEqual(
    r.list.map((i) => [i.need, i.deficit, i.buy]),
    [
      [900, 700, 2],
      [360, 310, 2],
    ],
  )
  assert.equal(r.sum, 1140)
  assert.equal(unitCost(book.recipes[1], book.ingredients), 877)
})
test('Расходы без рецептуры не считаются нулевыми, сохранённые расходы приоритетны', () => {
  const r = accounts(
    [
      order,
      { ...order, id: 2, custom: true },
      { ...order, id: 3, actualCost: 2200 },
      { ...order, status: 'Новый' },
      { ...order, status: 'Отменён' },
    ],
    book,
  )
  assert.equal(r.missing, 1)
  assert.equal(r.rows[1].cost, null)
  assert.equal(r.rows[0].cost, 1754)
  assert.equal(r.totals.margin, 5800 * 2 - 1754 - 2200)
  assert.equal(r.totals.owed, 9900)
  assert.equal(r.refunds.length, 1)
  assert.equal(r.unconfirmed.length, 1)
})
