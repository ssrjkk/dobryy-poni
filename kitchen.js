// Только внутренний кабинет. Редактирование проходит в общей транзакции SQLite.
import { db, catalog } from './store.js'
db.exec(`CREATE TABLE IF NOT EXISTS kitchen(id INTEGER PRIMARY KEY,version INTEGER NOT NULL,json TEXT NOT NULL);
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
    if (b.id && recipes.some((r) => r.lines.some((i) => i.id === b.id)))
      verify(ingredients.find((i) => i.id === b.id)?.unit === b.unit, 'Единица используется в рецептуре')
    put(ingredients, b.id, {
      name,
      unit: b.unit,
      pack: amount(b.pack, 0.01),
      price: amount(b.price),
      stock: amount(b.stock, 0, 1e8),
    })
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
  } else if (b.action === 'removeIngredient') {
    verify(!recipes.some((r) => r.lines.some((i) => i.id === b.id)), 'Продукт используется в рецептуре')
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
