import { randomUUID } from 'node:crypto'
import { db, config } from './store.js'
import { verify } from './integrations.js'

db.exec(`
  CREATE TABLE IF NOT EXISTS reviews (
    orderId INTEGER PRIMARY KEY REFERENCES orders(id),
    revision TEXT NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
    author TEXT NOT NULL, text TEXT NOT NULL, demo INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('private','pending','published','hidden')),
    updated INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS published_reviews ON reviews(demo,state,updated DESC);
  CREATE TRIGGER IF NOT EXISTS reopen_order AFTER UPDATE OF status ON orders
  WHEN OLD.status='Выдан' AND NEW.status<>'Выдан'
  BEGIN
    UPDATE reviews SET state='private', author='', revision=lower(hex(randomblob(16))) WHERE orderId=NEW.id;
  END;
`)

export function ownReview(id) {
  return db.prepare('SELECT revision,score,author,text,state FROM reviews WHERE orderId=?').get(id) ?? null
}

export function reviewQueue() {
  return db.prepare("SELECT * FROM reviews ORDER BY state='pending' DESC, updated DESC, orderId DESC").all()
}

export function published(page = 1) {
  verify(Number.isSafeInteger(page) && page > 0, 'Проверьте номер страницы')
  const demo = Number(!!config().demo)
  const where = "FROM reviews WHERE state='published' AND demo=?"
  const { count } = db.prepare('SELECT COUNT(*) AS count ' + where).get(demo)
  const size = 3
  const pages = Math.ceil(count / size)
  page = Math.min(page, pages || 1)
  const cards = db
    .prepare('SELECT author,text,score ' + where + ' ORDER BY updated DESC,orderId DESC LIMIT ? OFFSET ?')
    .all(demo, size, (page - 1) * size)
  return { count, cards, page, pages }
}

function current(id, revision) {
  const r = ownReview(id)
  verify(revision === (r?.revision ?? null), 'Отзыв изменился. Обновите страницу.', 409)
  return r
}

export function feedback(o, b) {
  const old = current(o.id, b.revision)
  if (b.action === 'delete') {
    verify(old, 'Отзыв уже удалён', 409)
    db.prepare('DELETE FROM reviews WHERE orderId=?').run(o.id)
    return { ok: true }
  }
  verify(o.status === 'Выдан', 'Отзыв доступен после выдачи заказа', 409)
  verify(b.action === 'save' && typeof b.consent === 'boolean', 'Укажите видимость отзыва')
  verify(Number.isInteger(b.score) && b.score >= 1 && b.score <= 5, 'Выберите оценку от 1 до 5')
  const text = typeof b.text === 'string' ? b.text.trim() : ''
  verify(text && text.length <= 450, 'Напишите отзыв до 450 символов')
  const author = b.consent && typeof b.author === 'string' ? b.author.trim() : ''
  if (b.consent) {
    verify(author && author.length <= 40, 'Укажите подпись до 40 символов')
    verify(
      ![author, text].some((s) => /@|https?:|www\.|(?:\d[\s()+.-]*){7}/i.test(s)),
      'Уберите контакты и ссылки или отправьте отзыв только пекарне.',
    )
  }
  db.prepare(
    'INSERT OR REPLACE INTO reviews (orderId,revision,score,author,text,demo,state,updated) VALUES (?,?,?,?,?,?,?,?)',
  ).run(
    o.id,
    randomUUID(),
    b.score,
    author,
    text,
    Number(!!o.demo),
    b.consent ? 'pending' : 'private',
    Date.now(),
  )
  return { ok: true }
}

export function moderate(b) {
  verify(Number.isSafeInteger(b.id) && ['published', 'hidden'].includes(b.state), 'Проверьте действие')
  const r = current(b.id, b.revision)
  verify(r && r.state !== 'private', 'Нет согласия на публикацию', 409)
  // Решение пекарни не меняет версию текста. Автор может сразу отозвать согласие.
  verify(r.state === b.previous, 'Решение уже изменилось. Обновите страницу.', 409)
  db.prepare('UPDATE reviews SET state=? WHERE orderId=?').run(b.state, b.id)
  return { ok: true }
}
