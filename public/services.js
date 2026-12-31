import { $, all, api, h, money, show, toast } from './ui.js'
const modes = {
  demo: 'Имитация без отправки',
  test: 'Тестовый магазин',
  live: 'Рабочий режим',
  off: 'Не подключено',
}
const states = {
  sent: 'Отправлено',
  demo: 'Тест · без отправки',
  queued: 'В очереди',
  failed: 'Ошибка доставки',
  disabled: 'Отключено',
}
const paymentStates = {
  creating: 'Создаётся',
  pending: 'Ожидает оплаты',
  refunding: 'Возвращается',
  succeeded: 'Оплачено',
  refunded: 'Возвращено',
  canceled: 'Отменено',
}
export async function services(root) {
  root.innerHTML = '<h2>Подключения</h2><div class="stack" id="services">Загружаем…</div>'
  const body = $('#services')
  try {
    const data = await api('services')
    const chat = (enabled) =>
      enabled ? (data.demo ? 'Настроено · отправка отключена' : 'Настроено') : 'Не подключено'
    body.innerHTML = `<div class="pair">${[
      ['ЮKassa', modes[data.payment]],
      ['Яндекс Доставка', modes[data.shipping]],
      ['Telegram', chat(data.telegram)],
      ['MAX', chat(data.max)],
    ]
      .map(([name, state]) => `<div class="box"><h3>${name}</h3><p>${state}</p></div>`)
      .join('')}</div>
  <small>Режимы определяются настройками сервера. Отсутствие ошибки настройки не подтверждает действительность ключей. Данные для подключения в кабинет не передаются.</small>
  <div class="box stack">
  <h3>Ежедневная сводка</h3>
  <small>Число заказов на сегодня и завтра, до десяти дел по срочности. Без имён, адресов и сумм. ${data.demo ? 'Демо · запись только в журнале. Для рабочего режима настройте отдельно.' : 'Отправка в настроенные чаты пекаря.'}</small>
  <div class="pair digest-settings"><div class="stack"><label>Время по Москве<select id="digest-hour"><option value="">Выключено</option>${Array.from({ length: 24 }, (_, i) => `<option value="${i}" ${data.digest.hour === i ? 'selected' : ''}>${String(i).padStart(2, '0')}:00</option>`).join('')}</select></label>
  <small>Один раз в день. Если выбранный час уже прошёл, сводка попадёт в очередь сразу после включения или запуска сервера.</small>
  <button class="btn" id="save-digest">Сохранить расписание</button></div>
  <div class="message-preview"><small>Пример на сейчас</small><p>${h(data.digest.body)}</p></div></div>
  </div>
  <div class="heading"><h3>Журнал уведомлений</h3><button class="link" id="update-log">Обновить</button></div>
  <small>Последние 80 сообщений. При ошибках отправки система пробует ещё четыре раза. Сообщения содержат номер заказа без данных клиента.</small>
  ${
    data.messages
      .map(
        (
          m,
        ) => `<div class="box"><div class="spread"><b>${m.channel} · ${m.orderId == null ? 'Сводка' : '№' + m.orderId}</b><b>${states[m.status]}</b></div><p class="notification-body">${h(m.body)}</p>
  <small>${new Date(m.created).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК · Попыток ${m.attempts}</small>
  ${!data.demo && ['failed', 'disabled'].includes(m.status) ? `<button class="link" data-retry="${m.id}">Повторить</button>` : ''}</div>`,
      )
      .join('') || '<p class="box">Новые заказы и ответы клиентов появятся здесь.</p>'
  }`
    $('#save-digest', body).onclick = async (e) => {
      const button = e.target
      const value = $('#digest-hour', body).value
      if (
        !data.demo &&
        value !== '' &&
        !confirm(
          'Включить отправку сводки в настроенные чаты? Если время уже наступило, сообщение попадёт в очередь сейчас.',
        )
      )
        return
      button.disabled = true
      try {
        await api('digest', { demo: data.demo, hour: value === '' ? null : Number(value) })
        toast(value === '' ? 'Сводка выключена' : 'Расписание сохранено')
        await services(root)
      } catch (e) {
        toast(e.message)
      } finally {
        button.disabled = false
      }
    }
    $('#update-log', body).onclick = () => services(root)
    all('[data-retry]', body).forEach(
      (btn) =>
        (btn.onclick = async () => {
          try {
            await api('retry', { id: +btn.dataset.retry })
            await services(root)
          } catch (e) {
            toast(e.message)
          }
        }),
    )
  } catch (e) {
    body.textContent = e.message
  }
}
function delivery(o, s) {
  if (!s) return '<p>Самовывоз. Вызов курьера не нужен.</p>'
  const possible = s.mode !== 'off' && s.consent
  const label = s.mode === 'demo' ? 'Тест · ' : ''
  return `<div class="stack">
 <div><h3>Яндекс Доставка</h3><small>${modes[s.mode]}</small></div>
 <p>${h(o.address)}</p>
 ${!s.consent ? '<p>Нет согласия на передачу данных курьерской службе. Согласуйте получение отдельно.</p>' : ''}
 ${
   s.status
     ? `<div class="box"><b>${h(s.label)}</b><p>Оценка · ${money(s.estimate)}</p>
 ${s.price != null ? `<p>Тариф по заявке · ${money(s.price)}</p>` : ''}
 ${o.quote?.state === 'accepted' && s.price != null ? `<small>В смете · ${money(o.quote.delivery)}. ${s.price > o.quote.delivery ? 'Тариф выше на ' + money(s.price - o.quote.delivery) : s.price < o.quote.delivery ? 'Тариф ниже на ' + money(o.quote.delivery - s.price) : 'Совпадает с тарифом'}.</small>` : ''}
 ${s.claim ? `<small>Заявка · ${h(s.claim)}</small>` : ''}</div>`
     : ''
 }
 ${
   possible && s.allowNew
     ? `<label>Вес с упаковкой, кг<input id="shipping-weight" type="number" min=".01" step=".01" max="20" value="${s.weight ?? ''}" required></label>
 <button class="btn outline" data-op="estimate">${label}Рассчитать доставку</button><small>Передаётся адрес заказа. Укажите полный адрес с городом. Внесите согласованную стоимость в смету вручную.</small>`
     : ''
 }
 ${
   possible && ['quoted', 'creating'].includes(s.status)
     ? `<small>Для создания экспресс-заявки поставьте статус «Готов». Проверьте упаковку и возможность перевозки. Для рабочего вызова нужен день выдачи.</small>
 <button class="btn" data-op="create" ${o.status !== 'Готов' ? 'disabled' : ''}>${label}${s.status === 'creating' ? 'Проверить создание' : 'Создать заявку на доставку'}</button>`
     : ''
 }
 ${
   possible && s.claim && !s.complete
     ? `
  ${s.status === 'ready_for_approval' && s.price != null ? `<button class="btn" data-op="accept">${label}Вызвать курьера за ${money(s.price)}</button>` : ''}
  <button class="btn outline" data-op="sync">${s.mode === 'demo' ? 'Следующий тестовый статус' : 'Обновить статус'}</button>
  <button class="link" data-op="cancel">Отменить, если бесплатно</button>`
     : ''
 }
 </div>`
}
export async function operations(o, load, back) {
  let busy = false
  async function run(action = 'view', values = {}) {
    if (busy) return
    busy = true
    try {
      const data = await api('operations', { id: o.id, action, ...values })
      const { payment: p, shipping: s } = data
      if (action !== 'view' && !$('dialog').open) return
      show(
        `<div class="stack"><button class="link" id="ops-back">← Заказ №${o.id}</button>
   <h2>Оплата и доставка</h2>
   <div><h3>ЮKassa</h3><small>${modes[p.mode]}</small></div>
   <div class="spread"><b>Учтено · ${money(data.paid)}</b><span>Онлайн · ${money(p.received)}</span></div>
   ${o.quote?.state === 'accepted' && o.quote.deposit > data.paid ? `<b>До предоплаты осталось ${money(o.quote.deposit - data.paid)}</b>` : ''}
   ${o.total > data.paid ? `<b>Остаток по заказу · ${money(o.total - data.paid)}</b>` : ''}
   <small>После принятия сметы заказчик может оплатить сначала предоплату, затем остаток. При ручном учёте укажите общую внесённую сумму вместе с онлайн-платежами.</small>
   ${p.charges
     .map(
       (
         c,
       ) => `<div class="box"><div class="spread"><b>${money(c.amount)}</b>${paymentStates[c.status]}</div><small>${modes[c.mode]} · ${new Date(c.started).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}</small>
   ${c.remote ? `<p>${h(c.remote)}</p>` : ''}
   ${c.status === 'succeeded' && !p.current ? `<button class="link" data-refund="${c.id}">Вернуть платёж ${money(c.amount)}</button>` : ''}</div>`,
     )
     .join('')}
   ${p.current ? '<button data-op="check" class="link">Проверить оплату</button>' : ''}
   <div class="line">${delivery(o, s)}</div>
   <p class="error" role="alert"></p></div>`,
        'room-editor',
      )
      $('#ops-back').onclick = async () => {
        await load()
        back(o.id)
      }
      all('[data-refund]').forEach(
        (btn) =>
          (btn.onclick = () => {
            const c = p.charges.find((c) => c.id === btn.dataset.refund)
            if (
              confirm(
                (c.mode === 'live' ? 'Реальный возврат' : 'Тестовый возврат') + ' · ' + money(c.amount) + '?',
              )
            )
              run('refund', { charge: c.id, amount: c.amount, confirm: true })
          }),
      )
      all('[data-op]').forEach(
        (btn) =>
          (btn.onclick = () => {
            const op = btn.dataset.op
            const warning = {
              create: 'Передать данные в Яндекс для создания заявки?',
              accept: 'Вызвать курьера сейчас за ' + (s?.price != null ? money(s.price) : '') + '?',
              cancel: 'Отменить доставку при отсутствии комиссии?',
            }[op]
            if (
              warning &&
              !confirm(s.mode === 'demo' ? 'Проверить действие без вызова реального курьера?' : warning)
            )
              return
            if (op === 'estimate' && !$('#shipping-weight').reportValidity()) return
            run(op, {
              weight: Number($('#shipping-weight')?.value),
              confirm: true,
              price: s?.price,
              version: s?.version,
            })
          }),
      )
      if (action !== 'view') await load()
    } catch (e) {
      const box = $('dialog .error')
      if (box) box.textContent = e.message
      else toast(e.message)
    } finally {
      busy = false
    }
  }
  await run()
}
