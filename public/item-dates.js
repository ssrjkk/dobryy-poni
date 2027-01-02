import { $, all, icon, monthGrid, dateText } from './ui.js'

export function itemDates(root, initial, days, quantity, refreshDays) {
  let selected = initial,
    month = 0,
    loading = false
  const earliest = () => days().find((d) => d.free >= quantity())
  const fits = () => days().some((d) => d.day === selected && d.free >= quantity())
  root.innerHTML = `<button id="ready-date" type="button" aria-controls="ready-calendar" aria-expanded="false">
   ${icon('calendar', 20)}<span aria-live="polite"></span>${icon('down', 17)}</button><div id="ready-calendar" hidden></div>`
  const toggle = $('#ready-date', root),
    grid = $('#ready-calendar', root)
  function label() {
    const next = earliest()
    $('span', toggle).textContent = fits()
      ? 'Получение · ' + dateText(selected, true)
      : !next
        ? 'Нет дат для такого объёма'
        : selected
          ? 'Нужна другая дата · от ' + dateText(next.day)
          : 'Ближайшая дата · ' + dateText(next.day)
    if (!grid.hidden && !loading) paint()
  }
  function close() {
    grid.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    toggle.focus({ preventScroll: true })
    label()
  }
  function paint() {
    const list = days(),
      need = quantity()
    grid.innerHTML =
      monthGrid(list, month, false, need, fits() ? selected : '') +
      `<small>Учли вес, количество и другие изделия в корзине. Дата закрепится после отправки заявки.</small>
    ${selected ? '<button class="link" id="unset-date" type="button">Снять выбор</button>' : ''}`
    all('[data-month]', grid).forEach(
      (b) =>
        (b.onclick = () => {
          month = +b.dataset.month
          paint()
        }),
    )
    all('[data-day]', grid).forEach(
      (b) =>
        (b.onclick = () => {
          selected = b.dataset.day
          close()
        }),
    )
    if (selected)
      $('#unset-date', grid).onclick = () => {
        selected = ''
        close()
      }
  }
  toggle.onclick = async () => {
    if (!grid.hidden) return close()
    toggle.setAttribute('aria-expanded', 'true')
    grid.hidden = false
    loading = true
    grid.textContent = 'Проверяем календарь…'
    toggle.disabled = true
    try {
      await refreshDays()
      if (!root.isConnected) return
      const start = fits() ? selected : earliest()?.day || ''
      month = Math.max(0, [...new Set(days().map((d) => d.day.slice(0, 7)))].indexOf(start.slice(0, 7)))
      loading = false
      label()
      toggle.scrollIntoView({ block: 'start' })
    } catch {
      grid.textContent = 'Календарь не обновился. Закройте его и попробуйте ещё раз.'
    } finally {
      toggle.disabled = false
      loading = false
    }
  }
  return { update: label, choice: () => selected }
}
