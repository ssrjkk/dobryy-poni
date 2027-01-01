// Только внутренний кабинет. Редактирование проходит в общей транзакции SQLite.
import { db, catalog, config } from './store.js'
import { recipeCost, requirements, round } from './public/costs.js'
db.exec(`CREATE TABLE IF NOT EXISTS movements(
 seq INTEGER PRIMARY KEY, at TEXT NOT NULL, reason TEXT NOT NULL, orderId INTEGER,
 ingredient INTEGER NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, delta REAL NOT NULL, balance REAL NOT NULL);
 CREATE TABLE IF NOT EXISTS kitchen(id INTEGER PRIMARY KEY,version INTEGER NOT NULL,json TEXT NOT NULL);
 INSERT OR IGNORE INTO kitchen VALUES(1,0,'{"ingredients":[],"recipes":[],"nextId":1}');`)
export function book() {
  const row = db.prepare('SELECT version,json FROM kitchen WHERE id=1').get()
  return { ...JSON.parse(row.json), version: row.version }
}
function verify(condition, msg = 'Проверьте данные', status = 400) {
  if (!condition) throw Object.assign(Error(msg), { status })
}
function amount(x, min = 0, max = 1000000) {
  verify(
    Number.isFinite(x) && x >= min && x <= max && Math.abs(Math.round(x * 100) - x * 100) < 1e-6,
    'Укажите количество или сумму с точностью до сотых',
  )
  return x
}
export function statusCosts(b, data) {
  if (b.actualCost !== undefined)
    data.actualCost = b.actualCost === null ? null : amount(b.actualCost, 0, 1e9)
  if (data.custom && b.production !== undefined) {
    if (data.consumption) {
      verify(
        b.production?.recipe === data.production?.recipe && b.production?.amount === data.production?.amount,
        'Сначала отмените списание по старой рецептуре',
        409,
      )
      return
    }
    if (!b.production) {
      data.production = null
      return
    }
    const { recipe, amount: n } = b.production
    verify(
      book().recipes.some((r) => r.id === recipe),
      'Выберите рецептуру',
    )
    data.production = { recipe, amount: amount(n, 0.01, 5000) }
  }
}
export function movements(before) {
  verify(before === undefined || Number.isSafeInteger(before))
  return db
    .prepare('SELECT * FROM movements WHERE seq<? ORDER BY seq DESC LIMIT 80')
    .all(before ?? Number.MAX_SAFE_INTEGER)
}
function log(i, delta, reason, orderId = null) {
  db.prepare(
    'INSERT INTO movements(at,reason,orderId,ingredient,name,unit,delta,balance) VALUES(?,?,?,?,?,?,?,?)',
  ).run(new Date().toISOString(), reason, orderId, i.id, i.name, i.unit, round(delta), i.stock)
}
function inUse(id) {
  return !!db
    .prepare(
      "SELECT 1 FROM orders o, json_each(o.json, '$.consumption.lines') line WHERE json_extract(line.value,'$.id')=? LIMIT 1",
    )
    .get(id)
}
function consume(b, current) {
  verify(Number.isSafeInteger(b.id))
  const row = db.prepare('SELECT * FROM orders WHERE id=?').get(b.id)
  verify(row, 'Заказ не найден', 404)
  const o = JSON.parse(row.json)
  verify(b.orderVersion === (o.version || 0), 'Заказ изменился. Обновите список.', 409)
  const undo = b.action === 'undo'
  verify(!!o.consumption === undo, 'Списание уже изменилось', 409)
  let receipt = o.consumption
  if (!undo) {
    verify(!o.change, 'Сначала рассмотрите запрос клиента', 409)
    verify(!!o.demo === config().demo, 'Режим заказа отличается от текущего', 409)
    verify(
      ['Подтверждён', 'Готовится', 'Готов', 'Выдан'].includes(row.status) &&
        (!o.quote || o.quote.state === 'accepted'),
      'Сначала согласуйте заказ',
      409,
    )
    const { list, missing } = requirements([{ ...o, id: row.id, status: 'Готовится' }], current)
    verify(!missing.length && list.length, 'Укажите рецептуру для каждого изделия')
    verify(
      list.every((i) => i.need > 0),
      'Слишком малая норма. Проверьте единицы измерения.',
    )
    const shortage = list.find((i) => i.deficit)
    verify(!shortage, 'Недостаточно продукта «' + shortage?.name + '». Сначала внесите закупку.', 409)
    receipt = {
      cost: amount(recipeCost(o, current), 0, 1e9),
      at: new Date().toISOString(),
      lines: list.map(({ id, unit, name, need }) => ({ id, unit, name, need })),
    }
  }
  for (const line of receipt.lines) {
    const i = current.ingredients.find((i) => i.id === line.id)
    verify(i && i.unit === line.unit, 'Изменился ингредиент', 409)
    const delta = undo ? line.need : -line.need
    i.stock = amount(round(i.stock + delta), 0, 1e8)
    log(i, delta, undo ? 'Отмена списания' : 'Списание', row.id)
  }
  o.consumption = undo ? null : receipt
  o.version = (o.version || 0) + 1
  db.prepare('UPDATE orders SET json=? WHERE id=?').run(JSON.stringify(o), row.id)
}
export function editKitchen(b) {
  const { version, ...current } = book()
  verify(version === b.version, 'Учет уже изменён. Обновите страницу.', 409)
  const { ingredients, recipes } = current
  function put(rows, key, record) {
    const i = rows.findIndex((item) => item.id === key)
    if (key) {
      verify(i !== -1)
      rows[i] = { ...record, id: key }
    } else rows.push({ ...record, id: current.nextId++ })
  }
  if (b.action === 'ingredient') {
    const name = typeof b.name === 'string' && b.name.trim()
    verify(name && name.length <= 70 && ['г', 'мл', 'шт.'].includes(b.unit), 'Проверьте название и единицу')
    verify(
      !ingredients.some((i) => i.id !== b.id && i.name.toLowerCase() === name.toLowerCase()),
      'Такой продукт уже есть в списке',
    )
    const original = ingredients.find((i) => i.id === b.id)
    if (b.id && (inUse(b.id) || recipes.some((r) => r.lines.some((i) => i.id === b.id))))
      verify(
        ingredients.find((i) => i.id === b.id)?.unit === b.unit,
        'Единица используется в рецептуре или списании',
      )
    put(ingredients, b.id, {
      name,
      unit: b.unit,
      pack: amount(b.pack, 0.01),
      price: amount(b.price),
      stock: amount(b.stock, 0, 1e8),
    })
    const changed = b.id ? ingredients.find((i) => i.id === b.id) : ingredients.at(-1)
    if (!original || original.unit !== changed.unit) log(changed, changed.stock, 'Начальный остаток')
    else if (changed.stock !== original.stock) log(changed, changed.stock - original.stock, 'Корректировка')
  } else if (b.action === 'consume' || b.action === 'undo') {
    consume(b, current)
  } else if (b.action === 'recipe') {
    const p = catalog().find((p) => p.id === b.product)
    verify(
      p && typeof b.filling === 'string' && (!b.filling || p.options.split('|').includes(b.filling)),
      'Проверьте изделие и начинку',
    )
    verify(
      !recipes.some(
        (r) => r.product === b.product && r.id !== b.id && r.filling === b.filling && r.unit === p.unit,
      ),
      'Для этого варианта уже есть рецептура',
    )
    verify(Array.isArray(b.lines) && b.lines.length && b.lines.length <= 100, 'Добавьте ингредиенты')
    const ids = new Set()
    const lines = b.lines.map((l) => {
      verify(
        l && ingredients.some((i) => i.id === l.id) && !ids.has(l.id),
        'Проверьте ингредиенты, возможен повтор',
      )
      ids.add(l.id)
      return { id: l.id, amount: amount(l.amount, 0.01) }
    })
    if (b.id) {
      const old = recipes.find((r) => r.id === b.id)
      verify(
        old && old.product === p.id && old.unit === p.unit,
        'Создайте отдельную рецептуру для нового изделия или единицы',
      )
    }
    put(recipes, b.id, { product: p.id, unit: p.unit, filling: b.filling, lines, extra: amount(b.extra) })
  } else if (b.action === 'stock') {
    const i = ingredients.find((i) => i.id === b.id)
    verify(i && Number.isSafeInteger(b.count) && b.count > 0)
    i.stock = amount(Math.round((i.stock + i.pack * b.count) * 100) / 100, 0, 1e8)
    log(i, i.pack * b.count, 'Закупка')
  } else if (b.action === 'removeIngredient') {
    verify(!inUse(b.id), 'Этот продукт связан со списанием', 409)
    const removed = ingredients.find((i) => i.id === b.id)
    verify(removed)
    verify(!recipes.some((r) => r.lines.some((i) => i.id === b.id)), 'Продукт используется в рецептуре')
    if (removed.stock) log({ ...removed, stock: 0 }, -removed.stock, 'Удаление')
    current.ingredients = ingredients.filter((i) => i.id !== b.id)
  } else if (b.action === 'removeRecipe') {
    verify(
      !db.prepare("SELECT 1 FROM orders WHERE json_extract(json,'$.production.recipe')=? LIMIT 1").get(b.id),
      'Рецептура связана с индивидуальным заказом',
    )
    current.recipes = recipes.filter((r) => r.id !== b.id)
  } else verify(false)
  db.prepare('UPDATE kitchen SET version=version+1,json=? WHERE id=1').run(JSON.stringify(current))
  return book()
}
