import { $, all, h, api, toast, show, money, dateText, icon } from './ui.js'
import { qty, requirements, unitCost, accounts, recipeCost } from './costs.js'
let tab = 'purchase',
  from = '',
  to = ''
function title(recipe, products) {
  return [products.find((p) => p.id === recipe.product)?.name || 'Изделие', recipe.filling]
    .filter(Boolean)
    .join(' · ')
}
const numberInput = (label, name, value = '', min = 0, extra = 'required') =>
  `<label>${label}<input name="${name}" type="number" min="${min}" step=".01" value="${h(value)}" ${extra}></label>`
export function costFields(o, book, products) {
  return `<details><summary>Себестоимость и закупки</summary><div class="stack">
 ${consumptionFields(o, book)}
 ${numberInput('Фактическая себестоимость всего заказа, ₽', 'actualCost', o.actualCost, 0, 'placeholder="Автоматически по рецептуре"')}
 <small>Укажите все расходы, включая доставку. Эта сумма заменит расчёт по рецептуре и тариф перевозчика. Заказчик её не увидит.</small>
 ${
   o.custom
     ? `<label>Рецептура для закупки<select name="recipe"><option value="">Учитывать вручную</option>${book.recipes.map((r) => `<option value="${r.id}" ${o.production?.recipe === r.id ? 'selected' : ''}>${h(title(r, products))} / ${h(r.unit)}</option>`).join('')}</select></label>
 ${numberInput('Сколько единиц по рецептуре', 'amount', o.production?.amount ?? 1, 0.01)}`
     : ''
 }
 </div></details>`
}
function consumptionFields(o, book) {
  if (o.consumption) {
    const c = o.consumption
    return `<div class="stack receipt"><b>Списано по заказу · ${money(c.cost)}</b>
    <small>${stamp(c.at)} МСК · с учётом труда и упаковки</small>
    ${c.lines.map((i) => `<div class="spread"><span>${h(i.name)}</span><b>${qty(i.need)} ${i.unit}</b></div>`).join('')}
    <button type="button" class="link" id="consume">Отменить списание</button></div>`
  }
  if (['Новый', 'Отменён'].includes(o.status) || (o.quote && o.quote.state !== 'accepted'))
    return '<small>Списание доступно после согласования заказа.</small>'
  const { list, missing } = requirements([{ ...o, status: 'Готовится' }], book)
  if (missing.length || !list.length)
    return '<small>Для списания укажите и сохраните рецептуры всех изделий.</small>'
  const deficit = list.some((i) => i.deficit > 0)
  return `<div class="stack receipt"><b>По рецептуре · ${money(recipeCost(o, book))}</b>
    ${list
      .map(
        (i) => `<div class="spread"><span>${h(i.name)}</span><b>${qty(i.need)} ${i.unit}</b></div>
    ${i.deficit ? `<small>Не хватает ${qty(i.deficit)} ${i.unit}</small>` : ''}`,
      )
      .join('')}
    <small>${deficit ? 'Сначала внесите покупку в разделе «Учёт».' : 'Количество ингредиентов и стоимость на момент списания сохранятся в заказе.'}</small>
    <button id="consume" type="button" class="btn outline" ${deficit ? 'disabled' : ''}>Списать по рецептуре</button></div>`
}
const stamp = (at) =>
  new Date(at).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    year: 'numeric',
  })
async function movementLog(body) {
  let rows = []
  body.innerHTML =
    '<div class="spread"><h3>Движение продуктов</h3><button class="link" id="export-log" disabled>Скачать CSV</button></div><small>Закупки, списания по заказам и ручные изменения. Время московское. В CSV попадут открытые строки.</small><div class="list" id="journal"></div><button class="link" id="older">Показать ещё</button>'
  const more = $('#older'),
    target = $('#journal'),
    download = $('#export-log')
  download.onclick = () =>
    exportCsv(
      [
        ['Время МСК', 'Операция', 'Заказ', 'Продукт', 'Ед.', 'Изменение', 'Остаток'],
        ...rows.map((i) => [stamp(i.at), i.reason, i.orderId, i.name, i.unit, i.delta, i.balance]),
      ],
      'Движение-продуктов',
    )
  more.onclick = async () => {
    more.disabled = true
    try {
      const next = await api('movements', { before: rows.at(-1)?.seq })
      rows.push(...next)
      more.hidden = next.length < 80
      download.disabled = !rows.length
      target.insertAdjacentHTML(
        'beforeend',
        next
          .map(
            (
              i,
            ) => `<div class="box journal-line"><div><b>${h(i.name)} · ${i.delta > 0 ? '+' : ''}${qty(i.delta)} ${i.unit}</b><small>${h(i.reason)} · ${stamp(i.at)}</small></div><div>Остаток · ${qty(i.balance)} ${i.unit}
      ${i.orderId ? `<button class="link" data-order="${i.orderId}">Заказ №${i.orderId} →</button>` : ''}</div></div>`,
          )
          .join(''),
      )
      if (!rows.length) target.innerHTML = blank('Здесь появится история изменений остатков на кухне.')
    } catch (e) {
      toast(e.message)
    } finally {
      more.disabled = false
    }
  }
  await more.onclick()
}
const blank = (text) => `<div class="box blank"><img src="/images/baker.webp" alt=""><p>${text}</p></div>`
const commit = (label) =>
  `<p role="alert" class="error"></p><button type="submit" class="btn">${label}</button>`
function exportCsv(data, filename) {
  const lines = data
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? '')
              .replace(/^[\s]*[=+@-]/, (m) => "'" + m)
              .replaceAll('"', '""') +
            '"',
        )
        .join(';'),
    )
    .join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', lines], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
export function kitchen(root, book, products, orders, days, refresh) {
  if (!from) {
    from = days[0].day
    to = days[6].day
  }
  function draw() {
    const names = {
      purchase: 'Закупки',
      pantry: 'Ингредиенты',
      recipe: 'Рецептуры',
      ledger: 'Финансы',
      log: 'Журнал',
    }
    root.innerHTML = `<div class="heading"><h2>Учёт</h2><button id="sync" class="link">Обновить</button></div>
  <div class="subtabs">${Object.entries(names)
    .map(([k, name]) => `<button data-account="${k}" aria-pressed="${k === tab}">${name}</button>`)
    .join('')}</div>
  <div class="counter stack"></div>`
    $('#sync').onclick = refresh
    all('[data-account]').forEach(
      (btn) =>
        (btn.onclick = () => {
          tab = btn.dataset.account
          draw()
        }),
    )
    const body = $('.counter')
    if (['ledger', 'purchase'].includes(tab)) {
      body.innerHTML = `<div class="period"><div class="pair"><label>Дата выдачи с<input id="from" value="${from}" type="date"></label><label>по<input id="to" value="${to}" type="date"></label></div>
    <div class="actions"><button class="link" id="today">Сегодня</button><button class="link" id="week">7 дней</button><button class="link" id="month-total">Этот месяц</button></div></div>
    <div id="account-result" class="stack"></div>`
      const result = $('#account-result')
      function report() {
        if (!from || !to || to < from) {
          result.innerHTML = '<p class="error">Проверьте начало и конец периода.</p>'
          return
        }
        const selected = orders.filter((o) => o.day >= from && o.day <= to)
        if (tab === 'purchase') purchase(result, selected)
        else ledger(result, selected)
      }
      $('#from').onchange = $('#to').onchange = () => {
        from = $('#from').value
        to = $('#to').value
        report()
      }
      $('#today').onclick = () => {
        from = to = days[0].day
        draw()
      }
      $('#week').onclick = () => {
        from = days[0].day
        to = days[6].day
        draw()
      }
      $('#month-total').onclick = () => {
        from = days[0].day.slice(0, 7) + '-01'
        to = days.filter((d) => d.day.startsWith(from.slice(0, 7))).at(-1).day
        draw()
      }
      report()
    } else if (tab === 'pantry') pantry(body)
    else if (tab === 'log') movementLog(body)
    else recipes(body)
  }
  let saving = false
  async function save(payload) {
    if (saving) return
    saving = true
    try {
      book = await api('kitchen', { ...payload, version: book.version })
      $('dialog').close()
      await refresh()
      toast('Сохранено')
    } catch (e) {
      if ($('dialog').open) $('dialog .error').textContent = e.message
      else toast(e.message)
    } finally {
      saving = false
    }
  }
  function pantry(body) {
    body.innerHTML = `<div class="spread"><h3>Что есть на кухне</h3><button class="btn" id="new-ingredient">+ Продукт</button></div>
   <small>Укажите цену всей упаковки и её размер. Списание по рецептуре доступно в карточке заказа. Корректировки фиксируются в журнале.</small>
   <div class="list">${book.ingredients.map((i) => `<button class="box" data-ing="${i.id}"><div class="info"><b>${h(i.name)}</b><small>${money(i.price)} за ${qty(i.pack)} ${i.unit}</small></div><strong>${qty(i.stock)} ${i.unit}</strong>${icon('right', 18)}</button>`).join('') || blank('Начните с одного ингредиента, например муки. После этого можно будет добавить рецептуру.')}</div>`
    $('#new-ingredient').onclick = () => ingredient()
    all('[data-ing]').forEach(
      (b) => (b.onclick = () => ingredient(book.ingredients.find((i) => i.id === +b.dataset.ing))),
    )
  }
  function ingredient(i = {}) {
    show(`<h2>${i.id ? 'Ингредиент' : 'Новый продукт'}</h2><form class="stack" id="ingredient">
    <label>Название<input name="name" maxlength="70" required value="${h(i.name)}" placeholder="Сливки 33%"></label>
    <div class="pair"><label>Единица<select name="unit">${['г', 'мл', 'шт.'].map((u) => `<option ${u === i.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
    ${numberInput('В упаковке', 'pack', i.pack ?? 1000, 0.01)}</div>
    ${numberInput('Цена за упаковку, ₽', 'price', i.price)}${numberInput('Остаток на кухне', 'stock', i.stock ?? 0)}
    ${commit('Сохранить')}${i.id ? '<button type="button" class="link" id="remove-ing">Удалить ингредиент</button>' : ''}
   </form>`)
    const form = $('#ingredient')
    form.onsubmit = (e) => {
      e.preventDefault()
      const f = form.elements
      save({
        action: 'ingredient',
        id: i.id,
        name: f.name.value,
        unit: f.unit.value,
        pack: +f.pack.value,
        stock: +f.stock.value,
        price: +f.price.value,
      })
    }
    if (i.id)
      $('#remove-ing').onclick = () => {
        if (confirm('Удалить этот ингредиент?')) save({ action: 'removeIngredient', id: i.id })
      }
  }
  function recipes(body) {
    body.innerHTML = `<div class="spread"><h3>Карты изделий</h3><button id="new-recipe" class="btn">+ Рецептура</button></div>
   <small>Нормы задаются на один килограмм, штуку или набор. Отдельная карта начинки заменяет общую для этого изделия.</small>
   <div class="list">${book.recipes.map((r) => `<button class="box" data-rid="${r.id}"><div class="info"><b>${h(title(r, products))}</b><small>Ингредиентов — ${r.lines.length} · прочее ${money(r.extra)}</small></div><strong>${money(unitCost(r, book.ingredients))} / ${h(r.unit)}</strong>${icon('right', 18)}</button>`).join('') || blank('Создайте карту для изделия из каталога. Подтверждённые заказы попадут в расчёт закупок.')}</div>`
    $('#new-recipe').onclick = () => {
      if (!book.ingredients.length) {
        tab = 'pantry'
        draw()
        return ingredient()
      }
      recipe()
    }
    all('[data-rid]').forEach(
      (b) => (b.onclick = () => recipe(book.recipes.find((r) => r.id === +b.dataset.rid))),
    )
  }
  function recipe(r = {}) {
    const lines = r.lines?.map((l) => ({ ...l })) || [{ id: book.ingredients[0].id, amount: '' }]
    show(`<h2>Рецептура</h2><form class="stack" id="recipe">
    <label>Изделие<select name="product" ${r.id ? 'disabled' : ''}>${products.map((p) => `<option value="${p.id}" ${r.product === p.id ? 'selected' : ''}>${h(p.name)} · ${h(p.unit)}</option>`).join('')}</select></label>
    <label>Начинка<select name="filling"></select></label>
    <b id="basis"></b><div class="stack" id="norms"></div>
    <button type="button" id="add-line" class="link">+ Ещё ингредиент</button>
    ${numberInput('Труд, упаковка и прочее на единицу, ₽', 'extra', r.extra ?? 0)}
    <div class="state" id="price-preview"></div>${commit('Сохранить рецептуру')}
    ${r.id ? '<button class="link" id="drop-recipe" type="button">Удалить карту</button>' : ''}
    </form>`)
    const form = $('#recipe'),
      f = form.elements
    const product = () => products.find((p) => p.id === +f.product.value)
    function fill() {
      const p = product()
      f.filling.innerHTML =
        '<option value="">Общая рецептура</option>' +
        p.options
          .split('|')
          .filter(Boolean)
          .map((v) => `<option ${v === r.filling ? 'selected' : ''}>${h(v)}</option>`)
          .join('')
      $('#basis').textContent =
        'Расход на ' + (p.unit === 'кг' ? '1 кг' : p.unit === 'шт.' ? '1 шт.' : p.unit)
      preview()
    }
    function preview() {
      const cost = unitCost({ lines, extra: +f.extra.value }, book.ingredients)
      $('#price-preview').textContent =
        'Себестоимость ' + money(cost) + ' · разница с ценой ' + money(product().price - cost)
    }
    function render() {
      $('#norms').innerHTML = lines
        .map(
          (l, k) => `<div class="measure">
      <select aria-label="Ингредиент ${k + 1}">${book.ingredients.map((i) => `<option value="${i.id}" ${i.id === l.id ? 'selected' : ''}>${h(i.name)} · ${i.unit}</option>`).join('')}</select>
      <input type="number" required aria-label="Количество ${k + 1}" step=".01" min=".01" value="${l.amount}">
      <button type="button" class="round" aria-label="Убрать строку" ${lines.length < 2 ? 'disabled' : ''}>${icon('close', 16)}</button>
     </div>`,
        )
        .join('')
      all('.measure').forEach((row, k) => {
        $('select', row).onchange = (e) => {
          lines[k].id = +e.target.value
          preview()
        }
        $('input', row).oninput = (e) => {
          lines[k].amount = +e.target.value
          preview()
        }
        $('button', row).onclick = () => {
          lines.splice(k, 1)
          render()
        }
      })
      $('#add-line').disabled = lines.length >= book.ingredients.length
      preview()
    }
    f.product.onchange = fill
    f.extra.oninput = preview
    $('#add-line').onclick = () => {
      lines.push({ id: book.ingredients.find((i) => !lines.some((l) => l.id === i.id)).id, amount: '' })
      render()
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      save({
        action: 'recipe',
        id: r.id,
        product: +f.product.value,
        filling: f.filling.value,
        extra: +f.extra.value,
        lines,
      })
    }
    if (r.id)
      $('#drop-recipe').onclick = () => {
        if (confirm('Удалить карту? Расчётные суммы изменятся, зафиксированные сохранятся.'))
          save({ action: 'removeRecipe', id: r.id })
      }
    render()
    fill()
  }
  function purchase(result, selected) {
    const { list, sum, missing } = requirements(selected, book)
    const active = selected.filter((o) => !o.consumption && ['Готовится', 'Подтверждён'].includes(o.status))
    const spent = selected.filter((o) => o.consumption).length
    result.innerHTML = `<div class="box summary-bar"><div><h3>Список закупок</h3>
    <small>${dateText(from)} — ${dateText(to)} · в работе ${active.length}</small></div>
    <div>К покупке <strong>${money(sum)}</strong></div></div>
    <div class="actions"><button class="link" id="print-list">Распечатать</button><button class="link" id="export-list" ${list.length ? '' : 'disabled'}>Скачать CSV</button></div>
    <small>В расчёте заказы со статусами «Подтверждён» и «Готовится». Округляем до упаковок после вычета остатков. Списано по заказам · ${spent}. Списанное исключено из расчёта.</small>
    ${missing.length ? `<div class="box"><b>Нет рецептуры · ${missing.length}</b><p>${missing.map(h).join('<br>')}</p><button class="link" id="add-missing">Открыть рецептуры</button></div>` : ''}
    ${list
      .map(
        (
          i,
        ) => `<div class="box supply"><div><b>${h(i.name)}</b><small>Нужно ${qty(i.need)} ${i.unit} · есть ${qty(i.stock)} ${i.unit}</small></div><div><b>${i.buy ? i.buy + ' уп. × ' + qty(i.pack) + ' ' + i.unit : 'В наличии'}</b><small>${i.buy ? 'Не хватает ' + qty(i.deficit) + ' ' + i.unit : ''}</small></div>
    <div><strong>${money(i.cost)}</strong>${i.buy ? `<button data-buy="${i.id}" class="link">Куплено</button>` : ''}</div></div>`,
      )
      .join('')}
    ${!active.length ? blank('На эти дни закупки по подтверждённым заказам не требуются.') : ''}`
    $('#print-list').onclick = () => window.print()
    $('#export-list').onclick = () =>
      exportCsv(
        [
          [
            'Ингредиент',
            'Единица',
            'Нужно',
            'Есть',
            'Не хватает',
            'Размер упаковки',
            'Упаковок',
            'Стоимость',
          ],
          ...list.map((i) => [i.name, i.unit, i.need, i.stock, i.deficit, i.pack, i.buy, i.cost]),
        ],
        'Закупки-' + from,
      )
    if (missing.length)
      $('#add-missing').onclick = () => {
        tab = 'recipe'
        draw()
      }
    all('[data-buy]').forEach(
      (b) =>
        (b.onclick = () => {
          const item = list.find((i) => i.id === +b.dataset.buy)
          if (
            confirm(
              'Добавить в остатки ' +
                item.buy +
                ' уп. × ' +
                qty(item.pack) +
                ' ' +
                item.unit +
                ' — ' +
                item.name +
                '?',
            )
          )
            save({ action: 'stock', id: item.id, count: item.buy })
        }),
    )
  }
  function ledger(result, selected) {
    const { rows, totals: t, missing, unconfirmed, refunds } = accounts(selected, book)
    result.innerHTML = `<div class="stats">${[
      ['Согласовано', t.total],
      ['Внесено', t.paid],
      ['К получению', t.owed],
    ]
      .map(([key, val]) => `<div class="box">${key}<strong>${money(val)}</strong></div>`)
      .join('')}</div>
   <div class="box summary-bar"><div><b>Расходы по ${rows.length - missing} из ${rows.length} заказов</b><strong>${money(t.cost)}</strong></div><div><b>Сумма за вычетом расходов</b><strong>${money(t.margin)}</strong></div></div>
   <small>По дате выдачи, с момента подтверждения. Берём фактические расходы, при их отсутствии — сумму списания или расчёт по карте плюс тариф выполненной доставки. Заказы без данных о расходах исключены из расчёта разницы. Без учёта налогов и постоянных расходов.</small>
   <div class="spread"><b>Заказы · ${rows.length}</b><button id="export-money" class="link" ${rows.length ? '' : 'disabled'}>Скачать CSV</button></div>
   ${
     rows
       .map(
         (
           r,
         ) => `<button class="box money-row" data-order="${r.id}"><div><b>№${r.id} · ${dateText(r.day)}</b><small>${r.status}</small></div>
    <div><b>${money(r.total)}</b><small>Остаток ${money(r.owed)}</small></div>
    <div>${r.cost == null ? 'Указать расходы' : money(r.margin)}<small>${r.cost == null ? 'Нет расчёта' : (r.actual ? 'Факт ' : r.frozen ? 'Расходы по списанию ' : 'Расходы по карте ') + money(r.cost)}</small>${r.carrierCost != null ? `<small>Тариф · ${money(r.carrierCost)}</small>` : ''}</div>${icon('right', 18)}</button>`,
       )
       .join('') || blank('Выберите период с подтверждёнными заказами.')
   }
   <small>Ожидает подтверждения · ${unconfirmed.length}. Отменённые заказы исключены.</small>
   ${refunds.map((o) => `<button class="box" data-order="${o.id}">Проверьте возврат · №${o.id} · ${money(o.paid)}</button>`).join('')}`
    $('#export-money').onclick = () =>
      exportCsv(
        [
          [
            'Номер',
            'Дата',
            'Статус',
            'Сумма',
            'Внесено',
            'Остаток',
            'Себестоимость',
            'Разница',
            'Источник расходов',
            'Тариф перевозчика',
          ],
          ...rows.map((r) => [
            r.id,
            r.day,
            r.status,
            r.total,
            r.paid,
            r.owed,
            r.cost,
            r.margin,
            r.actual ? 'Факт' : r.cost == null ? '' : r.frozen ? 'Списание' : 'Рецептура',
            r.carrierCost,
          ]),
        ],
        'Заказы-' + from,
      )
  }
  draw()
}
