export const $ = (s, root = document) => root.querySelector(s)
export const all = (s, root = document) => [...root.querySelectorAll(s)]
export const h = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  )
export const money = (n) => n.toLocaleString('ru-RU') + ' ₽'
export const dateText = (day, year = false) =>
  new Date(day + 'T12:00:00').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: year ? 'numeric' : undefined,
  })
export async function api(url, data, timeout) {
  const options =
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'X-Shop': 'pony',
            'Content-Type': data instanceof Blob ? 'image/webp' : 'application/json',
          },
          body: data instanceof Blob ? data : JSON.stringify(data),
        }
  if (timeout && typeof AbortSignal.timeout === 'function') options.signal = AbortSignal.timeout(timeout)
  const r = await fetch('/api/' + url, options)
  if (!r.headers.get('Content-Type')?.includes('application/json'))
    throw Error('Сервер недоступен. Попробуйте позже.')
  const result = await r.json()
  if (!r.ok) throw Object.assign(Error(result.error), { status: r.status })
  return result
}
const paths = {
  share: 'M12 15V2m-5 5 5-5 5 5M6 10H4v11h16V10h-2',
  bag: 'M4 7h16l1 14H3L4 7ZM8 9V6a4 4 0 0 1 8 0v3',
  heart: 'M12 21C9 18 2 14 2 8.5 2 2 9 1 12 6c3-5 10-4 10 2.5C22 14 15 18 12 21Z',
  pin: 'M19.5 10C19.5 15 12 22 12 22S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  calendar:
    'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4M16 3v4M8 14h.2M12 14h.2M16 14h.2M8 17.5h.2M12 17.5h.2',
  right: 'M3 12h18m-7-7 7 7-7 7',
  left: 'M21 12H3m7-7-7 7 7 7',
  down: 'M6 9l6 6 6-6',
  menu: 'M2 5h20M2 12h20M2 19h20',
  close: 'M5 5l14 14M19 5 5 19',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  tick: 'M3 12l6 6L21 5',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  cake: 'M2 20h20M4 19v-8h16v8M4 14q2 4 5 0 3 4 6 0 3 4 5 0M12 11V7M12 5Q10 4 12 1Q14 4 12 5Z',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM16 16l6 6',
}
export const icon = (name, size = 21) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
all('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon, +el.dataset.size || 21)))
const modal = $('dialog')
export function show(html, cls = '') {
  modal.className = cls
  modal.innerHTML =
    '<button class="dismiss round" type="button" aria-label="Закрыть">' + icon('close') + '</button>' + html
  $('.dismiss', modal).onclick = () => modal.close()
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
modal.addEventListener('click', (e) => {
  if (e.target !== modal || modal.dataset.sending) return
  const r = modal.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close()
})
let timer
export function toast(s) {
  const t = $('#toast')
  t.textContent = s
  t.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (t.hidden = true), 4000)
}
export function monthGrid(days, index, admin = false, need = 1, selected = '') {
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))]
  const month = months[index]
  const first = new Date(month + '-01T12:00:00')
  const label = first.toLocaleString('ru-RU', { month: 'long', year: 'numeric' })
  return `<div class="month"><button type="button" class="round" data-month="${index - 1}" aria-label="Предыдущий месяц" ${index ? '' : 'disabled'}>${icon('left')}</button>
    <strong>${label}</strong><button type="button" class="round" data-month="${index + 1}" aria-label="Следующий месяц" ${index === months.length - 1 ? 'disabled' : ''}>${icon('right')}</button></div>
    <div class="days">${'Пн Вт Ср Чт Пт Сб Вс'
      .split(' ')
      .map((d) => '<small>' + d + '</small>')
      .join('')}
    ${days
      .filter((d) => d.day.startsWith(month))
      .map((d, i) => {
        const col = ((new Date(d.day + 'T12:00:00').getDay() + 6) % 7) + 1
        return `<button type="button" data-day="${d.day}" aria-label="${dateText(d.day, true)}${admin ? ', занято ' + d.taken + ' из ' + d.limit : ''}" aria-pressed="${d.day === selected}" ${i ? '' : 'style="grid-column:' + col + '"'} ${!admin && d.free < need ? 'disabled' : ''} class="${d.day === selected ? 'selected ' : ''}${admin && !d.limit ? 'closed ' : ''}${d.custom ? 'custom ' : ''}${d.paused ? 'paused' : ''}">
      ${+d.day.slice(-2)}${admin ? '<small>' + d.taken + ' / ' + d.limit + '</small>' : ''}</button>`
      })
      .join('')}</div>`
}
