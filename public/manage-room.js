import { webp } from './reference.js'
import { $, h, api, show, toast, money } from './ui.js'
import { timeline, quoteState, breakdown, copyLink } from './room-ui.js'
export async function manageRoom(o, load, back) {
  const request = (action, fields = {}) => api('manage-room', { action, id: o.id, ...fields })
  const blocked = ['Выдан', 'Отменён'].includes(o.status)
  const q = o.quote
  const input = (label, name, val) =>
    `<label>${label}<input type="number" name="${name}" min="0" max="100000000" value="${val}" required></label>`
  try {
    const data = await request('view')
    if (data.version !== (o.version || 0)) {
      await load()
      return back(o.id)
    }
    show(
      `<div class="stack"><div><button id="room-back" class="link">← Заказ №${o.id}</button><h2>Согласование</h2>
   <b>${h(o.name)} · ${h(o.status)}</b></div>
   ${data.reference ? `<details open><summary>Пример от заказчика</summary><img class="photo" alt="Пример от заказчика" src="data:image/webp;base64,${data.reference}"><button id="remove-photo" class="link">Удалить снимок</button></details>` : ''}
   <details ${data.linked ? '' : 'open'}><summary>Личная ссылка · ${data.linked ? 'активна' : 'нет доступа'}</summary>
    <div class="stack" id="access"><small>Передайте ссылку только заказчику. Она открывает переписку и позволяет согласовать смету. Новая ссылка сразу отключит предыдущую.</small>
    <div class="row"><button class="link" id="rotate">${data.linked ? 'Заменить ссылку' : 'Создать ссылку'}</button>
    ${data.linked ? '<button class="link" id="disable">Отозвать</button>' : ''}</div></div></details>
   ${q ? `<div class="stack"><b>Смета · ${quoteState[q.state]}</b>${breakdown(q, o.paid)}${data.design ? `<b>Эскиз к смете</b><img class="photo" alt="Эскиз к текущей смете" src="data:image/webp;base64,${data.design}">` : ''}</div>` : ''}
   ${
     !o.change && ['Новый', 'Подтверждён'].includes(o.status)
       ? `<details id="quotation"><summary>${q ? 'Пересчитать смету' : 'Подготовить смету'}</summary>
   <form class="stack" id="send-quote">
   <div class="pair">${input('Изделия, ₽', 'base', q?.base ?? o.total)}${input('Оформление, ₽', 'decor', q?.decor ?? 0)}</div>
   <div class="pair">${o.delivery ? input('Доставка, ₽', 'delivery', q?.delivery ?? 0) : '<input name="delivery" type="hidden" value="0">'}${input('Предоплата, ₽', 'deposit', q?.deposit ?? o.paid)}</div>
   <label>Условия для заказчика<textarea maxlength="800" name="text" placeholder="Оформление, время, что входит в сумму">${h(q?.note)}</textarea></label>
   <label>Эскиз оформления · по желанию<input type="file" accept="image/jpeg,image/png,image/webp" id="design-file"></label>
   <small>Один снимок без личных данных до 15 МБ. Видно по личной ссылке. При новой смете заказчик заново согласует оформление и цену.</small>
   <img class="photo" id="preview-design" alt="Эскиз для отправки" hidden>
   <button class="link" id="clear-design" type="button" hidden>Убрать эскиз из предложения</button>
   <small>Смета появится на личной странице. Предыдущая версия станет недействительной. Онлайн-оплата учитывается автоматически.</small>
   <button class="btn" id="offer"></button></form></details>`
       : ''
   }
   <div class="spread"><h3>Переписка</h3><button class="link" id="reload-chat">Обновить</button></div>
   <div class="thread">${timeline(data.events)}</div>
   ${o.needsReply ? '<button class="link" id="read">Отметить прочитанным</button>' : ''}
   ${blocked ? '' : `<form class="stack" id="reply"><label>Ответить заказчику<textarea name="text" maxlength="800" required></textarea></label><button class="btn">Отправить</button></form>`}
   <p class="error" role="alert"></p></div>`,
      'room-editor',
    )
    const root = $('.room-editor')
    $('.thread', root).scrollTop = $('.thread', root).scrollHeight
    $('#room-back').onclick = () => back(o.id)
    let busy = false
    async function act(action, args) {
      if (busy) return
      busy = true
      try {
        const res = await request(action, args)
        if (res.key) {
          const url = location.origin + '/order#' + res.key
          $('#access').innerHTML =
            `<small>Сохраните ссылку сейчас. После закрытия окна можно будет только выдать новую.</small><input readonly aria-label="Ссылка" value="${h(url)}"><button class="btn outline" id="copy-key">Скопировать ссылку</button>`
          $('#copy-key').onclick = () => copyLink(url, $('#access'))
          return
        }
        await load()
        if ($('dialog').open) back(o.id)
        toast('Сохранено')
      } catch (e) {
        $('.error', root).textContent = e.message
        toast(e.message)
      } finally {
        busy = false
      }
    }
    $('#rotate').onclick = () => {
      if (!data.linked || confirm('Отключить прежнюю ссылку и выдать новую?')) act('rotate')
    }
    if ($('#disable'))
      $('#disable').onclick = () => {
        if (confirm('Закрыть доступ по этой ссылке?')) act('revoke')
      }
    if ($('#remove-photo'))
      $('#remove-photo').onclick = () => {
        if (confirm('Удалить снимок из этого заказа?')) act('forgetPhoto')
      }
    if ($('#read')) $('#read').onclick = () => act('read')
    $('#reload-chat').onclick = async () => {
      await load()
      back(o.id, true)
    }
    const quote = $('#send-quote')
    if (quote) {
      let design = data.design,
        converting = false
      const file = $('#design-file'),
        preview = $('#preview-design'),
        clear = $('#clear-design')
      function display() {
        clear.hidden = preview.hidden = !design
        if (design) preview.src = 'data:image/webp;base64,' + design
        else preview.removeAttribute('src')
      }
      display()
      clear.onclick = () => {
        design = null
        file.value = ''
        display()
      }
      file.onchange = async () => {
        if (!file.files[0]) return
        const button = $('#offer')
        file.disabled = button.disabled = clear.disabled = converting = true
        try {
          design = await webp(file.files[0])
          display()
        } catch {
          file.value = ''
          toast('Не удалось добавить эскиз. Выберите JPG, PNG или WebP до 15 МБ.')
        } finally {
          file.disabled = button.disabled = clear.disabled = converting = false
        }
      }
      function amounts() {
        const out = {}
        for (const k of ['base', 'decor', 'delivery', 'deposit']) out[k] = Number(quote.elements[k].value)
        return out
      }
      quote.oninput = () => {
        const m = amounts()
        $('#offer').textContent = 'Предложить · ' + money(m.base + m.decor + m.delivery)
      }
      quote.oninput()
      quote.onsubmit = (e) => {
        e.preventDefault()
        if (converting) return
        act('quote', { ...amounts(), design, version: data.version, text: quote.elements.text.value })
      }
    }
    if ($('#reply'))
      $('#reply').onsubmit = (e) => {
        e.preventDefault()
        act('message', { text: e.target.elements.text.value })
      }
  } catch (e) {
    toast(e.message)
  }
}
