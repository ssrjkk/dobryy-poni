import { workload } from './capacity.js'
import { itemDates } from './item-dates.js'
import { fitWordmark, samples, cakePhoto, dateStrip, orderSlip, postcard } from './atelier.js'
import { sendOrder, waiting, recoverOrder, clearPending, secret } from './submission.js'
import { preparePhoto, photoData, picker, resetPhoto, remember, links } from './reference.js'
import { menuPlans } from './menu-plans.js'
import { packSize, partyMenu, cheaper } from './party.js'
import { inks, portions, suggestedWeight, guestLine, messageLine } from './cake.js'
import { $, all, h, api, money, dateText, icon, show, toast, monthGrid } from './ui.js'

const dialog = $('dialog')
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('pony-' + key)) ?? fallback
  } catch {
    return fallback
  }
}
let cart = read('cart', []),
  saved = read('saved', []),
  day = read('day', ''),
  nonce = read('nonce', '')
let products = [],
  days = [],
  settings,
  filter = '',
  slide = 0,
  draft = {}
const product = (id) => products.find((p) => p.id === id)
const loadFor = (list) => list.reduce((n, i) => n + workload(product(i.id), i), 0) || 1
const load = () => loadFor(cart)
const cost = (i) => Math.round(i.price * i.weight) * i.qty
const total = () => cart.reduce((n, i) => n + cost(i), 0)
const available = () => days.find((d) => d.day === day)?.free >= load()
const privacy =
  'Имя, телефон, состав заказа, переписка, прикреплённое фото и адрес доставки сохраняются для обработки заявки и связи с вами. Варианты меню, корзина, дата и избранное хранятся в этом браузере. В демонстрационной версии используйте только вымышленные данные.'
function save() {
  if (!available()) day = ''
  if (!nonce) nonce = secret()
  try {
    const store = read('nonce', '')
    // Устаревшая вкладка не перезапишет новую корзину.
    for (const [k, v] of Object.entries(store && store !== nonce ? { saved } : { cart, saved, day, nonce }))
      localStorage.setItem('pony-' + k, JSON.stringify(v))
  } catch {}
  $('#bag b').textContent = cart.reduce((n, i) => n + i.qty, 0)
  $('#quick-total').textContent = 'Корзина · ' + money(total())
  $('#quick-bag').hidden = !cart.length
  $('#saved b').hidden = !saved.length
  $('#saved b').textContent = saved.length
  $('#date-label').textContent = day ? dateText(day) : 'Свободные даты'
}
function selectSlide(n) {
  slide = (n + 3) % 3
  const p = product(settings.featured[slide])
  const title = p?.name || ['Торт на заказ', 'Свадебный каравай', 'Фуршет'][slide]
  const image = settings.hero[slide]
  const custom = !image.startsWith('/images/stage')
  document.body.dataset.scene = custom ? 'custom' : slide
  all('.scene img').forEach((img, i) => img.classList.toggle('on', i === slide))
  all('.samples button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === slide)))
  $('#current').textContent = '0' + (slide + 1)
  $('#featured-title').textContent = title
  $('#featured-title').classList.toggle('long', title.length > 20)
  $('#featured-price').textContent = p ? money(p.price) + ' / ' + p.unit : 'Обсудить заказ'
  $('#showpiece').setAttribute('aria-label', 'Выбрать · ' + title)
  $('#showpiece').onclick = $('#pick-label').onclick = () => (p ? detail(p) : checkout(true))
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('#featured-title').animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 420 },
    )
    $('.curl path').animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: 680,
      easing: 'ease-in-out',
    })
  }
}
function render() {
  const categories = ['', ...new Set(products.map((p) => p.category))]
  $('.filters').innerHTML = categories
    .map((c) => `<button data-filter="${h(c)}" aria-pressed="${filter === c}">${h(c || 'Всё меню')}</button>`)
    .join('')
  displayItems()
}
function displayItems() {
  const picks = settings.featured.map(product).filter(Boolean)
  const visible = filter
    ? products.filter((p) => p.category === filter)
    : [...new Set([...picks, ...products])]
  const remaining = filter ? [] : visible.slice(6)
  $('#items').innerHTML =
    (filter ? visible : visible.slice(0, 6)).map(card).join('') || '<p>Каталог обновляется.</p>'
  const more = $('#more')
  more.hidden = !remaining.length
  more.innerHTML = 'Показать ещё · ' + remaining.length + icon('down', 18)
  more.onclick = () => {
    $('#items').insertAdjacentHTML('beforeend', remaining.map(card).join(''))
    more.hidden = true
    all('#items .card-main')[6]?.focus({ preventScroll: true })
  }
}
function card(p, i) {
  return `<article class="card" style="--n:${i}"><button class="card-main" data-item="${p.id}"><span class="pic"><img src="${p.image}" alt="" loading="${i > 3 ? 'lazy' : 'eager'}"></span>
    <h3>${h(p.name)}</h3><span class="spread"><b>${money(p.price)} <small>/ ${h(p.unit)}</small></b><span class="round">${icon('plus', 18)}</span></span></button>
    <button class="round fav" aria-label="В избранное — ${h(p.name)}" aria-pressed="${saved.includes(p.id)}" data-fav="${p.id}">${icon('heart', 21)}</button></article>`
}
function favorites() {
  const list = products.filter((p) => saved.includes(p.id))
  show(
    `<h2>Избранное</h2>${list.length ? '<div class="pair">' + list.map(card).join('') + '</div>' : empty('heart', 'Отмечайте сердечком то, что хочется попробовать.')}`,
  )
}
function empty(symbol, msg) {
  return `<div class="empty">${icon(symbol, 48)}<p>${msg}</p></div><a class="btn full" data-go href="#catalog">Перейти в каталог</a>`
}
function stepper(n, index = '') {
  return `<div class="stepper"><button type="button" class="round" data-change="-1" data-index="${index}" aria-label="Уменьшить" ${n <= 1 ? 'disabled' : ''}>${icon('minus', 17)}</button><span>${n}</span>
    <button type="button" class="round" data-change="1" data-index="${index}" aria-label="Увеличить" ${n >= 50 ? 'disabled' : ''}>${icon('plus', 17)}</button></div>`
}
function cakeControls(p, current) {
  const count = portions(p)
  const initialInk = Object.hasOwn(inks, current.ink) ? current.ink : 'Вишня'
  return `<div class="cake-count">
  <div class="cake-fields"><label>Число гостей<input name="guests" type="number" min="1" max="${count * 10}" inputmode="numeric" placeholder="Например, 12" value="${h(current.guests || '')}"></label>
  <label>Вес торта<select name="weight">${Array.from({ length: 19 }, (_, i) => 1 + i * 0.5)
    .map(
      (w) =>
        `<option value="${w}" ${w === (current.weight || 1) ? 'selected' : ''}>${String(w).replace('.', ',')} кг</option>`,
    )
    .join('')}</select></label></div>
  <small id="portions" aria-live="polite"></small></div>
  <details class="lettering" ${current.inscription ? 'open' : ''}>
  <summary>Надпись на торте ${icon('down', 17)}</summary>
  <div class="stack">
  <label>Текст надписи<input name="inscription" maxlength="40" value="${h(current.inscription)}" placeholder="С днём рождения!"></label>
  <div class="ink-row" role="group" aria-label="Цвет надписи">${Object.entries(inks)
    .map(
      ([name, hex]) =>
        `<label class="ink" title="${name}" style="--ink-color:${hex}"><input type="radio" name="ink" aria-label="${name}" value="${name}" ${name === initialInk ? 'checked' : ''}><span></span></label>`,
    )
    .join('')}<small id="ink-name"></small></div>
  <div class="plaque"><span id="preview-text"></span></div>
  <small>Эскиз надписи. Оформление и возможную доплату согласуем с Анной.</small></div>
  </details>`
}
function attachCake(form, p, refresh) {
  const { guests, weight, inscription, ink } = form.elements
  function report() {
    const n = Math.floor(Number(weight.value) * portions(p))
    $('#portions').textContent = guests.validity.valid
      ? 'Порций на торт — ' + n + ', примерно по ' + Math.round(1000 / portions(p)) + ' г.'
      : 'От 1 до ' + portions(p) * 10 + ' гостей на торт. Для большего числа выберите несколько тортов.'
    $('#portions').classList.toggle('error', !guests.validity.valid)
  }
  guests.oninput = () => {
    if (guests.value && guests.validity.valid) weight.value = suggestedWeight(guests.valueAsNumber, p)
    report()
    refresh()
  }
  weight.onchange = () => {
    if (guests.value && Number(weight.value) < suggestedWeight(guests.valueAsNumber, p)) guests.value = ''
    report()
  }
  function draw() {
    const preview = $('#preview-text')
    preview.textContent = inscription.value.trim() || 'С днём рождения!'
    preview.style.color = inks[ink.value]
    preview.classList.toggle('sample', !inscription.value.trim())
    $('#ink-name').textContent = ink.value
  }
  inscription.oninput = draw
  all('[name=ink]', form).forEach((input) => (input.onchange = draw))
  report()
  draw()
}
function shareProduct(p) {
  const button = $('#share')
  const url = new URL('/?item=' + p.id, location.origin).href
  button.onclick = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: p.name, url })
        return
      }
      await navigator.clipboard.writeText(url)
      button.textContent = 'Ссылка скопирована'
    } catch (error) {
      if (error.name === 'AbortError') return
      const link = $('#copy-link')
      link.value = url
      link.hidden = false
      link.select()
    }
  }
}
async function syncCalendar(active) {
  const fresh = await api('shop', undefined, 8000)
  if (active && !active.isConnected) return
  days = fresh.days
  for (const latest of fresh.products) {
    const current = product(latest.id)
    if (current) Object.assign(current, { load: latest.load, kgPerBatch: latest.kgPerBatch })
  }
}
function detail(p, index = -1, filling = '') {
  const current = cart[index] || { filling },
    weight = p.unit === 'кг'
  let qty = current.qty || 1
  show(
    `<div class="detail"><div class="dessert-photo"><img src="${p.image}" alt="${h(p.name)}" class="whole-cake"></div><form id="product" class="stack">
  <div><h2>${h(p.name)}</h2><p>${h(p.description)}</p></div>
  <div class="spread unit-price"><strong>${money(p.price)} / ${h(p.unit)}</strong><button class="link row" id="share" type="button">${icon('share', 17)} Поделиться</button></div>
  <input id="copy-link" hidden readonly aria-label="Ссылка на изделие">
  ${
    p.options
      ? '<label>Начинка<select name="filling">' +
        p.options
          .split('|')
          .map((v) => '<option ' + (v === current.filling ? 'selected' : '') + '>' + h(v) + '</option>')
          .join('') +
        '</select></label>'
      : ''
  }
  ${weight ? cakeControls(p, current) : ''}
  <label>Пожелания<input name="text" maxlength="150" value="${h(current.text)}" placeholder="${weight ? 'Например, декор в пастельных тонах' : 'Например, к какому событию'}"></label>
  <div class="item-dates"></div>
  <div class="buy"><div id="quantity" role="group" aria-label="Количество"></div><button class="btn" aria-live="polite" id="add"></button></div></form></div>`,
    'product',
  )
  const form = $('#product')
  const value = () => ({
    id: p.id,
    name: p.name,
    price: p.price,
    unit: p.unit,
    qty,
    weight: Number(form.elements.weight?.value || 1),
    filling: form.elements.filling?.value || '',
    text: form.elements.text.value,
    guests: Number(form.elements.guests?.value || 0),
    inscription: form.elements.inscription?.value.trim() || '',
    ink: form.elements.inscription?.value.trim() ? form.elements.ink.value : '',
  })
  const proposed = () => [...cart.filter((_, k) => k !== index), value()]
  const dates = itemDates(
    $('.item-dates'),
    day,
    () => days,
    () => loadFor(proposed()),
    () => syncCalendar(form),
  )
  function refresh() {
    dates.update()
    $('#quantity').innerHTML = stepper(qty)
    $('#add').textContent = (index < 0 ? 'В корзину' : 'Сохранить') + ' · ' + money(cost(value()))
  }
  $('#quantity').onclick = (e) => {
    const button = e.target.closest('[data-change]')
    if (button) {
      qty += Number(button.dataset.change)
      refresh()
    }
  }
  shareProduct(p)
  cakePhoto(p, settings.slices, form, filling)
  if (weight) attachCake(form, p, refresh)
  form.onchange = refresh
  refresh()
  form.onsubmit = (e) => {
    e.preventDefault()
    if (index < 0 && cart.length >= 40)
      return basket('В корзине уже 40 позиций. Измените количество в нужной строке.')
    if (index >= 0) cart[index] = value()
    else cart.push(value())
    day = dates.choice()
    const was = day
    save()
    basket(was && !day ? 'Выбранная дата уже не подходит для такого объёма. Выберите другую.' : '')
  }
}
function tasting() {
  const slices = settings.slices
  if (!slices.length) return
  $('#inside').hidden = $('nav a[href="#inside"]').hidden = false
  const holder = $('#slice')
  let selected = 0
  holder.innerHTML = slices
    .map(
      (s) =>
        `<img loading="lazy" src="${s.image}" alt="${h(s.filling)}" class="${s.image.startsWith('/photo/') ? 'real-slice' : ''}">`,
    )
    .join('')
  holder.disabled = slices.length === 1
  $('#tastes').innerHTML = slices
    .map(
      (s, i) => `<button type="button" data-taste="${i}"><span class="caption">0${i + 1}</span>
    <span>${h(s.filling)}</span><i aria-hidden="true">${icon('right', 18)}</i>
    <small>${h(s.note)}</small></button>`,
    )
    .join('')
  const options = all('[data-taste]')
  function choose(index) {
    selected = index
    const s = slices[selected]
    const cake = product(s.id)
    $('#taste-name').textContent = 'Торт «' + cake.name + '»'
    options.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
    all('#slice img').forEach((img, i) => {
      img.classList.toggle('chosen', index === i)
      img.setAttribute('aria-hidden', String(index !== i))
    })
    $('#taste-order').onclick = () => detail(cake, -1, s.filling)
  }
  options.forEach((button, index) => (button.onclick = () => choose(index)))
  holder.onclick = () => choose((selected + 1) % slices.length)
  choose(0)
}
function entrance() {
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target
        observer.unobserve(el)
        el.animate(
          [
            { opacity: 0.55, translate: '0 26px' },
            { opacity: 1, translate: '0 0' },
          ],
          { duration: 725, easing: 'cubic-bezier(.15,.55,.18,1)' },
        )
      }
    },
    { rootMargin: '0px 0px -3% 0px' },
  )
  all(
    '.cat-head,.table-prompt,.taste-display,.album-panel,.story-pic,.story .caption,.steps article,.footer-runner',
  ).forEach((el) => observer.observe(el))
}

function planner() {
  const cakes = products.filter((p) => p.unit === 'кг')
  const snacks = products.filter((p) => packSize(p) > 0 && /фуршет|закуск/i.test(p.category))
  const loaves = products.filter((p) => p.unit !== 'кг' && /каравай|караваи/i.test(p.category))
  const desserts = products.filter((p) => packSize(p) > 0 && /десерт/i.test(p.category))
  const options = (list, id) =>
    list.map((p) => `<option value="${p.id}" ${p.id === id ? 'selected' : ''}>${h(p.name)}</option>`).join('')
  if (!cakes.length && !snacks.length && !loaves.length && !desserts.length) return checkout(true)
  show(
    `<div class="party-form">
  <form class="stack" id="plan"><h2>Собрать меню</h2>
  <small id="plan-notice" role="status"></small><div class="occasions" role="group" aria-label="Повод">
    ${['Свой вариант', 'Свадьба', 'День рождения', 'Фуршет'].map((name, i) => `<button type="button" aria-pressed="${!i}" data-event="${i}">${name}</button>`).join('')}
  </div>
  <div class="people-line"><label for="people">Сколько гостей?</label>
   <div class="stepper"><button class="round" type="button" aria-label="На одного меньше" id="fewer">${icon('minus')}</button>
   <input id="people" type="number" min="1" max="100" step="1" name="people" value="12" inputmode="numeric" required>
   <button class="round" type="button" aria-label="Ещё один гость" id="extra">${icon('plus')}</button></div>
  </div>
  <label ${cakes.length ? '' : 'hidden'}>Торт<select name="cake"><option value="">Без торта</option>${options(cakes, cakes.find((c) => c.id === settings.featured[0])?.id || cakes[0]?.id)}</select></label>
  <label id="flavour">Начинка<select name="filling"></select></label>
  <label ${snacks.length ? '' : 'hidden'}>Закуски<select name="snack"><option value="">Без закусок</option>${options(snacks, snacks[0]?.id)}</select></label>
  <label id="pieces">Закусок на гостя<select name="count"><option value="1">По одной</option><option value="2" selected>По две</option><option value="3">По три</option><option value="4">По четыре</option></select></label>
  <div class="pair" ${loaves.length || desserts.length ? '' : 'hidden'}>
   <label ${loaves.length ? '' : 'hidden'}>Каравай<select name="loaf"><option value="">Без каравая</option>${options(loaves)}</select></label>
   <label ${desserts.length ? '' : 'hidden'}>Десерт на гостя<select name="dessert"><option value="">Без десерта</option>${options(desserts)}</select></label>
  </div>
  <div class="pair"><label>Бюджет, ₽<input type="number" name="budget" min="1" max="10000000" placeholder="По желанию" inputmode="numeric"></label>
  <label>Дата получения<input type="date" name="occasionDate" min="${days[0].day}" max="${days.at(-1).day}" value="${day}"></label></div>
  <small>По порции торта или десерта на каждого. Наборы округляем вверх.</small>
  </form>
  <button class="mobile-estimate" type="button" id="see-estimate"></button><div class="bill"><img src="/images/runner.webp" width="100" alt="">
  <div class="caption">К вашему столу</div>
  <div id="estimate" aria-live="polite"></div>
  <button type="submit" form="plan" id="plan-add" class="btn full">Добавить в корзину ${icon('right', 18)}</button>
  <div id="menu-tools"><button type="button" class="link" id="save-plan">Сохранить вариант</button>
<button type="button" class="link" id="compare" aria-controls="plan-shelf" hidden></button>
<button type="button" class="link" id="share-plan">${icon('share', 16)} Ссылка на меню</button>
<button class="link" type="button" id="menu-copy">Скопировать меню</button></div>
<small>По ссылке видны только блюда, повод и число гостей.</small><textarea aria-label="Меню" readonly id="menu-text" hidden></textarea>
  <button id="enquire" type="button" class="link">Обсудить с Анной</button></div></div><section id="plan-shelf" hidden></section>`,
    'meal',
  )
  const form = $('#plan'),
    f = form.elements
  $('#see-estimate').onclick = () => $('.bill').scrollIntoView({ block: 'end' })
  let redrawPlans
  let items = [],
    occasion = '',
    copy = '',
    note = ''
  all('[data-event]').forEach(
    (button) =>
      (button.onclick = () => {
        const mode = +button.dataset.event
        all('[data-event]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)))
        occasion = mode ? button.textContent : ''
        f.cake.value =
          mode === 3 && snacks.length
            ? ''
            : cakes.find((c) => c.id === settings.featured[0])?.id || cakes[0]?.id || ''
        f.snack.value = mode === 2 && cakes.length ? '' : snacks[0]?.id || ''
        f.loaf.value = mode === 1 ? loaves[0]?.id || '' : ''
        f.dessert.value = mode === 2 ? desserts[0]?.id || '' : ''
        f.count.value = mode === 3 ? '3' : '2'
        update()
      }),
  )
  $('#menu-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(copy)
      $('#menu-copy').textContent = 'Меню скопировано'
    } catch {
      const box = $('#menu-text')
      box.value = copy
      box.hidden = false
      box.select()
    }
  }
  function update() {
    $('#plan-notice').textContent = ''
    $('#menu-copy').textContent = 'Скопировать меню'
    $('#menu-copy').disabled = true
    $('#menu-text').hidden = true
    const cake = product(Number(f.cake.value)),
      snack = product(Number(f.snack.value))
    $('#fewer').disabled = f.people.valueAsNumber <= 1
    $('#extra').disabled = f.people.valueAsNumber >= 100
    $('#pieces').hidden = !snack
    $('#flavour').hidden = !cake?.options
    if (f.filling.dataset.cake !== f.cake.value) {
      f.filling.dataset.cake = f.cake.value
      f.filling.innerHTML = (cake?.options || '')
        .split('|')
        .map((v) => '<option>' + h(v) + '</option>')
        .join('')
    }
    try {
      const people = f.people.valueAsNumber,
        loaf = product(+f.loaf.value),
        dessert = product(+f.dessert.value)
      const date = f.occasionDate.value,
        budget = Number(f.budget.value)
      items = partyMenu(people, cake, snack, +f.count.value, f.filling.value, loaf, dessert)
      const sum = items.reduce((n, i) => n + cost(i), 0)
      $('#see-estimate').innerHTML = 'К расчёту · ' + money(sum) + icon('down', 17)
      if (cart.length + items.length > 40) throw Error('В корзине может быть до 40 разных позиций.')
      const need = loadFor([...cart, ...items])
      const earliest = days.find((d) => d.free >= need)
      const slot = days.find((d) => d.day === date)
      const possible = date ? slot?.free >= need : !!earliest
      const message =
        possible && date
          ? 'На ' + dateText(date) + ' хватает мест.'
          : earliest
            ? (date ? 'На выбранную дату мест не хватает. ' : '') +
              'Ближайшая дата с учётом корзины — ' +
              dateText(earliest.day) +
              '.'
            : 'В календаре нет места для всего меню. Уменьшите заказ или обсудите его с Анной.'
      let suggestion = '',
        best
      if (budget > 0) {
        suggestion =
          budget >= sum
            ? 'В бюджете остаётся ' + money(budget - sum)
            : 'Сверх бюджета · ' + money(sum - budget)
        if (sum > budget) {
          const capacity =
            (date ? slot?.free || 0 : Math.max(...days.map((d) => d.free))) - (cart.length ? load() : 0)
          best = cheaper({
            people,
            cakes: cake ? cakes : [null],
            snacks: snack ? snacks : [null],
            loaf,
            dessert,
            perPerson: +f.count.value,
            capacity,
          })
          if (best && best.sum < sum) {
            const changes = [
              best.cake?.id !== cake?.id ? best.cake?.name : '',
              best.snack?.id !== snack?.id ? best.snack?.name : '',
            ].filter(Boolean)
            suggestion += `<button type="button" class="link" id="reduce">Заменить на «${changes.map(h).join('» и «')}» · ${money(best.sum)}</button>`
          } else suggestion += '. Попробуйте уменьшить количество закусок или убрать блюдо.'
        }
      }
      note = [occasion, 'Гостей — ' + people].filter(Boolean).join(' · ')
      copy = [
        note,
        date && dateText(date, true),
        ...items.map(
          (i) =>
            i.name +
            (i.filling ? ' (' + i.filling + ')' : '') +
            ' — ' +
            i.qty +
            ' × ' +
            (i.unit === 'кг' ? i.weight + ' кг' : i.unit) +
            ' · ' +
            money(cost(i)),
        ),
        'Итого ' + money(sum) + ' без доставки и декора',
      ]
        .filter(Boolean)
        .join('\n')
      $('#menu-copy').disabled = false
      $('#estimate').innerHTML =
        items
          .map(
            (i) => `<div class="menu-line"><img src="${product(i.id).image}" alt="">
      <div><b>${h(i.name)}</b><small>${i.unit === 'кг' ? (i.qty > 1 ? i.qty + ' × ' : '') + String(i.weight).replace('.', ',') + ' кг' : packSize(i) ? i.qty + ' × ' + h(i.unit) + ' · всего ' + i.qty * packSize(i) + ' шт.' : i.qty + ' ' + h(i.unit)}</small></div>
      <b>${money(cost(i))}</b></div>`,
          )
          .join('') +
        `<div class="spread total"><b>Меню</b><strong>${money(sum)}</strong></div><small>≈ ${money(Math.ceil(sum / people))} на гостя · без доставки и декора</small>
         ${suggestion ? `<div class="suggest">${suggestion}</div>` : ''}<p class="capacity">${message}</p>`
      if ($('#reduce'))
        $('#reduce').onclick = () => {
          f.cake.value = best.cake?.id || ''
          f.snack.value = best.snack?.id || ''
          update()
        }
      if (!possible && date && earliest) {
        const alt = days.find((d) => d.day >= date && d.free >= need) || earliest
        $('.capacity').insertAdjacentHTML(
          'beforeend',
          ` <button class="link" type="button" id="use-free-day">Выбрать ${dateText(alt.day, true)}</button>`,
        )
        $('#use-free-day').onclick = () => {
          f.occasionDate.value = alt.day
          update()
        }
      }
      $('#plan-add').disabled = !possible
    } catch (error) {
      items = []
      $('#see-estimate').textContent = error.message
      $('#plan-add').disabled = true
      $('#estimate').innerHTML = '<p class="error">' + h(error.message) + '</p>'
    }
    redrawPlans?.()
  }
  form.oninput = update
  $('#fewer').onclick = () => {
    f.people.stepDown()
    update()
  }
  $('#extra').onclick = () => {
    f.people.stepUp()
    update()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    update()
    if (!items.length || $('#plan-add').disabled) return
    const was = day
    day = f.occasionDate.value
    draft.note = [note, draft.note].filter(Boolean).join('\n').slice(0, 800)
    cart.push(...items)
    save()
    basket(
      was && !day
        ? 'Выберите новую дату для этого меню.'
        : 'Меню добавлено. Нажмите на название, чтобы уточнить оформление.',
    )
  }
  $('#enquire').onclick = () => {
    if (!f.people.reportValidity()) return
    draft.note = (items.length ? copy : 'Гостей — ' + f.people.value).slice(0, 800)
    const chosen = days.find((d) => d.day === f.occasionDate.value)
    draft.customDay = ''
    if (chosen?.free) draft.customDay = chosen.day
    else if (f.occasionDate.value)
      draft.note = draft.note.slice(0, 735) + '\nЖелаемая дата — ' + dateText(f.occasionDate.value, true)
    checkout(true)
  }
  update()
  redrawPlans = menuPlans(form, { cake: cakes, snack: snacks, loaf: loaves, dessert: desserts }, days, update)
}

function basket(msg = '') {
  show(
    `<h2>Корзина</h2>${
      cart.length
        ? `<div class="stack">
    <div>${cart
      .map((i, k) => {
        const p = product(i.id)
        return `<div class="cart-item"><div class="row"><img alt="" src="${p?.image || '/pony.svg'}"><div>
      <button class="link" data-edit="${k}">${h(i.name)}</button><p>${i.unit === 'кг' ? i.weight + ' кг' : h(i.unit)} ${h(i.filling)}</p><small>${[guestLine(i), messageLine(i), i.text].filter(Boolean).map(h).join('<br>')}</small>
      </div><button aria-label="Удалить" data-remove="${k}" class="round">${icon('close', 17)}</button></div>
      <div class="spread">${stepper(i.qty, k)}<b>${money(cost(i))}</b></div></div>`
      })
      .join('')}</div>
    <div id="bag-dates"></div>
    <div class="spread"><b>Предварительно</b><b>${money(total())}</b></div>
    <small>Доставка и дополнительный декор рассчитываются отдельно. Итог согласуем на странице заказа.</small>
    <p class="muted">${h(msg)}</p><button class="btn full" id="checkout">Оформить заказ ${icon('right')}</button>
    <a class="link" data-go href="#catalog">Продолжить выбор</a></div>`
        : empty('bag', 'Корзина пока пустая')
    }`,
    'basket-dialog',
  )
  if (cart.length) {
    const paintDates = () =>
      dateStrip(
        days,
        load(),
        day,
        (d) => {
          day = day === d ? '' : d
          save()
          paintDates()
        },
        () => calendar(() => basket()),
      )
    paintDates()
    const checkoutButton = $('#checkout')
    if (days.some((d) => d.free >= load())) checkoutButton.onclick = () => checkout(false)
    else if (days.some((d) => d.free > 0)) {
      checkoutButton.textContent = 'Обсудить объём с пекарем'
      checkoutButton.onclick = () => {
        const list = cart
          .map((i) =>
            [i.name, i.filling, i.unit === 'кг' ? i.weight + ' кг' : i.unit, '× ' + i.qty]
              .filter(Boolean)
              .join(' '),
          )
          .join('\n')
        const title = 'Нужен большой заказ. Можно ли разделить его на несколько дат?'
        const text = [title, list, draft.note].filter(Boolean).join('\n')
        const shortened = text.length > 800
        if (!draft.note?.startsWith(title)) draft.note = shortened ? draft.note || title : text
        draft.customDay = ''
        checkout(
          true,
          shortened
            ? 'Список не помещается в комментарий. Укажите основные позиции и объём вручную. Корзина сохранится.'
            : 'Проверьте состав в комментарии. Пекарь уточнит объём и подходящие даты. Корзина сохранится.',
        )
      }
    } else {
      checkoutButton.textContent = 'На ближайшие месяцы приём закрыт'
      checkoutButton.disabled = true
    }
  }
}
function calendar(back = null, custom = false) {
  const need = custom ? 1 : load()
  const chosen = custom ? draft.customDay || day : day
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))]
  let month = Math.max(0, months.indexOf((chosen || days.find((d) => d.free >= need)?.day || '').slice(0, 7)))
  function paint() {
    const soon = days.find((d) => d.free >= need)
    show(
      `<div class="calendar-heading"><h2>Свободные даты</h2><img src="/images/cherries.webp" alt=""></div>
    <p>Выберите день получения. Зачёркнутые даты недоступны для ${cart.length && !custom ? 'вашей корзины' : 'заказа'}.</p>
    ${monthGrid(days, month, false, need, chosen)}
    ${days.some((d) => d.free >= need) ? '' : '<p class="error">Нет подходящих дат. Уменьшите количество или обсудите заказ с Анной.</p>'}
    ${soon ? `<button class="btn full" type="button" id="earliest">Ближайшая дата · ${dateText(soon.day)} ${icon('right', 17)}</button>` : ''}
    ${back ? '<button id="back" class="link">Вернуться к заявке</button>' : ''}`,
      'customer-calendar',
    )
    function choose(date) {
      if (custom) draft.customDay = date
      else {
        day = date
        save()
      }
      if (back) back()
      else {
        dialog.close()
        toast('Выбрано ' + dateText(day) + '. Дата закрепится после отправки заявки.')
      }
    }
    if (soon) $('#earliest').onclick = () => choose(soon.day)
    all('[data-month]').forEach(
      (b) =>
        (b.onclick = () => {
          month = +b.dataset.month
          paint()
        }),
    )
    all('[data-day]').forEach((b) => (b.onclick = () => choose(b.dataset.day)))
    if (back) $('#back').onclick = back
  }
  paint()
}
function gallery(examples) {
  if (!examples?.length) return
  $('#ideas').hidden = $('nav a[href="#ideas"]').hidden = false
  const thumbs = $('#thumbs'),
    frame = $('.album-frame'),
    copy = $('#album-text')
  const cover = $('img', frame)
  let current = 0
  thumbs.innerHTML = examples
    .map(
      (g, i) =>
        `<button aria-label="${h(g.title)}" data-index="${i}"><img loading="lazy" src="${g.image}" alt=""></button>`,
    )
    .join('')
  function choose(n, animate = true) {
    current = (n + examples.length) % examples.length
    const g = examples[current]
    cover.src = g.image
    cover.alt = g.title
    $('small', frame).hidden = !g.image.startsWith('/images/')
    copy.innerHTML = `<div class="occasion">${h(g.occasion)}</div><h3>${h(g.title)}</h3><p>${h(g.description)}</p>`
    all('button', thumbs).forEach((b, i) => b.setAttribute('aria-pressed', String(i === current)))
    const active = thumbs.children[current]
    if (animate) {
      const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
      thumbs.scrollTo({
        left: active.offsetLeft - (thumbs.clientWidth - active.offsetWidth) / 2,
        behavior: motion ? 'smooth' : 'instant',
      })
      if (motion) {
        cover.animate(
          [
            { opacity: 0.55, transform: 'scale(1.05)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 570, easing: 'ease-out' },
        )
        copy.animate(
          [
            { opacity: 0.3, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 350, easing: 'ease-out' },
        )
      }
    }
  }
  $('#before').parentElement.hidden = thumbs.hidden = examples.length < 2
  $('#before').onclick = () => choose(current - 1)
  $('#after').onclick = () => choose(current + 1)
  all('button', thumbs).forEach((b, i) => (b.onclick = () => choose(i)))
  $('#like-this').onclick = () => checkout(true, '', examples[current])
  let start
  frame.ontouchstart = (e) => (start = e.touches[0])
  frame.ontouchend = (e) => {
    if (!start) return
    const dx = e.changedTouches[0].clientX - start.clientX
    if (Math.abs(dx) > 55 && Math.abs(e.changedTouches[0].clientY - start.clientY) < 40)
      choose(current - Math.sign(dx))
    start = null
  }
  choose(0, false)
}
function receipt({ id, key, day: date, custom, nonce: sent, sameCart, recovered }) {
  remember(id, key)
  clearPending()
  const current = read('nonce', nonce)
  if (nonce === sent && current === sent) {
    if (!custom && sameCart) cart = []
    day = ''
    try {
      localStorage.removeItem('pony-nonce')
    } catch {}
    nonce = ''
    save()
  }
  resetPhoto()
  draft = {}
  show(`<div class="empty">${icon('tick', 52)}<h2>Заявка №${id}</h2>
    ${recovered ? '<p class="recovered">Восстановили доступ. Повторная заявка не создавалась.</p>' : ''}
    <p>${settings.demo ? 'Тестовая заявка сохранена в панели.' : 'Заявка отправлена. Анна свяжется с вами для подтверждения.'}</p>
    <p>${dateText(date, true)}</p></div>
    <div class="stack"><a href="/order#${key}" id="track" class="btn full">Открыть мой заказ</a>
    <small>Сохраните личную ссылку, чтобы согласовать смету и общаться с Анной. Пока вкладка открыта, заказ также доступен внизу страницы.</small></div>
    <button class="btn outline full" id="done">Готово</button>`)
  $('#done').onclick = () => dialog.close()
  syncCalendar().catch(() => {})
}
function checkout(custom, msg = '', example = null) {
  const date = custom ? draft.customDay || day : day
  show(
    `<div class="checkout-wrap">${orderSlip(custom ? [] : cart, product, cost, custom, example)}<div class="checkout-form"><h2>${custom ? 'Обсудить заказ' : 'Оформление'}</h2><form class="stack" id="order">
    ${settings.demo ? '<p class="demo">Демоверсия. Используйте вымышленные данные. Заявка сохранится только в тестовой панели.</p>' : ''}
    ${example ? `<div class="reference row"><img src="${example.image}" alt=""><div><small>${h(example.occasion)}</small><b>${h(example.title)}</b></div><button type="button" class="round" id="remove-ref" aria-label="Убрать пример">${icon('close', 17)}</button></div>` : ''}
    <label>Дата получения<button type="button" id="pick" class="field spread">${date ? dateText(date, true) : 'Выберите дату'} ${icon('calendar')}</button></label>
    <div class="pair"><label>Имя<input required name="name" autocomplete="given-name" minlength="2" maxlength="70"></label>
    <label>Телефон<input type="tel" autocomplete="tel" required name="phone" maxlength="32" placeholder="+7 999 123-45-67"></label></div>
    <label>Желаемое время, МСК<input type="time" name="time"><small>Анна уточнит время при подтверждении.</small></label>
    <label>Как получить<select name="delivery"><option value="no">Самовывоз · м. Озерки</option><option value="yes">Доставка по Петербургу</option></select></label>
    <label id="address">Адрес доставки<input name="address" maxlength="250" minlength="5" autocomplete="street-address" placeholder="Улица, дом, квартира"></label>
    <label>${example ? 'Что изменить в этом примере?' : custom ? 'Расскажите о заказе' : 'Комментарий'}<textarea name="note" maxlength="800" placeholder="Повод, число гостей, пожелания по времени" ${custom && !example ? 'required minlength="5"' : ''}></textarea></label>
    <label class="row" id="dispatch" hidden><input type="checkbox" name="dispatchConsent">Разрешаю передать имя, телефон и адрес Яндекс Доставке для расчёта и организации доставки. Без этого согласуем способ отдельно.</label>
    ${picker}
    <details><summary>Как обрабатываются данные</summary><small>${privacy}</small></details>
    <label class="row"><input type="checkbox" name="consent" required>Согласен на обработку данных для связи по заявке</label>
    ${custom ? '' : '<b>Без доставки и доплат · ' + money(total()) + '</b>'}
    <p role="alert" class="error">${h(msg)}</p>
    <button class="btn full" type="submit">Отправить заявку</button>
    ${custom ? '' : '<button type="button" id="back" class="link">Вернуться в корзину</button>'}</form></div></div>`,
    'checkout-dialog',
  )
  const form = $('#order'),
    el = form.elements
  preparePhoto(form)
  for (const key of ['name', 'phone', 'address', 'delivery', 'note', 'time'])
    if (draft[key]) el[key].value = draft[key]
  el.consent.checked = !!draft.consent
  el.dispatchConsent.checked = !!draft.dispatchConsent
  function update() {
    $('#address').hidden = el.delivery.value !== 'yes'
    el.address.required = !$('#address').hidden
    el.address.disabled = $('#address').hidden
    el.dispatchConsent.disabled = $('#address').hidden
    $('#dispatch').hidden = $('#address').hidden
    $('#slip-date').textContent = [
      date ? dateText(date, true) : 'Дата не выбрана',
      el.time.value,
      el.delivery.value === 'yes' ? 'Доставка' : 'Самовывоз',
    ]
      .filter(Boolean)
      .join(' · ')
    draft = { customDay: draft.customDay, ...Object.fromEntries(new FormData(form)) }
  }
  form.oninput = update
  update()
  if (example) $('#remove-ref').onclick = () => checkout(true)
  if (!custom) $('#back').onclick = () => basket()
  $('#pick').onclick = () => calendar(() => checkout(custom, '', example), custom)
  form.onsubmit = async (e) => {
    e.preventDefault()
    update()
    if (!date) return calendar(() => checkout(custom, '', example), custom)
    const submit = $('[type=submit]', form)
    if (!submit || submit.disabled) return
    function stale() {
      $('.error', form).textContent =
        'В другой вкладке уже оформили заказ. Проверьте его перед новой отправкой.'
      submit.textContent = 'Начать новую заявку'
      submit.type = 'button'
      submit.onclick = () => {
        if (
          confirm('Создать новую заявку с этим составом? Проверьте, что заказ не оформлен в другой вкладке.')
        ) {
          nonce = secret()
          try {
            localStorage.removeItem('pony-nonce')
          } catch {}
          save()
          checkout(custom, 'Проверьте состав и ещё раз подтвердите отправку.', example)
        }
      }
      return
    }
    if (read('nonce', nonce) !== nonce && !waiting()) return stale()
    submit.disabled = true
    submit.textContent = waiting() ? 'Проверяем заявку…' : 'Отправляем…'
    const prevent = (e) => e.preventDefault()
    dialog.addEventListener('cancel', prevent)
    const dismiss = $('.dismiss', dialog)
    dismiss.disabled = true
    form.inert = true
    dialog.dataset.sending = 'true'
    try {
      const result = await sendOrder(
        {
          reference: photoData(),
          ...draft,
          exampleId: example?.id,
          exampleImage: example?.image,
          nonce,
          custom,
          day: date,
          delivery: draft.delivery === 'yes',
          consent: el.consent.checked,
          dispatchConsent: el.dispatchConsent.checked,
          items: custom ? [] : cart,
        },
        cart,
      )
      receipt(result)
    } catch (error) {
      submit.disabled = false
      submit.textContent = 'Отправить заявку'
      if (error.processed) return stale()
      if (waiting()) {
        $('.error', form).textContent =
          'Связь прервалась. Данные остались в форме. Проверьте отправку, прежде чем начинать новый заказ.'
        submit.textContent = 'Проверить и повторить'
        return
      }
      if (error.status === 409) {
        try {
          await syncCalendar(form)
        } catch {}
        if (custom) draft.customDay = ''
        day = ''
        save()
        checkout(custom, error.message, example)
      } else $('.error', form).textContent = error.message
    } finally {
      dialog.removeEventListener('cancel', prevent)
      delete dialog.dataset.sending
      dismiss.disabled = false
      form.inert = false
    }
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,a')
  if (!b) return
  const d = b.dataset
  if ('filter' in d) {
    filter = d.filter
    all('[data-filter]').forEach((el) => el.setAttribute('aria-pressed', el === b))
    displayItems()
  }
  if (d.item) detail(product(+d.item))
  if (d.fav) {
    saved = saved.includes(+d.fav) ? saved.filter((id) => id !== +d.fav) : [...saved, +d.fav]
    save()
    all('[data-fav="' + d.fav + '"]').forEach((el) => el.setAttribute('aria-pressed', saved.includes(+d.fav)))
    if (dialog.open) favorites()
  }
  if ('go' in d) {
    dialog.close()
    filter = ''
    render()
  }
  if ('edit' in d) detail(product(cart[d.edit].id), +d.edit)
  if ('remove' in d || d.index) {
    if ('remove' in d) cart.splice(+d.remove, 1)
    else cart[+d.index].qty += Number(d.change)
    save()
    basket()
  }
  if (b.id !== 'menu') closeNav()
})
function closeNav() {
  $('nav').classList.remove('open')
  $('#menu').setAttribute('aria-expanded', 'false')
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeNav()
})
async function init() {
  fitWordmark()
  const data = await api('shop')
  ;({ products, settings, days } = data)
  links()
  gallery(data.examples)
  const before = JSON.stringify(cart)
  cart = cart
    .filter((i) => product(i.id))
    .map((i) => {
      const p = product(i.id)
      return {
        ...i,
        name: p.name,
        price: p.price,
        unit: p.unit,
        weight: p.unit === 'кг' ? i.weight : 1,
        guests: p.unit === 'кг' && i.guests && suggestedWeight(i.guests, p) <= i.weight ? i.guests : 0,
        inscription: p.unit === 'кг' ? i.inscription || '' : '',
        ink: p.unit === 'кг' ? i.ink || '' : '',
        filling: p.options.split('|').includes(i.filling) ? i.filling : p.options.split('|')[0],
      }
    })
  if (before !== JSON.stringify(cart)) toast('Каталог обновился. Проверьте корзину.')
  saved = saved.filter((id) => product(id))
  save()
  all('[data-brand]').forEach((el) => (el.textContent = settings.brand))
  document.title = settings.brand + ' — торты и выпечка на заказ в Санкт-Петербурге'
  $('#intro').textContent = settings.intro
  $('#bio').textContent = settings.about
  $('#delivery').textContent = settings.delivery
  $('#bread').src = settings.portrait || (settings.demo ? '/images/event3.webp' : settings.hero[1])
  if (settings.portrait) {
    $('#bread').classList.add('portrait')
    $('#bread').alt = 'Анна'
  }
  tasting()
  const quotes = settings.reviews.filter((r) => r.text)
  $('#reviews').hidden = $('nav a[href="#reviews"]').hidden = !quotes.length
  $('.source').textContent = settings.rating
  $('.quotes').innerHTML = quotes.map(postcard).join('')
  $('#links').innerHTML =
    (settings.phone ? '<a href="tel:' + h(settings.phone) + '">' + h(settings.phone) + '</a>' : '') +
    (settings.social
      ? '<a href="' + h(settings.social) + '" target="_blank" rel="noopener">Написать ↗</a>'
      : '')
  $('.scene').innerHTML = settings.hero
    .map(
      (url, i) =>
        `<img class="${url.startsWith('/images/stage') ? 'studio' : 'framed'}" src="${url}" alt="" fetchpriority="${i ? 'low' : 'high'}">`,
    )
    .join('')
  samples(settings, product, selectSlide)
  selectSlide(0)
  $('#prev').onclick = () => selectSlide(slide - 1)
  $('#next').onclick = () => selectSlide(slide + 1)
  let touch
  $('#hero').ontouchstart = (e) => (touch = e.touches[0])
  $('#hero').ontouchend = (e) => {
    if (!touch) return
    const dx = e.changedTouches[0].clientX - touch.clientX
    if (Math.abs(dx) > 60 && Math.abs(e.changedTouches[0].clientY - touch.clientY) < 40)
      selectSlide(slide - Math.sign(dx))
    touch = null
  }
  $('#menu').onclick = () =>
    $('#menu').setAttribute('aria-expanded', String($('nav').classList.toggle('open')))
  $('#plan-direct').onclick = $('#planner').onclick = planner
  $('nav a[href="#party"]').onclick = (e) => {
    e.preventDefault()
    planner()
  }
  $('#dates').onclick = async () => {
    try {
      await syncCalendar()
      save()
    } catch {
      toast('Не удалось обновить календарь')
    }
    calendar()
  }
  $('#how-plan').onclick = planner
  $('#how-day').onclick = () => $('#dates').click()
  $('#saved').onclick = favorites
  $('#quick-bag').onclick = $('#bag').onclick = () => basket()
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) =>
      $('#quick-bag').classList.toggle('away', !entry.isIntersecting),
    ).observe($('header'))
  }
  $('#privacy').onclick = () => show('<h2>Обработка данных</h2><p>' + privacy + '</p>')
  $('#callback').onclick = () => checkout(true)
  render()
  entrance()
  if (
    ['#ideas', '#inside', '#party', '#catalog', '#reviews', '#about', '#how', '#contacts'].includes(
      location.hash,
    )
  ) {
    await document.fonts.ready
    $(location.hash).scrollIntoView({ behavior: 'instant' })
  }
  if (waiting()) {
    try {
      const result = await recoverOrder(cart)
      if (result) {
        receipt(result)
        return
      }
    } catch (error) {
      toast(
        error.status === 409
          ? error.message
          : 'Не удалось проверить отправленную заявку. Обновите страницу при восстановлении сети.',
      )
    }
  }
  const requested = new URL(location.href).searchParams.get('item')
  if (!requested && new URL(location.href).searchParams.has('menu')) {
    planner()
    history.replaceState(null, '', '/')
  }
  if (requested) {
    const p = product(Number(requested))
    if (p) {
      document.title = p.name + ' — ' + settings.brand
      detail(p)
    } else toast('Это изделие сейчас недоступно. Выберите другое в каталоге.')
    const resetLink = () => {
      history.replaceState(null, '', '/' + location.hash)
      document.title = settings.brand + ' — торты и выпечка на заказ в Санкт-Петербурге'
    }
    if (dialog.open) dialog.addEventListener('close', resetLink, { once: true })
    else resetLink()
  }
}
init().catch(() => toast('Не удалось загрузить каталог. Обновите страницу.'))
