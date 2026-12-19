import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { database, check, invite, migrate } from '../server/db'
import { buildApp } from '../server/app'
import { recipes, recipeLayers } from '../src/recipes'
import { mismatch } from '../src/check'

test('recipes, portions, temperature, order and substitutions', () => {
  for (const recipe of recipes)
    assert.deepEqual(
      mismatch(
        recipe,
        recipeLayers(recipe).map((l) => l.ingredient),
      ),
      [],
    )
  const mac = recipes.find((r) => r.id === 'macchiato')!
  const errors = mismatch(mac, ['ice', 'syrup', 'coldMilk', 'chocolate'])
  assert.deepEqual(errors.map((e) => e.code).sort(), [
    'extra_chocolate',
    'extra_ice',
    'milk_type',
    'missing_espresso',
    'quantity_syrup',
  ])
  assert.equal(errors.find((e) => e.code === 'quantity_syrup')?.expected, 3)
  assert.equal(mismatch(recipes[0], ['espresso', 'water'])[0].code, 'order')
})

test('isolated PostgreSQL, sessions, concurrent assignment and scoring', async (t) => {
  // Fixed loopback target only. Never read a deployment connection string.
  const port = Number(process.env.TEST_PG_PORT ?? 5432)
  const base = 'postgresql://temper:local_example@127.0.0.1:' + port + '/'
  const db = 'temper_test_' + randomUUID().replaceAll('-', '')
  const admin = database(base + 'postgres')
  await admin.query('CREATE DATABASE ' + db)
  let pool = database(base + db)
  t.after(async () => {
    await pool.end()
    try {
      await admin.query('DROP DATABASE ' + db)
    } finally {
      await admin.end()
    }
  })
  await migrate(pool)
  assert.deepEqual(await check(pool), { users: 0, attempts: 0 })
  const origin = 'https://test.invalid'
  let app = await buildApp(pool, origin, true)
  t.after(() => app.close())
  type Session = { id: string; cookie: string; csrf: string }
  async function call(path: string, s?: Session, body?: object, status = 200, source = origin) {
    const res = await app.inject({
      url: '/api/' + path,
      method: body ? 'POST' : 'GET',
      headers: { origin: source, 'x-temper': '1', 'x-csrf': s?.csrf ?? '', cookie: s?.cookie ?? '' },
      payload: body,
    })
    assert.equal(res.statusCode, status, path + ' ' + res.statusCode)
    const result = res.json()
    if (result.csrf) {
      const header = String(res.headers['set-cookie'])
      assert.match(header, /HttpOnly/)
      assert.match(header, /Secure/)
      return { id: result.user.id, cookie: header.split(';')[0], csrf: result.csrf }
    }
    return result
  }
  const credentials = (login: string, code = '111') => ({ login, code, password: 'test-password' })
  const register = (login: string, code?: string, status = 200) =>
    call('register', undefined, credentials(login, code), status)
  await register('unknown', '123', 400)
  await call('register', undefined, credentials('unknown'), 403, 'https://other.invalid')
  const users: Session[] = []
  for (let i = 0; i < 7; i++) {
    let u = await register('U' + i, i < 2 ? '000' : '111')
    if (!i) {
      await call('stats', u, undefined, 403)
      await call('name', u, { name: 'Иван' }, 400)
      u = await call('login', u, credentials('U0'))
      await call('stats', u, undefined, 403)
    }
    await call('name', u, { name: 'Иван', ...(i < 2 ? { surname: 'Иванов' } : {}) })
    users.push(u)
  }
  const [a, b, x, y, z, w, v] = users
  // Self-service assignment now requires a shared cafe.
  await pool.query(
    "WITH c AS (INSERT INTO temper.cafes(name,address) VALUES ('Тест','Адрес') RETURNING id) UPDATE temper.users SET cafe_id=c.id FROM c",
  )
  await register(' u2 ', '111', 409)
  await call('login', undefined, { login: 'U2', password: 'no' }, 401)
  await call('free', x, undefined, 403)
  await call('stats', { ...x, csrf: 'no' }, undefined, 401)
  assert.equal((await call('free', a)).length, 5)
  assert.equal((await call('stats', a)).members, 0)
  assert.equal((await call('stats', y)).total, 0)
  const make = (ok = true, usedHint = false) => ({
    id: randomUUID(),
    recipe: 'americano',
    ingredients: ok ? ['water', 'espresso'] : ['ice', 'chocolate'],
    usedHint,
  })
  const send = (u: Session, data = make(), status = 200) => call('attempts', u, data, status)
  await send(x, { ...make(), ingredients: ['water', 'water'] }, 400)
  await send(x, { ...make(), ingredients: ['bad'] }, 400)
  const bad = make(false)
  const replies = await Promise.all([send(x, bad), send(x, bad)])
  assert.equal(replies[0].errors.length, 4)
  assert.deepEqual(replies[0], replies[1])
  await send(x, { ...make(), id: bad.id }, 409)
  await send(x, make(false, true))
  await send(x, make(true, true))
  assert.equal((await call('stats', x)).total, 1)
  assert.equal((await call('stats', x)).correct, 0)
  for (let i = 0; i < 9; i++) await send(x)
  await send(y)
  await send(y, make(false))
  await send(a, make(false))
  await send(w)
  const assign = (m: Session, u: Session, status = 200) => call('students/' + u.id, m, {}, status)
  await assign(a, b, 409)
  await assign(x, v, 403)
  await assign(a, x)
  await assign(a, y)
  await assign(b, z)
  await assign(b, w)
  await assign(b, x, 409)
  assert.equal((await call('free', b)).length, 1)
  await call('students/' + x.id, b, undefined, 403)
  await call('students/' + y.id, x, undefined, 403)
  const detail = await call('students/' + x.id, a)
  assert.equal(detail.categories[0].total, 10)
  assert.equal(detail.correct, 9)
  const stats = await call('stats', a)
  assert.deepEqual([stats.correct, stats.total, Math.round((stats.correct * 100) / stats.total)], [10, 12, 83])
  assert.deepEqual(
    stats.errors.map((e: { occurrences: number }) => e.occurrences),
    [2, 2, 2, 2],
  )
  assert.equal((await call('stats', b)).total, 1)
  const race = await Promise.all(
    [a, b].map((m) =>
      app.inject({
        method: 'POST',
        url: '/api/students/' + v.id,
        headers: { origin, 'x-temper': '1', 'x-csrf': m.csrf, cookie: m.cookie },
        payload: {},
      }),
    ),
  )
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 409])
  assert.deepEqual([(await call('students', a)).length, (await call('students', b)).length].sort(), [2, 3])
  assert.equal((await call('free', a)).length, 0)
  await call('logout', x, {})
  await call('stats', x, undefined, 401)
  const again = await call('login', x, credentials(' u3 '))
  assert.equal(again.id, y.id)
  await app.close()
  await pool.end()
  pool = database(base + db)
  await migrate(pool)
  app = await buildApp(pool, origin)
  assert.equal((await call('stats', a)).correct, 10)
  assert.deepEqual(await check(pool), { users: 7, attempts: 16 })
  await pool.query('UPDATE temper.sessions SET expires_at=now() WHERE user_id=$1', [a.id])
  await call('stats', a, undefined, 401)
  const expired = await invite(pool, 'student', 1)
  await pool.query('UPDATE temper.invites SET expires_at=now()')
  await register('late', expired, 400)
  await register('closed', '111', 400)
  await register('closed', '000', 400)
  const code = await invite(pool, 'mentor', 1)
  await register('u1', code, 409)
  const invited = await register('new', code)
  await register('reuse', code, 400)
  await call('name', invited, { name: 'Тест', surname: 'Тест' })
  await call('free', invited)
  for (let i = 0; i < 6; i++) await register('limit', 'bad', 400)
  await register('limit', 'bad', 429)
})
