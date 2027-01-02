import { $, all, h, icon, money, dateText, api, toast } from './ui.js'

// Размер зависит от реальной ширины букв, в том числе при смене названия в кабинете.
export function fitWordmark() {
  const mark = $('.wordmark')
  const heading = mark.parentElement
  const fit = () => {
    const scale = Math.min(1, heading.clientWidth / (mark.offsetWidth || 1))
    mark.style.setProperty('--fit', scale)
  }
  fit()
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(fit)
    observer.observe(mark)
    observer.observe(heading)
  } else {
    window.addEventListener('resize', fit)
    document.fonts.ready.then(fit)
  }
}

export function samples(settings, product, choose) {
  const strip = $('.samples')
  strip.innerHTML = settings.hero
    .map((image, i) => {
      const p = product(settings.featured[i])
      return `<button type="button" aria-label="Показать ${h(p?.name || 'фото ' + (i + 1))}"><img src="${p?.image || image}" alt=""></button>`
    })
    .join('')
  all('button', strip).forEach((button, i) => (button.onclick = () => choose(i)))
  $('#hero').onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    $(e.key === 'ArrowLeft' ? '#prev' : '#next').click()
  }
}

export function cakePhoto(p, slices, form, initial) {
  const view = $('.dessert-photo')
  const choices = slices.filter((s) => s.id === p.id)
  if (!choices.length || !form.elements.filling) return
  view.insertAdjacentHTML(
    'beforeend',
    `<div id="cutaway"><div class="cut-plate"><div class="saucer"></div><img alt="" id="cut-photo"></div>
 <div class="cut-title caption"></div></div>
 <button type="button" id="cut-toggle" aria-pressed="false"></button>`,
  )
  const toggle = $('#cut-toggle'),
    slice = $('#cut-photo')
  const note = document.createElement('small')
  note.className = 'flavour-note'
  form.elements.filling.closest('label').append(note)
  let selected,
    inside = !!initial
  const paint = () => {
    const available = !!selected
    view.classList.toggle('inside-cake', inside && available)
    toggle.hidden = !available
    toggle.setAttribute('aria-pressed', String(inside && available))
    toggle.innerHTML = icon(inside ? 'left' : 'right', 16) + (inside ? 'Торт целиком' : 'Показать разрез')
    note.hidden = !selected?.note
    note.textContent = selected?.note || ''
    $('#cutaway').setAttribute('aria-hidden', String(!inside || !available))
    if (!available) return
    slice.src = selected.image
    slice.classList.toggle('own', selected.image.startsWith('/photo/'))
    slice.alt = selected.filling
    $('.cut-title').textContent = selected.filling
    if (inside && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      slice.animate(
        [
          { opacity: 0, transform: 'translate(15%,-5%) rotate(8deg)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 450, easing: 'cubic-bezier(.22,.65,.2,1)' },
      )
  }
  function select() {
    selected = choices.find((s) => s.filling === form.elements.filling.value)
    paint()
  }
  toggle.onclick = () => {
    inside = !inside
    paint()
  }
  form.elements.filling.addEventListener('change', () => {
    inside = true
    select()
  })
  select()
}
export function dateStrip(days, need, selected, onSelect, open) {
  const dates = days.filter((d) => d.free >= need)
  const root = $('#bag-dates')
  if (!root) return
  if (!dates.length) {
    root.innerHTML =
      '<p class="error">На такой объём пока нет свободного дня. Измените количество или обсудите заказ с пекарем.</p>'
    return
  }
  const slots = dates.slice(0, 3)
  if (selected && !slots.some((d) => d.day === selected)) {
    const current = dates.find((d) => d.day === selected)
    if (current) slots[2] = current
  }
  root.innerHTML = `<div class="spread"><b>${selected ? 'Дата получения' : 'Ближайшие даты'}</b><button class="link" type="button" id="all-dates">Календарь ${icon('calendar', 15)}</button></div>
 <div class="date-strip">${slots
   .map(({ day }) => {
     const week = new Date(day + 'T12:00:00').toLocaleDateString('ru-RU', { weekday: 'short' })
     return `<button type="button" data-slot="${day}" aria-pressed="${selected === day}"><small>${week}</small>${dateText(day)}</button>`
   })
   .join('')}</div>
 <small>Место закрепится после отправки заявки.</small>`
  all('[data-slot]', root).forEach((b) => (b.onclick = () => onSelect(b.dataset.slot)))
  $('#all-dates').onclick = open
}
export function orderSlip(items, product, cost, custom, example) {
  const lines = items.map(
    (item) =>
      `<div class="slip-line"><img src="${product(item.id)?.image || '/pony.svg'}" alt=""><div><b>${h(item.name)}</b><small>${item.qty} × ${item.unit === 'кг' ? item.weight + ' кг' : h(item.unit)} ${h(item.filling)}</small></div><b>${money(cost(item))}</b></div>`,
  )
  return `<aside class="slip"><div class="slip-paper">
 <img class="slip-logo" src="/images/${custom ? 'baker' : 'runner'}.webp" alt="">
 <div class="caption">${custom ? 'По вашей задумке' : 'Ваш заказ'}</div>
 ${
   custom
     ? `<p>${example ? h(example.title) : 'Приложите пример или опишите, что хотите заказать.'}</p>
  <small>Уточним детали в переписке и согласуем сумму перед оплатой.</small>`
     : `${lines.join('')}<div class="spread slip-total"><b>Итого</b><strong>${money(items.reduce((n, i) => n + cost(i), 0))}</strong></div>
    <small>Без доставки и дополнительного декора</small>`
 }
 <div id="slip-date"></div>
 </div></aside>`
}
function postcard(r, i) {
  const stamp = ['cherries', 'runner', 'torte'][i % 3]
  return `<article><div class="postcard-mark"><img src="/images/${stamp}.webp" alt="" loading="lazy">
 <svg viewBox="0 0 94 42" fill="none" stroke="currentColor" aria-hidden="true">
  <path d="M0 14Q10 8 21 14T43 14T65 14 M0 20Q10 14 21 20T43 20T65 20 M0 26Q10 20 21 26T43 26T65 26"/>
  <circle cx="73" cy="21" r="18"/><circle cx="73" cy="21" r="15"/></svg></div>
 ${r.score ? `<b class="card-score" aria-label="Оценка ${r.score} из 5">${'★'.repeat(r.score)}${'☆'.repeat(5 - r.score)}</b>` : ''}
 <p>«${h(r.text)}»</p>
 <small>${h(r.author)}</small></article>`
}

export function reviewWall(settings, first) {
  const quotes = settings.reviews.filter((r) => r.text)
  const section = $('#reviews')
  const source = $('.source', section)
  const wall = $('.quotes', section)
  const profile = $('#profile-posts')
  const site = $('#site-posts')
  const more = $('#more-posts')
  let current = first
  function draw(local) {
    section.hidden = $('nav a[href="#reviews"]').hidden = !quotes.length && !current.count
    $('#review-tabs').hidden = !quotes.length || !current.count
    site.setAttribute('aria-pressed', String(local))
    profile.setAttribute('aria-pressed', String(!local))
    source.textContent = local
      ? `${settings.demo ? 'Тестовые отзывы' : 'Отзывы по выданным заказам'} · ${current.count}`
      : settings.rating
    wall.innerHTML = (local ? current.cards : quotes).map(postcard).join('')
    more.hidden = !local || current.page >= current.pages
  }
  draw(!!first.count)
  profile.onclick = () => draw(false)
  async function fetchPage(page) {
    more.disabled = profile.disabled = site.disabled = true
    try {
      const data = await api('reviews?page=' + page, undefined, 8000)
      const start = current.cards.length
      if (page === 1 || page !== data.page || current.count !== data.count) {
        current = page === 1 ? data : await api('reviews', undefined, 8000)
        draw(!!current.count)
        if (page !== 1) toast('Список отзывов обновился')
      } else {
        current = { ...data, cards: current.cards.concat(data.cards) }
        wall.insertAdjacentHTML('beforeend', data.cards.map(postcard).join(''))
        more.hidden = data.page >= data.pages
        const added = wall.children[start]
        added.tabIndex = -1
        added.focus()
      }
    } catch (e) {
      toast(e.message)
    } finally {
      more.disabled = profile.disabled = site.disabled = false
    }
  }
  site.onclick = () => fetchPage(1)
  more.onclick = () => fetchPage(current.page + 1)
}
