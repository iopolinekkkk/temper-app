import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { database, check, invite, migrate } from '../server/db'
import { buildApp } from '../server/app'
import { readFileSync } from 'node:fs'
test('upgrade v3, transfers, atomicity and historical cafe analytics', async (t) => {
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
  const sql = (file: string) => readFileSync('server/' + file, 'utf8')
  await pool.query(
    "CREATE SCHEMA temper; CREATE TABLE temper.migrations(version text PRIMARY KEY); INSERT INTO temper.migrations VALUES ('001_initial.sql')",
  )
  await pool.query(sql('migrations/001_initial.sql'))
  assert.equal((await pool.query('SELECT 1 FROM temper.users')).rowCount, 0)
  await pool.query(sql('migrations/002_admin.sql'))
  await pool.query("INSERT INTO temper.migrations VALUES ('002_admin.sql')")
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
    assert.doesNotMatch(res.body, /password_hash|argon2id|test-password/)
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
  const chief = await register('chief', '000')
  const mentors: Session[] = [],
    pupils: Session[] = []
  for (let i = 0; i < 11; i++) {
    const u = await register('staff' + i, i < 3 ? '000' : '111')
    await call('name', u, { name: 'Имя', ...(i < 3 ? { surname: 'Фамилия' } : {}) })
    if (i < 3) mentors.push(u)
    else pupils.push(u)
  }
  const [a, b, c] = mentors
  const [x, y, z, w] = pupils
  await pool.query("UPDATE temper.users SET role='admin',name='Админ',surname='Тест' WHERE id=$1", [chief.id])
  await pool.query('UPDATE temper.users SET mentor_id=$1 WHERE id=$2', [a.id, x.id])
  await invite(pool, 'mentor', 24)
  const send = (user: Session, correct: boolean, hint = false, id = randomUUID()) =>
    call('attempts', user, {
      id,
      recipe: 'americano',
      ingredients: correct ? ['water', 'espresso'] : ['ice', 'chocolate'],
      usedHint: hint,
    })
  await send(y, false, true)
  await migrate(pool)
  await migrate(pool)
  assert.deepEqual(await check(pool), { users: 12, attempts: 1 })
  assert.equal((await pool.query('SELECT 1 FROM temper.invites')).rowCount, 1)
  const cafes = 'admin/cafes',
    users = 'admin/users',
    batch = 'admin/assignments'
  const staff = (): Promise<any[]> => call(users, chief)
  type Ref = { id: string; version: string }
  const ref = ({ id, version }: Ref) => ({ id, version })
  const request = async (target: { id: string; version?: string } | null, chosen: Session[], mentor = false) => {
    const rows = await staff()
    const ids = chosen.map((s) => s.id)
    const get = (id: string) => ref(rows.find((r) => r.id === id))
    const selected = ids.map(get)
    return mentor
      ? { action: 'assign', selected, target: get(target!.id) }
      : {
          action: 'move',
          selected,
          target: target && ref(target as Ref),
          dependents: rows.filter((r) => ids.includes(r.mentor_id) && !ids.includes(r.id)).map(ref),
        }
  }
  const act = async (
    target: { id: string; version?: string } | null,
    selected: Session[],
    mentor = false,
    status = 200,
  ) => call(batch, chief, await request(target, selected, mentor), status)
  const user = (s: Session) => call(users + '/' + s.id, chief)
  assert.ok((await staff()).every((u) => !u.cafe_id))
  assert.equal((await user(x)).mentor_id, a.id)
  assert.deepEqual(await call('free', a), [])
  await call('students/' + y.id, a, {}, 409)
  assert.deepEqual(await call(cafes, chief), [])
  const form = { name: 'Кофе  тут', address: 'Улица Ленина 1' }
  for (const s of [a, x]) {
    await call(cafes, s, undefined, 403)
    await call(cafes, s, form, 403)
    await call(batch, s, {}, 403)
  }
  await call(cafes, chief, form)
  await call(cafes, chief, { ...form, name: '  кОФЕ тут ' }, 409)
  await call(cafes, chief, { ...form, name: 'Точка' })
  let [one, two] = await call(cafes, chief)
  const edit = { version: two.version, name: 'Центр', address: 'Проспект 2' }
  await call(cafes + '/' + two.id, chief, edit)
  await call(cafes + '/' + two.id, chief, edit, 409)
  two = (await call(cafes, chief)).find((v: Ref) => v.id === two.id)
  const stale = await request(one, [x, y])
  await act(one, [a, x, y, z, b])
  await call(batch, chief, stale, 409)
  await act(two, [c, ...pupils.slice(3)])
  assert.equal((await user(x)).mentor_id, a.id)
  assert.equal((await call('free', b)).length, 2)
  await call('students/' + w.id, b, {}, 409)
  await call('students/' + x.id, c, undefined, 403)
  await call('students/' + w.id, b, undefined, 403)
  await act(c, [y, w], true, 409)
  assert.equal((await user(w)).mentor_id, null)
  await act(a, [y, z], true)
  await act(b, [y, z], true)
  assert.equal((await user(a)).members, 1)
  assert.equal((await user(b)).members, 2)
  await call(users + '/' + x.id, chief, { action: 'assign', mentorId: c.id }, 409)
  await call(
    users,
    chief,
    {
      ...credentials('invalid'),
      code: undefined,
      role: 'student',
      name: 'А',
      surname: 'Я',
      mentorId: c.id,
      cafeId: one.id,
    },
    409,
  )
  const first = randomUUID()
  for (let i = 0; i < 10; i++) await send(x, i < 8, false, i ? randomUUID() : first)
  await send(x, false, true)
  const badMove = await request(two, [x, y])
  await act(a, [y], true)
  await call(batch, chief, badMove, 409)
  assert.equal((await user(x)).cafe_id, one.id)
  await act(two, [x])
  assert.equal((await user(x)).mentor_id, null)
  await send(x, true, false, first)
  await act(c, [x], true)
  for (let i = 0; i < 5; i++) await send(x, i < 3)
  const score = (r: any) => [r.correct, r.total, Math.round((100 * r.correct) / r.total)]
  const list = await call(cafes, chief)
  for (const [point, expected] of [
    [one, [8, 10, 80]],
    [two, [3, 5, 60]],
  ] as const) {
    const detail = await call(cafes + '/' + point.id, chief)
    assert.deepEqual(score(detail), expected)
    assert.deepEqual(score(list.find((r: Ref) => r.id === point.id)), expected)
    assert.deepEqual(score(detail.categories[0]), expected)
    assert.equal(detail.errors.length, 4)
    assert.ok(detail.errors.every((e: any) => e.occurrences === 2))
  }
  assert.deepEqual(score(await call('stats', x)), [11, 15, 73])
  assert.deepEqual(score(await call('admin/overview', chief)), [11, 15, 73])
  assert.deepEqual(score(await call('stats', c)), [11, 15, 73])
  await act(one, [c, x])
  assert.equal((await user(x)).mentor_id, c.id)
  await act(two, [c])
  assert.equal((await user(x)).mentor_id, null)
  await act(null, [x])
  assert.equal((await user(x)).cafe_id, null)
  await call(users + '/' + a.id, chief, { action: 'delete', role: 'mentor' })
  assert.equal(
    (await pool.query('SELECT 1 FROM temper.attempts WHERE user_id=$1 AND mentor_id=$2', [x.id, a.id])).rowCount,
    11,
  )
  assert.equal((await pool.query('SELECT cafe_id FROM temper.attempts WHERE user_id=$1', [y.id])).rows[0].cafe_id, null)
  await call(users + '/' + b.id, chief, { action: 'role', role: 'student' })
  assert.equal((await user(z)).mentor_id, null)
})
