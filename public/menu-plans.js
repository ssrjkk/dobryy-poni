import { partyMenu } from './party.js'
import { $, all, h, money, dateText, icon, toast } from './ui.js'
import { copyLink } from './room-ui.js'

const occasions = ['Свой вариант', 'Свадьба', 'День рождения', 'Фуршет']
const fields = ['mode', 'people', 'cake', 'snack', 'loaf', 'dessert', 'filling', 'count']
const storageKey = 'pony-menus'
export function menuHash(plan) {
  const params = new URLSearchParams()
  for (const key of fields) params.set(key, plan[key])
  return '#menu-' + params
}

// Ссылка содержит только выбор блюд и число гостей. Цены берём из действующего каталога.
export function restorePlan(p, lists) {
  if (!p || !/^[0-3]$/.test(p.mode) || !/^[1-4]$/.test(p.count) || !/^(?:[1-9]\d?|100)$/.test(p.people))
    return null
  const selected = {}
  for (const field of ['cake', 'snack', 'loaf', 'dessert']) {
    selected[field] = lists[field].find((i) => String(i.id) === p[field])
    if (!selected[field] && p[field] !== '') return null
  }
  if (!(selected.cake?.options || '').split('|').includes(p.filling)) return null
  try {
    const items = partyMenu(
      +p.people,
      selected.cake,
      selected.snack,
      +p.count,
      p.filling,
      selected.loaf,
      selected.dessert,
    )
    const sum = items.reduce((n, i) => n + Math.round(i.price * i.weight) * i.qty, 0)
    return { items, sum }
  } catch {
    return null
  }
}

export function menuPlans(form, lists, days, update) {
  const f = form.elements
  const save = $('#save-plan'),
    compare = $('#compare'),
    shelf = $('#plan-shelf'),
    share = $('#share-plan')
  let plans = []
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(saved)) plans = saved.slice(0, 3)
  } catch {}
  const current = () => ({
    ...Object.fromEntries(new FormData(form)),
    mode: $('[data-event][aria-pressed=true]').dataset.event,
  })
  const equal = (a, b) =>
    a && menuHash(a) === menuHash(b) && a.budget === b.budget && a.occasionDate === b.occasionDate
  function restore(p, shared = false) {
    if (!restorePlan(p, lists)) {
      $('#plan-notice').textContent =
        'Этот вариант устарел или недоступен. Соберите новое меню из текущего каталога.'
      return
    }
    $('[data-event="' + p.mode + '"]').click()
    for (const k of ['people', 'cake', 'snack', 'count', 'loaf', 'dessert']) f[k].value = p[k]
    f.budget.value = shared ? '' : p.budget || ''
    const date = days.some((d) => d.day === p.occasionDate) ? p.occasionDate : ''
    f.occasionDate.value = shared ? '' : date
    update()
    f.filling.value = p.filling
    update()
    $('#plan-notice').textContent = shared
      ? 'Открыто меню по ссылке. Цены актуальны на сегодня, дату можно выбрать ниже.'
      : p.occasionDate && !date
        ? 'Дата устарела. Выберите новую.'
        : 'Открыт сохранённый вариант по текущим ценам.'
  }
  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(plans))
    } catch {
      toast('Меню доступно до закрытия конструктора. Скопируйте ссылку для сохранения.')
    }
    draw()
  }
  function draw() {
    compare.hidden = !plans.length
    compare.textContent = 'Мои варианты · ' + plans.length
    save.disabled = !restorePlan(current(), lists) || plans.some((p) => equal(p, current()))
    save.textContent = plans.some((p) => equal(p, current())) ? 'Вариант сохранён' : 'Сохранить вариант'
    share.disabled = !restorePlan(current(), lists)
    $('.manual-copy', $('#menu-tools'))?.remove()
    if (!plans.length) shelf.hidden = true
    compare.setAttribute('aria-expanded', String(!shelf.hidden))
    if (shelf.hidden) return
    shelf.innerHTML = `<div class="spread"><h3>Мои варианты</h3><button type="button" class="link" id="hide-plans">Свернуть ↑</button></div>
    <p>До трёх вариантов в этом браузере. Цены пересчитываются по каталогу при открытии сайта.</p>
    <div class="variants">${plans
      .map((p, i) => {
        const plan = restorePlan(p, lists)
        const remove = `<button type="button" class="link" data-delete-plan="${i}">Удалить</button>`
        if (!plan) return '<article>Вариант недоступен. Изменился каталог.' + remove + '</article>'
        const budget = Number(p.budget)
        return `<article><div class="spread"><b>${h(occasions[p.mode])}</b>${remove}</div>
     <small>Гостей · ${h(p.people)}${days.some((d) => d.day === p.occasionDate) ? ' · ' + dateText(p.occasionDate) : ''}</small>
     <div>${plan.items
       .map(
         (item) =>
           `<div class="menu-line"><img alt="" src="${
             Object.values(lists)
               .flat()
               .find((x) => x.id === item.id).image
           }"><div><b>${h(item.name)}</b><small>${h(item.filling)} · ${item.qty} × ${item.unit === 'кг' ? item.weight + ' кг' : h(item.unit)}</small></div></div>`,
       )
       .join('')}</div>
     <div class="variant-cost"><strong>${money(plan.sum)}</strong><small>${money(Math.ceil(plan.sum / Number(p.people)))} на гостя</small>
     ${budget > 0 ? '<small>' + (budget < plan.sum ? 'Сверх бюджета · ' : 'Остаток бюджета · ') + money(Math.abs(budget - plan.sum)) + '</small>' : ''}</div>
     <button class="btn outline" type="button" data-choose="${i}">Выбрать меню ${icon('right', 16)}</button></article>`
      })
      .join('')}</div>`
    $('#hide-plans').onclick = () => {
      shelf.hidden = true
      draw()
      compare.focus()
    }
    all('[data-delete-plan]').forEach(
      (b) =>
        (b.onclick = () => {
          plans.splice(+b.dataset.deletePlan, 1)
          persist()
        }),
    )
    all('[data-choose]').forEach(
      (b) =>
        (b.onclick = () => {
          shelf.hidden = true
          restore(plans[+b.dataset.choose])
          form.scrollIntoView({ block: 'start' })
        }),
    )
  }
  function reveal() {
    shelf.hidden = false
    draw()
    shelf.scrollIntoView({ block: 'start' })
  }
  compare.onclick = () => (shelf.hidden ? reveal() : $('#hide-plans').click())
  save.onclick = () => {
    if (!form.reportValidity()) return
    if (plans.length === 3) {
      reveal()
      toast('Удалите один вариант, чтобы сохранить новый.')
      return
    }
    plans.push(current())
    persist()
    toast('Меню сохранено в этом браузере')
  }
  share.onclick = () => copyLink(location.origin + '/?menu=1' + menuHash(current()), $('#menu-tools'))
  if (location.hash.startsWith('#menu-')) {
    const params = new URLSearchParams(location.hash.slice(6, 3000))
    restore(Object.fromEntries(fields.map((k) => [k, params.get(k)])), true)
  }
  draw()
  return draw
}
