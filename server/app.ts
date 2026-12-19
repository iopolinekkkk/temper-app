import { lockAssignments } from './cafes'
import Fastify, { type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import serve from '@fastify/static'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { hash, verify } from 'argon2'
import { z } from 'zod'
import type { Pool } from 'pg'
import { ingredients, recipes } from '../src/recipes'
import { mismatch } from '../src/check'
import { digest, transaction } from './db'
import { statistics } from './stats'

import { Failure, credentials, name, hashOptions } from './auth'
import { adminRoutes } from './admin'
const conflict = 'Ученик уже занят или недоступен'
const denied = 'Нет доступа'
const attempt = z.strictObject({
  id: z.uuid(),
  recipe: z.string(),
  usedHint: z.boolean(),
  ingredients: z
    .array(z.enum(Object.keys(ingredients) as (keyof typeof ingredients)[]))
    .min(1)
    .max(50),
})
const userFields = 'u.id,u.role,u.name,u.surname,u.login'
const lifetime = 8 * 3600

export async function buildApp(pool: Pool, origin: string, closed = false, production = false) {
  const secure = origin.startsWith('https://')
  if (new URL(origin).origin !== origin || (production && !secure)) throw Error('APP_ORIGIN')
  const app = Fastify({ bodyLimit: 8192, trustProxy: production ? (_, hop) => hop === 0 : false })
  await app.register(cookie)
  await app.register(rateLimit, { global: false })
  const dummy = await hash(randomBytes(24), hashOptions)
  const key = secure ? '__Host-temper' : 'temper'
  const options = {
    path: '/',
    httpOnly: true,
    secure,
    partitioned: secure,
    sameSite: secure ? ('none' as const) : ('strict' as const),
  }
  app.setErrorHandler((err: Error & { statusCode?: number }, _, reply) => {
    if ('code' in err && ['23503', '40P01', '40001'].includes(String(err.code)))
      return reply.code(409).send({ message: 'Данные изменились. Обновите список и повторите.' })
    if (err instanceof Failure) return reply.code(err.statusCode).send({ message: err.message })
    if (err.statusCode === 429)
      return reply.code(429).send({ message: 'Слишком много попыток. Попробуйте через минуту.' })
    if (err instanceof z.ZodError || err instanceof RangeError || (err.statusCode && err.statusCode < 500))
      return reply.code(400).send({ message: 'Проверьте введённые данные.' })
    return reply.code(500).send({ message: 'Ошибка сервера. Попробуйте ещё раз.' })
  })
  app.addHook('onRequest', async (req, reply) => {
    if (!req.routeOptions.url?.startsWith('/api/')) return
    reply.header('Cache-Control', 'no-store')
    if (
      req.method !== 'GET' &&
      (req.headers.origin !== origin ||
        req.headers['x-temper'] !== '1' ||
        req.headers['content-type']?.split(';')[0] !== 'application/json')
    )
      throw new Failure(403, denied)
  })
  async function current(req: FastifyRequest, mentor = false) {
    const token = req.cookies[key] ?? ''
    const user = (
      await pool.query(
        `SELECT ${userFields} FROM temper.sessions s JOIN temper.users u ON u.id=s.user_id
      WHERE s.digest=$1 AND s.expires_at>now()`,
        [digest(token)],
      )
    ).rows[0]
    if (!user || req.headers['x-csrf'] !== digest('csrf:' + token)) throw new Failure(401, 'Войдите снова')
    if (mentor && user.role !== 'mentor') throw new Failure(403, denied)
    if (!user.name && !['/api/name', '/api/logout'].includes(req.routeOptions.url!))
      throw new Failure(403, 'Заполните имя')
    return user
  }

  adminRoutes(app, pool, current)
  app.get('/api/health', async () => {
    await pool.query('SELECT 1')
    return { ok: true }
  })
  for (const register of [false, true]) {
    app.post(
      register ? '/api/register' : '/api/login',
      { config: { rateLimit: { max: 12, timeWindow: 60000 } } },
      async (req, reply) => {
        const { login, password } = credentials.parse(req.body)
        const token = randomBytes(32).toString('hex')
        const user = await transaction(pool, async (db) => {
          let account
          if (register) {
            const { code } = credentials
              .extend({ code: z.string().max(128) })
              .strict()
              .parse(req.body)
            let role = closed && code === '111' ? 'student' : closed && code === '000' ? 'mentor' : null
            if (!role)
              role = (
                await db.query(
                  `UPDATE temper.invites SET redeemed_at=now()
            WHERE digest=$1 AND redeemed_at IS NULL AND expires_at>now() RETURNING role`,
                  [digest(code)],
                )
              ).rows[0]?.role
            if (role !== 'student' && role !== 'mentor')
              throw new Failure(400, 'Неверный код или срок приглашения истёк')
            account = (
              await db.query(
                `INSERT INTO temper.users AS u(login,password_hash,role)
            VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING ${userFields}`,
                [login, await hash(password, hashOptions), role],
              )
            ).rows[0]
            if (!account) throw new Failure(409, 'Логин уже занят')
          } else {
            const row = (
              await db.query(
                `SELECT ${userFields},password_hash FROM temper.users u WHERE lower(btrim(login))=lower($1) FOR SHARE`,
                [login],
              )
            ).rows[0]
            if (!(await verify(row?.password_hash ?? dummy, password)) || !row)
              throw new Failure(401, 'Неверный логин или пароль')
            delete row.password_hash
            account = row
          }
          await db.query('DELETE FROM temper.sessions WHERE digest=$1 OR expires_at<=now()', [
            digest(req.cookies[key] ?? ''),
          ])
          await db.query("INSERT INTO temper.sessions VALUES ($1,$2,now()+$3 * interval '1 second')", [
            digest(token),
            account.id,
            lifetime,
          ])
          return account
        })
        reply.setCookie(key, token, { ...options, maxAge: lifetime })
        return { user, csrf: digest('csrf:' + token) }
      },
    )
  }
  app.post('/api/logout', async (req, reply) => {
    await current(req)
    await pool.query('DELETE FROM temper.sessions WHERE digest=$1', [digest(req.cookies[key]!)])
    reply.clearCookie(key, options)
    return { ok: true }
  })
  app.post('/api/name', async (req) => {
    const user = await current(req)
    const data = z.object({ name, surname: user.role === 'student' ? z.undefined().optional() : name }).parse(req.body)
    return (
      await pool.query(
        `UPDATE temper.users u SET name=$2,surname=COALESCE($3,surname) WHERE id=$1 AND role=$4 RETURNING ${userFields}`,
        [user.id, data.name, data.surname, user.role],
      )
    ).rows[0]
  })
  app.get('/api/stats', async (req) => {
    const user = await current(req)
    const cafe = (
      await pool.query('SELECT c.name FROM temper.users u JOIN temper.cafes c ON c.id=u.cafe_id WHERE u.id=$1', [
        user.id,
      ])
    ).rows[0]?.name
    return { ...(await statistics(pool, user.id, user.role === 'mentor')), cafe }
  })
  app.get('/api/free', async (req) => {
    const mentor = await current(req, true)
    return (
      await pool.query(
        "SELECT id,name,login FROM temper.users WHERE role='student' AND mentor_id IS NULL AND cafe_id=(SELECT cafe_id FROM temper.users WHERE id=$1 AND role='mentor') ORDER BY name,login",
        [mentor.id],
      )
    ).rows
  })
  app.get('/api/students', async (req) => {
    const mentor = await current(req, true)
    return (
      await pool.query(
        `SELECT u.id,u.name,u.login,count(a.id)::int total,count(a.id) FILTER (WHERE a.correct)::int correct
      FROM temper.users u LEFT JOIN temper.attempts a ON a.user_id=u.id AND NOT a.used_hint
      WHERE u.role='student' AND u.mentor_id=$1 GROUP BY u.id ORDER BY u.name,u.login`,
        [mentor.id],
      )
    ).rows
  })
  app.post('/api/students/:id/detach', async (req) => {
    const mentor = await current(req, true)
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const result = await transaction(pool, async (db) => {
      await lockAssignments(db)
      return db.query("UPDATE temper.users SET mentor_id=NULL WHERE id=$1 AND role='student' AND mentor_id=$2", [
        id,
        mentor.id,
      ])
    })
    if (!result.rowCount) throw new Failure(403, denied)
    return { ok: true }
  })
  app.post('/api/students/:id', async (req) => {
    const mentor = await current(req, true)
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const result = await transaction(pool, async (db) => {
      await lockAssignments(db)
      return db.query(
        "UPDATE temper.users SET mentor_id=$1 WHERE id=$2 AND role='student' AND mentor_id IS NULL AND cafe_id=(SELECT cafe_id FROM temper.users WHERE id=$1 AND role='mentor') RETURNING id",
        [mentor.id, id],
      )
    })
    if (!result.rowCount) throw new Failure(409, conflict)
    return { ok: true }
  })
  app.get('/api/students/:id', async (req) => {
    const mentor = await current(req, true)
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const user = (
      await pool.query("SELECT name,login FROM temper.users WHERE id=$1 AND mentor_id=$2 AND role='student'", [
        id,
        mentor.id,
      ])
    ).rows[0]
    if (!user) throw new Failure(403, denied)
    const stats = await statistics(pool, id, false, mentor.id)
    if (!stats.members) throw new Failure(403, denied)
    return { ...user, ...stats }
  })
  app.post('/api/attempts', async (req) => {
    const { id: author } = await current(req)
    const data = attempt.parse(req.body)
    const recipe = recipes.find((r) => r.id === data.recipe)
    if (!recipe) throw new Failure(400, 'Неизвестный рецепт')
    const errors = mismatch(recipe, data.ingredients)
    return transaction(pool, async (db) => {
      const args = [author, data.id, recipe.id, data.ingredients, data.usedHint]
      const inserted = await db.query(
        `INSERT INTO temper.attempts(user_id,id,recipe,ingredients,used_hint,category,correct)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [...args, recipe.category, !errors.length],
      )
      if (!inserted.rowCount) {
        const same = await db.query(
          `SELECT 1 FROM temper.attempts WHERE user_id=$1 AND id=$2
          AND recipe=$3 AND ingredients=$4 AND used_hint=$5`,
          args,
        )
        if (!same.rowCount) throw new Failure(409, 'Попытка с этим ID уже сохранена')
        const saved = await db.query(
          `SELECT jsonb_strip_nulls(jsonb_build_object(
            'code',code,'label',label,'actual',actual,'expected',expected)) AS error
          FROM temper.attempt_errors WHERE user_id=$1 AND attempt_id=$2 ORDER BY code COLLATE "C"`,
          [author, data.id],
        )
        return { errors: saved.rows.map((row) => row.error) }
      }
      errors.sort((a, b) => (a.code < b.code ? -1 : 1))
      for (const e of errors)
        await db.query('INSERT INTO temper.attempt_errors VALUES ($1,$2,$3,$4,$5,$6)', [
          author,
          data.id,
          e.code,
          e.label,
          e.actual,
          e.expected,
        ])
      return { errors }
    })
  })
  if (production) await app.register(serve, { root: resolve('dist') })
  return app
}
