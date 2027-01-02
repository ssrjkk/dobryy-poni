import { limits as dayLimits, workload } from './public/capacity.js'
import { changeSchedule, readRules, timetable } from './schedule.js'
import { checkPickup, requestChange, decideChange, changeOptions } from './changes.js'
import { ownReview, published, reviewQueue, feedback, moderate } from './reviews.js'
import { payInfo, payMode, charge, protectCharge, hook, refundOrder, verifyPending } from './payments.js'
import { shipMode, shipInfo, courier, protectDelivery, trackLive } from './courier.js'
import { configureDigest, digestPreview, sendDigest } from './digest.js'
import { deliver, getOrder, notify, on, outbox, retry } from './integrations.js'
import { book, editKitchen, statusCosts, movements } from './kitchen.js'
import {
  duplicate,
  keepReceipt,
  recover,
  createRoom,
  guestRoom,
  guestDesign,
  bakeRoom,
  validateUpdate,
} from './rooms.js'
import { inks, suggestedWeight } from './public/cake.js'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { randomBytes, timingSafeEqual, scryptSync } from 'node:crypto'
import { catalog, gallery, config, transaction, db, dir, snapshot, backupIfDue } from './store.js'

const token = () => randomBytes(32).toString('hex')
const passwordFile = dir + '/admin.txt'
if (!process.env.ADMIN_PASSWORD && !existsSync(passwordFile))
  writeFileSync(passwordFile, token().slice(0, 24), { mode: 0o600, flag: 'wx' })
const secret = process.env.ADMIN_PASSWORD || readFileSync(passwordFile, 'utf8').trim()
if (secret.length < 12) throw Error('ADMIN_PASSWORD должен содержать минимум 12 символов')
const salt = token(),
  hash = scryptSync(secret, salt, 32)
const sessions = new Map(),
  limits = new Map()
function check(condition, message = 'Проверьте поля формы', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
function rate(key, max) {
  const r = limits.get(key)
  if (!r || r.end < Date.now()) limits.set(key, { count: 1, end: Date.now() + 600000 })
  else check(++r.count <= max, 'Слишком много попыток. Попробуйте через 10 минут.', 429)
}
setInterval(() => {
  for (const [k, v] of limits) if (v.end < Date.now()) limits.delete(k)
  for (const [k, v] of sessions) if (v < Date.now()) sessions.delete(k)
}, 600000).unref()
function str(x, max, min = 0) {
  check(typeof x === 'string' && x.trim().length >= min && x.length <= max)
  return x.trim()
}
function num(x, min, max) {
  check(Number.isSafeInteger(x) && x >= min && x <= max)
  return x
}
function clock(value = '') {
  check(
    value === '' || (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)),
    'Укажите время в формате ЧЧ:ММ',
  )
  return value
}
const today = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10)
const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
function validDay(day, lead = 0) {
  check(
    typeof day === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(day) &&
      Number.isFinite(Date.parse(day)) &&
      shift(day, 0) === day &&
      day >= shift(today(), lead) &&
      day <= shift(today(), 180),
    'Выберите доступную дату',
  )
  return day
}
function calendar() {
  const { daily, lead } = config(),
    start = today()
  const rules = readRules(start)
  const special = Object.fromEntries(
    db
      .prepare('SELECT * FROM capacity WHERE day>=?')
      .all(start)
      .map((r) => [r.day, r.limitNum]),
  )
  const used = Object.fromEntries(
    db
      .prepare("SELECT day,SUM(load) AS n FROM orders WHERE day>=? AND status!='Отменён' GROUP BY day")
      .all(start)
      .map((r) => [r.day, r.n]),
  )
  return Array.from({ length: 181 }, (_, i) => {
    const day = shift(start, i),
      { limit, base, paused } = dayLimits(day, daily, special[day], rules),
      taken = used[day] || 0
    return {
      day,
      limit,
      taken,
      base,
      paused,
      override: special[day] ?? null,
      custom: day in special,
      free: i < lead ? 0 : Math.max(0, limit - taken),
    }
  })
}
function reserve(day, load) {
  validDay(day, config().lead)
  check(
    calendar().find((d) => d.day === day)?.free >= load,
    'На эту дату уже не хватает свободных мест. Выберите другую дату или уменьшите заказ.',
    409,
  )
}
// Только для записей, которые владелица уже приняла вне сайта.
function manualOrder(input) {
  const nonce = 'manual-' + str(input.nonce, 70, 20)
  const prior = duplicate(nonce, input)
  if (prior) return prior
  const day = validDay(input.day)
  const load = num(input.load, 1, 100)
  const slot = calendar().find((d) => d.day === day)
  check(slot && slot.taken + load <= slot.limit, 'Недостаточно мест. Проверьте лимит в календаре.', 409)
  const source = str(input.source, 30)
  check(['Авито', 'Телефон', 'Мессенджер', 'Другое'].includes(source))
  const phone = str(input.phone, 32)
    .replace(/[\s()-]/g, '')
    .replace(/^8/, '+7')
  check(
    !phone || /^\+7\d{10}$/.test(phone),
    'Укажите телефон в формате +7 и 10 цифр или оставьте поле пустым',
  )
  const total = num(input.total, 0, 1000000000)
  const paid = num(input.paid, 0, 1000000000)
  check(paid <= total, 'Предоплата больше суммы заказа')
  const address = str(input.address, 250)
  const data = {
    name: str(input.name, 70, 1),
    phone,
    source,
    time: clock(input.time),
    address,
    delivery: !!address,
    dispatchConsent: !!address && input.dispatchConsent === true,
    note: str(input.note, 800, 1),
    items: [],
    custom: true,
    total,
    demo: config().demo,
    created: new Date().toISOString(),
  }
  const result = db
    .prepare("INSERT INTO orders(day,load,status,paid,json,nonce) VALUES(?,?,'Подтверждён',?,?,?)")
    .run(day, load, paid, JSON.stringify(data), nonce)
  keepReceipt(result.lastInsertRowid, input)
  return { id: result.lastInsertRowid }
}
function order(input) {
  const nonce = str(input.nonce, 70, 20)
  check(!nonce.startsWith('manual-') && input.nonce === nonce)
  const prior = duplicate(nonce, input)
  if (prior) return prior
  check(input.consent === true, 'Нужно согласие на обработку данных')
  const name = str(input.name, 70, 2),
    phone = str(input.phone, 32)
      .replace(/[\s()-]/g, '')
      .replace(/^8/, '+7')
  check(/^\+7\d{10}$/.test(phone), 'Укажите телефон в формате +7 и 10 цифр')
  const delivery = input.delivery === true,
    address = delivery ? str(input.address, 250, 5) : ''
  const note = str(input.note, 800)
  const custom = input.custom === true
  let example
  if (custom && input.exampleId != null) {
    example = gallery().find((g) => g.id === input.exampleId)
    check(
      example && example.image === input.exampleImage,
      'Этот пример изменился. Обновите страницу и выберите подходящий вариант.',
      409,
    )
  }
  if (custom && !example) check(note.length >= 5, 'Опишите ваш заказ')
  check(
    Array.isArray(input.items) &&
      (custom ? input.items.length === 0 : input.items.length > 0) &&
      input.items.length <= 40,
    'Проверьте состав корзины',
  )
  const products = catalog()
  let load = custom ? 1 : 0,
    total = 0
  const items = input.items.map((i) => {
    const p = products.find((x) => x.id === i.id && x.active)
    check(
      p && p.price === i.price && p.unit === i.unit && p.name === i.name,
      'Каталог обновился. Пожалуйста, обновите страницу и проверьте корзину.',
      409,
    )
    const qty = num(i.qty, 1, 50),
      weight = p.unit === 'кг' ? num(i.weight * 2, 2, 20) / 2 : 1
    const filling = str(i.filling, 300),
      text = str(i.text, 150)
    check(p.options.split('|').includes(filling), 'Проверьте начинку')
    const guests = num(i.guests ?? 0, 0, 200)
    const inscription = str(i.inscription ?? '', 40)
    const ink = str(i.ink ?? '', 20)
    check(p.unit === 'кг' || (!guests && !inscription && !ink), 'Оформление доступно только для тортов')
    check(inscription ? Object.hasOwn(inks, ink) : !ink, 'Проверьте цвет надписи')
    check(
      !guests || weight >= suggestedWeight(guests, p),
      'Проверьте вес торта для указанного числа гостей.',
      409,
    )
    const cost = Math.round(p.price * weight) * qty
    total += cost
    load += workload(p, { qty, weight })
    return {
      name: p.name,
      id: p.id,
      unit: p.unit,
      qty,
      weight,
      price: p.price,
      cost,
      filling,
      text,
      guests,
      inscription,
      ink,
    }
  })
  reserve(input.day, load)
  const json = JSON.stringify({
    name,
    phone,
    delivery,
    dispatchConsent: delivery && input.dispatchConsent === true,
    address,
    note,
    custom,
    time: checkPickup(input.day, input.time ?? ''),
    example,
    items,
    total,
    created: new Date().toISOString(),
    consent: true,
    demo: config().demo,
  })
  const result = db
    .prepare("INSERT INTO orders(day,load,status,paid,json,nonce) VALUES(?,?,'Новый',0,?,?)")
    .run(input.day, load, json, nonce)
  return { id: result.lastInsertRowid, key: createRoom(result.lastInsertRowid, input), fresh: true }
}
function photo(path) {
  check(
    typeof path === 'string' &&
      (/^\/images\/(hero|slide[01]|stage[012]|item(?:10|[0-9]))\.webp$/.test(path) ||
        (/^\/photo\/[a-f0-9]{64}$/.test(path) &&
          db.prepare('SELECT id FROM photo WHERE id=?').get(path.slice(7)))),
    'Добавьте фотографию',
  )
  return path
}
function edit(url, b) {
  if (url === '/api/example') {
    const example = JSON.stringify({
      occasion: str(b.occasion, 42, 1),
      title: str(b.title, 60, 1),
      description: str(b.description, 350, 1),
      image: /^\/images\/event[0-3]\.webp$/.test(b.image) ? b.image : photo(b.image),
      active: b.active === true,
      position: num(b.position, 1, 999),
    })
    if (b.id)
      check(db.prepare('UPDATE gallery SET json=? WHERE id=?').run(example, num(b.id, 1, 1e8)).changes)
    else db.prepare('INSERT INTO gallery(json) VALUES(?)').run(example)
  } else if (url === '/api/product') {
    const options = str(b.options, 300)
      .split('|')
      .map((v) => v.trim())
      .filter(Boolean)
      .join('|')
    const unit = str(b.unit, 24, 1)
    if (b.kgPerBatch != null) check(typeof b.kgPerBatch === 'number', 'Проверьте вес на одну загрузку')
    const p = JSON.stringify({
      kgPerBatch: unit === 'кг' && b.kgPerBatch != null ? num(b.kgPerBatch * 2, 1, 20) / 2 : null,
      name: str(b.name, 70, 1),
      price: num(b.price, 1, 1000000),
      category: str(b.category, 32, 1),
      unit,
      description: str(b.description, 900, 1),
      options,
      portions: num(b.portions ?? 6, 2, 20),
      active: b.active === true,
      load: num(b.load, 1, 50),
      image: photo(b.image),
    })
    if (b.id) check(db.prepare('UPDATE product SET json=? WHERE id=?').run(p, num(b.id, 1, 1e8)).changes)
    else db.prepare('INSERT INTO product(json) VALUES(?)').run(p)
  } else if (url === '/api/settings') {
    const phone = str(b.phone, 30),
      social = str(b.social, 150)
    check(!phone || /^\+?[\d ()-]{10,30}$/.test(phone), 'Проверьте телефон')
    check(
      !social || /^https:\/\/(t\.me|vk\.com|max\.ru)\/[a-zA-Z0-9_.+-]+$/.test(social),
      'Нужна ссылка https на Telegram, MAX или ВКонтакте',
    )
    check(Array.isArray(b.hero) && b.hero.length === 3)
    check(Array.isArray(b.reviews) && b.reviews.length === 3)
    const reviews = b.reviews.map((r) => ({ text: str(r.text, 450), author: str(r.author, 80) }))
    const current = config()
    const slices = b.slices ?? current.slices
    check(Array.isArray(slices) && slices.length <= 3, 'Можно выбрать до трёх начинок')
    const featured = b.featured ?? current.featured
    check(
      Array.isArray(featured) &&
        featured.length === 3 &&
        featured.every((id) => id === 0 || catalog().some((p) => p.id === id)),
      'Проверьте товары для обложки',
    )
    const settings = {
      featured,
      portrait: b.portrait === undefined ? current.portrait : b.portrait ? photo(b.portrait) : '',
      slices: slices.map((s) => {
        check(s && typeof s.image === 'string', 'Добавьте фото начинки')
        const id = num(s.id, 1, 1e8)
        const filling = str(s.filling, 300, 1)
        check(
          catalog().some((p) => p.id === id && p.unit === 'кг' && p.options.split('|').includes(filling)),
          'Проверьте выбранные начинки',
        )
        return {
          id,
          filling,
          note: str(s.note, 160),
          image: /^\/images\/slice[0-2]\.webp$/.test(s.image) ? s.image : photo(s.image),
        }
      }),
      rating: str(b.rating, 160),
      reviews,
      brand: str(b.brand, 35, 1),
      phone,
      social,
      lead: num(b.lead, 0, 90),
      daily: num(b.daily, 1, 100),
      intro: str(b.intro, 180, 1),
      about: str(b.about, 950, 1),
      delivery: str(b.delivery, 500, 1),
      hero: b.hero.map(photo),
      demo: b.demo === true,
    }
    db.prepare('UPDATE config SET json=?').run(JSON.stringify(settings))
  } else if (url === '/api/schedule') {
    changeSchedule(b, calendar(), config().daily)
  } else if (url === '/api/day') {
    const day = validDay(b.day)
    if (b.limit === null) db.prepare('DELETE FROM capacity WHERE day=?').run(day)
    else db.prepare('INSERT OR REPLACE INTO capacity VALUES(?,?)').run(day, num(b.limit, 0, 100))
  } else if (url === '/api/status') {
    const row = db.prepare('SELECT * FROM orders WHERE id=?').get(num(b.id, 1, 1e9))
    check(row && ['Новый', 'Подтверждён', 'Готовится', 'Готов', 'Выдан', 'Отменён'].includes(b.status))
    const load = num(b.load, 1, 100),
      canceled = b.status === 'Отменён',
      wasCanceled = row.status === 'Отменён'
    if (b.day !== row.day) validDay(b.day)
    if (!canceled && (wasCanceled || b.day !== row.day || load > row.load)) {
      validDay(b.day)
      const { taken, limit } = calendar().find((d) => d.day === b.day)
      const credit = wasCanceled || b.day !== row.day ? 0 : row.load
      check(taken - credit + load <= limit, 'Недостаточно мест. Измените лимит в календаре.', 409)
    }
    const data = JSON.parse(row.json)
    check(!data.change, 'Сначала ответьте на запрос переноса или отмены', 409)
    b.time = clock(b.time ?? data.time)
    protectCharge(row.id, b.paid)
    if (
      canceled ||
      row.day !== b.day ||
      row.status !== b.status ||
      data.total !== b.total ||
      b.time !== (data.time || '')
    )
      protectDelivery(row.id)
    statusCosts(b, data)
    validateUpdate(row, data, b)
    data.time = b.time
    data.memo = str(b.memo, 800)
    data.total = num(b.total, 0, 1000000000)
    check(b.paid <= data.total, 'Предоплата больше суммы заказа')
    db.prepare('UPDATE orders SET status=?,paid=?,load=?,day=?,json=? WHERE id=?').run(
      b.status,
      num(b.paid, 0, 1000000000),
      load,
      b.day,
      JSON.stringify(data),
      b.id,
    )
  } else check(false, 'Не найдено', 404)
  return { ok: true }
}
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}
function send(res, body, type = 'application/json', status = 200) {
  res.writeHead(status, { 'Content-Type': type })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}
async function body(req, limit) {
  let size = 0,
    parts = []
  for await (const part of req) {
    size += part.length
    check(size <= limit, 'Файл или запрос слишком большой', 413)
    parts.push(part)
  }
  return Buffer.concat(parts)
}
function html(value) {
  return String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  )
}
// Metadata for previews in messengers that do not execute storefront JavaScript.
function storefront(query) {
  const productId = Number(new URLSearchParams(query).get('item'))
  const item = productId ? catalog().find((p) => p.active && p.id === productId) : null
  const settings = config()
  const title = html(
    item
      ? item.name + ' — ' + settings.brand
      : settings.brand + ' — торты и выпечка на заказ в Санкт-Петербурге',
  )
  const description = html(
    item
      ? item.price.toLocaleString('ru-RU') + ' ₽ / ' + item.unit + '. ' + item.description
      : settings.intro,
  )
  const tags = [
    `<title>${title}</title>`,
    `<link rel="preload" as="image" href="${html(settings.hero[0])}" fetchpriority="high">`,
    `<meta name="description" content="${description}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    '<meta property="og:type" content="website">',
  ]
  if (process.env.PUBLIC_URL) {
    const base = new URL(process.env.PUBLIC_URL)
    if (base.protocol === 'https:') {
      const canonical = html(new URL(item ? '/?item=' + item.id : '/', base))
      const image = html(new URL(item?.image || settings.hero[0], base))
      tags.push(
        `<link rel="canonical" href="${canonical}">`,
        `<meta property="og:url" content="${canonical}">`,
        `<meta property="og:image" content="${image}">`,
      )
    }
  }
  return readFileSync('public/index.html', 'utf8')
    .replaceAll('<!-- bakery-name -->', () => html(settings.brand))
    .replace('<!-- store-meta -->', () => tags.join('\n'))
}
async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
  )
  res.setHeader('Cache-Control', 'no-store')
  const url = req.url.split('?')[0],
    get = req.method === 'GET'
  check(get || req.method === 'POST', 'Недопустимый метод', 405)
  if (get && url.startsWith('/photo/')) {
    const photo = db.prepare('SELECT body FROM photo WHERE id=?').get(url.slice(7))
    check(photo, 'Нет фото', 404)
    return send(res, photo.body, types.webp)
  }
  if (!url.startsWith('/api/')) {
    const file =
      { '/': '/index.html', '/order': '/order.html', '/admin': '/admin.html', '/admin/': '/admin.html' }[
        url
      ] || url
    check(
      get &&
        /^\/(images\/|fonts\/)?[a-zA-Z0-9-]+\.(html|css|js|woff2|webp|svg)$/.test(file) &&
        existsSync('public' + file),
      'Не найдено',
      404,
    )
    const ext = file.split('.').pop()
    if (ext === 'html' && (config().demo || file === '/admin.html' || file === '/order.html'))
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    if (file === '/index.html') return send(res, storefront(req.url.split('?')[1]), types.html)
    if (['webp', 'woff2'].includes(ext)) res.setHeader('Cache-Control', 'public, max-age=86400')
    return send(res, readFileSync('public' + file), types[ext])
  }
  if (get && url === '/api/reviews') {
    const page = new URLSearchParams(req.url.split('?')[1]).get('page')
    return send(res, published(page === null ? 1 : Number(page)))
  }
  if (get && url === '/api/shop') {
    const settings = config()
    const products = catalog().filter((p) => p.active)
    settings.slices = settings.slices.filter(
      (s) =>
        (settings.demo || s.image.startsWith('/photo/')) &&
        products.some((p) => p.id === s.id && p.unit === 'кг' && p.options.split('|').includes(s.filling)),
    )
    return send(res, {
      settings,
      reviews: published(),
      examples: gallery(),
      products,
      days: calendar().map(({ day, free }) => ({ day, free })),
    })
  }
  const sid = req.headers.cookie?.match(/(?:^|; *)session=([a-f0-9]+)/)?.[1]
  const ip = req.socket.remoteAddress
  const cookie =
    '; Path=/api; HttpOnly; SameSite=Strict' +
    (req.headers['x-forwarded-proto'] === 'https' || process.env.SECURE_COOKIE === '1' ? '; Secure' : '')
  let b
  if (!get && url === '/api/yookassa') {
    rate(ip + 'hooks', 200)
    let notice
    try {
      notice = JSON.parse(await body(req, 64000))
    } catch {
      check(false, 'Неверное уведомление')
    }
    await hook(notice)
    return send(res, { ok: true })
  }
  if (!get) {
    check(req.headers['x-shop'] === 'pony', 'Запрос отклонён', 403)
    if (url !== '/api/photo') {
      check(req.headers['content-type'] === 'application/json')
      try {
        b = JSON.parse(
          await body(
            req,
            url === '/api/order' || (url === '/api/manage-room' && sessions.get(sid) > Date.now())
              ? 1400000
              : 60000,
          ),
        )
      } catch {
        check(false, 'Не удалось прочитать данные')
      }
      check(b && typeof b === 'object')
    }
    if (url === '/api/login') {
      rate(ip + 'auth', 12)
      check(timingSafeEqual(hash, scryptSync(str(b.password, 256), salt, 32)), 'Неверный пароль', 401)
      const key = token()
      sessions.set(key, Date.now() + 43200000)
      res.setHeader('Set-Cookie', 'session=' + key + cookie + '; Max-Age=43200')
      return send(res, { ok: true })
    }
    if (url === '/api/design') {
      rate(ip + 'design', 120)
      return send(res, guestDesign(b))
    }
    if (url === '/api/payment') {
      rate(ip + 'pay', 80)
      const { id } = guestRoom({ key: b.key, action: 'view' })
      return send(res, await charge(id, b))
    }
    if (url === '/api/change-days') {
      rate(ip + 'change-days', 120)
      return send(res, changeOptions(b, calendar))
    }
    if (url === '/api/feedback') {
      rate(ip + 'feedback', 30)
      return send(
        res,
        transaction(() => feedback(guestRoom({ key: b.key, action: 'view' }), b)),
      )
    }
    if (url === '/api/room') {
      rate(ip + 'room', 600)
      if (b.action !== 'view') rate(ip + 'message', 50)
      const room = transaction(() => {
        if (['move', 'cancel', 'withdraw'].includes(b.action)) return requestChange(b, calendar)
        const room = guestRoom(b)
        if (b.action !== 'view') notify(room.id, 'Ответ клиента по заказу')
        return room
      })
      return send(res, {
        ...room,
        review: ownReview(room.id),
        payment: payInfo(room),
        shipping: shipInfo(room),
      })
    }
    if (url === '/api/recover') {
      rate(ip + 'recover', 80)
      return send(res, recover(b))
    }
    if (url === '/api/order') {
      rate(ip + 'order', 30)
      const { id, key } = transaction(() => {
        const created = order(b)
        if (created.fresh) notify(created.id)
        return created
      })
      return send(res, { id, key })
    }
  }
  check(sessions.get(sid) > Date.now(), 'Войдите в панель', 401)
  if (get && url === '/api/admin') {
    const deliveries = new Map(
      db
        .prepare('SELECT orderId,json FROM dispatch')
        .all()
        .map((r) => [r.orderId, JSON.parse(r.json)]),
    )
    const orders = db
      .prepare(
        'SELECT *,EXISTS (SELECT 1 FROM inspiration WHERE orderId=orders.id) hasReference FROM orders ORDER BY id DESC',
      )
      .all()
      .map(({ id, day, status, load, paid, json, hasReference }) => ({
        id,
        day,
        status,
        load,
        paid,
        hasReference,
        ...JSON.parse(json),
        dispatchStatus: deliveries.get(id)?.status,
        carrierCost: ['delivered', 'delivered_finish'].includes(deliveries.get(id)?.status)
          ? deliveries.get(id).price
          : undefined,
      }))
    const days = calendar()
    return send(res, {
      settings: config(),
      days,
      schedule: timetable(days, config().daily),
      book: book(),
      orders,
      reviews: reviewQueue(),
      examples: gallery(true),
      products: catalog(),
    })
  }
  if (get && url === '/api/services') {
    const sample = { demo: config().demo }
    return send(res, {
      payment: payMode(sample),
      shipping: shipMode(sample),
      telegram: on('Telegram'),
      max: on('MAX'),
      demo: sample.demo,
      messages: outbox(),
      digest: digestPreview(),
    })
  }
  check(!get)
  if (url === '/api/digest') {
    configureDigest(b)
    sendDigest()
    return send(res, digestPreview())
  }
  if (url === '/api/retry') {
    retry(b.id)
    return send(res, { ok: true })
  }
  if (url === '/api/operations') {
    const o = getOrder(b.id)
    if (b.action === 'refund') await refundOrder(b.id, b)
    else if (b.action === 'check') await charge(b.id, b)
    else if (b.action !== 'view') await courier(b.id, b)
    const latest = getOrder(o.id)
    return send(res, {
      payment: payInfo(latest, true),
      shipping: shipInfo(latest, true),
      paid: latest.paid,
      status: latest.status,
    })
  }
  if (url === '/api/moderate')
    return send(
      res,
      transaction(() => moderate(b)),
    )
  if (url === '/api/decision')
    return send(
      res,
      transaction(() => decideChange(b, calendar)),
    )
  if (url === '/api/movements') return send(res, movements(b.before))
  if (url === '/api/kitchen')
    return send(
      res,
      transaction(() => editKitchen(b)),
    )
  if (url === '/api/manage-room')
    return send(
      res,
      transaction(() => {
        if (b.action === 'quote') {
          protectCharge(b.id)
          protectDelivery(b.id)
        }
        return bakeRoom(b)
      }),
    )
  if (url === '/api/manual')
    return send(
      res,
      transaction(() => manualOrder(b)),
    )
  if (url === '/api/logout') {
    sessions.delete(sid)
    res.setHeader('Set-Cookie', 'session=' + cookie + '; Max-Age=0')
    return send(res, { ok: true })
  }
  if (url === '/api/photo') {
    const data = await body(req, 3000000)
    check(
      data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
      'Неверный формат',
    )
    const id = token()
    db.prepare('INSERT INTO photo VALUES(?,?)').run(id, data)
    return send(res, { path: '/photo/' + id })
  }
  if (url === '/api/backup') return send(res, { file: await snapshot() })
  send(
    res,
    transaction(() => edit(url, b)),
  )
}
const server = createServer((req, res) =>
  handle(req, res).catch((e) => {
    if (!e.status) console.error(e.message)
    send(
      res,
      { error: e.status ? e.message : 'Сбой сервера. Попробуйте ещё раз.' },
      'application/json',
      e.status || 500,
    )
  }),
)
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () =>
  console.log('Готово', server.address().port),
)
function checkBackup() {
  return backupIfDue().catch((e) => console.error('Ошибка копирования', e.message))
}
checkBackup()
setInterval(checkBackup, 900000).unref()

function schedule(task, delay) {
  let active = false
  const poll = async () => {
    if (active) return
    active = true
    try {
      await task()
    } catch {
      console.error('Проверьте состояние сервиса', task.name)
    } finally {
      active = false
    }
  }
  setInterval(poll, delay).unref()
  poll()
}
schedule(() => sendDigest(), 60000)
schedule(deliver, 10000)
schedule(verifyPending, 60000)
schedule(trackLive, 90000)
