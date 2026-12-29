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
const load = () => cart.reduce((n, i) => n + (product(i.id)?.load || 0) * i.qty, 0) || 1
const cost = (i) => Math.round(i.price * i.weight) * i.qty
const total = () => cart.reduce((n, i) => n + cost(i), 0)
const available = () => days.find((d) => d.day === day)?.free >= load()
const privacy =
  'Имя, телефон, состав заказа, комментарий и адрес доставки сохраняются для обработки заявки и связи с вами. Корзина, дата и избранное хранятся в этом браузере. В демонстрационной версии используйте только вымышленные данные.'
function save() {
  if (!available()) day = ''
  if (!nonce) nonce = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  try {
    for (const [k, v] of Object.entries({ cart, saved, day, nonce }))
      localStorage.setItem('pony-' + k, JSON.stringify(v))
  } catch {}
  $('#bag b').textContent = cart.reduce((n, i) => n + i.qty, 0)
  $('#saved b').hidden = !saved.length
  $('#saved b').textContent = saved.length
  $('#date-label').textContent = day ? dateText(day) : 'Свободные даты'
}
function selectSlide(n) {
  slide = (n + 3) % 3
  all('.scene img').forEach((img, i) => img.classList.toggle('on', i === slide))
  $('.track i').style.transform = 'translateX(' + slide * 100 + '%)'
  $('#current').textContent = '0' + (slide + 1)
}
function render() {
  const categories = ['', ...new Set(products.map((p) => p.category))]
  $('.filters').innerHTML = categories
    .map((c) => `<button data-filter="${h(c)}" aria-pressed="${filter === c}">${h(c || 'Все')}</button>`)
    .join('')
  $('#items').innerHTML =
    products
      .filter((p) => !filter || p.category === filter)
      .map(card)
      .join('') || '<p>Каталог обновляется.</p>'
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
function detail(p, index = -1) {
  const current = cart[index] || {},
    weight = p.unit === 'кг'
  let qty = current.qty || 1
  show(
    `<div class="detail"><img src="${p.image}" alt="${h(p.name)}"><form id="product" class="stack">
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
  function refresh() {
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
  if (weight) attachCake(form, p, refresh)
  form.onchange = refresh
  refresh()
  form.onsubmit = (e) => {
    e.preventDefault()
    if (index >= 0) cart[index] = value()
    else cart.push(value())
    const was = day
    save()
    basket(was && !day ? 'Выбранная дата уже не подходит для такого объёма. Выберите другую.' : '')
  }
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
    <div class="spread"><b>Предварительно</b><b>${money(total())}</b></div>
    <small>Доставка и дополнительный декор рассчитываются отдельно. Окончательную сумму Анна подтвердит по телефону.</small>
    <p class="error">${h(msg)}</p><button class="btn full" id="checkout">Оформить заказ ${icon('right')}</button>
    <a class="link" data-go href="#catalog">Продолжить выбор</a></div>`
        : empty('bag', 'Корзина пока пустая')
    }`,
  )
  if (cart.length) $('#checkout').onclick = () => checkout(false)
}
function calendar(back = null, custom = false) {
  const need = custom ? 1 : load()
  const chosen = custom ? draft.customDay || day : day
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))]
  let month = Math.max(0, months.indexOf((chosen || days.find((d) => d.free >= need)?.day || '').slice(0, 7)))
  function paint() {
    show(`<h2>Свободные даты</h2><p>Выберите день получения. Зачёркнутые даты недоступны для ${cart.length && !custom ? 'вашей корзины' : 'заказа'}.</p>
    ${monthGrid(days, month, false, need, chosen)}
    ${days.some((d) => d.free >= need) ? '' : '<p class="error">Нет подходящих дат. Уменьшите количество или обсудите заказ с Анной.</p>'}
    ${back ? '<button id="back" class="link">Вернуться к заявке</button>' : ''}`)
    all('[data-month]').forEach(
      (b) =>
        (b.onclick = () => {
          month = +b.dataset.month
          paint()
        }),
    )
    all('[data-day]').forEach(
      (b) =>
        (b.onclick = () => {
          if (custom) draft.customDay = b.dataset.day
          else {
            day = b.dataset.day
            save()
          }
          if (back) back()
          else {
            dialog.close()
            toast('Выбрано ' + dateText(day) + '. Дата закрепится после отправки заявки.')
          }
        }),
    )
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
function checkout(custom, msg = '', example = null) {
  const date = custom ? draft.customDay || day : day
  show(`<h2>${custom ? 'Обсудить заказ' : 'Оформление'}</h2><form class="stack" id="order">
    ${settings.demo ? '<p class="demo">Демоверсия. Используйте вымышленные данные. Заявка сохранится только в тестовой панели.</p>' : ''}
    ${example ? `<div class="reference row"><img src="${example.image}" alt=""><div><small>${h(example.occasion)}</small><b>${h(example.title)}</b></div><button type="button" class="round" id="remove-ref" aria-label="Убрать пример">${icon('close', 17)}</button></div>` : ''}
    <label>Дата получения<button type="button" id="pick" class="field spread">${date ? dateText(date, true) : 'Выберите дату'} ${icon('calendar')}</button></label>
    <div class="pair"><label>Имя<input required name="name" autocomplete="given-name" minlength="2" maxlength="70"></label>
    <label>Телефон<input type="tel" autocomplete="tel" required name="phone" maxlength="32" placeholder="+7 999 123-45-67"></label></div>
    <label>Как получить<select name="delivery"><option value="no">Самовывоз · м. Озерки</option><option value="yes">Доставка по Петербургу</option></select></label>
    <label id="address">Адрес доставки<input name="address" maxlength="250" minlength="5" autocomplete="street-address" placeholder="Улица, дом, квартира"></label>
    <label>${example ? 'Что изменить в этом примере?' : custom ? 'Расскажите о заказе' : 'Комментарий'}<textarea name="note" maxlength="800" placeholder="Повод, число гостей, пожелания по времени" ${custom && !example ? 'required minlength="5"' : ''}></textarea></label>
    <details><summary>Как обрабатываются данные</summary><small>${privacy}</small></details>
    <label class="row"><input type="checkbox" name="consent" required>Согласен на обработку данных для связи по заявке</label>
    ${custom ? '' : '<b>Без доставки и доплат · ' + money(total()) + '</b>'}
    <p role="alert" class="error">${h(msg)}</p>
    <button class="btn full" type="submit">Отправить заявку</button>
    ${custom ? '' : '<button type="button" id="back" class="link">Вернуться в корзину</button>'}</form>`)
  const form = $('#order'),
    el = form.elements
  for (const key of ['name', 'phone', 'address', 'delivery', 'note'])
    if (draft[key]) el[key].value = draft[key]
  el.consent.checked = !!draft.consent
  function update() {
    $('#address').hidden = el.delivery.value !== 'yes'
    el.address.required = !$('#address').hidden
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
    submit.disabled = true
    try {
      const { id } = await api('order', {
        ...draft,
        exampleId: example?.id,
        exampleImage: example?.image,
        nonce,
        custom,
        day: date,
        delivery: draft.delivery === 'yes',
        consent: el.consent.checked,
        items: custom ? [] : cart,
      })
      if (!custom) cart = []
      day = ''
      draft = {}
      nonce = ''
      save()
      show(
        `<div class="empty">${icon('tick', 52)}<h2>Заявка №${id}</h2><p>${settings.demo ? 'Тестовая заявка сохранена в панели.' : 'Заявка отправлена. Анна свяжется с вами для подтверждения.'}</p><p>${dateText(date, true)}</p></div><button class="btn full" id="done">Готово</button>`,
      )
      $('#done').onclick = () => dialog.close()
      api('shop')
        .then((s) => (days = s.days))
        .catch(() => {})
    } catch (error) {
      submit.disabled = false
      if (error.status === 409) {
        try {
          days = (await api('shop')).days
        } catch {}
        if (custom) draft.customDay = ''
        day = ''
        save()
        checkout(custom, error.message, example)
      } else $('.error', form).textContent = error.message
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
    $('#items').innerHTML = products
      .filter((p) => !filter || p.category === filter)
      .map(card)
      .join('')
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
  if (b.id !== 'menu') $('nav').classList.remove('open')
})
async function init() {
  const data = await api('shop')
  ;({ products, settings, days } = data)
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
  $('#bread').src = settings.hero[1]
  const quotes = settings.reviews.filter((r) => r.text)
  $('#reviews').hidden = $('nav a[href="#reviews"]').hidden = !quotes.length
  $('.source').textContent = settings.rating
  $('.quotes').innerHTML = quotes
    .map((r) => `<article><strong>★★★★★</strong><p>«${h(r.text)}»</p><small>${h(r.author)}</small></article>`)
    .join('')
  $('#links').innerHTML =
    (settings.phone ? '<a href="tel:' + h(settings.phone) + '">' + h(settings.phone) + '</a>' : '') +
    (settings.social
      ? '<a href="' + h(settings.social) + '" target="_blank" rel="noopener">Написать ↗</a>'
      : '')
  $('.scene').innerHTML = settings.hero
    .map(
      (url, i) =>
        `<img src="${url}" alt="${['Медовик с ягодами', 'Свадебный каравай', 'Закуски для фуршета'][i]}" fetchpriority="${i ? 'low' : 'high'}">`,
    )
    .join('')
  const titles = [
    ['Торты и выпечка', 'на заказ'],
    ['Караваи', 'на свадьбу'],
    ['Угощения', 'для фуршета'],
  ]
  function change(n) {
    selectSlide(n)
    $('h1 span').textContent = titles[slide][0]
    $('h1 em').textContent = titles[slide][1]
    $('.headline').animate(
      [
        { opacity: 0.4, transform: 'translateX(-6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450 },
    )
  }
  selectSlide(0)
  $('#prev').onclick = () => change(slide - 1)
  $('#next').onclick = () => change(slide + 1)
  let touch
  $('#hero').ontouchstart = (e) => (touch = e.touches[0])
  $('#hero').ontouchend = (e) => {
    const dx = e.changedTouches[0].clientX - touch.clientX
    if (Math.abs(dx) > 60 && Math.abs(e.changedTouches[0].clientY - touch.clientY) < 40)
      change(slide - Math.sign(dx))
  }
  $('#menu').onclick = () => $('nav').classList.toggle('open')
  $('#dates').onclick = async () => {
    try {
      days = (await api('shop')).days
      save()
    } catch {
      toast('Не удалось обновить календарь')
    }
    calendar()
  }
  $('#saved').onclick = favorites
  $('#bag').onclick = () => basket()
  $('#privacy').onclick = () => show('<h2>Обработка данных</h2><p>' + privacy + '</p>')
  $('#callback').onclick = () => checkout(true)
  render()
  if (location.hash === '#ideas' && !$('#ideas').hidden) {
    await document.fonts.ready
    $('#ideas').scrollIntoView({ behavior: 'instant' })
  }
  const requested = new URL(location.href).searchParams.get('item')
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
