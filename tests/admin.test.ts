import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { database, check, invite, migrate } from '../server/db'
import { buildApp } from '../server/app'
import { readFileSync } from 'node:fs'
test('upgrade v2 and manage employees through authenticated endpoints', async (t) => {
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
  const original = await register('Chief', '000')
  const pupil = await register('pupil')
  const mentor = await register('mentor', '000')
  for (const u of [original, mentor, pupil])
    await call('name', u, { name: 'Иван', ...(u === pupil ? {} : { surname: 'Петров' }) })
  await pool.query('UPDATE temper.users SET mentor_id=$1 WHERE id=$2', [original.id, pupil.id])
  const send = (s: Session, correct: boolean, usedHint = false) =>
    call('attempts', s, {
      id: randomUUID(),
      recipe: 'americano',
      ingredients: correct ? ['water', 'espresso'] : ['ice'],
      usedHint,
    })
  await send(pupil, false)
  await send(mentor, true)
  await migrate(pool)
  await migrate(pool)
  assert.deepEqual(await check(pool), { users: 3, attempts: 2 })
  assert.equal((await call('stats', original)).errors.length, 3)
  const promote = (login: string) => pool.query(sql('promote-admin.sql').replace('ВАШ_ЛОГИН', login))
  await assert.rejects(promote('absent'), /не найден/)
  await promote(' CHIEF ')
  await call('stats', original, undefined, 401)
  const login = (user: string, password = 'test-password', status = 200) =>
    call('login', undefined, { login: user, password }, status)
  let root = await login('chief')
  assert.equal((await call('free', mentor)).length, 0)
  await call('register', undefined, { ...credentials('foo'), role: 'admin' }, 400)
  await assert.rejects(invite(pool, 'admin', 24))
  const users = 'admin/users'
  const overview = () => call('admin/overview', root)
  const profile = (id: string) => call(users + '/' + id, root)
  const change = (id: string, body: object, status = 200) => call(users + '/' + id, root, body, status)
  const data = { name: 'Мария', surname: 'Соколова', password: 'test-password', login: 'maria', role: 'mentor' }
  for (const u of [mentor, pupil]) {
    await call('admin/overview', u, undefined, 403)
    await call(users, u, undefined, 403)
    await call(users, u, data, 403)
    await call(users + '/' + pupil.id, u, { action: 'delete', role: 'student' }, 403)
  }
  await call(users, root, { ...data, role: 'admin' }, 400)
  await change(root.id, { action: 'delete', role: 'mentor' }, 404)
  await change(pupil.id, { action: 'role', role: 'admin' }, 400)
  const other = await call(users, root, data)
  await call(users, root, { ...data, login: ' Maria ' }, 409)
  const trainee = await call(users, root, { ...data, login: 'new', role: 'student', mentorId: other.id })
  const student = await login('new')
  await send(student, true)
  await send(student, true)
  await send(student, false, true)
  await pool.query("UPDATE temper.attempts SET created_at=now()-interval '8 days' WHERE user_id=$1", [pupil.id])
  let summary = await overview()
  assert.deepEqual([summary.mentors, summary.students, summary.active, summary.correct, summary.total], [2, 2, 1, 2, 3])
  assert.equal(summary.errors[0].occurrences, 1)
  await send(pupil, true, true)
  assert.equal((await overview()).active, 2)
  assert.equal((await call(users, root)).length, 4)
  assert.equal((await profile(other.id)).correct, 2)
  const detach = 'students/' + student.id + '/detach'
  await call(detach, mentor, {}, 403)
  await change(student.id, { action: 'assign', mentorId: mentor.id })
  assert.equal((await profile(mentor.id)).students.length, 1)
  await call(detach, mentor, {})
  assert.equal((await profile(student.id)).mentor_id, null)
  await call('students/' + student.id, mentor, {}, 409)
  await change(student.id, { action: 'assign', mentorId: mentor.id })
  await change(student.id, { action: 'role', role: 'mentor' })
  await call('stats', student, undefined, 401)
  assert.equal((await profile(student.id)).mentor_id, null)
  await change(student.id, { action: 'role', role: 'student' })
  assert.equal((await profile(student.id)).correct, 2)
  await call('students/' + student.id, mentor, {}, 409)
  await change(student.id, { action: 'assign', mentorId: mentor.id })
  await change(mentor.id, { action: 'role', role: 'student' })
  await call('stats', mentor, undefined, 401)
  assert.equal((await profile(student.id)).mentor_id, null)
  await change(student.id, { action: 'edit', login: 'newuser', name: 'Тест', surname: 'Тестов' })
  const edited = await login('newuser')
  await change(trainee.id, { action: 'password', password: 'changed' })
  await call('stats', edited, undefined, 401)
  await login('newuser', 'test-password', 401)
  await login('newuser', 'changed')
  await change(student.id, { action: 'assign', mentorId: other.id })
  await change(other.id, { action: 'delete', role: 'mentor' })
  assert.equal((await profile(student.id)).mentor_id, null)
  assert.equal((await profile(student.id)).total, 2)
  await change(pupil.id, { action: 'delete', role: 'student' })
  for (const table of ['attempt_errors', 'attempts', 'sessions'])
    assert.equal((await pool.query('SELECT 1 FROM temper.' + table + ' WHERE user_id=$1', [pupil.id])).rowCount, 0)
  await call('admin/password', root, { current: 'bad', password: 'changed' }, 400)
  await call('admin/password', root, { current: 'test-password', password: 'changed' })
  await call(users, root, undefined, 401)
  root = await login('chief', 'changed')
  assert.equal((await overview()).students, 2)
  await change(mentor.id, { action: 'role', role: 'mentor' })
  const concurrent = (id: string, payload: object) =>
    app.inject({
      method: 'POST',
      url: '/api/admin/users/' + id,
      headers: { origin, 'x-temper': '1', 'x-csrf': root.csrf, cookie: root.cookie },
      payload,
    })
  const [assigned, demoted] = await Promise.all([
    concurrent(student.id, { action: 'assign', mentorId: mentor.id }),
    concurrent(mentor.id, { action: 'role', role: 'student' }),
  ])
  assert.equal(demoted.statusCode, 200)
  assert.ok([200, 409].includes(assigned.statusCode))
  assert.equal((await profile(student.id)).mentor_id, null)
  await change(mentor.id, { action: 'role', role: 'mentor' })
  await change(student.id, { action: 'assign', mentorId: mentor.id })
  await promote('newuser')
  await change(student.id, { action: 'delete', role: 'student' }, 404)
  await change(student.id, { action: 'password', password: 'no' }, 404)
  await call(users + '/' + student.id, root, undefined, 404)
  assert.equal((await profile(mentor.id)).members, 0)
})
