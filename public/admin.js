import { portions, guestLine, messageLine } from './cake.js'
import { $, all, h, api, money, dateText, icon, show, toast, monthGrid } from './ui.js'
const view = $('section'),
  modal = $('dialog')
const tabs = ['Заказы', 'Календарь', 'Каталог', 'Клиенты', 'Настройки', 'Галерея']
const statuses = ['Новый', 'Подтверждён', 'Готовится', 'Готов', 'Выдан', 'Отменён']
const options = (list, v) => list.map((s) => `<option ${v === s ? 'selected' : ''}>${h(s)}</option>`).join('')
let page = 0,
  orders = [],
  settings = {},
  products = [],
  examples = [],
  days = [],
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
  view.innerHTML = `<form id="login" class="box login stack"><h2>Панель пекарни</h2>${input('Пароль', 'password', '', 'password', 'required autocomplete="current-password"')}${submit('Войти')}</form>`
  bind($('#login'), async (b) => {
    await api('login', b)
    await load()
  })
}
async function load() {
  try {
    ;({ orders, settings, products, days, examples } = await api('admin'))
    if (!days.some((d) => d.day === selected)) selected = days[0].day
    $('#exit').hidden = false
    $('nav').innerHTML = tabs.map((s, i) => `<button data-tab="${i}">${s}</button>`).join('')
    all('[data-tab]').forEach(
      (x) =>
        (x.onclick = () => {
          page = +x.dataset.tab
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
function paint() {
  all('[data-tab]').forEach((el, i) => el.classList.toggle('selected', page === i))
  ;[inbox, planner, items, customers, setup, album][page]()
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
        ) => `<button class="box" data-order="${o.id}"><div class="info"><small>№${o.id} · ${dateText(o.day, true)} · ${h(o.source || 'Сайт')} ${o.demo ? '· Тест' : ''}</small><b>${h(o.name)}</b><small>${h(lines(o))}</small></div>
  <span class="state">${o.status}</span><div><strong>${o.total ? money(o.total) : 'По запросу'}</strong><small>Внесено ${money(o.paid)}</small></div></button>`,
      )
      .join('') || '<p class="box">Заявок пока нет.</p>') +
    '</div>'
  )
}
function inbox() {
  const active = orders.filter((o) => !['Выдан', 'Отменён'].includes(o.status))
  view.innerHTML = `<div class="heading"><h2>Заказы</h2><div class="row"><button class="link" id="refresh">Обновить</button><button class="btn" id="manual">${icon('plus', 18)} Добавить заказ</button></div></div>
  <div class="stats">${[
    ['Новые', orders.filter((o) => o.status === 'Новый').length],
    ['На сегодня', active.filter((o) => o.day === days[0].day).length],
    ['На завтра', active.filter((o) => o.day === days[1].day).length],
  ]
    .map(([k, n]) => `<div class="box">${k}<strong>${n}</strong></div>`)
    .join('')}</div>
  <div class="filter"><input type="search" placeholder="Имя, номер заказа или телефон" id="find"><select id="state">${options(['Все статусы', ...statuses])}</select></div><div id="results"></div>`
  $('#manual').onclick = () => addManual(days[0].day)
  $('#refresh').onclick = load
  function results() {
    const q = $('#find').value.trim().toLowerCase().replace(/^№/, '')
    $('#results').innerHTML = list(
      orders.filter(
        (o) =>
          (!$('#state').selectedIndex || o.status === $('#state').value) &&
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
  ${area('Что приготовить и к какому времени', 'note', '')}
  ${input('Адрес доставки · для самовывоза оставить пустым', 'address', '', 'text', 'maxlength="250"')}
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
function order(id) {
  const o = orders.find((o) => o.id === id)
  show(`<h2>Заказ №${id}</h2><form class="stack">
    <div><b>${h(o.name)} · ${h(o.source || 'Сайт')}${o.phone ? ` · <a class="link" href="tel:${o.phone}">${o.phone}</a>` : ''}</b><p>${o.delivery ? 'Доставка · ' + h(o.address) : 'Самовывоз'}</p><small>Создан ${new Date(o.created).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК ${o.demo ? '· Тест' : ''}</small></div>
    ${o.example ? `<div class="line"><strong>${h(o.example.occasion)} · ${h(o.example.title)}</strong><a href="${o.example.image}" target="_blank" rel="noopener"><img class="request-image" src="${o.example.image}" alt="Открыть выбранный пример"></a><small>${h(o.example.description)}</small></div>` : ''}
    ${o.items.map((i) => `<div class="line"><strong>${h(i.name)} × ${i.qty} · ${money(i.cost)}</strong><p>${i.unit === 'кг' ? i.weight + ' кг' : h(i.unit)} ${h(i.filling)}</p><p>${[guestLine(i), messageLine(i), i.text].filter(Boolean).map(h).join('<br>')}</p></div>`).join('')}
    <div class="line">${o.custom ? [o.example?.title, o.note].filter(Boolean).join(' · ') : ''}<p>${h(o.note)}</p></div>
    <label>Статус<select name="status">${options(statuses, o.status)}</select></label>
    <div class="pair">${input('Дата получения', 'day', o.day, 'date', 'required')}${input('Нагрузка', 'load', o.load, 'number', 'min="1" max="100" required')}</div>
    <div class="pair">${input('Сумма, ₽', 'total', o.total, 'number', 'min="0" required')}${input('Оплачено, ₽', 'paid', o.paid, 'number', 'min="0" required')}</div>
    <label>Заметка для себя<textarea name="memo" maxlength="800">${h(o.memo)}</textarea></label>
    ${submit()}</form>`)
  bind($('form', modal), (b) => save('status', { ...b, id }))
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-order]')
  if (button) order(+button.dataset.order)
})
function planner() {
  const d = days.find((x) => x.day === selected)
  const dayOrders = orders.filter((o) => o.day === selected && o.status !== 'Отменён')
  const plan = new Map()
  for (const o of dayOrders)
    for (const i of o.items) {
      const key = [i.name, i.filling, messageLine(i), i.unit === 'кг' ? i.weight + ' кг' : i.unit]
        .filter(Boolean)
        .join(' · ')
      plan.set(key, (plan.get(key) || 0) + i.qty)
    }
  view.innerHTML = `<h2>Календарь</h2><div class="two"><div class="box">
    <small>Занято / лимит. Обведены дни с особым расписанием.</small>
    ${monthGrid(days, month, true, 1, selected)}
    <small>Обычно ${settings.daily} мест в день. Заказы принимаются за ${settings.lead} дн. Эти параметры можно изменить в настройках.</small>
    </div><div class="stack"><form class="stack box"><h3>${dateText(selected, true)}</h3>
    ${input('Лимит на день · 0 для выходного', 'limit', d.limit, 'number', 'min="0" max="100" required')}
    <p>Занято ${d.taken}. Для новых заявок доступно ${d.free}. Изменение лимита сохранит уже принятые заказы.</p>
    <div class="actions">${submit()}<button type="button" class="link" id="reset">По умолчанию</button></div></form>
    <div class="spread"><h3>Что приготовить</h3><button class="link" id="manual">+ Заказ</button></div>${[...plan].map(([k, n]) => '<p>' + h(k) + ' × ' + n + '</p>').join('')}${list(dayOrders)}</div></div>`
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
const file = (label, key, url) =>
  `<label>${label}<span class="file"><img alt="" src="${url || '/pony.svg'}"><input type="file" accept="image/*" name="${key}" ${url ? '' : 'required'}></span></label>`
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
  <div id="serving-setting">${input('Порций на 1 кг для расчёта веса', 'portions', portions(p), 'number', 'min="2" max="20" required')}</div>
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
    save('product', { ...b, id: p.id, image: await photo(b.image, p.image) }),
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
  <h3>Фотографии на главной</h3><small>Для широкого экрана подойдут фото 2,45 к 1 со светлым фоном слева и блюдом справа.</small>
  ${s.hero.map((url, i) => file(['Выпечка', 'Каравай', 'Фуршет'][i], 'hero' + i, url)).join('')}
  ${check('Деморежим · помечать тестовые заявки и отключить уведомления', 'demo', s.demo)}
  ${submit()}<button type="button" class="btn outline" id="backup">Сделать копию базы на сервере</button><small id="result"></small></form>`
  previews()
  bind($('form'), async (b) => {
    const hero = await Promise.all(s.hero.map((url, i) => photo(b['hero' + i], url)))
    const reviews = s.reviews.map((r, i) => ({ text: b['quote' + i], author: b['author' + i] }))
    await save('settings', { ...b, hero, reviews })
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
