import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accounts, requirements } from '../public/costs.js'

test('Списание одноразовое, фиксирует цену и отменяется по сохранённым количествам', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pony-stock-'))
  process.env.DATA_DIR = dir
  const { db, transaction, catalog } = await import('../store.js')
  const { getOrder } = await import('../integrations.js')
  const { book, editKitchen, movements } = await import('../kitchen.js')
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true })
  })
  const change = (payload) => transaction(() => editKitchen({ version: book().version, ...payload }))
  const ingredient = { action: 'ingredient', name: 'Мука', stock: 100, price: 80, unit: 'г', pack: 500 }
  change(ingredient)
  const p = catalog().find((p) => p.unit === 'кг')
  const recipe = { action: 'recipe', product: p.id, filling: '', extra: 50, lines: [{ id: 1, amount: 150 }] }
  change(recipe)
  const o = { demo: true, items: [{ id: p.id, weight: 2, qty: 1, unit: 'кг' }], total: 4000 }
  db.prepare(
    "INSERT INTO orders(day,load,status,paid,json,nonce) VALUES('2027-02-14',1,'Готовится',0,?,'x')",
  ).run(JSON.stringify(o))
  const spend = { action: 'consume', orderVersion: 0, id: 1 }
  assert.throws(() => change(spend), /Недостаточно/)
  assert.equal(movements().length, 1)
  change({ action: 'stock', id: 1, count: 1 })
  change(spend)
  assert.equal(book().ingredients[0].stock, 300)
  assert.equal(requirements([getOrder(1)], book()).list.length, 0)
  assert.throws(() => change(spend), /изменился/)
  assert.throws(() => change({ ...spend, orderVersion: 1 }), /Списание/)
  change({ ...ingredient, stock: 300, id: 1, price: 100 })
  change({ ...recipe, lines: [{ id: 1, amount: 250 }], id: 2 })
  assert.equal(accounts([getOrder(1)], book()).rows[0].cost, 148)
  assert.equal(accounts([{ ...getOrder(1), carrierCost: 420 }], book()).rows[0].cost, 568)
  assert.equal(accounts([{ ...getOrder(1), carrierCost: 420, actualCost: 300 }], book()).rows[0].cost, 300)
  change({ action: 'removeRecipe', id: 2 })
  assert.throws(() => change({ action: 'removeIngredient', id: 1 }), /списанием/)
  change({ action: 'undo', orderVersion: 1, id: 1 })
  assert.equal(book().ingredients[0].stock, 600)
  assert.deepEqual(
    movements().map((i) => i.delta),
    [300, -300, 500, 100],
  )
  assert.deepEqual(
    movements(3).map((i) => i.balance),
    [600, 100],
  )
  assert.throws(() => change({ action: 'undo', orderVersion: 2, id: 1 }), /Списание/)
})
