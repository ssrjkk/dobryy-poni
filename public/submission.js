import { api } from './ui.js'

// Не записываем в хранилище вкладки телефон, адрес или фотографию.
const storage = 'pony-pending'
let pending = null
try {
  const saved = JSON.parse(sessionStorage.getItem(storage))
  if (saved && typeof saved.nonce === 'string' && /^[0-9a-f]{64}$/.test(saved.attempt)) pending = saved
} catch {}
export const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('')
export const waiting = () => !!pending
export function clearPending() {
  pending = null
  try {
    sessionStorage.removeItem(storage)
  } catch {}
}
async function cartStamp(cart) {
  if (!crypto.subtle) return null
  const bytes = new TextEncoder().encode(JSON.stringify(cart))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('-')
}
export async function recoverOrder(cart) {
  if (!pending) return null
  const { nonce, attempt, stamp } = pending
  try {
    const found = await api('recover', { nonce, attempt }, 10000)
    return { ...found, nonce, recovered: true, sameCart: !!stamp && stamp === (await cartStamp(cart)) }
  } catch (e) {
    if (e.status === 404) return null
    if (e.status === 409) {
      e.processed = true
      clearPending()
    }
    throw e
  }
}
export async function sendOrder(body, cart) {
  if (pending) {
    const saved = await recoverOrder(cart)
    if (saved) return saved
  }
  const { nonce, day, custom } = body
  // Одна отправка сохраняет номер до однозначного ответа, в том числе при тайм-ауте.
  const attempt = pending?.nonce === nonce ? pending.attempt : secret()
  pending = { nonce, attempt, stamp: await cartStamp(cart) }
  try {
    sessionStorage.setItem(storage, JSON.stringify(pending))
  } catch {}
  try {
    const response = await api('order', { ...body, attempt }, 35000)
    return { ...response, nonce, day, custom, sameCart: true }
  } catch (e) {
    if (e.status >= 400 && e.status < 500 && e.status !== 409) {
      clearPending()
      throw e
    }
    const saved = await recoverOrder(cart)
    if (saved) return saved
    if (e.status === 409) clearPending()
    throw e
  }
}
