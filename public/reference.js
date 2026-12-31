export async function webp(f) {
  let bitmap
  try {
    if (f.size > 15e6 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) throw Error()
    bitmap = await createImageBitmap(f)
    const scale = Math.min(1, 1350 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(scale * bitmap.width))
    canvas.height = Math.max(1, Math.round(scale * bitmap.height))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    let data = canvas.toDataURL('image/webp', 0.84)
    if (data.length > 1280000) data = canvas.toDataURL('image/webp', 0.58)
    if (data.length > 1280000 || !data.startsWith('data:image/webp;base64,')) throw Error()
    return data.split(',')[1]
  } finally {
    bitmap?.close()
  }
}
import { $, h, toast } from './ui.js'
// Снимок готовится на устройстве и отправляется вместе с заявкой.
let attachment = '',
  editing = 0
export function resetPhoto() {
  editing++
  attachment = ''
}
export const photoData = () => attachment
export const picker = `<details id="picture"><summary>Прикрепить свой пример</summary>
<div class="stack"><small>Один снимок без личных данных, до 15 МБ. Увидит только пекарь в кабинете.</small>
<input aria-label="Свой пример" id="picture-file" type="file" accept="image/jpeg,image/png,image/webp">
<img id="picture-thumb" alt="Прикреплённый пример" hidden>
<button class="link" type="button" id="picture-remove" hidden>Убрать снимок</button><small role="status" id="picture-state"></small></div></details>`
export function preparePhoto(form) {
  const file = $('#picture-file', form),
    preview = $('#picture-thumb', form),
    clear = $('#picture-remove', form)
  const state = $('#picture-state', form)
  const submit = $('[type=submit]', form)
  function paint() {
    preview.hidden = clear.hidden = !attachment
    if (attachment) {
      preview.src = 'data:image/webp;base64,' + attachment
      $('#picture', form).open = true
      state.textContent = 'Снимок готов к отправке'
    } else {
      preview.removeAttribute('src')
      state.textContent = ''
    }
  }
  paint()
  clear.onclick = () => {
    resetPhoto()
    file.value = ''
    paint()
  }
  file.onchange = async () => {
    const f = file.files[0]
    if (!f) return
    const rev = ++editing
    submit.disabled = $('#pick', form).disabled = true
    attachment = ''
    paint()
    state.textContent = 'Готовим снимок…'
    try {
      const data = await webp(f)
      if (editing === rev && form.isConnected) {
        attachment = data
        paint()
      }
    } catch {
      if (editing === rev) {
        state.textContent = 'Не удалось обработать снимок. Выберите JPG, PNG или WebP до 15 МБ.'
        file.value = ''
      }
    } finally {
      if (editing === rev) submit.disabled = $('#pick', form).disabled = false
    }
  }
}
function stored() {
  try {
    return JSON.parse(sessionStorage.getItem('pony-orders') || '[]').filter(
      (o) => Number.isSafeInteger(o.id) && /^[0-9a-f]{64}$/.test(o.key),
    )
  } catch {
    return []
  }
}
export function remember(id, key) {
  if (!key) return
  try {
    sessionStorage.setItem('pony-orders', JSON.stringify([{ id, key }, ...stored()].slice(0, 12)))
  } catch {}
  links()
}
export function links() {
  const root = $('#my-orders')
  const entries = stored()
  root.hidden = !entries.length
  root.innerHTML =
    entries.map((o) => `<a class="link" href="/order#${o.key}">Мой заказ №${h(o.id)} ↗</a>`).join('') +
    '<button class="link" type="button">Убрать ссылки</button>'
  $('button', root).onclick = () => {
    try {
      sessionStorage.removeItem('pony-orders')
    } catch {}
    root.hidden = true
    toast('Ссылки удалены из этой вкладки')
  }
}
