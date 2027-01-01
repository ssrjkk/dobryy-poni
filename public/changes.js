import { $, all, h, api, icon, monthGrid, dateText, money, show, toast } from './ui.js'

const when = ({ day, time }) => dateText(day, true) + (time ? ' · ' + time + ' МСК' : ' · время уточняется')
const changeName = (c) => (c.kind === 'move' ? 'Перенос заказа' : 'Отмена заказа')
function comparison(o, c) {
  return c.kind === 'move'
    ? `<div class="compare-date"><div><small>Сейчас</small><b>${when(o)}</b></div>${icon('right', 18)}<div><small>По запросу</small><b>${when(c)}</b></div></div>`
    : `<b>${when(o)}</b>`
}
export function guestActions(o, key, refresh) {
  const status = $('#status')
  const c = o.change
  const answer = o.lastDecision
  if (c)
    status.insertAdjacentHTML(
      'beforeend',
      `<div class="change-note stack">
  <h3>${changeName(c)} · на рассмотрении</h3>
  ${comparison(o, c)}
  ${c.text ? `<p>${h(c.text)}</p>` : ''}
  <small>До ответа Анны прежняя дата остаётся за вами. ${c.kind === 'move' ? 'Новая дата пока свободна для других заказов.' : ''} На время рассмотрения оплата и согласование сметы приостановлены.</small>
  <button class="link" type="button" id="withdraw-change">Отозвать запрос</button></div>`,
    )
  else if (answer)
    status.insertAdjacentHTML(
      'beforeend',
      `<div class="change-note stack"><b>${h(answer.label)}</b>${answer.text ? `<p>${h(answer.text)}</p>` : ''}</div>`,
    )
  if (c) {
    $('#withdraw-change').onclick = () => {
      if (confirm('Отозвать запрос и оставить прежние условия?'))
        refresh('withdraw', { seq: c.seq, version: o.version })
    }
    return
  }
  if (!o.canChange || o.payment.current) return
  const links = $('#order-tools')
  links.insertAdjacentHTML(
    'beforeend',
    `<button id="change-order" type="button" class="link">${icon('calendar', 17)} Перенос и отмена</button>`,
  )
  $('#change-order').onclick = () => changeDialog(o, key, refresh)
}

async function changeDialog(o, key, refresh) {
  let cancel = false,
    chosen = o.day,
    days,
    month
  show(
    `<h2>Изменить заказ</h2>
 <div class="stack"><div class="current-day"><small>Заказ №${o.id} · сейчас</small><b>${when(o)}</b></div>
 <div class="switch-change"><button type="button" id="move" aria-pressed="true">Перенести</button><button type="button" id="cancel-order" aria-pressed="false">Отменить заказ</button></div>
 <form class="stack" id="change-form">
 <div id="move-fields" class="stack">
 <div id="move-calendar">Проверяем доступность…</div>
 <label>Время получения, МСК<input name="time" type="time" value="${h(o.time)}"></label>
 <small>Выберите другую дату или измените только время. Состав, смета и внесённая сумма сохранятся. Перенос вступит в силу после подтверждения.</small>
 </div>
 <p id="cancel-info" hidden>Заказ останется действующим до ответа Анны. ${o.paid ? 'Внесено ' + money(o.paid) + '. Условия возврата согласуйте отдельно. Деньги автоматически не возвращаются.' : ''}</p>
 <label>Комментарий к запросу<textarea maxlength="500" name="text" placeholder="По желанию"></textarea></label>
 <small>Отправка запроса временно приостановит онлайн-оплату и согласование сметы.</small>
 <p role="alert" class="error"></p><button class="btn full" type="submit" disabled>Запросить перенос</button>
 </form></div>`,
    'change-dialog',
  )
  const form = $('#change-form'),
    calendar = $('#move-calendar'),
    button = $('[type=submit]', form)
  function paint() {
    $('#move').setAttribute('aria-pressed', String(!cancel))
    $('#cancel-order').setAttribute('aria-pressed', String(cancel))
    $('#move-fields').hidden = cancel
    $('#cancel-info').hidden = !cancel
    button.disabled =
      !cancel &&
      (!days?.some((d) => d.free && d.day === chosen) ||
        (chosen === o.day && form.elements.time.value === (o.time || '')))
    button.textContent = cancel
      ? 'Запросить отмену'
      : chosen
        ? 'Запросить перенос на ' + dateText(chosen)
        : 'Выберите дату'
    if (days) {
      calendar.innerHTML = monthGrid(days, month, false, 1, chosen)
      all('[data-month]', calendar).forEach(
        (b) =>
          (b.onclick = () => {
            month = Number(b.dataset.month)
            paint()
          }),
      )
      all('[data-day]', calendar).forEach(
        (b) =>
          (b.onclick = () => {
            chosen = b.dataset.day
            paint()
          }),
      )
    }
  }
  $('#move').onclick = () => {
    cancel = false
    paint()
  }
  $('#cancel-order').onclick = () => {
    cancel = true
    paint()
  }
  form.elements.time.oninput = paint
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (button.disabled) return
    if (cancel && !confirm('Отправить Анне запрос на отмену заказа?')) return
    const ok = await refresh(cancel ? 'cancel' : 'move', {
      day: chosen,
      time: form.elements.time.value,
      version: o.version,
      text: form.elements.text.value,
    })
    if (ok && form.isConnected) $('dialog').close()
    if (!ok && form.isConnected)
      $('.error', form).textContent = $('#failure').textContent || 'Обновите страницу и повторите.'
  }
  try {
    days = await api('change-days', { key, version: o.version })
    if (!form.isConnected) return
    if (!days.some((d) => d.day === chosen)) chosen = ''
    month = Math.max(
      0,
      [...new Set(days.map((d) => d.day.slice(0, 7)))].indexOf(
        (chosen || days.find((d) => d.free)?.day || '').slice(0, 7),
      ),
    )
    paint()
  } catch (e) {
    calendar.textContent = e.message
  }
}

export function decisionPanel(o, load, back, days) {
  const c = o.change
  const cancel = c.kind === 'cancel'
  const free = cancel || c.day === o.day || days.some((d) => d.day === c.day && d.free >= o.load)
  show(
    `<div class="stack">
 <div><small>Запрос по заказу №${o.id}</small><h2>${changeName(c)}</h2><b>${h(o.name)}</b> · ${h(o.status)}</div>
 ${comparison(o, c)}
 <div class="change-note"><b>${h(o.custom ? o.example?.title || 'Индивидуальный заказ' : o.items.map((i) => i.name + ' × ' + i.qty).join(', '))}</b>
 ${c.text ? `<p>${h(c.text)}</p>` : ''}</div>
 <div class="spread"><b>Сумма · ${money(o.quote?.total ?? o.total)}</b><b>Внесено · ${money(o.paid)}</b></div>
 <small>${cancel ? 'Подтверждение освободит дату. Возврат денег оформляется отдельно.' : free ? 'При переносе сохранятся стоимость, эскиз и предоплата. Проверьте, удобно ли время выдачи.' : 'На выбранный день уже не хватает мест. Предложите клиенту другой день в ответе.'}</small>
 <label>Ответ покупателю<textarea id="decision-text" maxlength="500" placeholder="При отказе укажите причину или предложите другой день"></textarea></label>
 <p class="error" role="alert"></p>
 <button class="btn full" id="approve-change" ${free ? '' : 'disabled'}>${cancel ? 'Подтвердить отмену' : 'Подтвердить перенос'}</button>
 <button class="btn outline" id="decline-change">Оставить прежние условия</button>
 <button class="link" id="chat-change">Открыть переписку</button></div>`,
    'change-dialog',
  )
  const root = $('.change-dialog')
  $('#chat-change').onclick = () => back(o.id, true)
  let busy = false
  async function decide(approve) {
    if (busy) return
    const text = $('#decision-text').value.trim()
    if (!approve && !text) {
      $('.error', root).textContent = 'Укажите причину или предложите другую дату.'
      return
    }
    if (
      approve &&
      !confirm(
        cancel
          ? 'Отменить заказ №' + o.id + ' без автоматического возврата?'
          : 'Перенести заказ №' + o.id + ' на ' + when(c) + '?',
      )
    )
      return
    busy = true
    try {
      await api('decision', { id: o.id, version: o.version, seq: c.seq, approve, text })
      const same = $('#decision-text', root)
      await load()
      if (same?.isConnected && root.open) back(o.id)
      toast('Ответ сохранён на странице заказа')
    } catch (e) {
      $('.error', root).textContent = e.message
    } finally {
      busy = false
    }
  }
  $('#approve-change').onclick = () => decide(true)
  $('#decline-change').onclick = () => decide(false)
}
