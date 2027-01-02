import { $, all, dateText, icon, show } from './ui.js'
import { limits } from './capacity.js'

const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const short = (day) => dateText(day)
const period = (b) =>
  b.from === b.to ? dateText(b.from, true) : short(b.from) + ' — ' + dateText(b.to, true)

export function scheduleEditor({ days, daily, rules, save, refresh }) {
  const first = days[0].day,
    last = days.at(-1).day
  const breaks = [...rules.breaks]
  show(
    `<div class="schedule-title"><small>Календарь пекарни</small><h2>График работы</h2></div>
 <form id="schedule-form" class="stack">
 <div><b>Сколько мест в каждый день недели?</b>
 <p class="muted">Оставьте поле пустым для общего лимита (${daily}). Введите 0 для выходного.</p>
 <div class="week-limits">${labels.map((label, i) => `<label>${label}<input type="number" inputmode="numeric" min="0" max="100" step="1" data-week="${i}" value="${rules.week[i] ?? ''}" placeholder="${daily}"></label>`).join('')}</div>
 <div class="spread shortcuts"><button type="button" class="link" id="weekend">Закрыть сб и вс</button><button type="button" class="link" id="default-week">Сбросить неделю</button></div></div>
 <div class="breaks"><b>Отпуск и перерывы</b><p class="muted">Приём заявок закроется до конца последнего дня, в том числе на даты с отдельным лимитом.</p>
 <div id="break-list"></div>
 <div class="break-input"><label>С<input type="date" id="pause-from" min="${first}" max="${last}"></label>
 <label>По<input type="date" id="pause-to" min="${first}" max="${last}"></label>
 <button type="button" class="btn outline" id="add-break">${icon('plus', 17)} Добавить</button></div>
 <small id="range-error" class="error" role="alert"></small></div>
 <div class="schedule-preview" aria-live="polite"></div>
 <p class="error" id="schedule-error" role="alert"></p>
 <button class="btn full" type="submit">Сохранить график</button>
 <button type="button" class="link" id="update-schedule" hidden>Обновить календарь</button></form>`,
    'schedule-dialog',
  )
  const form = $('#schedule-form'),
    cells = all('[data-week]', form),
    from = $('#pause-from'),
    to = $('#pause-to')
  const submit = $('[type=submit]', form),
    error = $('#schedule-error')
  const week = () => cells.map((el) => (el.value === '' ? null : el.valueAsNumber))
  function preview() {
    const rules = { week: week(), breaks }
    cells.forEach((el) => el.parentElement.classList.toggle('day-off', el.valueAsNumber === 0))
    const changed = days
      .map((d) => ({ ...d, next: limits(d.day, daily, d.override, rules).limit }))
      .filter((d) => d.next !== d.limit)
    const busy = changed.filter((d) => d.next < d.taken && d.next < d.limit)
    $('.schedule-preview', form).innerHTML = `<b>Дней с новым лимитом · ${changed.length}</b>
   <small>Разовые лимиты сохранятся. Принятые заказы останутся в плане.</small>
   ${busy.length ? `<div class="busy-dates"><b>Проверьте занятые дни</b>${busy.map((d) => `<div class="spread"><span>${dateText(d.day, true)}</span><span>Занято ${d.taken} · лимит ${d.next}</span></div>`).join('')}</div>` : ''}`
    return busy.length
  }
  function list() {
    const root = $('#break-list')
    root.innerHTML = breaks
      .map(
        (b, i) =>
          `<div class="spread"><b>${period(b)}</b><button type="button" class="link" data-undo="${i}" aria-label="Убрать перерыв ${period(b)}">Убрать</button></div>`,
      )
      .join('')
    all('[data-undo]', root).forEach(
      (btn) =>
        (btn.onclick = () => {
          breaks.splice(+btn.dataset.undo, 1)
          list()
        }),
    )
    preview()
  }
  $('#weekend').onclick = () => {
    cells[5].value = cells[6].value = '0'
    preview()
  }
  $('#default-week').onclick = () => {
    cells.forEach((el) => (el.value = ''))
    preview()
  }
  cells.forEach((el) => (el.oninput = preview))
  from.onchange = () => {
    to.min = from.value || first
    if (from.value && to.value < from.value) to.value = from.value
  }
  function add() {
    const a = from.value,
      b = to.value
    const message =
      !a || !b || a < first || a > b || b > last
        ? 'Укажите даты начала и конца в пределах календаря.'
        : breaks.length >= 12
          ? 'Можно добавить до 12 перерывов.'
          : breaks.some((p) => a <= p.to && b >= p.from)
            ? 'Даты пересекаются с другим перерывом.'
            : ''
    $('#range-error').textContent = message
    if (message) return false
    breaks.push({ from: a, to: b })
    breaks.sort((x, y) => x.from.localeCompare(y.from))
    from.value = to.value = ''
    to.min = first
    list()
    return true
  }
  $('#add-break').onclick = add
  list()
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (submit.disabled) return
    if ((from.value || to.value) && !add()) return
    if (
      preview() &&
      !confirm('На части дат заказов больше нового лимита. Сохранить график и оставить эти заказы в плане?')
    )
      return
    submit.disabled = true
    error.textContent = ''
    try {
      await save('schedule', { stamp: rules.stamp, week: week(), breaks })
    } catch (e) {
      error.textContent = e.message
      if (e.status === 409 || e.status === 401) {
        const btn = $('#update-schedule')
        btn.hidden = false
        btn.onclick = () => {
          $('dialog').close()
          refresh()
        }
      } else submit.disabled = false
    }
  }
}
