import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { Failure } from './auth'
import { transaction } from './db'
import { statistics } from './stats'

const line = (max: number) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/gu, ' '))
    .pipe(
      z
        .string()
        .min(1)
        .max(max)
        .regex(/^[^\p{C}]+$/u),
    )
const cafe = z.strictObject({ name: line(120), address: line(240) })
const ref = z.strictObject({ id: z.uuid(), version: z.string().regex(/^\d+$/) })
const batch = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('move'),
    target: ref.nullable(),
    selected: z.array(ref).min(1),
    dependents: z.array(ref),
  }),
  z.strictObject({ action: z.literal('assign'), target: ref, selected: z.array(ref).min(1) }),
])
export const changed = () => new Failure(409, 'Данные изменились. Повторите выбор.')
export async function lockAssignments(db: PoolClient) {
  // Serialize changes to the mentor graph, including employees not in the original selection.
  await db.query('SELECT pg_advisory_xact_lock(72431059)')
}

async function applyBatch(db: PoolClient, data: z.infer<typeof batch>) {
  await lockAssignments(db)
  const ids = data.selected.map((u) => u.id)
  const expected = new Map(data.selected.map((u) => [u.id, u.version]))
  const target = data.target?.id ?? null
  if (data.action === 'move') {
    if (
      data.target &&
      !(
        await db.query('SELECT id FROM temper.cafes WHERE id=$1 AND xmin::text=$2 FOR SHARE', [
          target,
          data.target.version,
        ])
      ).rowCount
    )
      throw changed()
    for (const u of data.dependents) expected.set(u.id, u.version)
  } else expected.set(data.target.id, data.target.version)
  if (expected.size !== ids.length + (data.action === 'move' ? data.dependents.length : 1)) throw changed()
  const { rows } = await db.query(
    `SELECT id,role,cafe_id,mentor_id,xmin::text version FROM temper.users
   WHERE role IN ('student','mentor') AND (id=ANY($1::uuid[]) OR ${data.action === 'move' ? 'mentor_id=ANY($1::uuid[])' : 'id=$2'})
   ORDER BY id FOR UPDATE`,
    data.action === 'move' ? [ids] : [ids, target],
  )
  if (rows.length !== expected.size || rows.some((u) => expected.get(u.id) !== u.version)) throw changed()
  const chosen = new Set(ids)
  if (data.action === 'assign') {
    const mentor = rows.find((u) => u.id === target)
    if (
      mentor?.role !== 'mentor' ||
      rows.some(
        (u) => chosen.has(u.id) && (u.role !== 'student' || u.cafe_id !== mentor.cafe_id || u.mentor_id === target),
      )
    )
      throw changed()
    await db.query('UPDATE temper.users SET mentor_id=$1 WHERE id=ANY($2::uuid[])', [target, ids])
  } else {
    if (rows.some((u) => chosen.has(u.id) && u.cafe_id === target)) throw changed()
    // Only links crossing the boundary of the moving set are broken.
    await db.query(
      `UPDATE temper.users SET mentor_id=NULL WHERE mentor_id IS NOT NULL AND
     ((id=ANY($1::uuid[])) <> (mentor_id=ANY($1::uuid[])))`,
      [ids],
    )
    await db.query('UPDATE temper.users SET cafe_id=$1 WHERE id=ANY($2::uuid[])', [target, ids])
  }
  return { ok: true }
}

export function cafeRoutes(
  app: FastifyInstance,
  pool: Pool,
  access: (req: FastifyRequest, p: 'analytics' | 'manage') => Promise<unknown>,
) {
  app.get('/api/admin/cafes', async (req) => {
    await access(req, 'analytics')
    return (
      await pool.query(`
     SELECT c.id,c.name,c.address,c.xmin::text version,coalesce(s.staff,0) staff,
       coalesce(a.correct,0) correct,coalesce(a.total,0) total FROM temper.cafes c
     LEFT JOIN (SELECT cafe_id,count(*)::int staff FROM temper.users WHERE role IN ('student','mentor') GROUP BY cafe_id) s ON s.cafe_id=c.id
     LEFT JOIN (SELECT cafe_id,count(*)::int total,count(*) FILTER(WHERE correct)::int correct FROM temper.attempts
       WHERE NOT used_hint AND cafe_id IS NOT NULL GROUP BY cafe_id) a ON a.cafe_id=c.id
     ORDER BY c.name,c.address`)
    ).rows
  })
  app.get('/api/admin/cafes/:id', async (req) => {
    await access(req, 'analytics')
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    if (!(await pool.query('SELECT 1 FROM temper.cafes WHERE id=$1', [id])).rowCount)
      throw new Failure(404, 'Кофейня не найдена')
    return statistics(pool, null, false, undefined, id)
  })
  for (const edit of [false, true])
    app.post('/api/admin/cafes' + (edit ? '/:id' : ''), async (req) => {
      await access(req, 'manage')
      const { name, address } = cafe.parse(
        edit ? z.object({ name: z.string(), address: z.string() }).parse(req.body) : req.body,
      )
      try {
        if (!edit)
          return (
            await pool.query('INSERT INTO temper.cafes(name,address) VALUES ($1,$2) RETURNING id', [name, address])
          ).rows[0]
        const { id } = z.object({ id: z.uuid() }).parse(req.params)
        const { version } = z.object({ version: ref.shape.version }).parse(req.body)
        if (
          !(
            await pool.query('UPDATE temper.cafes SET name=$1,address=$2 WHERE id=$3 AND xmin::text=$4', [
              name,
              address,
              id,
              version,
            ])
          ).rowCount
        )
          throw changed()
        return { id }
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new Failure(409, 'Кофейня с таким названием и адресом уже существует')
        throw e
      }
    })
  app.post('/api/admin/assignments', { bodyLimit: 1024 * 1024 }, async (req) => {
    await access(req, 'manage')
    const data = batch.parse(req.body)
    return transaction(pool, (db) => applyBatch(db, data))
  })
}
