import { reviewPanel } from './feedback.js'
import { scheduleEditor } from './schedule.js'
import { decisionPanel } from './changes.js'
import { tasksFor } from './tasks.js'
import { operations, services } from './services.js'
import { kitchen, costFields } from './kitchen.js'
import { manageRoom } from './manage-room.js'
import { quoteState } from './room-ui.js'
import { portions, guestLine, messageLine } from './cake.js'
import { $, all, h, api, money, dateText, icon, show, toast, monthGrid } from './ui.js'
const view = $('section'),
  modal = $('dialog')
const tabs = [
  'Заказы',
  'Календарь',
  'Каталог',
  'Клиенты',
  'Настройки',
  'Галерея',
  'План на день',
  'Учёт',
  'Сервисы',
  'Отзывы',
]
const statuses = ['Новый', 'Подтверждён', 'Готовится', 'Готов', 'Выдан', 'Отменён']
const options = (list, v) => list.map((s) => `<option ${v === s ? 'selected' : ''}>${h(s)}</option>`).join('')
const routes = [
  '',
  '#calendar',
  '#catalog',
  '#customers',
  '#settings',
  '#gallery',
  '#plan',
  '#accounting',
  '#services',
  '#reviews',
]
const currentTab = () => Math.max(0, routes.indexOf(location.hash))
let page = currentTab(),
  orders = [],
  reviews = [],
  settings = {},
  book = { ingredients: [], recipes: [] },
  products = [],
  examples = [],
  days = [],
  rules,
  selected = '',
  month = 0
const input = (label, key, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${key}" value="${h(value)}" type="${type}" ${extra}></label>`
const area = (label, key, value, max = 800) =>
  `<label>${label}<textarea maxlength="${max}" name="${key}" required>${h(value)}</textarea></label>`
const submit = (label = 'Сохранить') =>
  `<p class="error" role="alert"></p><button class="btn" type="submit">${label}</button>`
const check = (label, key, val) =>
  `<label class="row"><input type="checkbox" name="${key}" ${val ? 'checked' : ''}>${label}</label>`
function bind(form, action) {
  form.onsubmit = async (e) => {
    e.preventDefault()
    const btn = $('[type=submit]', form)
    const b = Object.fromEntries(new FormData(form))
    all('input[type=number]', form).forEach((i) => (b[i.name] = i.valueAsNumber))
    all('input[type=checkbox]', form).forEach((i) => (b[i.name] = i.checked))
    btn.disabled = true
    try {
      await action(b)
    } catch (err) {
      $('.error', form).textContent = err.message
      if (err.status === 401 && form.id !== 'login') login()
    } finally {
      btn.disabled = false
    }
  }
}
function login() {
  modal.close()
  $('#exit').hidden = true
  $('nav').innerHTML = ''
  view.innerHTML = `<form id="login" class="box login stack"><img src="/images/baker.webp" width="95" alt=""><h2>Панель пекарни</h2>${input('Пароль', 'password', '', 'password', 'required autocomplete="current-password"')}${submit('Войти')}</form>`
  bind($('#login'), async (b) => {
    await api('login', b)
    await load()
  })
}
async function load() {
  try {
    ;({ orders, reviews, settings, products, days, examples, book, schedule: rules } = await api('admin'))
    if (!days.some((d) => d.day === selected)) selected = days[0].day
    $('#exit').hidden = false
    $('nav').innerHTML = tabs.map((s, i) => `<button data-tab="${i}">${s}</button>`).join('')
    all('[data-tab]').forEach(
      (x) =>
        (x.onclick = () => {
          page = +x.dataset.tab
          if (page === 9 || page === 0) return load()
          paint()
        }),
    )
    paint()
  } catch (e) {
    if (e.status === 401) login()
    else toast(e.message)
  }
}
$('#exit').onclick = async () => {
  await api('logout', {})
  location.reload()
}
async function save(route, b) {
  await api(route, b)
  modal.close()
  await load()
  toast('Сохранено')
}
window.addEventListener('hashchange', () => {
  page = currentTab()
  if (!$('#exit').hidden) {
    modal.close()
    load()
  }
})
function paint() {
  history.replaceState(null, '', location.pathname + routes[page])
  all('[data-tab]').forEach((el, i) => el.classList.toggle('selected', page === i))
  document.body.classList.toggle('kitchen', page === 6)
  document.body.classList.toggle('accounting', page === 7)
  $('nav button.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  ;[
    inbox,
    planner,
    items,
    customers,
    setup,
    album,
    dailySheet,
    () => kitchen(view, book, products, orders, days, load),
    () => services(view),
    () => reviewPanel(view, reviews, load),
  ][page]()
}
const lines = (o) =>
  o.custom
    ? [o.example?.title, o.note].filter(Boolean).join(' · ')
    : o.items.map((i) => i.name + ' × ' + i.qty).join(', ')
function list(arr) {
  return (
    '<div class="list">' +
    (arr
      .map(
        (
          o,
        ) => `<button class="box" data-order="${o.id}"><div class="info"><small>№${o.id} · ${dateText(o.day, true)} ${h(o.time)} · ${h(o.source || 'Сайт')} ${o.demo ? '· Тест' : ''}</small><b>${h(o.name)}</b><small>${h(lines(o))}</small></div>
  <span class="state">${o.status}${o.change ? (o.change.kind === 'cancel' ? '<br>Запрос отмены' : '<br>Запрос переноса') : o.needsReply ? '<br>● Ответ клиента' : o.quote ? '<br>Смета · ' + quoteState[o.quote.state] : ''}</span><div><strong>${o.total ? money(o.total) : 'По запросу'}</strong><small>Внесено ${money(o.paid)}</small></div></button>`,
      )
      .join('') || '<p class="box">Заявок пока нет.</p>') +
    '</div>'
  )
}
const pending = (o) => !['Выдан', 'Отменён'].includes(o.status)
const weekdays = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
function schedule() {
  return `<div class="week box">
    <div class="spread"><b>Ближайшие 7 дней</b><span>Занято мест</span></div>
    <div class="dates">${days
      .slice(0, 7)
      .map(
        (
          d,
          i,
        ) => `<button data-plan="${d.day}" aria-label="План на ${dateText(d.day)}. Занято ${d.taken} из ${d.limit}">
      <span>${i === 0 ? 'Сегодня' : weekdays[new Date(d.day + 'T12:00:00').getDay()]}</span><b>${Number(d.day.slice(-2))}</b>
      <span class="meter" style="--level:${Math.min(100, d.limit ? (100 * d.taken) / d.limit : 100)}%"></span><small>${d.limit || d.taken ? d.taken + ' / ' + d.limit : 'Закр.'}</small>
    </button>`,
      )
      .join('')}</div>
  </div>`
}
function dailySheet() {
  const tasks = orders
    .filter((o) => o.day === selected && pending(o))
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'))
  const unconfirmed = tasks.filter((o) => o.status === 'Новый')
  const working = tasks.filter((o) => o.status !== 'Новый')
  const totals = new Map()
  for (const o of working)
    for (const item of o.items) {
      const key = [item.name, item.filling].filter(Boolean).join(' · ')
      const weight = item.unit === 'кг'
      const title = weight ? key : key + ' · ' + item.unit
      const sum = totals.get(title) || { qty: 0, weight: 0 }
      sum.qty += item.qty
      if (weight) sum.weight += item.qty * item.weight
      totals.set(title, sum)
    }
  function ticket(o) {
    return `<article class="ticket box"><div class="spread"><h3>${o.time ? h(o.time) + ' · ' : ''}№${o.id} · ${o.delivery ? 'Доставка' : 'Самовывоз'}</h3>
    <button class="link" data-order="${o.id}">Открыть заказ</button></div>
    <small>${h(o.status)} ${o.demo ? ' · Тест' : ''}</small>
    ${o.items
      .map(
        (
          i,
        ) => `<div class="line"><strong>${h(i.name)} · ${i.qty} × ${i.unit === 'кг' ? i.weight + ' кг' : h(i.unit)}</strong>
      <p>${[i.filling, guestLine(i), messageLine(i), i.text].filter(Boolean).map(h).join('<br>')}</p></div>`,
      )
      .join('')}
    ${o.example ? `<p>Пример из галереи «${h(o.example.title)}»</p>` : ''}
    ${o.note ? `<p class="line">${h(o.note)}</p>` : ''}
    ${o.memo ? `<p class="line"><b>Заметка</b> · ${h(o.memo)}</p>` : ''}</article>`
  }
  view.innerHTML = `<div class="heading"><h2>План на день</h2><button class="btn" id="print" ${tasks.length ? '' : 'disabled'}>Распечатать</button></div>
  <div class="spread plan-tools"><label>Дата<input type="date" id="work-date" min="${days[0].day}" max="${days.at(-1).day}" value="${selected}"></label>
  <button class="link" id="to-calendar">В календарь ${icon('right', 17)}</button></div>
  <h3 class="print-date">${dateText(selected, true)}</h3>
  <div class="two"><div class="stack">
  ${totals.size ? `<div class="box output"><h3>Всего по изделиям</h3>${[...totals].map(([name, v]) => `<div class="spread line"><b>${h(name)}</b><span>${v.qty} шт.${v.weight ? ' · ' + v.weight + ' кг' : ''}</span></div>`).join('')}<small>По согласованным заказам из каталога. Индивидуальные заказы перечислены отдельно в карточках.</small></div>` : ''}
  <h3>В работе · ${working.length}</h3>${working.map(ticket).join('') || '<p class="box">На этот день пока нет согласованных заказов.</p>'}
  </div><div class="stack"><h3>Уточнить · ${unconfirmed.length}</h3>${unconfirmed.map(ticket).join('') || '<p class="box">Нет новых заявок на эту дату.</p>'}</div></div>`
  $('#print').onclick = () => window.print()
  $('#work-date').onchange = (e) => {
    if (days.some((d) => d.day === e.target.value)) {
      selected = e.target.value
      dailySheet()
    }
  }
  $('#to-calendar').onclick = () => {
    month = [...new Set(days.map((d) => d.day.slice(0, 7)))].indexOf(selected.slice(0, 7))
    page = 1
    paint()
  }
}

let actionFilter = 'all',
  expanded = false
function drawTasks() {
  const allTasks = tasksFor(orders, days[0].day, days[1].day)
  if (!allTasks.length) return
  const host = $('#priorities')
  const groups = { all: 'Все', chat: 'Переписка', money: 'Оплата', shipping: 'Доставка', schedule: 'Сроки' }
  const counts = Object.fromEntries(
    Object.keys(groups).map((k) => [k, allTasks.filter((t) => k === 'all' || t.type === k).length]),
  )
  if (!counts[actionFilter]) actionFilter = 'all'
  const tasks = allTasks.filter((t) => actionFilter === 'all' || t.type === actionFilter)
  host.innerHTML = `<div class="box priorities"><div class="spread"><h3>Требуют внимания</h3><button class="link" id="to-services">Сводка в мессенджер ${icon('right', 15)}</button></div>
 <div class="subtabs">${Object.entries(groups)
   .filter(([k]) => counts[k])
   .map(
     ([k, label]) =>
       `<button data-group="${k}" aria-pressed="${k === actionFilter}">${label} · ${counts[k]}</button>`,
   )
   .join('')}</div>
 ${tasks
   .slice(0, expanded ? undefined : 3)
   .map(
     (t, index) =>
       `<button class="priority" data-task="${index}"><span>№${t.id} · ${t.day === days[0].day ? 'Сегодня' : t.day === days[1].day ? 'Завтра' : dateText(t.day)} ${h(t.time)}</span><b>${t.title}</b><strong>${t.amount ? money(t.amount) : ''}</strong>${icon('right', 17)}</button>`,
   )
   .join('')}
 ${tasks.length > 3 ? `<button class="link" id="more-tasks">${expanded ? 'Свернуть' : 'Показать все · ' + tasks.length}</button>` : ''}</div>`
  $('#to-services').onclick = () => $('[data-tab="8"]').click()
  all('[data-group]').forEach(
    (button) =>
      (button.onclick = () => {
        actionFilter = button.dataset.group
        expanded = false
        drawTasks()
      }),
  )
  if ($('#more-tasks'))
    $('#more-tasks').onclick = () => {
      expanded = !expanded
      drawTasks()
    }
  all('[data-task]').forEach(
    (button) =>
      (button.onclick = () => {
        const task = tasks[+button.dataset.task]
        if (task.where === 'operations')
          operations(
            orders.find((o) => o.id === task.id),
            load,
            order,
          )
        else order(task.id, task.where === 'room')
      }),
  )
}

function inbox() {
  const waiting = reviews.filter((r) => r.state === 'pending').length
  const active = orders.filter(pending)
  view.innerHTML = `<div class="heading"><h2>Заказы</h2><div class="row"><button class="link" id="refresh">Обновить</button><button class="btn" id="manual">${icon('plus', 18)} Добавить заказ</button></div></div>
  <div class="stats">${[
    ['Новые', orders.filter((o) => o.status === 'Новый').length],
    ['На сегодня', active.filter((o) => o.day === days[0].day).length],
    ['На завтра', active.filter((o) => o.day === days[1].day).length],
  ]
    .map(([k, n]) => `<div class="box">${k}<strong>${n}</strong></div>`)
    .join('')}</div>
  ${waiting ? `<p class="box"><a class="link" href="#reviews">Отзывы на проверке · ${waiting} →</a></p>` : ''}
  <div id="priorities"></div>${schedule()}<div class="filter"><input type="search" placeholder="Имя, номер заказа или телефон" id="find"><select id="state">${options(['Все статусы', ...statuses, 'Ответы клиентов', 'Ждут согласования', 'Перенос и отмена'])}</select></div><div id="results"></div>`
  drawTasks()
  $('#manual').onclick = () => addManual(days[0].day)
  $('#refresh').onclick = load
  function results() {
    const q = $('#find').value.trim().toLowerCase().replace(/^№/, '')
    $('#results').innerHTML = list(
      orders.filter(
        (o) =>
          (!$('#state').selectedIndex ||
            o.status === $('#state').value ||
            ($('#state').value === 'Ответы клиентов' && o.needsReply) ||
            ($('#state').value === 'Перенос и отмена' && o.change) ||
            ($('#state').value === 'Ждут согласования' && o.quote?.state === 'waiting')) &&
          [o.name, o.phone, String(o.id)].some((v) => v.toLowerCase().includes(q)),
      ),
    )
  }
  $('#find').oninput = $('#state').onchange = results
  results()
}
function addManual(day) {
  const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  show(`<h2>Добавить заказ</h2><form class="stack">
  <small>Уже согласованный заказ сразу займёт место в календаре.</small>
  <div class="pair"><label>Источник<select name="source">${options(['Авито', 'Телефон', 'Мессенджер', 'Другое'])}</select></label>
  ${input('Дата получения', 'day', day, 'date', `required min="${days[0].day}" max="${days.at(-1).day}"`)}</div>
  <div class="pair">${input('Имя или ник', 'name', '', 'text', 'required maxlength="70"')}${input('Телефон, если есть', 'phone', '', 'tel', 'maxlength="32"')}</div>
  ${input('Время выдачи', 'time', '', 'time')}
  ${area('Что приготовить', 'note', '')}
  ${input('Адрес доставки · для самовывоза оставить пустым', 'address', '', 'text', 'maxlength="250"')}
  ${check('Заказчик согласился на передачу имени, телефона и адреса Яндекс Доставке', 'dispatchConsent', false)}
  ${input('Мест в календаре', 'load', 1, 'number', 'min="1" max="100" required')}
  <small id="free"></small>
  <div class="pair">${input('Сумма, ₽', 'total', 0, 'number', 'min="0" required')}${input('Оплачено, ₽', 'paid', 0, 'number', 'min="0" required')}</div>
  ${submit('Принять заказ')}</form>`)
  const form = $('form', modal)
  function availability() {
    const d = days.find((x) => x.day === form.elements.day.value)
    $('#free').textContent = d
      ? 'Свободно мест на эту дату — ' + Math.max(0, d.limit - d.taken)
      : 'Укажите дату в пределах календаря'
  }
  form.elements.day.onchange = availability
  availability()
  bind(form, (b) => save('manual', { ...b, nonce }))
}
function order(id, openRoom = false) {
  const o = orders.find((o) => o.id === id)
  if (!o) return
  if (openRoom) return manageRoom(o, load, order)
  if (o.change) return decisionPanel(o, load, order, days)
  show(`<h2>Заказ №${id}</h2><form class="stack">
    <button class="btn outline" id="open-room" type="button">${o.needsReply ? '● Ответ клиента' : 'Смета и переписка'}${o.hasReference ? ' · фото' : ''}</button>
    <button class="btn outline" type="button" id="open-ops">Оплата и доставка</button>
    ${o.quote ? `<small>Смета · ${quoteState[o.quote.state]} · ${money(o.quote.total)}. Изменение даты, времени или суммы отзовёт смету.</small>` : ''}
    <div><b>${h(o.name)} · ${h(o.source || 'Сайт')}${o.phone ? ` · <a class="link" href="tel:${o.phone}">${o.phone}</a>` : ''}</b><p>${o.delivery ? 'Доставка · ' + h(o.address) : 'Самовывоз'}</p><small>Создан ${new Date(o.created).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК ${o.demo ? '· Тест' : ''}</small></div>
    ${o.example ? `<div class="line"><strong>${h(o.example.occasion)} · ${h(o.example.title)}</strong><a href="${o.example.image}" target="_blank" rel="noopener"><img class="request-image" src="${o.example.image}" alt="Открыть выбранный пример"></a><small>${h(o.example.description)}</small></div>` : ''}
    ${o.items.map((i) => `<div class="line"><strong>${h(i.name)} × ${i.qty} · ${money(i.cost)}</strong><p>${i.unit === 'кг' ? i.weight + ' кг' : h(i.unit)} ${h(i.filling)}</p><p>${[guestLine(i), messageLine(i), i.text].filter(Boolean).map(h).join('<br>')}</p></div>`).join('')}
    ${o.note ? `<div class="line"><p>${h(o.note)}</p></div>` : ''}
    ${input('Время выдачи, МСК', 'time', o.time, 'time')}
    <label>Статус<select name="status">${options(statuses, o.status)}</select></label>
    <div class="pair">${input('Дата получения', 'day', o.day, 'date', 'required')}${input('Нагрузка', 'load', o.load, 'number', 'min="1" max="100" required')}</div>
    <div class="pair">${input('Сумма, ₽', 'total', o.total, 'number', 'min="0" required')}${input('Оплачено, ₽', 'paid', o.paid, 'number', 'min="0" required')}</div>
    ${costFields(o, book, products)}
    <label>Заметка для себя<textarea name="memo" maxlength="800">${h(o.memo)}</textarea></label>
    ${submit()}</form>`)
  function navigate(action) {
    const changed = Array.from($('form', modal).elements).some((e) =>
      e.tagName === 'SELECT'
        ? e.value !== (e.name === 'recipe' ? String(o.production?.recipe || '') : o.status)
        : e.name && e.defaultValue !== e.value,
    )
    if (!changed || confirm('Продолжить без сохранения изменений?')) action(o, load, order)
  }
  if ($('#consume'))
    $('#consume').onclick = () =>
      navigate(async () => {
        const undo = !!o.consumption
        if (
          !confirm(
            undo
              ? 'Вернуть на склад все списанные ингредиенты? Делайте это только при ошибочном списании.'
              : 'Списать ингредиенты со склада по заказу №' + id + ' и зафиксировать себестоимость?',
          )
        )
          return
        const btn = $('#consume')
        btn.disabled = true
        try {
          await api('kitchen', {
            action: undo ? 'undo' : 'consume',
            version: book.version,
            id,
            orderVersion: o.version || 0,
          })
          await load()
          if (modal.open && $('#consume') === btn) {
            order(id)
            $('details', modal).open = true
          }
          toast(undo ? 'Ингредиенты возвращены' : 'Расход сохранён')
        } catch (e) {
          toast(e.message)
          btn.disabled = false
        }
      })
  $('#open-room').onclick = () => navigate(manageRoom)
  $('#open-ops').onclick = () => navigate(operations)
  bind($('form', modal), (b) => {
    if (
      b.status === 'Отменён' &&
      o.status !== 'Отменён' &&
      o.consumption &&
      !confirm(
        'Заказ отменится, списание продуктов сохранится. Если списали по ошибке, верните продукты отдельно. Продолжить?',
      )
    )
      return
    return save('status', {
      ...b,
      id,
      version: o.version || 0,
      actualCost: Number.isFinite(b.actualCost) ? b.actualCost : null,
      production: b.recipe ? { recipe: +b.recipe, amount: b.amount } : null,
    })
  })
}
document.addEventListener('click', (e) => {
  const plan = e.target.closest('[data-plan]')
  if (plan) {
    selected = plan.dataset.plan
    page = 6
    paint()
  }
  const button = e.target.closest('[data-order]')
  if (button) order(+button.dataset.order)
})
function planner() {
  const d = days.find((x) => x.day === selected)
  month = [...new Set(days.map((d) => d.day.slice(0, 7)))].indexOf(selected.slice(0, 7))
  const dayOrders = orders.filter((o) => o.day === selected && o.status !== 'Отменён')
  const plan = new Map()
  for (const o of dayOrders)
    for (const i of o.items) {
      const key = [i.name, i.filling, messageLine(i), i.unit === 'кг' ? i.weight + ' кг' : i.unit]
        .filter(Boolean)
        .join(' · ')
      plan.set(key, (plan.get(key) || 0) + i.qty)
    }
  view.innerHTML = `<div class="heading"><h2>Календарь</h2><div class="actions"><button class="btn outline" id="open-schedule">${icon('calendar', 18)} График и отпуск</button><button class="btn" data-plan="${selected}">План на ${dateText(selected)}</button></div></div><div class="two"><div class="box">
    <small>Занято / лимит. Обведены дни с особым расписанием.</small>
    ${monthGrid(days, month, true, 1, selected)}
    <small>Заказы с сайта принимаются за ${settings.lead} дн. Штриховка обозначает перерыв.</small>
    <div class="week-summary">${rules.week.map((n, i) => `<div class="${n === 0 ? 'day-off' : ''}"><small>${weekdays[(i + 1) % 7]}</small><b>${n ?? settings.daily}</b></div>`).join('')}</div>
    </div><div class="stack"><form class="stack box"><h3>${dateText(selected, true)}</h3>
    <small>${d.paused ? 'Перерыв · приём закрыт. Чтобы открыть день, измените период в графике.' : d.custom ? 'Действует разовый лимит. По графику — ' + d.base + '.' : 'По графику · ' + (d.base ? 'лимит ' + d.base : 'выходной')}</small>
    ${d.paused ? '' : input('Лимит на день · 0 для выходного', 'limit', d.limit, 'number', 'min="0" max="100" required')}
    <p>Занято ${d.taken}. Для новых заявок доступно ${d.free}. Изменение лимита сохранит уже принятые заказы.</p>
    ${d.paused ? '' : `<div class="actions">${submit()}<button type="button" class="link" id="reset" ${d.custom ? '' : 'hidden'}>Вернуть график</button></div>`}</form>
    <div class="spread"><h3>Что приготовить</h3><button class="link" id="manual">+ Заказ</button></div>${[...plan].map(([k, n]) => '<p>' + h(k) + ' × ' + n + '</p>').join('')}${list(dayOrders)}</div></div>`
  $('#open-schedule').onclick = () =>
    scheduleEditor({ days, daily: settings.daily, rules, save, refresh: load })
  $('#manual').onclick = () => addManual(selected)
  all('[data-month]').forEach(
    (b) =>
      (b.onclick = () => {
        month = +b.dataset.month
        const m = [...new Set(days.map((d) => d.day.slice(0, 7)))][month]
        selected = days.find((d) => d.day.startsWith(m)).day
        planner()
      }),
  )
  all('[data-day]').forEach(
    (b) =>
      (b.onclick = () => {
        selected = b.dataset.day
        planner()
      }),
  )
  if (d.paused) return
  bind($('form'), (b) => save('day', { ...b, day: selected }))
  $('#reset').onclick = () => save('day', { day: selected, limit: null }).catch((e) => toast(e.message))
}
function items() {
  view.innerHTML = `<div class="heading"><h2>Каталог</h2><button class="btn" id="new">Добавить изделие ${icon('plus')}</button></div>
  <div class="list">${products.map((p) => `<button data-product="${p.id}" class="box"><img src="${p.image}" alt=""><div class="info"><b>${h(p.name)}</b><small>${h(p.category)} · ${p.active ? 'В каталоге' : 'Скрыто'}</small></div><strong>${money(p.price)} / ${h(p.unit)}</strong></button>`).join('')}</div>`
  all('[data-product]').forEach(
    (b) => (b.onclick = () => edit(products.find((p) => p.id === +b.dataset.product))),
  )
  $('#new').onclick = () => edit()
}
const file = (label, key, url, optional = false) =>
  `<label>${label}<span class="file"><img alt="" src="${url || '/pony.svg'}"><input type="file" accept="image/*" name="${key}" ${url || optional ? '' : 'required'}></span></label>`
function previews() {
  all('input[type=file]').forEach(
    (i) =>
      (i.onchange = () => {
        if (i.files.length) i.previousElementSibling.src = URL.createObjectURL(i.files[0])
      }),
  )
}
async function photo(f, fallback) {
  if (!f?.size) return fallback
  if (f.size > 25000000) throw Error('Выберите изображение до 25 МБ.')
  const bitmap = await createImageBitmap(f)
  const k = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(k * bitmap.width)
  canvas.height = Math.round(k * bitmap.height)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.88))
  if (!blob) throw Error('Не удалось обработать фото')
  return (await api('photo', blob)).path
}
function edit(p = { unit: 'шт.', load: 1, active: true }) {
  show(`<h2>${p.id ? 'Изменить изделие' : 'Новое изделие'}</h2><form class="stack">
  ${file('Фото', 'image', p.image)}
  ${input('Название', 'name', p.name, 'text', 'required maxlength="70"')}
  ${input('Категория', 'category', p.category, 'text', 'list="cats" required maxlength="32"')}
  <datalist id="cats">${options([...new Set(products.map((p) => p.category))])}</datalist>
  <div class="pair">${input('Цена, ₽', 'price', p.price, 'number', 'required min="1" max="1000000"')}${input('За что', 'unit', p.unit, 'text', 'required maxlength="24"')}</div>
  <small>Укажите «кг» для выбора веса. Для наборов укажите, например, «6 шт.».</small>
  <div id="serving-setting">${input('Порций на 1 кг для расчёта веса', 'portions', portions(p), 'number', 'min="2" max="20" required')}
    <label>Вес на одну загрузку, кг<select name="kgPerBatch"><option value="">Не учитывать вес</option>
    ${Array.from({ length: 20 }, (_, i) => (i + 1) / 2)
      .map(
        (w) =>
          `<option value="${w}" ${w === p.kgPerBatch ? 'selected' : ''}>${String(w).replace('.', ',')} кг</option>`,
      )
      .join('')}</select></label>
    <small>Например, при пороге 2 кг торт на 3 кг займёт вдвое больше мест, чем торт на 2 кг. Цена за кг останется прежней.</small></div>
  ${area('Описание', 'description', p.description, 900)}
  ${input('Начинки через знак |', 'options', p.options, 'text', 'maxlength="300"')}
  ${input('Мест в календаре на одно изделие или набор', 'load', p.load, 'number', 'min="1" max="50" required')}
  ${check('Показывать на сайте', 'active', p.active)}${submit()}</form>`)
  previews()
  const unit = $('[name=unit]', modal)
  const togglePortions = () => ($('#serving-setting').hidden = unit.value.trim() !== 'кг')
  unit.oninput = togglePortions
  togglePortions()
  bind($('form', modal), async (b) =>
    save('product', {
      ...b,
      kgPerBatch: b.unit.trim() === 'кг' && b.kgPerBatch ? Number(b.kgPerBatch) : null,
      id: p.id,
      image: await photo(b.image, p.image),
    }),
  )
}
function album() {
  view.innerHTML = `<div class="heading"><h2>Галерея</h2><button id="new-example" class="btn">Добавить фото ${icon('plus')}</button></div>
  <div class="stack"><p>Загрузите свои фотографии и расставьте их по порядку. Вне деморежима на сайте видны только загруженные вами работы.</p>
  <div class="list">${examples.map((g) => `<button class="box" data-example="${g.id}"><img src="${g.image}" alt=""><div class="info"><b>${h(g.title)}</b><small>${h(g.occasion)} · ${!g.active ? 'Скрыто' : g.image.startsWith('/images/') ? 'Только для демонстрации' : 'В галерее'}</small></div><strong>№ ${g.position}</strong></button>`).join('')}</div></div>`
  $('#new-example').onclick = () => editExample({ active: true, position: examples.length + 1 })
  all('[data-example]').forEach(
    (b) => (b.onclick = () => editExample(examples.find((g) => g.id === +b.dataset.example))),
  )
}
function editExample(g) {
  show(`<h2>${g.id ? 'Изменить пример' : 'Новый пример'}</h2><form class="stack">
  ${file('Фото', 'image', g.image)}
  ${input('Повод', 'occasion', g.occasion, 'text', 'required maxlength="42"')}
  ${input('Название', 'title', g.title, 'text', 'required maxlength="60"')}
  ${area('Описание', 'description', g.description, 350)}
  ${input('Порядок показа', 'position', g.position, 'number', 'min="1" max="999" required')}
  ${check('Показывать на сайте', 'active', g.active)}
  ${submit()}</form>`)
  previews()
  bind($('form', modal), async (b) =>
    save('example', { ...b, id: g.id, image: await photo(b.image, g.image) }),
  )
}
function customers() {
  const clients = new Map()
  for (const o of orders) {
    if (!o.phone) continue
    if (!clients.has(o.phone)) clients.set(o.phone, [])
    clients.get(o.phone).push(o)
  }
  view.innerHTML =
    '<h2>Клиенты</h2><div class="stack">' +
    ([...clients.values()]
      .map(
        (arr) =>
          `<details class="box"><summary>${h(arr[0].name)} · ${arr[0].phone} · Заявок — ${arr.length}</summary>${list(arr)}</details>`,
      )
      .join('') || '<p>История появится после первой заявки с телефоном.</p>') +
    '</div>'
}
function setup() {
  const s = settings
  const combinations = products
    .filter((p) => p.unit === 'кг')
    .flatMap((p) =>
      p.options
        .split('|')
        .filter(Boolean)
        .map((filling) => ({
          id: p.id,
          filling,
          label: p.name + ' · ' + filling + (p.active ? '' : ' (скрыто)'),
        })),
    )
  const sliceFields = [0, 1, 2]
    .map((i) => {
      const chosen = s.slices[i] || {}
      return `<div class="stack slice-setting">
      <label>Начинка ${i + 1}<select name="flavor${i}"><option value="">Не показывать</option>
      ${combinations.map((opt, n) => `<option value="${n}" ${opt.id === chosen.id && opt.filling === chosen.filling ? 'selected' : ''}>${h(opt.label)}</option>`).join('')}</select></label>
      ${file('Фото в разрезе', 'cut' + i, chosen.image, true)}
      ${input('Описание вкуса', 'taste' + i, chosen.note, 'text', 'maxlength="160"')}
    </div>`
    })
    .join('')
  view.innerHTML = `<h2>Настройки</h2><form class="stack box settings">
  ${input('Название', 'brand', s.brand, 'text', 'required maxlength="35"')}
  ${input('Телефон на сайте', 'phone', s.phone, 'tel')}
  ${input('Ссылка на Telegram, MAX или ВКонтакте', 'social', s.social, 'url')}
  <div class="pair">${input('Мест в день', 'daily', s.daily, 'number', 'min="1" max="100" required')}${input('Дней на подготовку', 'lead', s.lead, 'number', 'min="0" max="90" required')}</div>
  ${area('Вступление', 'intro', s.intro, 180)}${area('Обо мне', 'about', s.about, 950)}${area('Получение заказов', 'delivery', s.delivery, 500)}
  <details class="stack"><summary>Отзывы на главной</summary>
  <div class="stack"><small>Вставьте короткие цитаты из пятизвёздочных отзывов. Очистите текст цитаты, чтобы скрыть её.</small>
  ${input('Рейтинг и источник', 'rating', s.rating, 'text', 'maxlength="160"')}
  ${s.reviews.map((r, i) => `<label>Отзыв ${i + 1}<textarea name="quote${i}" maxlength="450">${h(r.text)}</textarea></label>${input('Подпись', 'author' + i, r.author, 'text', 'maxlength="80"')}`).join('')}</div></details>
  <details><summary>Начинки на главной</summary><div class="stack">
  <small>Выберите до трёх начинок из каталога. Подойдут квадратные фотографии срезов. Для каждой позиции нужны фото и начинка. Встроенные иллюстрации видны только в деморежиме.</small>
  ${sliceFields}</div></details>
  ${file('Фото в разделе «Об Анне»', 'portrait', s.portrait, true)}
  ${s.portrait ? check('Убрать это фото', 'noPortrait', false) : ''}
  <h3>Фотографии на главной</h3><small>Снимок по центру. Выберите изделие, которое будет открываться при нажатии на фото. Загруженное фото появится в овальной рамке.</small>
  ${s.hero.map((url, i) => file('Фото ' + (i + 1), 'hero' + i, url) + `<label>Изделие под фото ${i + 1}<select name="featured${i}"><option value="0">Обсудить с Анной</option>${products.map((p) => `<option value="${p.id}" ${p.id === s.featured[i] ? 'selected' : ''}>${h(p.name)}${p.active ? '' : ' (скрыто)'}</option>`).join('')}</select></label>`).join('')}
  ${check('Деморежим · помечать тестовые заявки и отключить уведомления', 'demo', s.demo)}
  ${submit()}<button type="button" class="btn outline" id="backup">Сделать копию базы на сервере</button><small id="result"></small></form>`
  previews()
  bind($('form'), async (b) => {
    const hero = await Promise.all(s.hero.map((url, i) => photo(b['hero' + i], url)))
    const reviews = s.reviews.map((r, i) => ({ text: b['quote' + i], author: b['author' + i] }))
    const portrait = b.noPortrait ? '' : await photo(b.portrait, s.portrait)
    const slices = []
    for (let i = 0; i < 3; i++) {
      const opt = combinations[b['flavor' + i]]
      if (!opt) continue
      const image = await photo(b['cut' + i], s.slices[i]?.image)
      if (!image) throw Error('Добавьте фото начинки «' + opt.filling + '»')
      slices.push({ id: opt.id, filling: opt.filling, note: b['taste' + i], image })
    }
    await save('settings', {
      ...b,
      hero,
      reviews,
      slices,
      portrait,
      featured: hero.map((_, i) => Number(b['featured' + i])),
    })
  })
  $('#backup').onclick = async () => {
    try {
      $('#result').textContent = 'Копия сохранена · ' + (await api('backup', {})).file
    } catch (e) {
      $('#result').textContent = e.message
    }
  }
}
load()
