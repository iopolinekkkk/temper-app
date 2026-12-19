import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { hash, verify } from 'argon2'
import { z } from 'zod'
import { credentials, Failure, hashOptions, name } from './auth'
import { transaction } from './db'
import { statistics } from './stats'

const role = z.enum(['student', 'mentor'])
const mentorId = z.uuid().nullable()
const personal = z.strictObject({ name, surname: name, login: credentials.shape.login })
const password = credentials.shape.password
const create = personal.extend({ password, role, mentorId: mentorId.optional() })
const change = z.discriminatedUnion('action', [
  personal.extend({ action: z.literal('edit') }),
  z.strictObject({ action: z.literal('assign'), mentorId }),
  z.strictObject({ action: z.literal('role'), role }),
  z.strictObject({ action: z.literal('password'), password }),
  z.strictObject({ action: z.literal('delete'), role }),
])
const params = z.object({ id: z.uuid() })
const fields = 'id,login,name,surname,role'
const notFound = () => new Failure(404, 'Сотрудник не найден')
const stale = () => new Failure(409, 'Роль изменилась. Откройте карточку заново.')
const duplicate = () => new Failure(409, 'Логин уже занят')

async function validateMentor(db: PoolClient, id?: string | null) {
  if (!id) return
  const result = await db.query("SELECT id FROM temper.users WHERE id=$1 AND role='mentor' FOR KEY SHARE", [id])
  if (!result.rowCount) throw new Failure(409, 'Наставник недоступен. Выберите другого.')
}

// Each trainee contributes to their own row and, if assigned, their mentor's row.
async function employees(pool: Pool, mentor?: string) {
  return (
    await pool.query(
      `
    WITH scores AS (
      SELECT s.id,s.mentor_id,count(a.id) total,count(a.id) FILTER(WHERE a.correct) correct
      FROM temper.users s LEFT JOIN temper.attempts a ON a.user_id=s.id AND NOT a.used_hint
      WHERE s.role='student' AND ($1::uuid IS NULL OR s.mentor_id=$1) GROUP BY s.id
    ), totals AS (
      SELECT unnest(ARRAY[id,mentor_id]) employee,total,correct FROM scores
    )
    SELECT u.id,u.name,u.surname,u.login,u.role,coalesce(sum(t.total),0)::int total,coalesce(sum(t.correct),0)::int correct
    FROM temper.users u LEFT JOIN totals t ON t.employee=u.id
    WHERE u.role IN ('student','mentor') AND ($1::uuid IS NULL OR u.mentor_id=$1)
    GROUP BY u.id ORDER BY u.name,u.surname,u.login`,
      [mentor],
    )
  ).rows
}

const permissions = {
  analytics: new Set(['admin']),
  manage: new Set(['admin']),
}

export function adminRoutes(
  app: FastifyInstance,
  pool: Pool,
  current: (req: FastifyRequest) => Promise<{ id: string; role: string }>,
) {
  async function requireAccess(req: FastifyRequest, permission: keyof typeof permissions) {
    const user = await current(req)
    if (!permissions[permission].has(user.role)) throw new Failure(403, 'Нет доступа')
    return user
  }
  app.get('/api/admin/overview', async (req) => {
    await requireAccess(req, 'analytics')
    const counts = (
      await pool.query(`
      SELECT count(*) FILTER (WHERE role='mentor')::int mentors,
        count(*) FILTER (WHERE role='student')::int students,
        count(*) FILTER (WHERE role='student' AND id IN (
          SELECT user_id FROM temper.attempts WHERE created_at BETWEEN now()-interval '168 hours' AND now()
        ))::int active
      FROM temper.users`)
    ).rows[0]
    return { ...counts, ...(await statistics(pool, null, false)) }
  })
  app.get('/api/admin/users', async (req) => {
    await requireAccess(req, 'analytics')
    return employees(pool)
  })
  app.get('/api/admin/users/:id', async (req) => {
    await requireAccess(req, 'analytics')
    const { id } = params.parse(req.params)
    const user = (
      await pool.query(`SELECT ${fields},mentor_id FROM temper.users WHERE id=$1 AND role IN ('student','mentor')`, [
        id,
      ])
    ).rows[0]
    if (!user) throw notFound()
    const group = user.role === 'mentor'
    return { ...user, ...(await statistics(pool, id, group)), students: group ? await employees(pool, id) : [] }
  })
  app.post('/api/admin/password', { config: { rateLimit: { max: 10, timeWindow: 60000 } } }, async (req) => {
    const actor = await requireAccess(req, 'manage')
    const data = z.strictObject({ current: password, password }).parse(req.body)
    return transaction(pool, async (db) => {
      const row = (
        await db.query("SELECT password_hash FROM temper.users WHERE id=$1 AND role='admin' FOR UPDATE", [actor.id])
      ).rows[0]
      if (!row || !(await verify(row.password_hash, data.current))) throw new Failure(400, 'Текущий пароль неверен')
      await db.query('UPDATE temper.users SET password_hash=$2 WHERE id=$1', [
        actor.id,
        await hash(data.password, hashOptions),
      ])
      await db.query('DELETE FROM temper.sessions WHERE user_id=$1', [actor.id])
      return { ok: true }
    })
  })
  app.post('/api/admin/users', async (req) => {
    await requireAccess(req, 'manage')
    const data = create.parse(req.body)
    if (data.mentorId && data.role !== 'student') throw new Failure(400, 'Наставника можно назначить только стажёру')
    return transaction(pool, async (db) => {
      await validateMentor(db, data.mentorId)
      const created = await db.query(
        `INSERT INTO temper.users (name,surname,login,password_hash,role,mentor_id)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
        [data.name, data.surname, data.login, await hash(data.password, hashOptions), data.role, data.mentorId],
      )
      if (!created.rowCount) throw duplicate()
      return created.rows[0]
    })
  })
  app.post('/api/admin/users/:id', async (req) => {
    const actor = await requireAccess(req, 'manage')
    const { id } = params.parse(req.params)
    if (id === actor.id) throw notFound()
    const data = change.parse(req.body)
    return transaction(pool, async (db) => {
      if (data.action === 'assign') await validateMentor(db, data.mentorId)
      const target = (
        await db.query("SELECT role FROM temper.users WHERE id=$1 AND role IN ('student','mentor') FOR UPDATE", [id])
      ).rows[0]
      if (!target) throw notFound()
      switch (data.action) {
        case 'edit':
          try {
            await db.query('UPDATE temper.users SET name=$2,surname=$3,login=$4 WHERE id=$1', [
              id,
              data.name,
              data.surname,
              data.login,
            ])
          } catch (e) {
            if ((e as { code?: string }).code === '23505') throw duplicate()
            throw e
          }
          break
        case 'assign':
          if (target.role !== 'student') throw stale()
          await db.query('UPDATE temper.users SET mentor_id=$2 WHERE id=$1', [id, data.mentorId])
          break
        case 'password':
          await db.query('UPDATE temper.users SET password_hash=$2 WHERE id=$1', [
            id,
            await hash(data.password, hashOptions),
          ])
          break
        case 'role':
        case 'delete':
          if (data.action === 'role' && target.role === data.role) throw stale()
          if (data.action === 'delete' && target.role !== data.role) throw stale()
          if (target.role === 'mentor')
            await db.query('UPDATE temper.users SET mentor_id=NULL WHERE mentor_id=$1', [id])
          if (data.action === 'role')
            await db.query('UPDATE temper.users SET role=$2,mentor_id=NULL WHERE id=$1', [id, data.role])
          break
      }
      if (['role', 'password', 'delete'].includes(data.action))
        await db.query('DELETE FROM temper.sessions WHERE user_id=$1', [id])
      if (data.action === 'delete') {
        await db.query('DELETE FROM temper.attempt_errors WHERE user_id=$1', [id])
        await db.query('DELETE FROM temper.attempts WHERE user_id=$1', [id])
        await db.query('DELETE FROM temper.users WHERE id=$1', [id])
      }
      return { ok: true }
    })
  })
}
